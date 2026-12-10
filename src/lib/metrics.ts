import { addDays, monthDates, monthOf, sameDateInYear, weekStart, weekday, yearDates, yearOf, dayOf } from './dates';
import { mean, sum } from './money';
import { buildPacing, pacingFor, type Pacing, type PacingProfiles } from './pacing';
import type { DayRecord, Records, Settings, Slot, TargetDay, TargetPlan } from './types';
import { SLOTS } from './types';

export const growth = (current: number | null, previous: number | null): number | null =>
  current === null || previous === null || previous === 0 ? null : (current - previous) / previous;

export const ratio = (actual: number | null, target: number | null): number | null =>
  actual === null || target === null || target === 0 ? null : actual / target;

/** Cumulative value at a checkpoint. Slot 3 is the day's closing. */
export function valueAt(r: DayRecord | undefined, slot: Slot): number | null {
  if (!r) return null;
  if (slot === 3) return r.closing ?? r.checkpoints[3]?.value ?? null;
  return r.checkpoints[slot]?.value ?? null;
}

export function latestSlot(r: DayRecord | undefined): Slot | null {
  for (const s of [3, 2, 1] as const) if (valueAt(r, s) !== null) return s;
  return null;
}

export interface Context {
  records: Records;
  plans: TargetPlan[];
  settings: Settings;
  today: string;
  targetByDate: Map<string, TargetDay>;
  planByYear: Map<number, TargetPlan>;
  pacing: Map<number, PacingProfiles>;
}

export function buildContext(records: Records, plans: TargetPlan[], settings: Settings, today: string): Context {
  const targetByDate = new Map<string, TargetDay>();
  for (const p of plans) for (const d of p.days) targetByDate.set(d.date, d);
  return { records, plans, settings, today, targetByDate, planByYear: new Map(plans.map((p) => [p.year, p])), pacing: new Map() };
}

export function pacingProfiles(ctx: Context, baselineYear: number): PacingProfiles {
  let p = ctx.pacing.get(baselineYear);
  if (!p) ctx.pacing.set(baselineYear, (p = buildPacing(ctx.records, baselineYear, ctx.settings)));
  return p;
}

export interface CheckpointRow {
  slot: Slot;
  actual: number | null;
  target: number | null;
  pacing: Pacing;
  achievement: number | null;
  lastYear: number | null;
  difference: number | null;
  growth: number | null;
  increment: number | null; // sales since the previous checkpoint
}

export type DayStatus = 'achieved' | 'near' | 'below' | 'incomplete' | 'future';

export interface DayView {
  date: string;
  record: DayRecord | undefined;
  target: TargetDay | undefined;
  lastYearDate: string | null;
  lastYearClosing: number | null;
  latest: Slot | null;
  actual: number | null;
  isFinal: boolean;
  achievement: number | null;
  remaining: number | null;
  surplus: number | null;
  difference: number | null; // like-for-like: same checkpoint last year
  yoy: number | null;
  rows: CheckpointRow[];
  status: DayStatus;
  inputCount: number;
  weekdayAverage: { value: number | null; n: number; year: number; month: number };
}

export function dayStatus(ctx: Context, date: string): DayStatus {
  if (date > ctx.today) return 'future';
  const r = ratio(ctx.records.get(date)?.closing ?? null, ctx.targetByDate.get(date)?.dailyTarget ?? null);
  if (r === null) return 'incomplete';
  if (r >= 1) return 'achieved';
  return r * 100 >= ctx.settings.nearTargetPct ? 'near' : 'below';
}

