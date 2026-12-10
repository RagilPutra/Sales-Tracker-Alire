export const NA = 'N/A';

const grouped = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function rupiah(v: number | null | undefined): string {
  if (v === null || v === undefined) return NA;
  return `${v < 0 ? '−' : ''}Rp${grouped.format(Math.abs(v))}`;
}

export function rupiahShort(v: number | null | undefined): string {
  if (v === null || v === undefined) return NA;
  const a = Math.abs(v);
  const sign = v < 0 ? '−' : '';
  if (a >= 1e9) return `${sign}Rp${oneDecimal.format(a / 1e9)} M`;
  if (a >= 1e6) return `${sign}Rp${oneDecimal.format(a / 1e6)} jt`;
  if (a >= 1e3) return `${sign}Rp${grouped.format(a / 1e3)} rb`;
  return `${sign}Rp${grouped.format(a)}`;
}

/** ratio 0.153 -> "15,3%" */
export function percent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return NA;
  // Short of the target never reads as 100,0%: 99,95% shows as 99,9%.
  const pct = ratio < 1 && ratio * 100 >= 99.95 ? 99.9 : ratio * 100;
  return `${oneDecimal.format(pct)}%`;
}

export function signedPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return NA;
  return `${ratio > 0 ? '+' : ratio < 0 ? '−' : ''}${oneDecimal.format(Math.abs(ratio) * 100)}%`;
}

export function signedRupiah(v: number | null | undefined): string {
  if (v === null || v === undefined) return NA;
  return `${v > 0 ? '+' : ''}${rupiah(v)}`;
}

export const digitsOnly = (s: string) => s.replace(/\D/g, '');
export const groupDigits = (s: string) => (s === '' ? '' : grouped.format(Number(s)));
