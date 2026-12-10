// Minimal XLSX reader (first worksheet, cell values only). An .xlsx file is a zip of XML.
import JSZip from 'jszip';
import type { Cell } from './csv';

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (_, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" } as Record<string, string>)[e]!;
  });

const textRuns = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1]!)).join('');

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const columnIndex = (ref: string) => [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);

function dateStyles(styles: string): Set<number> {
  const custom = new Set<number>();
  for (const m of styles.matchAll(/<numFmt\s[^>]*>/g)) {
    const code = decode(attr(m[0], 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    if (/[yd]/i.test(code)) custom.add(Number(attr(m[0], 'numFmtId')));
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  const result = new Set<number>();
  [...xfs.matchAll(/<xf\b[^>]*>/g)].forEach((m, i) => {
    const id = Number(attr(m[0], 'numFmtId') ?? 0);
    if (BUILTIN_DATE_FORMATS.has(id) || custom.has(id)) result.add(i);
  });
  return result;
}

export function serialToDate(serial: number, date1904 = false): string {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);
}

export async function parseXlsx(data: ArrayBuffer | Uint8Array): Promise<Cell[][]> {
  const zip = await JSZip.loadAsync(data);
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';
  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('File bukan XLSX yang valid.');
  const rels = await read('xl/_rels/workbook.xml.rels');
  const firstSheet = /<sheet\s[^>]*>/.exec(workbook)?.[0] ?? '';
  const rid = attr(firstSheet, 'r:id');
  const rel = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, 'Id') === rid);
  const target = (rel && attr(rel, 'Target')) || 'worksheets/sheet1.xml';
  const sheet = await read(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!sheet) throw new Error('Worksheet pertama tidak ditemukan.');
  if (sheet.length > 30_000_000) throw new Error('Worksheet terlalu besar.');

  const shared = [...(await read('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => textRuns(m[1]!));
  const dates = dateStyles(await read('xl/styles.xml'));
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(workbook);

  const rows: Cell[][] = [];
  for (const rowMatch of sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const row: Cell[] = [];
    let next = 0;
    for (const c of (rowMatch[1] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const head = c[1]!, body = c[2] ?? '';
      const ref = attr(head, 'r');
      const col = ref ? columnIndex(ref) : next;
      next = col + 1;
      if (col > 200) continue;
      const type = attr(head, 't');
      const v = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: Cell = null;
      if (type === 'inlineStr') value = textRuns(body);
      else if (v === undefined) value = null;
      else if (type === 's') value = shared[Number(v)] ?? null;
      else if (type === 'str' || type === 'd') value = decode(v);
      else if (type === 'e') value = decode(v); // #DIV/0! etc. -> reported as invalid
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else value = dates.has(Number(attr(head, 's') ?? -1)) ? serialToDate(Number(v), date1904) : Number(v);
      while (row.length < col) row.push(null);
      row[col] = value;
    }
    if (row.some((x) => x !== null && String(x).trim() !== '')) rows.push(row);
  }
  return rows;
}