export function dayView(ctx: Context, date: string): DayView {
  const record = ctx.records.get(date);
  const target = ctx.targetByDate.get(date);
  const year = yearOf(date);
  const lastYearDate = sameDateInYear(date, year - 1);
  const ly = lastYearDate ? ctx.records.get(lastYearDate) : undefined;
  const baselineYear = ctx.planByYear.get(year)?.baselineYear ?? year - 1;
  const profiles = pacingProfiles(ctx, baselineYear);

  const rows = SLOTS.map((slot): CheckpointRow => {
    const actual = valueAt(record, slot);
    const pacing = pacingFor(profiles, date, slot, ctx.settings);
    const t = target && pacing.ratio !== null ? Math.round(target.dailyTarget * pacing.ratio) : null;
    const lastYear = valueAt(ly, slot);
    const prev = slot === 1 ? 0 : valueAt(record, (slot - 1) as Slot);
    return {
      slot,
      actual,
      target: t,
      pacing,
      achievement: ratio(actual, t),
      lastYear,
      difference: actual === null || lastYear === null ? null : actual - lastYear,
      growth: growth(actual, lastYear),
      increment: actual === null || prev === null ? null : actual - prev,
    };
  });

  const latest = latestSlot(record);
  const row = latest ? rows[latest - 1]! : null;
  const actual = row?.actual ?? null;
  const daily = target?.dailyTarget ?? null;
  const month = monthOf(date);
  const sameDow = monthDates(year - 1, month)
    .filter((d) => weekday(d) === weekday(date))
    .map((d) => ctx.records.get(d)?.closing)
    .filter((v): v is number => v !== null && v !== undefined);
  const avg = mean(sameDow);

  return {
    date,
    record,
    target,
    lastYearDate,
    lastYearClosing: ly?.closing ?? null,
    latest,
    actual,
    isFinal: record?.closing !== null && record?.closing !== undefined,
    achievement: ratio(actual, daily),
    remaining: actual === null || daily === null ? null : Math.max(daily - actual, 0),
    surplus: actual === null || daily === null ? null : Math.max(actual - daily, 0),
    difference: row?.difference ?? null,
    yoy: row?.growth ?? null,
    rows,
    status: dayStatus(ctx, date),
    inputCount: SLOTS.filter((s) => record?.checkpoints[s] !== undefined).length,
    weekdayAverage: { value: avg === null ? null : Math.round(avg), n: sameDow.length, year: year - 1, month },
  };
}

export interface PeriodSummary {
  total: number | null; // closed days + the as-of day's latest checkpoint
  closedTotal: number | null;
  includesInProgress: boolean;
  target: number | null;
  achievement: number | null;
  remaining: number | null;
  closedDays: number;
  periodDays: number;
  missingDays: number; // past days without a closing
  targetOfClosedDays: number | null;
  pace: number | null; // closed sales vs target of those same days
  paceGap: number | null; // rupiah ahead (+) or behind (−) on those same days
  matchedDays: number;
  matchedCurrent: number | null;
  matchedPrevious: number | null;
  yoy: number | null; // like-for-like: days with a closing in both years
  previousToDate: number | null;
  previousToDateDays: number;
}

export function summarize(ctx: Context, dates: string[], asOf: string, compareYear?: number): PeriodSummary {
  let closed = 0, closedDays = 0, missing = 0, targetClosed = 0, targetClosedDays = 0;
  let mCur = 0, mPrev = 0, matched = 0, prevTotal = 0, prevDays = 0, target = 0, targetDays = 0, closedWithTarget = 0;
  let inProgress: number | null = null;
  for (const date of dates) {
    const t = ctx.targetByDate.get(date)?.dailyTarget;
    if (t !== undefined) {
      target += t;
      targetDays++;
    }
    if (date > asOf) continue;
    const r = ctx.records.get(date);
    const prevDate = sameDateInYear(date, compareYear ?? yearOf(date) - 1);
    const prev = prevDate ? (ctx.records.get(prevDate)?.closing ?? null) : null;
    if (prev !== null) {
      prevTotal += prev;
      prevDays++;
    }
    const c = r?.closing ?? null;
    if (c !== null) {
      closed += c;
      closedDays++;
      if (t !== undefined) {
        targetClosed += t;
        closedWithTarget += c;
        targetClosedDays++;
      }
      if (prev !== null) {
        mCur += c;
        mPrev += prev;
        matched++;
      }
    } else if (date === asOf && date >= ctx.today) {
      const s = latestSlot(r);
      if (s) inProgress = valueAt(r, s);
    } else if (date < ctx.today) {
      missing++;
    }
  }
  const total = closedDays === 0 && inProgress === null ? null : closed + (inProgress ?? 0);
  const fullTarget = targetDays === dates.length ? target : null;
  return {
    total,
    closedTotal: closedDays ? closed : null,
    includesInProgress: inProgress !== null,
    target: fullTarget,
    achievement: ratio(total, fullTarget),
    remaining: total === null || fullTarget === null ? null : Math.max(fullTarget - total, 0),
    closedDays,
    periodDays: dates.length,
    missingDays: missing,
    targetOfClosedDays: targetClosedDays ? targetClosed : null,
    pace: targetClosedDays ? ratio(closedWithTarget, targetClosed) : null,
    paceGap: targetClosedDays ? closedWithTarget - targetClosed : null,
    matchedDays: matched,
    matchedCurrent: matched ? mCur : null,
    matchedPrevious: matched ? mPrev : null,
    yoy: matched ? growth(mCur, mPrev) : null,
    previousToDate: prevDays ? prevTotal : null,
    previousToDateDays: prevDays,
  };
}

