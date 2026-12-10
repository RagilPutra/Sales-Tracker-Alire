import { handle } from '../../../server/handlers';
import { getDb } from '../../../server/pg-db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function run(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const body = request.method === 'POST' ? await request.json().catch(() => null) : null;
  const host = request.headers.get('host');
  const forwarded = request.headers.get('x-forwarded-host');
  const res = await handle(getDb(), {
    method: request.method,
    path,
    query: url.searchParams,
    cookie: request.headers.get('cookie'),
    origin: request.headers.get('origin'),
    hosts: [host, forwarded, process.env.APP_HOST].filter((h): h is string => !!h),
    contentType: request.headers.get('content-type'),
    body,
  }, process.env.NODE_ENV === 'production');
  const headers = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' });
  if (res.setCookie) headers.append('set-cookie', res.setCookie);
  return new Response(JSON.stringify(res.body), { status: res.status, headers });
}

export const GET = run;
export const POST = run;
