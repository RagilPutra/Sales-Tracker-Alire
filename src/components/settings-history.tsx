'use client';
import { useMemo, useState } from 'react';
import { useApp } from './context';
import { Badge, Button, Card, Fact, Field, Notice, Segmented } from './ui';
import { parseCsv, type Cell } from '../lib/csv';
import { MONTHS, fmtDate, monthDates } from '../lib/dates';
import { percent, rupiah, rupiahShort } from '../lib/format';
import { FIELD_LABELS, TEMPLATE_CSV, autoMap, buildPreview, errorReport, type Field as ImportField, type Mapping } from '../lib/import';
import type { ImportMode } from '../lib/store';
import { analyzeBaseline } from '../lib/targets';
import { parseXlsx } from '../lib/xlsx';

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function Completeness({ year }: { year: number }) {
  const app = useApp();
  const report = analyzeBaseline(app.data.records, year);
  return (
    <Card title={`Kelengkapan ${year}`}>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Fact label="Terisi">{report.recordedDays}/{report.totalDays}</Fact>
        <Fact label="Kosong">{report.missingDates.length}</Fact>
        <Fact label="Total">{rupiahShort(report.recordedDays ? report.recordedTotal : null)}</Fact>
      </div>
      <details className="mt-4 text-sm"><summary className="cursor-pointer">Per bulan</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="compact">
          <thead><tr><th>Bulan</th><th>Closing</th>{app.data.settings.checkpointTimes.map((t) => <th key={t}>{t}</th>)}<th>Total</th></tr></thead>
          <tbody className="num">
            {report.months.map((m) => {
              const dates = monthDates(year, m.month);
              return (
                <tr key={m.month}><td>{MONTHS[m.month - 1]}</td><td>{m.recordedDays}/{dates.length}</td>
                  {([1, 2, 3] as const).map((s) => <td key={s}>{percent(dates.filter((d) => app.data.records.get(d)?.checkpoints[s]).length / dates.length)}</td>)}
                  <td>{rupiahShort(m.recordedDays ? m.recorded : null)}</td></tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </details>
      {report.missingDates.length > 0 && <details className="mt-3 text-sm"><summary className="cursor-pointer">Tanggal kosong</summary><p className="mt-2 text-mute">{report.missingDates.map(fmtDate).join(', ')}</p></details>}
    </Card>
  );
}

export function HistorySettings() {
  const app = useApp();
  const [year, setYear] = useState(app.data.settings.businessYear - 1);
  const [file, setFile] = useState<{ name: string; table: Cell[][] } | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [useCp3, setUseCp3] = useState(false);
  const [mode, setMode] = useState<ImportMode>('skip');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [filter, setFilter] = useState<'all' | 'error' | 'warning' | 'existing'>('all');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const result = useMemo(() => {
    if (!file || !mapping) return null;
    try {
      return { preview: buildPreview(file.table, mapping, { year, records: app.data.records, useCp3AsClosing: useCp3 }), error: null };
    } catch (e) {
      return { preview: null, error: (e as Error).message };
    }
  }, [file, mapping, year, useCp3, app.data.records]);
  const preview = result?.preview;

  async function pick(f: File | undefined) {
    setFile(null);
    setMessage(null);
    setConfirmed(false);
    if (!f) return;
    try {
      if (f.size > 5_000_000) throw new Error('Ukuran file maksimal 5 MB.');
      const table = /\.xlsx$/i.test(f.name) ? await parseXlsx(await f.arrayBuffer()) : /\.(csv|txt)$/i.test(f.name) ? parseCsv(await f.text()) : null;
      if (!table) throw new Error('Gunakan file .csv atau .xlsx.');
      if (table.length < 2) throw new Error('File tidak berisi data.');
      if (table.length > 1000) throw new Error('Terlalu banyak baris. Satu file untuk satu tahun.');
      setFile({ name: f.name, table });
      setMapping(autoMap(table[0]!));
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
  }

  async function commit() {
    if (!preview || !file) return;
    setBusy(true);
    setMessage(null);
    try {
      const rows = preview.valid.map((r) => ({ date: r.date!, closing: r.closing, cp1: r.cp1, cp2: r.cp2, cp3: r.cp3 }));
      const r = await app.store.importRows(year, rows, mode, reason.trim() || null, file.name);
      await app.refresh();
      setFile(null);
      setConfirmed(false);
      setMessage({ ok: true, text: `Impor selesai: ${r.inserted} tanggal baru, ${r.updated} diperbarui, ${r.skipped} dilewati.` });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const shown = preview?.rows.filter((r) => (filter === 'all' ? true : filter === 'error' ? r.errors.length : filter === 'warning' ? r.warnings.length : r.existing)) ?? [];
  const blocked = !preview?.valid.length || !confirmed || (mode === 'overwrite' && reason.trim().length < 5);
  const future = preview?.valid.filter((r) => r.date! > app.today).length ?? 0;

  return (
    <div className="min-w-0 space-y-4">
      <Field label="Tahun"><input type="number" className="w-32" value={year} onChange={(e) => { setYear(Number(e.target.value)); setConfirmed(false); }} /></Field>
      <Card title="Impor CSV / Excel" action={!app.store.downloadsBlocked && <Button variant="secondary" onClick={() => download('template-penjualan.csv', TEMPLATE_CSV)}>Template</Button>}>
        <input type="file" accept=".csv,.txt,.xlsx" aria-label="File data historis" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        <details className="mt-2 text-xs text-mute"><summary className="cursor-pointer">Format file</summary><p className="mt-1">Tanggal DD/MM/YYYY atau YYYY-MM-DD. Sel kosong = tidak ada data. {app.data.settings.netSalesDefinition}</p></details>
        {message && <div className="mt-3"><Notice tone={message.ok ? 'good' : 'bad'}>{message.text}</Notice></div>}
        {file && mapping && (
          <div className="mt-5 space-y-4">
            <h3 className="text-sm font-semibold">Kolom · {file.name}</h3>
            <div className="flex flex-wrap gap-3">
              {(Object.keys(FIELD_LABELS) as ImportField[]).map((f) => (
                <Field key={f} label={FIELD_LABELS[f]}>
                  <select value={mapping[f]} onChange={(e) => { setMapping({ ...mapping, [f]: Number(e.target.value) }); setConfirmed(false); }}>
                    <option value={-1}>— tidak ada —</option>
                    {file.table[0]!.map((h, i) => <option key={i} value={i}>{String(h ?? `Kolom ${i + 1}`)}</option>)}
                  </select>
                </Field>
              ))}
            </div>
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={useCp3} onChange={(e) => { setUseCp3(e.target.checked); setConfirmed(false); }} /> Closing kosong? Pakai 21:00</label>
            {result?.error && <Notice tone="bad">{result.error}</Notice>}
            {preview && (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Fact label="Valid">{preview.valid.length}</Fact>
                  <Fact label="Error">{preview.invalid.length}</Fact>
                  <Fact label="Peringatan">{preview.warningCount}</Fact>
                  <Fact label="Sudah ada">{preview.existingDates.length}</Fact>
                  <Fact label="Duplikat">{preview.duplicateDates.length}</Fact>
                  <Fact label="Closing kosong">{preview.missingClosing}</Fact>
                  <Fact label="Tanggal kosong">{preview.missingDates.length}</Fact>
                  <Fact label="13 / 18 / 21">{preview.completeness.cp1} / {preview.completeness.cp2} / {preview.completeness.cp3}</Fact>
                </div>
                {future > 0 && <Notice tone="bad">{future} baris bertanggal masa depan dan akan ditolak database. Hapus dari file.</Notice>}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Segmented<'all' | 'error' | 'warning' | 'existing'> label="Saring baris" value={filter} onChange={setFilter} options={[['all', 'Semua'], ['error', 'Error'], ['warning', 'Peringatan'], ['existing', 'Sudah ada']]} />
                  {!app.store.downloadsBlocked && <Button variant="secondary" onClick={() => download(`laporan-impor-${year}.csv`, errorReport(preview))}>Laporan error</Button>}
                </div>
                <div className="max-h-96 overflow-auto">
                  <table>
                    <thead><tr><th>Baris</th><th>Tanggal</th><th>Closing</th><th>13:00</th><th>18:00</th><th>21:00</th><th>Keterangan</th></tr></thead>
                    <tbody className="num">
                      {shown.slice(0, 400).map((r) => (
                        <tr key={r.line}><td>{r.line}</td><td>{r.date ? fmtDate(r.date) : '—'}</td><td>{rupiah(r.closing)}</td><td>{rupiah(r.cp1)}</td><td>{rupiah(r.cp2)}</td><td>{rupiah(r.cp3)}</td>
                          <td className="!whitespace-normal">
                            {r.errors.map((x) => <div key={x} className="text-bad">{x}</div>)}
                            {r.warnings.map((x) => <div key={x} className="text-warn">{x}</div>)}
                            {r.existing && <Badge>sudah ada{r.conflicts.length ? ' · nilai berbeda' : ''}</Badge>}
                            {!r.errors.length && !r.warnings.length && !r.existing && <Badge tone="good">siap</Badge>}
                          </td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <fieldset className="space-y-2 rounded-xl bg-paper p-4 text-sm">
                  <legend className="sr-only">Penanganan tanggal yang sudah ada</legend>
                  <p className="font-medium">Tanggal yang sudah ada</p>
                  {([['skip', 'Lewati'], ['fill', 'Isi yang kosong'], ['overwrite', 'Timpa']] as [ImportMode, string][]).map(([v, t]) => (
                    <label key={v} className="flex gap-2"><input type="radio" name="mode" checked={mode === v} onChange={() => { setMode(v); setConfirmed(false); }} /> {t}</label>
                  ))}
                  {mode === 'overwrite' && <input className="w-full" placeholder="Alasan menimpa (min. 5 karakter)" value={reason} onChange={(e) => setReason(e.target.value)} />}
                </fieldset>
                <label className="flex gap-2 text-sm font-medium"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Sudah diperiksa: impor {preview.valid.length} baris{preview.invalid.length ? `, abaikan ${preview.invalid.length} error` : ''}</label>
                <Button busy={busy} disabled={blocked} onClick={commit}>{busy ? 'Mengimpor…' : 'Impor'}</Button>
              </>
            )}
          </div>
        )}
      </Card>
      <Completeness year={year} />
    </div>
  );
}