export const monthSummary = (ctx: Context, y: number, m: number, asOf: string, compareYear?: number) =>
  summarize(ctx, monthDates(y, m), asOf, compareYear);
export const yearSummary = (ctx: Context, y: number, asOf: string, compareYear?: number) => summarize(ctx, yearDates(y), asOf, compareYear);

export interface MonthRow extends PeriodSummary {
  month: number;
  mom: number | null; // only when both months are complete
}

export function monthlyTable(ctx: Context, year: number, asOf: string, compareYear?: number): MonthRow[] {
  const complete = (s: PeriodSummary) => s.closedDays === s.periodDays;
  let previous = monthSummary(ctx, year - 1, 12, asOf);
  return Array.from({ length: 12 }, (_, i) => {
    const s = monthSummary(ctx, year, i + 1, asOf, compareYear);
    const mom = complete(s) && complete(previous) ? growth(s.closedTotal, previous.closedTotal) : null;
    previous = s;
    return { ...s, month: i + 1, mom };
  });
}

/** Latest date up to today that has a closing; the Overview reports as of this day. */
export function lastClosingDate(ctx: Context): string | null {
  let last: string | null = null;
  for (const [date, r] of ctx.records) if (r.closing !== null && date <= ctx.today && (last === null || date > last)) last = date;
  return last;
}

export interface Change {
  current: number | null;
  previous: number | null;
  change: number | null;
}

export interface MonthCompare extends Change {
  prevYear: number;
  prevMonth: number;
  complete: boolean; // the whole month has passed, so both months are compared in full
  toDay: number; // last day number compared while the month is still running
  days: number; // day numbers included in the totals
  weekday: Change; // daily averages
  weekend: Change;
}

/**
 * Month on month. While a month is running, only the same day numbers are compared (1-14 May
 * with 1-14 April). A day number missing in either month is left out of both totals.
 */
export function monthCompare(ctx: Context, year: number, month: number, asOf: string): MonthCompare {
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const cur = monthDates(year, month);
  const prev = monthDates(prevYear, prevMonth);
  const complete = asOf >= cur[cur.length - 1]!;
  const toDay = complete ? cur.length : Math.min(asOf < cur[0]! ? 0 : dayOf(asOf), prev.length);
  const closing = (d: string | undefined) => (d ? (ctx.records.get(d)?.closing ?? null) : null);

  let a = 0, b = 0, days = 0;
  for (let i = 0; i < (complete ? Math.max(cur.length, prev.length) : toDay); i++) {
    const x = closing(cur[i]);
    const y = closing(prev[i]);
    if ((cur[i] && x === null) || (prev[i] && y === null)) continue;
    a += x ?? 0;
    b += y ?? 0;
    days++;
  }

  const average = (dates: string[], weekend: boolean) => {
    const values = dates
      .filter((d) => d <= asOf || d < cur[0]!)
      .filter((d) => ctx.settings.weekendDays.includes(weekday(d)) === weekend)
      .map(closing)
      .filter((v): v is number => v !== null);
    const m = mean(values);
    return m === null ? null : Math.round(m);
  };
  const compare = (weekend: boolean): Change => {
    const current = average(cur, weekend);
    const previous = average(complete ? prev : prev.slice(0, toDay), weekend);
    return { current, previous, change: growth(current, previous) };
  };

  return {
    prevYear,
    prevMonth,
    complete,
    toDay,
    days,
    current: days ? a : null,
    previous: days ? b : null,
    change: days ? growth(a, b) : null,
    weekday: compare(false),
    weekend: compare(true),
  };
}

