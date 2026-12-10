// The whole HTTP API, written without any framework so it can be tested. The Next route
// (src/app/api/[...path]/route.ts) only converts Request/Response, and src/server/pg-db.ts is the
// only file that talks to PostgreSQL.
//
// Trust model: the browser never reaches the database. Every call is checked here for a valid
// session cookie, then the user id is handed to the database for the duration of one transaction
// (`app.user_id`). The database functions re-check the role, so a bug here cannot grant more than
// the signed-in user's own role allows.

export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface Db {
  /** Runs `fn` in one transaction. `userId` becomes `app.user_id` for that transaction. */
  tx<T>(userId: string | null, fn: (q: Query) => Promise<T>): Promise<T>;
}

export interface Req { method: string; path: string[]; query: URLSearchParams; cookie: string | null; origin: string | null; hosts: string[]; contentType: string | null; body: unknown }
export interface Res { status: number; body: unknown; setCookie?: string }

export const COOKIE = 'alire_session';
const MAX_AGE = 14 * 24 * 3600;
const TOKEN = /^[0-9a-f]{64}$/;

/** Database-function name -> parameters in order, with the SQL cast for each. Anything else is refused. */
const RPC: Record<string, Array<[string, string]>> = {
  save_checkpoints: [['p_date', 'date'], ['p_changes', 'jsonb'], ['p_reason', 'text']],
  delete_checkpoint: [['p_date', 'date'], ['p_slot', 'int'], ['p_reason', 'text']],
  save_day_note: [['p_date', 'date'], ['p_note', 'text'], ['p_expected', 'text']],
  import_daily_sales: [['p_year', 'int'], ['p_rows', 'jsonb'], ['p_mode', 'text'], ['p_reason', 'text'], ['p_filename', 'text']],
  save_target_plan: [['p_plan', 'jsonb'], ['p_confirm_incomplete', 'boolean']],
  update_setting: [['p_key', 'text'], ['p_value', 'jsonb']],
  admin_update_profile: [['p_id', 'uuid'], ['p_full_name', 'text'], ['p_role', 'text'], ['p_is_active', 'boolean']],
  admin_create_user: [['p_username', 'text'], ['p_full_name', 'text'], ['p_password', 'text'], ['p_role', 'text']],
  admin_set_password: [['p_id', 'uuid'], ['p_password', 'text']],
};

const json = (status: number, body: unknown, setCookie?: string): Res => ({ status, body, setCookie });
const fail = (status: number, error: string): Res => json(status, { error });

export function sessionCookie(token: string, secure: boolean): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure ? '; Secure' : ''}`;
}
const clearCookie = (secure: boolean) => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;

export function readToken(cookie: string | null): string | null {
  for (const part of (cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) {
      const v = part.slice(i + 1).trim();
      return TOKEN.test(v) ? v : null;
    }
  }
  return null;
}

/** Messages the database raises on purpose look like "FORBIDDEN: ..." and are safe to show. */
function dbError(e: unknown): Res {
  const message = e instanceof Error ? e.message : String(e);
  const m = /^(FORBIDDEN|INVALID|CONFLICT|REASON_REQUIRED|CONFIRM_REQUIRED):\s*(.*)$/s.exec(message);
  if (m) return fail(m[1] === 'FORBIDDEN' ? 403 : m[1] === 'CONFLICT' ? 409 : 400, m[2]!);
  // Malformed input (bad date, number out of range, constraint violation): the caller's mistake, not ours.
  if (/^2[23]\w{3}$/.test(String((e as { code?: unknown } | null)?.code ?? ''))) return fail(400, 'Data yang dikirim tidak valid.');
  console.error('[alire] unexpected database error:', message);
  return fail(500, 'Terjadi kesalahan di server. Coba lagi.');
}

function toParam(value: unknown, cast: string): unknown {
  if (value === undefined || value === null) return null;
  if (cast === 'jsonb') return JSON.stringify(value);
  if (cast === 'boolean') return value === true || value === 'true';
  if (typeof value === 'object') throw new Error('INVALID: parameter tidak valid');
  return String(value);
}

export async function handle(db: Db, req: Req, secure = true): Promise<Res> {
  try {
    const [head, name] = req.path;
    const post = req.method === 'POST';
    if (!post && req.method !== 'GET') return fail(405, 'Metode tidak didukung.');

    if (post) {
      // Cookies are SameSite=Lax already; this also refuses cross-site form posts and odd content types.
      if (req.origin) {
        let host = '';
        try { host = new URL(req.origin).host; } catch { /* handled below */ }
        if (!host || !req.hosts.includes(host)) return fail(403, 'Permintaan ditolak.');
      }
      if (!/^application\/json/i.test(req.contentType ?? '')) return fail(415, 'Permintaan tidak valid.');
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (head === 'auth' && name === 'login' && post) {
      const { username, password } = body;
      if (typeof username !== 'string' || typeof password !== 'string' || username.length > 60 || password.length > 200)
        return fail(400, 'Username dan kata sandi wajib diisi.');
      const [row] = await db.tx(null, (q) => q<{ r: any }>('select app_login($1, $2) as r', [username, password]));
      const r = row?.r;
      if (r?.reason === 'locked') return fail(429, 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.');
      if (!r?.ok) return fail(401, 'Username atau kata sandi salah, atau akun dinonaktifkan.');
      return json(200, { user: r.user }, sessionCookie(r.token, secure));
    }

    const token = readToken(req.cookie);

    if (head === 'auth' && name === 'logout' && post) {
      if (token) await db.tx(null, (q) => q('select app_logout($1)', [token]));
      return json(200, { ok: true }, clearCookie(secure));
    }

    const userId = token ? (await db.tx(null, (q) => q<{ id: string | null }>('select app_session_user($1) as id', [token])))[0]?.id ?? null : null;
    if (head === 'auth' && name === 'me') {
      if (!userId) return json(200, { user: null }, token ? clearCookie(secure) : undefined);
      const [row] = await db.tx(userId, (q) => q<{ u: unknown }>('select app_me() as u'));
      return json(200, { user: row?.u ?? null });
    }
    if (!userId) return fail(401, 'Silakan masuk terlebih dahulu.');

    if (head === 'data' && !post) {
      const [row] = await db.tx(userId, (q) => q<{ d: unknown }>('select app_load() as d'));
      return json(200, row?.d ?? null);
    }
    if (head === 'version' && !post) {
      const [row] = await db.tx(userId, (q) => q<{ v: string }>('select app_version() as v'));
      return json(200, { version: String(row?.v) });
    }
    if (head === 'audit' && !post) {
      const page = Math.max(0, Math.floor(Number(req.query.get('page') ?? 0)) || 0);
      const size = Math.min(200, Math.max(1, Math.floor(Number(req.query.get('size') ?? 50)) || 50));
      const type = req.query.get('type') || null;
      const [row] = await db.tx(userId, (q) => q<{ a: unknown }>('select app_list_audit($1::int, $2::int, $3::text) as a', [page, size, type]));
      return json(200, row?.a ?? []);
    }
    if (head === 'rpc' && post && name && Object.hasOwn(RPC, name)) {
      const spec = RPC[name]!;
      const params = spec.map(([key, cast]) => toParam(body[key], cast));
      const sql = `select public.${name}(${spec.map(([, cast], i) => `$${i + 1}::${cast}`).join(', ')}) as result`;
      const [row] = await db.tx(userId, (q) => q<{ result: unknown }>(sql, params));
      return json(200, { result: row?.result ?? null });
    }
    return fail(404, 'Tidak ditemukan.');
  } catch (e) {
    return dbError(e);
  }
}
