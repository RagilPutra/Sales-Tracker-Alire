import { weekday, yearDates } from './dates';
import { median } from './money';
import type { Records, Settings, Slot } from './types';

export type PacingBasis = 'weekday' | 'weekend' | 'all';

export interface Sample {
  ratio: number | null;
  n: number;
}

export interface SlotProfile {
  weekday: Sample;
  weekend: Sample;
  all: Sample;
  excluded: number; // observations where checkpoint > closing
}

export interface PacingProfiles {
  baselineYear: number;
  closingDays: number;
  slots: Record<1 | 2, SlotProfile>;
}

export interface Pacing {
  ratio: number | null;
  n: number;
  basis: PacingBasis | null;
  provisional: boolean;
}

const toSample = (xs: number[]): Sample => ({ ratio: median(xs), n: xs.length });

/** Typical cumulative share of closing sales (median), from valid observations only. */
export function buildPacing(records: Records, baselineYear: number, settings: Settings): PacingProfiles {
  let closingDays = 0;
  const raw = { 1: { wd: [] as number[], we: [] as number[], x: 0 }, 2: { wd: [] as number[], we: [] as number[], x: 0 } };
  for (const date of yearDates(baselineYear)) {
    const r = records.get(date);
    if (!r || r.closing === null) continue;
    closingDays++;
    if (r.closing <= 0) continue;
    const weekend = settings.weekendDays.includes(weekday(date));
    for (const slot of [1, 2] as const) {
      const v = r.checkpoints[slot]?.value;
      if (v === undefined) continue;
      if (v > r.closing) {
        raw[slot].x++;
        continue;
      }
      (weekend ? raw[slot].we : raw[slot].wd).push(v / r.closing);
    }
  }
  const profile = (s: (typeof raw)[1]): SlotProfile => ({
    weekday: toSample(s.wd),
    weekend: toSample(s.we),
    all: toSample([...s.wd, ...s.we]),
    excluded: s.x,
  });
  return { baselineYear, closingDays, slots: { 1: profile(raw[1]), 2: profile(raw[2]) } };
}

export function pacingFor(profiles: PacingProfiles, date: string, slot: Slot, settings: Settings): Pacing {
  if (slot === 3) return { ratio: 1, n: 0, basis: null, provisional: false };
  const p = profiles.slots[slot];
  const segment: PacingBasis = settings.weekendDays.includes(weekday(date)) ? 'weekend' : 'weekday';
  if (p[segment].n >= settings.minSegmentSamples) return { ratio: p[segment].ratio, n: p[segment].n, basis: segment, provisional: false };
  if (p.all.n === 0) return { ratio: null, n: 0, basis: null, provisional: true };
  return { ratio: p.all.ratio, n: p.all.n, basis: 'all', provisional: p.all.n < settings.minOverallSamples };
}