/** This year / last year figures for one month, like for like while the month is running. */
export function monthPair(m: MonthRow, year: number, asOf: string): { current: number | null; previous: number | null; partial: boolean } {
  const dates = monthDates(year, m.month);
  const partial = asOf >= dates[0]! && asOf < dates[dates.length - 1]!;
  if (partial) return { current: m.total, previous: m.matchedPrevious, partial };
  return { current: m.total, previous: m.total === null ? null : m.previousToDate, partial };
}

/**
 * Days whose sales data still has holes, oldest first: no closing, or a hand-entered day missing a
 * checkpoint. Imported history only needs a closing. Today counts once something has been entered.
 */
export function incompleteDays(ctx: Context): { date: string; missing: Slot[] }[] {
  let first: string | null = null;
  for (const date of ctx.records.keys()) if (first === null || date < first) first = date;
  if (first === null) return [];
  const asOf = lastClosingDate(ctx) ?? ctx.today;
  // This year, reaching back into December while January is young.
  const yearStart = `${asOf.slice(0, 4)}-01-01`;
  const monthBack = addDays(asOf, -31);
  const start = yearStart < monthBack ? yearStart : monthBack;
  return rangeDates(start > first ? start : first, ctx.today).flatMap((date) => {
    const r = ctx.records.get(date);
    if (date === ctx.today && latestSlot(r) === null) return [];
    const closed = (r?.closing ?? null) !== null;
    const missing: Slot[] = closed && r!.source === 'import' ? [] : ([1, 2] as const).filter((s) => !r?.checkpoints[s]);
    if (!closed) missing.push(3);
    return missing.length ? [{ date, missing }] : [];
  });
}

export type Granularity = 'daily' | 'weekly' | 'monthly';

export interface TrendPoint {
  key: string;
  from: string;
  to: string;
  actual: number | null;
  target: number | null;
  days: number;
  recorded: number;
}

