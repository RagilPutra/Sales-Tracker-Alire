'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AppContext, type AppState, type Page, type Router } from './context';
import { DailyInput } from './daily-input';
import { Overview } from './overview';
import { Performance } from './performance';
import { SettingsPage } from './settings';
import { Tracker } from './tracker';
import { Button, Field, Link, Notice, Spinner, cx } from './ui';
import { todayIn } from '../lib/dates';
import { buildContext } from '../lib/metrics';
import type { Connection, Store } from '../lib/store';
import { ROLE_LABEL, type Dataset, type Profile } from '../lib/types';

const NAV: [Page, string][] = [['overview', 'Overview'], ['tracker', 'Tracker'], ['performance', 'Performance'], ['settings', 'Settings']];

const ICONS: Record<Page, string> = {
  overview: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  input: 'M12 5v14M5 12h14',
  tracker: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  performance: 'M5 20v-7M12 20V5M19 20v-11',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
};
const Icon = ({ page }: { page: Page }) => (
  <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[page]} /></svg>
);

export function LoginForm({ store, onDone }: { store: Store; onDone(): void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await store.signIn(username, password);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setPassword('');
      setBusy(false);
    }
  }
  return (
    <main className="grid min-h-screen lg:grid-cols-[5fr_6fr]">
      <section className="flex flex-col justify-between bg-forest px-6 py-8 text-white sm:px-10 lg:px-14 lg:py-14">
        <div>
          <div className="font-display text-4xl leading-none lg:text-6xl">Alire</div>
          <div className="eyebrow mt-3 !text-white/70">Sales Overview &amp; Tracker</div>
        </div>
        <p className="hidden max-w-sm font-display text-2xl leading-snug text-white/90 lg:block">Penjualan harian, target, dan pencapaian dalam satu tampilan.</p>
      </section>
      <section className="grid place-items-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <h1 className="font-display text-3xl text-forest">Masuk</h1>
          <p className="mt-2 text-sm text-mute">Masuk dengan username dan kata sandi dari Master.</p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Username"><input type="text" required autoFocus autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
            <Field label="Kata sandi">
              <div className="relative">
                <input type={show ? 'text' : 'password'} required autoComplete="current-password" className="w-full !pr-20" value={password} onChange={(e) => setPassword(e.target.value)} />
                <button type="button" aria-pressed={show} className="absolute inset-y-0 right-0 rounded-r-lg px-3 text-xs font-medium text-mute hover:text-ink active:bg-soft" onClick={() => setShow(!show)}>{show ? 'Sembunyikan' : 'Tampilkan'}</button>
              </div>
            </Field>
            {error && <Notice tone="bad">{error}</Notice>}
            <Button type="submit" size="lg" busy={busy} className="w-full">{busy ? 'Masuk…' : 'Masuk'}</Button>
          </form>
        </div>
      </section>
    </main>
  );
}

const Center = ({ children }: { children: ReactNode }) => <main className="grid min-h-screen place-items-center p-6 text-center text-sm text-mute"><div className="space-y-3">{children}</div></main>;
const Loading = ({ children }: { children: ReactNode }) => <div role="status" className="flex flex-col items-center gap-3"><Spinner className="!size-6 text-forest" />{children}</div>;

