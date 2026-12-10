'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from './context';
import { Badge, Button, Card, Empty, Field, Notice } from './ui';
import { PacingCard } from './settings-target';
import { fmtDateTime } from '../lib/dates';
import { MIN_PASSWORD, isValidUsername, normalizeUsername } from '../lib/username';
import { rupiah } from '../lib/format';
import { AUDIT_PAGE_SIZE, type NewUser } from '../lib/store';
import { ROLE_LABEL, type AuditEntry, type Profile, type Role, type Settings } from '../lib/types';

const ROLES: Role[] = ['master', 'admin', 'viewer'];

type Message = { ok: boolean; text: string } | null;

function useAction() {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  async function run(fn: () => Promise<void>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      await app.refresh();
      setMessage({ ok: true, text: done });
      return true;
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, note: message && <Notice tone={message.ok ? 'good' : 'bad'}>{message.text}</Notice> };
}

/** Master sets a new password for an account; the old one is never shown. */
function PasswordForm({ user, onClose }: { user: Profile; onClose(): void }) {
  const app = useApp();
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const { busy, run, note } = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await run(() => app.store.setPassword(user.id, password), `Kata sandi ${user.username} diganti.`)) {
      setPassword('');
      setTimeout(onClose, 1800);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg bg-paper p-4">
      <div className="text-sm font-medium">Ganti kata sandi · {user.username}</div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={`Kata sandi baru (min. ${MIN_PASSWORD})`}>
          <input type={show ? 'text' : 'password'} required minLength={MIN_PASSWORD} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />Tampilkan</label>
        <Button type="submit" busy={busy} disabled={password.length < MIN_PASSWORD}>Simpan kata sandi</Button>
        <Button type="button" variant="secondary" onClick={onClose}>Tutup</Button>
      </div>
      {note}
      <p className="text-xs text-mute">Orang yang sedang masuk dengan kata sandi lama tetap masuk sampai ia keluar. Sampaikan kata sandi baru langsung kepadanya.</p>
    </form>
  );
}

function UserRow({ user, onSave, busy }: { user: Profile; onSave(p: Profile): void; busy: boolean }) {
  const app = useApp();
  const [p, setP] = useState(user);
  const [pw, setPw] = useState(false);
  const self = user.id === app.me.id;
  const changed = JSON.stringify(p) !== JSON.stringify(user);
  return (
    <li className="grid items-center gap-3 py-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_8rem_7rem_auto_auto]">
      <div className="min-w-0"><input aria-label="Nama" className="w-full" value={p.fullName} onChange={(e) => setP({ ...p, fullName: e.target.value })} /><div className="mt-1 truncate text-xs text-mute">Username: <span className="font-medium text-ink">{p.username}</span>{self ? ' (Anda)' : ''}</div></div>
      <select aria-label="Peran" disabled={self} value={p.role} onChange={(e) => setP({ ...p, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
      <label className="flex min-h-8 items-center gap-2"><input type="checkbox" disabled={self} checked={p.isActive} onChange={(e) => setP({ ...p, isActive: e.target.checked })} />{p.isActive ? <Badge tone="good">Aktif</Badge> : <Badge tone="bad">Nonaktif</Badge>}</label>
      <Button variant="secondary" busy={busy && changed} disabled={!changed || busy} onClick={() => onSave(p)}>Simpan</Button>
      <Button variant="secondary" aria-expanded={pw} onClick={() => setPw(!pw)}>Ganti kata sandi</Button>
      {pw && <div className="sm:col-span-2 xl:col-span-5"><PasswordForm user={user} onClose={() => setPw(false)} /></div>}
    </li>
  );
}

export function UserSettings() {
  const app = useApp();
  const empty: NewUser = { fullName: '', username: '', password: '', role: 'viewer' };
  const [form, setForm] = useState(empty);
  const { busy, run, note } = useAction();
  const taken = app.data.profiles.some((u) => u.username === normalizeUsername(form.username));
  const invalid = form.username !== '' && !isValidUsername(form.username);
  async function create(e: FormEvent) {
    e.preventDefault();
    if (await run(() => app.store.createUser({ ...form, username: normalizeUsername(form.username) }), `Pengguna ${normalizeUsername(form.username)} dibuat.`)) setForm(empty);
  }
  return (
    <div className="space-y-4">
      {note}
      <Card title="Pengguna">
        <ul className="-my-4 divide-y divide-line">{app.data.profiles.map((u) => <UserRow key={u.id + u.username + u.role + u.isActive + u.fullName} user={u} busy={busy} onSave={(p) => run(() => app.store.updateUser(p), 'Perubahan disimpan.')} />)}</ul>
      </Card>
      <Card title="Tambah pengguna">
        <form onSubmit={create} className="space-y-3">
          <div className="flex flex-wrap items-start gap-3">
            <Field label="Nama lengkap"><input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
            <Field label="Username"><input required autoCapitalize="none" spellCheck={false} autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
            <Field label={`Kata sandi (min. ${MIN_PASSWORD})`}><input required type="password" minLength={MIN_PASSWORD} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <Field label="Peran"><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></Field>
          </div>
          {invalid && <p className="text-xs text-bad">Username 3-30 karakter: huruf, angka, titik, garis bawah atau strip.</p>}
          {taken && <p className="text-xs text-bad">Username ini sudah dipakai.</p>}
          <Button type="submit" busy={busy} disabled={invalid || taken}>Buat pengguna</Button>
        </form>
      </Card>
    </div>
  );
}

const HIDDEN = new Set(['id', 'created_at', 'updated_at', 'recorded_at', 'created_by', 'updated_by', 'daily_sales_id', 'year']);
const MONEY = new Set(['cumulative_net_sales', 'daily_closing_net_sales', 'annual_target', 'baseline_total', 'recorded_total']);

function describe(entry: AuditEntry): { key: string; before: string; after: string }[] {
  const a = entry.previousValue ?? {}, b = entry.newValue ?? {};
  const show = (k: string, v: unknown) => (v === null || v === undefined ? '—' : MONEY.has(k) ? rupiah(Number(v)) : typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : String(v));
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => !HIDDEN.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]) && (a[k] ?? b[k]) !== null && !k.startsWith('monthly_'))
    .map((k) => ({ key: k, before: show(k, a[k]), after: show(k, b[k]) }));
}

