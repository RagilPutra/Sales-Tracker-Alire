import { makeDate, isValidDate, yearDates, yearOf } from './dates';
import { toCsv, type Cell } from './csv';
import { MAX_RUPIAH } from './money';
import { serialToDate } from './xlsx';
import type { Records } from './types';

export type Field = 'date' | 'closing' | 'cp1' | 'cp2' | 'cp3';
export type Mapping = Record<Field, number>; // column index, -1 = not mapped

export const FIELD_LABELS: Record<Field, string> = {
  date: 'Tanggal',
  closing: 'Net Sales Closing Harian',
  cp1: 'Checkpoint 13:00',
  cp2: 'Checkpoint 18:00',
  cp3: 'Checkpoint 21:00',
};

const ALIASES: Record<Field, string[]> = {
  date: ['date', 'tanggal', 'businessdate', 'tgl'],
  closing: ['closing', 'netsales', 'dailyclosingnetsales', 'closingnetsales', 'penjualanbersih', 'dailynetsales', 'totalnetsales'],
  cp1: ['1300', 'sales1300', 'netsales1300', 'cp1', 'checkpoint1300', '13'],
  cp2: ['1800', 'sales1800', 'netsales1800', 'cp2', 'checkpoint1800', '18'],
  cp3: ['2100', 'sales2100', 'netsales2100', 'cp3', 'checkpoint2100', '21'],
};

const normalise = (h: Cell) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function autoMap(header: Cell[]): Mapping {
  const names = header.map(normalise);
  const find = (f: Field) => names.findIndex((n) => ALIASES[f].includes(n));
  return { date: find('date'), closing: find('closing'), cp1: find('cp1'), cp2: find('cp2'), cp3: find('cp3') };
}

export type Parsed<T> = { ok: true; value: T | null; note?: string } | { ok: false; error: string };

/** Accepts 12500000, "Rp12.500.000", "12,500,000", "12.500.000,00". Blank stays null. */
export function parseAmount(raw: Cell): Parsed<number> {
  if (raw === null) return { ok: true, value: null };
  let n: number;
  if (typeof raw === 'number') n = raw;
  else {
    let s = raw.trim();
    if (s === '' || /^(-|–|n\/?a|null)$/i.test(s)) return { ok: true, value: null };
    s = s.replace(/^(rp\.?|idr)\s*/i, '').replace(/\s/g, '').replace(/,-$/, '');
    if (/^-|^\(.*\)$/.test(s)) return { ok: false, error: `nilai negatif "${raw}"` };
    if (!/^\d[\d.,]*$/.test(s)) return { ok: false, error: `bukan angka "${raw}"` };
    const seps: string[] = s.match(/[.,]/g) ?? [];
    let integer = s, fraction = '';
    if (seps.length) {
      const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
      const tail = s.slice(last + 1);
      const mixed = seps.includes('.') && seps.includes(',');
      if (mixed || (seps.length === 1 && tail.length !== 3)) {
        integer = s.slice(0, last);
        fraction = tail;
      }
    }
    if (/[.,]/.test(integer) && !/^\d{1,3}([.,]\d{3})+$/.test(integer)) return { ok: false, error: `format angka tidak jelas "${raw}"` };
    if (new Set(integer.match(/[.,]/g) ?? []).size > 1 || !/^\d*$/.test(fraction)) return { ok: false, error: `format angka tidak jelas "${raw}"` };
    n = Number(integer.replace(/[.,]/g, '') + (fraction ? `.${fraction}` : ''));
  }
  if (!Number.isFinite(n)) return { ok: false, error: `bukan angka "${raw}"` };
  if (n < 0) return { ok: false, error: `nilai negatif "${raw}"` };
  if (n > MAX_RUPIAH) return { ok: false, error: `nilai terlalu besar "${raw}"` };
  const rounded = Math.round(n);
  return rounded === n || Math.abs(rounded - n) < 1e-6
    ? { ok: true, value: rounded }
    : { ok: true, value: rounded, note: `desimal ${raw} dibulatkan ke ${rounded}` };
}

/** ISO (2026-01-31), day-first (31/01/2026) or an Excel serial number. */
export function parseDate(raw: Cell): Parsed<string> {
  if (raw === null || String(raw).trim() === '') return { ok: true, value: null };
  if (typeof raw === 'number') {
    if (raw > 30_000 && raw < 80_000) return { ok: true, value: serialToDate(raw) };
    return { ok: false, error: `tanggal tidak valid "${raw}"` };
  }
  const s = raw.trim().replace(/[T ]00:00(:00)?(\.0+)?Z?$/, '');
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  let iso = m ? makeDate(+m[1]!, +m[2]!, +m[3]!) : '';
  if (!iso) {
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
    if (m) iso = makeDate(+m[3]!, +m[2]!, +m[1]!);
  }
  return iso && isValidDate(iso) ? { ok: true, value: iso } : { ok: false, error: `tanggal tidak valid "${raw}"` };
}

export interface ImportRow {
  line: number;
  date: string | null;
  closing: number | null;
  cp1: number | null;
  cp2: number | null;
  cp3: number | null;
  errors: string[];
  warnings: string[];
  existing: boolean;
  conflicts: string[]; // fields whose stored value differs from the file
}

export interface ImportPreview {
  year: number;
  rows: ImportRow[];
  valid: ImportRow[];
  invalid: ImportRow[];
  warningCount: number;
  duplicateDates: string[];
  existingDates: string[];
  missingDates: string[];
  missingClosing: number;
  completeness: { closing: number; cp1: number; cp2: number; cp3: number; totalDays: number };
}

