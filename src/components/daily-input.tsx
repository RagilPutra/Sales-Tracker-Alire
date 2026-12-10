'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from './context';
import { Badge, Button, Card, Empty, Link, Notice, PageTitle, STATUS, cx, type Tone } from './ui';
import { addDays, fmtDate, fmtDateLong, fmtDateTime, isValidDate, weekday, yearOf, WEEKDAYS } from '../lib/dates';
import { digitsOnly, groupDigits, rupiah, rupiahShort } from '../lib/format';
import { checkInput } from '../lib/input';
import { dayView, latestSlot, valueAt } from '../lib/metrics';
import { NOTE_MAX, SLOTS, type DayRecord, type Slot } from '../lib/types';

const toDraft = (r: DayRecord | undefined): Record<Slot, string> => ({
  1: r?.checkpoints[1] ? String(r.checkpoints[1].value) : '',
  2: r?.checkpoints[2] ? String(r.checkpoints[2].value) : '',
  3: r?.checkpoints[3] ? String(r.checkpoints[3].value) : '',
});

function InputForm({ date }: { date: string }) {
  const app = useApp();
  const live = app.data.records.get(date);
  const times = app.data.settings.checkpointTimes;
  // "base" is what the user is editing from; it only follows live data while the form is clean.
  const [base, setBase] = useState(live);
  const [draft, setDraft] = useState(() => toDraft(live));
  const [reason, setReason] = useState('');
  const liveNote = app.data.notes.get(date)?.text ?? '';
  const [noteBase, setNoteBase] = useState(liveNote);
  const [note, setNote] = useState(liveNote);
  const noteDirty = note.trim() !== noteBase;
  const [confirmed, setConfirmed] = useState(false);
  const [removing, setRemoving] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const check = checkInput(base, draft);
  const dirty = check.changes.length > 0 || check.errors.length > 0;
  const stale = (dirty && live?.updatedAt !== base?.updatedAt) || (noteDirty && liveNote !== noteBase);
  const loadNote = (text: string) => {
    setNoteBase(text);
    setNote(text);
  };
  useEffect(() => {
    if (!noteDirty) loadNote(liveNote);
  }, [liveNote]);
  useEffect(() => {
    if (!dirty) {
      setBase(live);
      setDraft(toDraft(live));
    }
  }, [live?.updatedAt]);

  const needsReason = check.decreases.length > 0;
  const blocked = busy || (!check.changes.length && !noteDirty) || check.errors.length > 0 || (needsReason && (reason.trim().length < 5 || !confirmed));
  const view = dayView(app.metrics, date);
  const firstEmpty = SLOTS.find((s) => !live?.checkpoints[s]);

  const reset = () => {
    const current = app.data.records.get(date);
    setBase(current);
    setDraft(toDraft(current));
    setReason('');
    setConfirmed(false);
    setRemoving(null);
  };

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      await app.refresh();
      setBase(undefined);
      setDraft({ 1: '', 2: '', 3: '' });
      setReason('');
      setConfirmed(false);
      setRemoving(null);
      setMessage({ ok: true, text: done });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  // After a successful save the form is clean but empty; refill it from fresh data.
  useEffect(() => {
    if (message?.ok && !busy) reset();
  }, [message]);

  /** What each checkpoint currently is: saved, edited but not saved, imported, or still to come. */
  const status = (slot: Slot): { tone: Tone; text: string } => {
    const saved = base?.checkpoints[slot];
    const typed = draft[slot] !== '' && draft[slot] !== String(saved?.value ?? '');
    if (typed) return { tone: 'warn', text: 'Belum disimpan' };
    if (saved) return { tone: 'good', text: '✓ Tersimpan' };
    if (slot === 3 && (base?.closing ?? null) !== null) return { tone: 'good', text: 'Dari impor' };
    return { tone: 'none', text: date === app.today ? 'Menunggu' : 'Belum diisi' };
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (blocked) return;
    const saved = check.changes.map((c) => times[c.slot - 1]).join(', ');
    const done = !saved ? '✓ Catatan tersimpan' : `✓ ${saved}${noteDirty ? ' + catatan' : ''} tersimpan`;
    void run(async () => {
      // The note goes first and is remembered at once, so a retry after a failure does not resend it.
      if (noteDirty) {
        await app.store.saveNote(date, note.trim(), noteBase || null);
        loadNote(note.trim());
      }
      if (check.changes.length) await app.store.saveCheckpoints(date, check.changes, reason.trim() || null);
    }, done);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-line bg-card">
        <ol aria-label="Status checkpoint" className="grid grid-cols-3 divide-x divide-line border-b border-line bg-tint">
          {SLOTS.map((slot) => (
            <li key={slot} className="flex flex-col items-center gap-1.5 px-1 py-3">
              <span className="num text-sm font-semibold">{times[slot - 1]}</span>
              <Badge tone={status(slot).tone}>{status(slot).text}</Badge>
            </li>
          ))}
        </ol>
        <div className="divide-y divide-line px-4 sm:px-6">
          {SLOTS.map((slot) => {
            const saved = base?.checkpoints[slot];
            const row = view.rows[slot - 1]!;
            return (
              <div key={slot} className="py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor={`cp${slot}`} className="num text-base font-semibold">{times[slot - 1]}{slot === 3 && <span className="ml-1.5 text-sm font-normal text-mute">Closing</span>}</label>
                  {saved && <button type="button" className="rounded px-1 text-xs text-mute underline underline-offset-2 hover:text-bad" onClick={() => { setRemoving(slot); setReason(''); }}>Hapus</button>}
                </div>
                <div className="relative mt-2">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-mute">Rp</span>
                  <input id={`cp${slot}`} inputMode="numeric" autoComplete="off" autoFocus={slot === firstEmpty}
                    className={cx('num w-full py-3 pl-12 pr-4 text-2xl font-semibold', saved && 'bg-tint')} value={groupDigits(draft[slot])}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setMessage(null);
                      setDraft((d) => ({ ...d, [slot]: raw.includes('-') ? '-' + digitsOnly(raw) : digitsOnly(raw).slice(0, 14) }));
                    }} />
                </div>
                <div className="num mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-mute">
                  <span>{saved ? <span title={`${fmtDateTime(saved.updatedAt, app.data.settings.timezone)} oleh ${app.userName(saved.updatedBy)}`}>Disimpan {fmtDateTime(saved.updatedAt, app.data.settings.timezone).split(', ').pop()} · {app.userName(saved.updatedBy)}</span> : slot === 3 && (base?.closing ?? null) !== null ? `Dari impor: ${rupiah(base!.closing)}` : null}</span>
                  <span className="ml-auto">Target {rupiahShort(row.target)} · {yearOf(date) - 1}: {rupiahShort(row.lastYear)}</span>
                </div>
                {saved && draft[slot] === '' && <p className="mt-1 text-xs text-warn">Kosong = tidak diubah.</p>}
                {removing === slot && (
                  <div className="mt-2 space-y-2 rounded-lg bg-badbg p-3">
                    <input className="w-full" aria-label="Alasan penghapusan" placeholder="Alasan hapus (min. 5 huruf)" value={reason} onChange={(e) => setReason(e.target.value)} />
                    <div className="flex gap-2">
                      <Button busy={busy} disabled={reason.trim().length < 5} onClick={() => run(() => app.store.deleteCheckpoint(date, slot, reason.trim()), 'Dihapus.')}>Hapus nilai</Button>
                      <Button variant="secondary" onClick={() => setRemoving(null)}>Batal</Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <div className="py-4">
            <label htmlFor="note" className="text-base font-semibold">Catatan<span className="ml-1.5 text-sm font-normal text-mute">opsional</span></label>
            <textarea id="note" rows={2} maxLength={NOTE_MAX} className="mt-2 w-full !text-base" placeholder="Mis. ramai karena buffet, sepi karena hujan deras"
              value={note} onChange={(e) => { setMessage(null); setNote(e.target.value); }} />
          </div>
        </div>
      </div>

      {check.errors.map((e) => <Notice key={e} tone="bad">{e}</Notice>)}
      {check.edits.length > 0 && (
        <Notice>{check.edits.map((e) => <div key={e.slot} className="num">Ubah {times[e.slot - 1]}: {rupiah(e.from)} → {rupiah(e.to)}</div>)}</Notice>
      )}
      {needsReason && (
        <div className="space-y-3 rounded-lg border-l-[3px] border-l-warn bg-warnbg p-4">
          <p className="text-sm font-medium text-warn">
            {check.decreases.map((d) => `${times[d.later - 1]} lebih rendah dari ${times[d.earlier - 1]}`).join(', ')}. Cek angkanya.
          </p>
          <input className="w-full" aria-label="Alasan koreksi" placeholder="Alasan koreksi, mis. refund (min. 5 huruf)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Angka sudah benar</label>
        </div>
      )}
      {check.edits.length > 0 && !needsReason && removing === null && (
        <input className="w-full" aria-label="Alasan perubahan" placeholder="Alasan perubahan angka (opsional)" value={reason} onChange={(e) => setReason(e.target.value)} />
      )}
      {stale && <Notice tone="bad">Diubah di perangkat lain. <button type="button" className="font-medium underline" onClick={() => { reset(); loadNote(liveNote); }}>Muat ulang</button></Notice>}

      {/* On phones the single save action stays within thumb reach, above the navigation bar. */}
      <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 -mx-4 space-y-2 border-t border-line bg-paper px-4 py-3 sm:-mx-6 sm:px-6 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0">
        {message && <Notice tone={message.ok ? 'good' : 'bad'}>{message.text}</Notice>}
        <Button type="submit" size="lg" busy={busy} disabled={blocked} className="w-full">
          {busy ? 'Menyimpan…' : base || noteBase ? 'Perbarui' : 'Simpan'}
        </Button>
      </div>
    </form>
  );
}

/** The week up to today, so a missed day is one tap away. */
function RecentDays({ selected }: { selected: string }) {
  const app = useApp();
  const days = Array.from({ length: 7 }, (_, i) => addDays(app.today, -i));
  return (
    <Card flush title="7 hari terakhir">
      <ul className="divide-y divide-line">
        {days.map((d) => {
          const r = app.data.records.get(d);
          const slot = latestSlot(r);
          const view = dayView(app.metrics, d);
          const filled = SLOTS.filter((s) => valueAt(r, s) !== null).length;
          const complete = (r?.closing ?? null) !== null && (r!.source === 'import' || filled === 3);
          return (
            <li key={d}>
              <Link to="input" params={{ date: d }} className={cx('flex min-h-14 items-center justify-between gap-3 border-l-[3px] px-4 py-2.5 text-sm transition-colors hover:bg-soft active:bg-nonebg', d === selected ? 'border-l-forest bg-soft' : 'border-l-transparent')}>
                <span className="min-w-0">
                  <span className="block font-medium">{fmtDate(d)}</span>
                  <span className="block text-xs text-mute">{WEEKDAYS[weekday(d)]}</span>
                </span>
                <span className="num flex flex-col items-end gap-1">
                  <span className="font-medium">{slot ? rupiahShort(valueAt(r, slot)) : '—'}</span>
                  {complete ? <Badge tone={STATUS[view.status].tone}>{filled === 3 ? '3/3 tersimpan' : 'Closing'}</Badge> : <Badge>{filled}/3 tersimpan</Badge>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function DailyInput() {
  const app = useApp();
  const requested = app.params.date;
  const date = requested && isValidDate(requested) && requested <= app.today ? requested : app.today;
  if (!app.canEdit) return <Empty>Akun Anda hanya bisa melihat.</Empty>;
  const open = (d: string) => app.go('input', { date: d });
  const arrow = 'grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-lg hover:border-lineink hover:bg-soft active:bg-nonebg disabled:cursor-not-allowed disabled:opacity-35';
  return (
    <div className="min-w-0 space-y-5">
      <PageTitle title="Input" subtitle="Total kumulatif sejak buka"
        action={date !== app.today && <Button variant="secondary" onClick={() => open(app.today)}>Ke hari ini</Button>} />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-card p-3">
            <button type="button" aria-label="Hari sebelumnya" className={arrow} onClick={() => open(addDays(date, -1))}>‹</button>
            <div className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center">
              <div className="font-display text-lg leading-snug text-forest">{fmtDateLong(date)}</div>
              <input type="date" aria-label="Tanggal bisnis" className="!py-1 !text-xs" value={date} max={app.today} onChange={(e) => e.target.value && open(e.target.value)} />
            </div>
            <button type="button" aria-label="Hari berikutnya" className={arrow} disabled={date >= app.today} onClick={() => open(addDays(date, 1))}>›</button>
          </div>
          <InputForm key={date} date={date} />
        </div>
        <div className="min-w-0 lg:col-span-2"><RecentDays selected={date} /></div>
      </div>
    </div>
  );
}