export function AuditSettings() {
  const app = useApp();
  const [page, setPage] = useState(0);
  const [entity, setEntity] = useState('');
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setRows(null);
    setError('');
    app.store.listAudit(page, entity || null).then((r) => alive && setRows(r), (e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [page, entity, app.data]);
  return (
    <Card title="Log perubahan" action={
      <select aria-label="Saring jenis data" value={entity} onChange={(e) => { setEntity(e.target.value); setPage(0); }}>
        <option value="">Semua</option><option value="sales_checkpoints">Checkpoint</option><option value="daily_sales">Penjualan harian</option><option value="daily_notes">Catatan harian</option><option value="historical_import">Impor</option><option value="target_plans">Target</option><option value="profiles">Pengguna</option><option value="app_settings">Pengaturan</option>
      </select>}>
      {error ? <Notice tone="bad">{error}</Notice> : !rows ? <Empty>Memuat…</Empty> : !rows.length ? <Empty>Belum ada catatan.</Empty> : (
        <div className="overflow-x-auto">
          <table>
            <thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Data</th><th>Sebelum → sesudah</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="num">{fmtDateTime(r.createdAt, app.data.settings.timezone)}</td>
                  <td>{app.userName(r.userId)}</td>
                  <td><Badge>{r.action}</Badge></td>
                  <td>{r.entityType}<div className="text-xs text-mute">{r.entityType === 'profiles' ? r.entityId : r.entityId}</div></td>
                  <td className="!whitespace-normal text-xs">
                    {describe(r).map((d) => <div key={d.key} className="num"><span className="text-mute">{d.key}:</span> {d.before} → {d.after}</div>)}
                    {r.reason && <div className="text-warn">Catatan: {r.reason}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="mt-4 flex items-center justify-between">
        <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Lebih baru</Button>
        <span className="text-xs text-mute">Halaman {page + 1}</span>
        <Button variant="secondary" disabled={!rows || rows.length < AUDIT_PAGE_SIZE} onClick={() => setPage(page + 1)}>Lebih lama</Button>
      </div>
    </Card>
  );
}

/** A draft of the settings; only the keys that actually changed are written. */
function useSettingsForm() {
  const app = useApp();
  const [s, setS] = useState(app.data.settings);
  const { busy, run, note } = useAction();
  const changed = (Object.keys(s) as (keyof Settings)[]).filter((k) => JSON.stringify(s[k]) !== JSON.stringify(app.data.settings[k]));
  const num = (k: 'minSegmentSamples' | 'minOverallSamples' | 'nearTargetPct' | 'defaultGrowthPct' | 'businessYear', label: string, hint?: string) => (
    <Field label={label} hint={hint}><input type="number" value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} /></Field>
  );
  async function save(e: FormEvent) {
    e.preventDefault();
    await run(async () => { for (const k of changed) await app.store.saveSetting(k, s[k]); }, 'Pengaturan disimpan.');
  }
  const footer = (
    <>
      {note}
      <Button type="submit" busy={busy} disabled={!changed.length}>Simpan pengaturan</Button>
    </>
  );
  return { s, setS, num, save, footer };
}

const SLOT_NAMES = ['Checkpoint 1', 'Checkpoint 2', 'Closing'] as const;

function CheckpointForm() {
  const { s, setS, num, save, footer } = useSettingsForm();
  return (
    <form onSubmit={save} className="space-y-4">
      <Card title="Jam checkpoint">
        <div className="grid gap-4 sm:grid-cols-3">
          {([0, 1, 2] as const).map((i) => <Field key={i} label={SLOT_NAMES[i]}><input type="time" required value={s.checkpointTimes[i]} onChange={(e) => { const t = [...s.checkpointTimes] as Settings['checkpointTimes']; t[i] = e.target.value; setS({ ...s, checkpointTimes: t }); }} /></Field>)}
        </div>
        <p className="mt-3 text-xs text-mute">Angka diisi kumulatif sejak buka.</p>
      </Card>
      <Card title={`Target ${s.checkpointTimes[0]} & ${s.checkpointTimes[1]}`}>
        <p className="mb-4 text-sm text-mute">Target jam = target harian × porsi penjualan yang biasanya sudah masuk pada jam itu, dilihat dari tahun lalu. Biarkan angka bawaan bila ragu.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {num('minSegmentSamples', 'Minimal data per kelompok (hari)', 'Kalau data hari kerja atau akhir pekan kurang dari ini, dipakai gabungan semua hari.')}
          {num('minOverallSamples', 'Minimal data gabungan (hari)', 'Kalau gabungan pun kurang dari ini, target jam ditandai provisional (perkiraan).')}
        </div>
      </Card>
      {footer}
    </form>
  );
}

export function CheckpointSettings() {
  const app = useApp();
  const { settings } = app.data;
  return (
    <div className="min-w-0 space-y-4">
      <CheckpointForm />
      <PacingCard year={settings.businessYear} />
    </div>
  );
}

/** What the database lets each role do. Informational: the rules are enforced inside the database. */
const RIGHTS: [string, boolean, boolean, boolean][] = [
  ['Lihat Overview, Tracker, Performance', true, true, true],
  ['Lihat target dan catatan harian', true, true, true],
  ['Input dan koreksi penjualan', true, true, false],
  ['Tulis catatan harian', true, true, false],
  ['Buka Settings dan ubah pengaturan', true, false, false],
  ['Import data historis', true, false, false],
  ['Buat atau ganti target tahunan', true, false, false],
  ['Lihat log perubahan', true, false, false],
  ['Kelola pengguna', true, false, false],
];

export function RoleSettings() {
  return (
    <Card title="Hak akses">
      <table>
        <thead><tr><th>Kemampuan</th>{ROLES.map((r) => <th key={r}>{ROLE_LABEL[r]}</th>)}</tr></thead>
        <tbody>
          {RIGHTS.map(([what, ...can]) => (
            <tr key={what}><td className="!whitespace-normal">{what}</td>{can.map((ok, i) => <td key={i} className={ok ? 'font-medium text-good' : 'text-mute'}>{ok ? 'Ya' : '—'}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-xs text-mute">Peran tiap orang diatur di bagian Pengguna.</p>
    </Card>
  );
}

export function SystemSettings() {
  const { s, setS, num, save, footer } = useSettingsForm();
  return (
    <form onSubmit={save} className="space-y-4">
      <Card title="Bisnis">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nama bisnis"><input value={s.businessName} onChange={(e) => setS({ ...s, businessName: e.target.value })} /></Field>
          <Field label="Mata uang"><input value="IDR (Rupiah)" disabled /></Field>
          <Field label="Zona waktu"><select value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })}><option value="Asia/Jakarta">Asia/Jakarta (WIB)</option><option value="Asia/Makassar">Asia/Makassar (WITA)</option><option value="Asia/Jayapura">Asia/Jayapura (WIT)</option></select></Field>
          {num('businessYear', 'Tahun aktif')}
        </div>
        <div className="mt-4"><Field label="Definisi Net Sales"><textarea rows={3} value={s.netSalesDefinition} onChange={(e) => setS({ ...s, netSalesDefinition: e.target.value })} /></Field></div>
      </Card>
      <Card title="Target & warna status">
        <div className="grid gap-4 sm:grid-cols-2">
          {num('defaultGrowthPct', 'Kenaikan target dari tahun lalu (%)', 'Isian awal saat membuat target tahun baru. Target tersimpan tidak berubah.')}
          {num('nearTargetPct', 'Batas warna kuning (%)', `Hijau: capaian 100% ke atas. Kuning: mulai ${s.nearTargetPct}%. Merah: di bawah ${s.nearTargetPct}%.`)}
        </div>
      </Card>
      {footer}
    </form>
  );
}