export interface PreviewOptions {
  year: number;
  records: Records;
  useCp3AsClosing: boolean;
}

export function buildPreview(table: Cell[][], mapping: Mapping, opts: PreviewOptions): ImportPreview {
  if (mapping.date < 0) throw new Error('Kolom tanggal belum dipetakan.');
  if (mapping.closing < 0 && mapping.cp3 < 0) throw new Error('Petakan minimal kolom closing harian.');
  const rows: ImportRow[] = table.slice(1).map((cells, i) => {
    const row: ImportRow = { line: i + 2, date: null, closing: null, cp1: null, cp2: null, cp3: null, errors: [], warnings: [], existing: false, conflicts: [] };
    const date = parseDate(cells[mapping.date] ?? null);
    if (!date.ok) row.errors.push(date.error);
    else if (date.value === null) row.errors.push('tanggal kosong');
    else {
      row.date = date.value;
      if (yearOf(date.value) !== opts.year) row.errors.push(`tanggal di luar tahun ${opts.year}`);
    }
    for (const f of ['closing', 'cp1', 'cp2', 'cp3'] as const) {
      if (mapping[f] < 0) continue;
      const p = parseAmount(cells[mapping[f]] ?? null);
      if (!p.ok) row.errors.push(`${FIELD_LABELS[f]}: ${p.error}`);
      else {
        row[f] = p.value;
        if (p.note) row.warnings.push(`${FIELD_LABELS[f]}: ${p.note}`);
      }
    }
    if (row.closing === null && row.cp3 !== null && opts.useCp3AsClosing) {
      row.closing = row.cp3;
      row.warnings.push('closing diambil dari checkpoint 21:00');
    }
    if (row.closing === null) row.warnings.push('closing kosong, disimpan sebagai NULL');
    if (row.closing === null && row.cp1 === null && row.cp2 === null && row.cp3 === null && !row.errors.length)
      row.errors.push('tidak ada data penjualan');
    const seq = ([['13:00', row.cp1], ['18:00', row.cp2], ['21:00', row.cp3 ?? row.closing]] as const).filter((x) => x[1] !== null);
    for (let k = 1; k < seq.length; k++)
      if (seq[k]![1]! < seq[k - 1]![1]!) row.warnings.push(`kumulatif ${seq[k]![0]} lebih rendah dari ${seq[k - 1]![0]}`);
    if (row.closing !== null && row.cp3 !== null && row.cp3 !== row.closing) row.warnings.push('checkpoint 21:00 berbeda dengan closing harian');
    return row;
  });

  const seen = new Map<string, number>();
  for (const r of rows) if (r.date) seen.set(r.date, (seen.get(r.date) ?? 0) + 1);
  const duplicateDates = [...seen].filter(([, n]) => n > 1).map(([d]) => d).sort();
  for (const r of rows) {
    if (!r.date) continue;
    if (seen.get(r.date)! > 1) r.errors.push('tanggal duplikat di dalam file');
    const stored = opts.records.get(r.date);
    if (!stored) continue;
    r.existing = true;
    const pairs = [
      ['closing', stored.closing],
      ['cp1', stored.checkpoints[1]?.value ?? null],
      ['cp2', stored.checkpoints[2]?.value ?? null],
      ['cp3', stored.checkpoints[3]?.value ?? null],
    ] as const;
    for (const [f, v] of pairs) if (v !== null && r[f] !== null && r[f] !== v) r.conflicts.push(f);
  }

  const valid = rows.filter((r) => !r.errors.length);
  const covered = new Set(valid.filter((r) => r.closing !== null).map((r) => r.date!));
  for (const d of yearDates(opts.year)) if ((opts.records.get(d)?.closing ?? null) !== null) covered.add(d);
  const count = (f: 'closing' | 'cp1' | 'cp2' | 'cp3') => valid.filter((r) => r[f] !== null).length;
  return {
    year: opts.year,
    rows,
    valid,
    invalid: rows.filter((r) => r.errors.length),
    warningCount: rows.filter((r) => r.warnings.length).length,
    duplicateDates,
    existingDates: valid.filter((r) => r.existing).map((r) => r.date!),
    missingDates: yearDates(opts.year).filter((d) => !covered.has(d)),
    missingClosing: valid.filter((r) => r.closing === null).length,
    completeness: { closing: count('closing'), cp1: count('cp1'), cp2: count('cp2'), cp3: count('cp3'), totalDays: yearDates(opts.year).length },
  };
}

export function errorReport(preview: ImportPreview): string {
  const out: Cell[][] = [['baris', 'tanggal', 'tingkat', 'keterangan']];
  for (const r of preview.rows) {
    for (const e of r.errors) out.push([r.line, r.date, 'ERROR', e]);
    for (const w of r.warnings) out.push([r.line, r.date, 'PERINGATAN', w]);
    if (r.existing) out.push([r.line, r.date, 'DUPLIKAT DB', r.conflicts.length ? `nilai berbeda: ${r.conflicts.join(' ')}` : 'tanggal sudah ada']);
  }
  for (const d of preview.missingDates) out.push(['', d, 'TANGGAL KOSONG', 'tidak ada closing untuk tanggal ini']);
  return toCsv(out);
}

export const TEMPLATE_CSV = 'date,daily_closing_net_sales,13:00,18:00,21:00\r\n2026-01-01,45000000,12500000,28000000,45000000\r\n2026-01-02,38750000,,,\r\n';