export function AlireApp({ store, router, fixedToday, banner }: { store: Store; router: Router; fixedToday?: string; banner?: ReactNode }) {
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState<Connection>('connecting');
  const [clock, setClock] = useState(() => new Date());
  const sequence = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++sequence.current;
    try {
      const user = await store.currentUser();
      // A signed-out or disabled account must not keep data on screen.
      const next = user?.isActive ? await store.load() : null;
      if (mine !== sequence.current) return; // a newer load is already in flight
      setMe(user);
      setData(next);
      setError('');
    } catch (e) {
      if ((e as Error).name === 'SessionEnded') { setData(null); setMe(null); return; } // signed out elsewhere, expired, or deactivated
      if (mine === sequence.current) setError((e as Error).message);
    }
  }, [store]);

  const start = useCallback(async () => {
    setError('');
    try {
      const user = await store.currentUser();
      setMe(user);
      if (user?.isActive) await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }, [store, refresh]);

  useEffect(() => void start(), [start]);

  const active = Boolean(me?.isActive);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 400);
    };
    const stop = store.subscribe(soon, (s) => {
      setConnection(s);
      if (s === 'connected') soon(); // catch up on anything missed while offline
    });
    const visible = () => document.visibilityState === 'visible' && soon();
    document.addEventListener('visibilitychange', visible);
    return () => {
      clearTimeout(timer);
      stop();
      document.removeEventListener('visibilitychange', visible);
    };
  }, [active, store, refresh]);

  // Fallback polling while realtime is down; the clock also rolls the business date over at midnight.
  useEffect(() => {
    const t = setInterval(() => {
      setClock(new Date());
      if (active && connection !== 'connected') void refresh();
    }, 60_000);
    return () => clearInterval(t);
  }, [active, connection, refresh]);

  const today = fixedToday ?? todayIn(data?.settings.timezone ?? 'Asia/Jakarta', clock);
  const metrics = useMemo(() => (data ? buildContext(data.records, data.plans, data.settings, today) : null), [data, today]);

  if (me === undefined) return <Center>{error ? <><Notice tone="bad">{error}</Notice><Button onClick={() => void start()}>Coba lagi</Button></> : <Loading>Memuat…</Loading>}</Center>;
  if (me === null) return <LoginForm store={store} onDone={() => void start()} />;
  const signOut = async () => {
    await store.signOut();
    if (await store.currentUser()) return; // the preview has no real session to end
    setData(null);
    setMe(null);
  };
  if (!me.isActive) return <Center><p>Akun Anda belum aktif atau telah dinonaktifkan. Hubungi administrator.</p><Button onClick={() => void signOut()}>Keluar</Button></Center>;
  if (!data || !metrics) return <Center>{error ? <><Notice tone="bad">Gagal memuat data: {error}</Notice><Button onClick={() => void refresh()}>Coba lagi</Button></> : <Loading>Memuat data penjualan…</Loading>}</Center>;

  const canEdit = me.role !== 'viewer';
  const isMaster = me.role === 'master';
  const app: AppState = {
    ...router, data, metrics, me, canEdit, isMaster, store, today, connection, refresh,
    userName: (id) => (id ? (data.profiles.find((p) => p.id === id)?.fullName || data.profiles.find((p) => p.id === id)?.username || 'Pengguna lain') : 'Sistem'),
  };
  // What each role sees in the menu: Input for Master and Admin, Settings for Master only.
  const nav = NAV.flatMap(([page, label]): [Page, string][] =>
    page === 'settings' ? (isMaster ? [[page, label]] : []) : page === 'overview' && canEdit ? [[page, label], ['input', 'Input']] : [[page, label]]);
  const sync = connection === 'connected' ? 'Tersinkron' : connection === 'connecting' ? 'Menyambung…' : 'Terputus';

  const dot = <i className={cx('inline-block size-2 shrink-0 rounded-full', connection === 'connected' ? 'bg-sage' : 'bg-[#d9a441]')} />;

  return (
    <AppContext.Provider value={app}>
      {banner}
      <div className="min-h-screen md:flex">
        <header className="flex items-center justify-between gap-3 bg-forest px-4 py-3 text-white md:hidden">
          <div className="flex items-center gap-2.5"><span className="font-display text-2xl leading-none">{data.settings.businessName}</span><span title={sync} aria-label={sync} className="flex">{dot}</span></div>
          <button type="button" className="min-h-8 rounded-md px-2 text-xs text-white/80 hover:bg-white/10" onClick={() => void signOut()}>Keluar</button>
        </header>

        {/* Tablet gets a narrow rail, desktop the full sidebar. */}
        <aside className="hidden bg-forest text-white md:sticky md:top-0 md:flex md:h-screen md:w-22 md:shrink-0 md:flex-col md:overflow-y-auto lg:w-60">
          <div className="px-2 pb-6 pt-7 text-center lg:px-6 lg:text-left">
            <div className="font-display text-2xl leading-none lg:text-[2.1rem]">{data.settings.businessName}</div>
            <div className="eyebrow mt-2 hidden !text-white/60 lg:block">Sales Intelligence</div>
          </div>
          <nav aria-label="Utama" className="flex flex-col gap-1 px-2 lg:px-3">
            {nav.map(([page, label]) => (
              <Link key={page} to={page} className={cx('flex flex-col items-center gap-1 rounded-lg border-l-2 px-1 py-2.5 text-[11px] transition-colors lg:flex-row lg:gap-3 lg:px-3 lg:text-sm', router.page === page ? 'border-sage bg-white/12 font-medium text-white' : 'border-transparent text-white/70 hover:bg-white/8 hover:text-white active:bg-white/15')}><Icon page={page} />{label}</Link>
            ))}
          </nav>
          <div className="mt-auto space-y-1.5 border-t border-white/12 px-2 py-5 text-center text-[11px] text-white/70 lg:px-6 lg:text-left lg:text-xs">
            <div className="flex items-center justify-center gap-2 lg:justify-start">{dot}<span>{sync}</span></div>
            <div className="hidden truncate text-sm text-white lg:block">{me.fullName || me.username}</div>
            <div className="hidden lg:block">{ROLE_LABEL[me.role]}</div>
            <button type="button" className="rounded-md py-1 underline underline-offset-2 hover:text-white" onClick={() => void signOut()}>Keluar</button>
          </div>
        </aside>

        <nav aria-label="Utama" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
          {nav.map(([page, label]) => (
            <Link key={page} to={page} className={cx('flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-t-2 text-[11px] active:bg-soft', router.page === page ? 'border-forest font-semibold text-forest' : 'border-transparent text-mute')}><Icon page={page} />{label}</Link>
          ))}
        </nav>

        <main className="min-w-0 flex-1 px-4 py-5 pb-24 sm:px-6 md:py-7 md:pb-10 lg:px-10 lg:py-9">
          <div className="mx-auto max-w-6xl space-y-5">
            {connection === 'disconnected' && <Notice>Sinkron terputus. Data mungkin belum terbaru.</Notice>}
            {error && <Notice tone="bad">Gagal memperbarui: {error}. Menampilkan data terakhir.</Notice>}
            {router.page === 'overview' && <Overview />}
            {router.page === 'input' && <DailyInput />}
            {router.page === 'tracker' && <Tracker />}
            {router.page === 'performance' && <Performance />}
            {router.page === 'settings' && <SettingsPage />}
          </div>
        </main>
      </div>
    </AppContext.Provider>
  );
}
