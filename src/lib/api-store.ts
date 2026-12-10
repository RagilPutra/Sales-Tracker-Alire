import { AUDIT_PAGE_SIZE, type Store } from './store';
import { DEFAULT_SETTINGS, type AuditEntry, type Checkpoint, type DayRecord, type Profile, type Records, type Settings, type Slot, type TargetDay, type TargetPlan } from './types';

type Row = Record<string, any>;

const toProfile = (r: Row): Profile => ({
  id: r.id, fullName: r.full_name, username: r.username, role: r.role, isActive: r.is_active, createdAt: r.created_at,
});

function toRecord(r: Row): DayRecord {
  const checkpoints: Partial<Record<Slot, Checkpoint>> = {};
  for (const c of (r.sales_checkpoints ?? []) as Row[])
    checkpoints[c.checkpoint_type as Slot] = {
      value: Number(c.cumulative_net_sales), recordedAt: c.recorded_at, updatedAt: c.updated_at,
      createdBy: c.created_by, updatedBy: c.updated_by, decreaseReason: c.decrease_reason,
    };
  return {
    date: r.business_date,
    closing: r.daily_closing_net_sales === null ? null : Number(r.daily_closing_net_sales),
    checkpoints, source: r.source, updatedAt: r.updated_at, updatedBy: r.updated_by,
  };
}

const toTargetDay = (r: Row): TargetDay => ({
  date: r.business_date, mappedDate: r.mapped_date, monthTarget: Number(r.monthly_target), dailyTarget: Number(r.daily_target),
  weight: Number(r.allocation_weight), weightValue: Number(r.weight_value), source: r.target_source,
});

const toPlan = (r: Row, days: TargetDay[]): TargetPlan => ({
  year: r.target_year, baselineYear: r.baseline_year, growthPct: Number(r.annual_growth_rate),
  allocationMethod: r.allocation_method, baselineMethod: r.baseline_method,
  baselineTotal: Number(r.baseline_total), recordedTotal: Number(r.recorded_total), annualTarget: Number(r.annual_target),
  months: r.monthly_targets.map(Number), monthBaselines: r.monthly_baselines.map(Number),
  baselineIncomplete: r.baseline_incomplete, missingDays: r.missing_days, generatedAt: r.generated_at, confirmedBy: r.confirmed_by, days,
});

const POLL_MS = 15000;

/** Talks to this app's own /api routes. The browser never holds a database credential: it only has an httpOnly session cookie. */
export function createApiStore(): Store {
  async function call<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await fetch(`/api/${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const error = new Error((data as Row | null)?.error ?? `Permintaan gagal (${res.status})`);
      if (res.status === 401 && path !== 'auth/login') error.name = 'SessionEnded';
      throw error;
    }
    return data as T;
  }
  const rpc = async (name: string, args: Row) => (await call<{ result: any }>('POST', `rpc/${name}`, args)).result;

  return {
    async currentUser() {
      const { user } = await call<{ user: Row | null }>('GET', 'auth/me');
      return user ? toProfile(user) : null;
    },
    async signIn(username, password) {
      await call('POST', 'auth/login', { username, password });
    },
    async signOut() {
      await call('POST', 'auth/logout', {});
    },
    async load() {
      const d = await call<Row>('GET', 'data');
      const days: Row[] = d.daily_sales, targets: Row[] = d.sales_targets, plans: Row[] = d.target_plans;
      const records: Records = new Map(days.map((r) => [r.business_date as string, toRecord(r)]));
      const settings = { ...DEFAULT_SETTINGS, ...Object.fromEntries((d.app_settings as Row[]).map((r) => [r.setting_key, r.setting_value])) } as Settings;
      return {
        records,
        notes: new Map((d.daily_notes as Row[]).map((n) => [n.business_date as string, { text: n.note as string, updatedAt: n.updated_at as string, updatedBy: n.updated_by as string | null }])),
        settings,
        profiles: (d.profiles as Row[]).map(toProfile),
        plans: plans.map((p) => toPlan(p, targets.filter((t) => t.target_year === p.target_year).map(toTargetDay))),
      };
    },
    async saveCheckpoints(date, changes, reason) {
      await rpc('save_checkpoints', { p_date: date, p_changes: changes, p_reason: reason });
    },
    async deleteCheckpoint(date, slot, reason) {
      await rpc('delete_checkpoint', { p_date: date, p_slot: slot, p_reason: reason });
    },
    async saveNote(date, note, expected) {
      await rpc('save_day_note', { p_date: date, p_note: note, p_expected: expected });
    },
    importRows: (year, rows, mode, reason, filename) => rpc('import_daily_sales', { p_year: year, p_rows: rows, p_mode: mode, p_reason: reason, p_filename: filename }),
    async saveTargetPlan(plan, confirmIncomplete) {
      await rpc('save_target_plan', { p_plan: plan, p_confirm_incomplete: confirmIncomplete });
    },
    async saveSetting(key, value) {
      await rpc('update_setting', { p_key: key, p_value: value });
    },
    async listAudit(page, entityType) {
      const q = new URLSearchParams({ page: String(page), size: String(AUDIT_PAGE_SIZE) });
      if (entityType) q.set('type', entityType);
      const rows = await call<Row[]>('GET', `audit?${q}`);
      return rows.map((r): AuditEntry => ({
        id: r.id, userId: r.user_id, action: r.action, entityType: r.entity_type, entityId: r.entity_id,
        previousValue: r.previous_value, newValue: r.new_value, reason: r.reason, createdAt: r.created_at,
      }));
    },
    async createUser(user) {
      await rpc('admin_create_user', { p_username: user.username, p_full_name: user.fullName, p_password: user.password, p_role: user.role });
    },
    async setPassword(userId, password) {
      await rpc('admin_set_password', { p_id: userId, p_password: password });
    },
    async updateUser(p) {
      await rpc('admin_update_profile', { p_id: p.id, p_full_name: p.fullName, p_role: p.role, p_is_active: p.isActive });
    },
    /** There is no push channel: ask for the change counter every few seconds while the tab is visible. */
    subscribe(onChange, onStatus) {
      let last: string | null = null;
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tick = async () => {
        if (stopped) return;
        if (typeof document === 'undefined' || !document.hidden) {
          try {
            const { version } = await call<{ version: string }>('GET', 'version');
            onStatus('connected');
            if (last !== null && version !== last) onChange();
            last = version;
          } catch {
            onStatus('disconnected');
          }
        }
        if (!stopped) timer = setTimeout(tick, POLL_MS);
      };
      const wake = () => { if (!document.hidden) { clearTimeout(timer); void tick(); } };
      onStatus('connecting');
      void tick();
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', wake);
      return () => {
        stopped = true;
        clearTimeout(timer);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', wake);
      };
    },
  };
}