export function rangeDates(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 4000; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Targets in a bucket are limited to the recorded days so partial buckets compare fairly. */
export function trend(ctx: Context, from: string, to: string, granularity: Granularity): TrendPoint[] {
  const buckets = new Map<string, string[]>();
  for (const d of rangeDates(from, to)) {
    const key = granularity === 'daily' ? d : granularity === 'weekly' ? weekStart(d) : d.slice(0, 7);
    const list = buckets.get(key);
    if (list) list.push(d);
    else buckets.set(key, [d]);
  }
  return [...buckets].map(([key, dates]) => {
    const recorded = dates.filter((d) => (ctx.records.get(d)?.closing ?? null) !== null);
    const targets = recorded.map((d) => ctx.targetByDate.get(d)?.dailyTarget).filter((v): v is number => v !== undefined);
    return {
      key,
      from: dates[0]!,
      to: dates[dates.length - 1]!,
      actual: recorded.length ? sum(recorded.map((d) => ctx.records.get(d)!.closing!)) : null,
      target: recorded.length && targets.length === recorded.length ? sum(targets) : null,
      days: dates.length,
      recorded: recorded.length,
    };
  });
}

export interface Insights {
  from: string;
  to: string;
  recorded: number;
  missing: number;
  highest: { date: string; value: number } | null;
  lowest: { date: string; value: number } | null;
  average: number | null;
  weekdayAverage: number | null;
  weekdayCount: number;
  weekendAverage: number | null;
  weekendCount: number;
  daysAchieved: number;
  daysBelow: number;
  daysWithoutTarget: number;
}

export function insights(ctx: Context, from: string, to: string): Insights {
  const dates = rangeDates(from, to);
  const obs = dates
    .map((date) => ({ date, value: ctx.records.get(date)?.closing ?? null }))
    .filter((o): o is { date: string; value: number } => o.value !== null);
  const isWeekend = (d: string) => ctx.settings.weekendDays.includes(weekday(d));
  const wd = obs.filter((o) => !isWeekend(o.date)).map((o) => o.value);
  const we = obs.filter((o) => isWeekend(o.date)).map((o) => o.value);
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  const targeted = obs.filter((o) => ctx.targetByDate.has(o.date));
  const achieved = targeted.filter((o) => o.value >= ctx.targetByDate.get(o.date)!.dailyTarget).length;
  return {
    from,
    to,
    recorded: obs.length,
    missing: dates.filter((d) => d < ctx.today && (ctx.records.get(d)?.closing ?? null) === null).length,
    highest: obs.reduce<Insights['highest']>((best, o) => (!best || o.value > best.value ? o : best), null),
    lowest: obs.reduce<Insights['lowest']>((best, o) => (!best || o.value < best.value ? o : best), null),
    average: round(mean(obs.map((o) => o.value))),
    weekdayAverage: round(mean(wd)),
    weekdayCount: wd.length,
    weekendAverage: round(mean(we)),
    weekendCount: we.length,
    daysAchieved: achieved,
    daysBelow: targeted.length - achieved,
    daysWithoutTarget: obs.length - targeted.length,
  };
}

export function lastUpdate(records: Records, year?: number): { at: string; by: string | null; date: string } | null {
  let best: { at: string; by: string | null; date: string } | null = null;
  for (const r of records.values()) {
    if (year && yearOf(r.date) !== year) continue;
    if (!best || Date.parse(r.updatedAt) > Date.parse(best.at)) best = { at: r.updatedAt, by: r.updatedBy, date: r.date };
  }
  return best;
}

/** Latest date up to today with any sales entry, closed or not; checkpoint monitoring follows this day. */
export function latestEntryDate(ctx: Context): string | null {
  let best: string | null = null;
  for (const [date, r] of ctx.records) if (date <= ctx.today && (best === null || date > best) && latestSlot(r) !== null) best = date;
  return best;
}

export interface RunningTotal {
  date: string;
  current: number | null;
  previous: number | null;
  target: number | null;
}

/**
 * Running totals through a year. Each line sums recorded closings only and stops at its own last
 * record, so nothing is drawn for days that have not happened or were never entered at the end.
 */
export function runningTotals(ctx: Context, year: number, compareYear: number, asOf: string): RunningTotal[] {
  const line = (dates: (string | null)[], value: (d: string) => number | null | undefined) => {
    const values = dates.map((d) => (d === null ? null : (value(d) ?? null)));
    let last = -1;
    values.forEach((v, i) => v !== null && (last = i));
    let total: number | null = null;
    return values.map((v, i) => {
      if (v !== null) total = (total ?? 0) + v;
      return i > last ? null : total;
    });
  };
  const dates = yearDates(year);
  const closing = (d: string) => ctx.records.get(d)?.closing;
  const current = line(dates.map((d) => (d > asOf ? null : d)), closing);
  const previous = line(dates.map((d) => sameDateInYear(d, compareYear)), closing);
  const target = line(dates, (d) => ctx.targetByDate.get(d)?.dailyTarget);
  return dates.map((date, i) => ({ date, current: current[i]!, previous: previous[i]!, target: target[i]! }));
}

export type StatusCount = Record<Exclude<DayStatus, 'future'>, number>;

/** How many of the dates reached, approached or missed target. Days that have not happened are left out. */
export function countStatus(ctx: Context, dates: string[]): StatusCount {
  const count: StatusCount = { achieved: 0, near: 0, below: 0, incomplete: 0 };
  for (const date of dates) {
    if (date > ctx.today || (date === ctx.today && latestSlot(ctx.records.get(date)) === null)) continue;
    const s = dayStatus(ctx, date);
    if (s !== 'future') count[s]++;
  }
  return count;
}

export interface WeekdayAverage {
  weekday: number;
  current: number | null;
  previous: number | null;
  n: number;
}

/** Average closing per day of the week, Monday first, against the same calendar span of another year. */
export function weekdayProfile(ctx: Context, from: string, to: string, yearsBack: number): WeekdayAverage[] {
  const dates = rangeDates(from, to);
  const earlier = dates.map((d) => sameDateInYear(d, yearOf(d) - yearsBack)).filter((d): d is string => d !== null);
  const closings = (list: string[], day: number) =>
    list.filter((d) => weekday(d) === day).map((d) => ctx.records.get(d)?.closing).filter((v): v is number => v !== null && v !== undefined);
  const average = (xs: number[]) => (xs.length ? Math.round(sum(xs) / xs.length) : null);
  return [1, 2, 3, 4, 5, 6, 0].map((day) => {
    const now = closings(dates, day);
    return { weekday: day, current: average(now), previous: average(closings(earlier, day)), n: now.length };
  });
}
