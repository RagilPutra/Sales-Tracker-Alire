// Whole-rupiah arithmetic. BigInt is used wherever a multiplication could exceed
// Number.MAX_SAFE_INTEGER, so allocations are exact.

export const MAX_RUPIAH = 10_000_000_000_000; // Rp10 triliun, same limit as the database

/** base * (1 + growthPct%) rounded half-up to whole rupiah. growthPct has up to 2 decimals. */
export function applyGrowth(base: number, growthPct: number): number {
  const bp = BigInt(Math.round(growthPct * 100));
  const num = BigInt(base) * (10_000n + bp);
  return Number((num + 5_000n) / 10_000n);
}

/**
 * Split `total` proportionally to `weights` using the largest-remainder method.
 * The parts always add up to exactly `total`.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!Number.isInteger(total) || total < 0) throw new Error('Total alokasi harus bilangan bulat >= 0');
  if (weights.some((w) => !Number.isInteger(w) || w < 0)) throw new Error('Bobot alokasi harus bilangan bulat >= 0');
  const sum = weights.reduce((a, w) => a + BigInt(w), 0n);
  if (sum === 0n) {
    if (total === 0) return weights.map(() => 0);
    throw new Error('Tidak bisa mengalokasikan target: semua bobot bernilai nol');
  }
  const t = BigInt(total);
  const parts = weights.map((w, i) => {
    const num = t * BigInt(w);
    return { i, base: num / sum, rem: num % sum };
  });
  let left = Number(t - parts.reduce((a, p) => a + p.base, 0n));
  const out = parts.map((p) => Number(p.base));
  for (const p of [...parts].sort((a, b) => (a.rem === b.rem ? a.i - b.i : a.rem > b.rem ? -1 : 1))) {
    if (left <= 0) break;
    out[p.i]! += 1;
    left -= 1;
  }
  return out;
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : null);

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}
