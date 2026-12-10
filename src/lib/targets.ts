import { addDays, daysInMonth, monthDates, monthOf, sameDateInYear, weekday, yearDates, yearOf } from './dates';
import { allocate, applyGrowth, mean, sum } from './money';
import type { AllocationMethod, BaselineMethod, Records, TargetDay, TargetPlan, WeightSource } from './types';

interface Observation {
  date: string;
  value: number;
}

export interface Estimate {
  value: number;
  source: WeightSource;
}

function observations(records: Records, year: number): Observation[] {
  const out: Observation[] = [];
  for (const date of yearDates(year)) {
    const v = records.get(date)?.closing;
    if (v !== null && v !== undefined) out.push({ date, value: v });
  }
  return out;
}

/**
 * Allocation weight for a baseline day without a record. Never stored as an actual.
 * 1. same month + same weekday (at least 2 observations)
 * 2. yearly weekday pattern, scaled to the level of that month
 * 3. yearly weekday average
 * 4. yearly average
 */
function makeEstimator(obs: Observation[]) {
  const overall = mean(obs.map((o) => o.value));
  const byWeekday = Array.from({ length: 7 }, (_, w) => mean(obs.filter((o) => weekday(o.date) === w).map((o) => o.value)));
  return (month: number, dow: number): Estimate | null => {
    if (overall === null) return null;
    const inMonth = obs.filter((o) => monthOf(o.date) === month);
    const sameDow = inMonth.filter((o) => weekday(o.date) === dow).map((o) => o.value);
    if (sameDow.length >= 2) return { value: Math.round(mean(sameDow)!), source: 'fallback_month_weekday' };
    const wd = byWeekday[dow] ?? null;
    const monthMean = mean(inMonth.map((o) => o.value));
    if (wd !== null && monthMean !== null && overall > 0)
      return { value: Math.round(wd * (monthMean / overall)), source: 'fallback_year_weekday' };
    if (wd !== null) return { value: Math.round(wd), source: 'fallback_year_weekday' };
    return { value: Math.round(overall), source: 'fallback_year_average' };
  };
}

export interface MonthBaseline {
  month: number;
  recordedDays: number;
  recorded: number;
  estimated: number; // estimate for the missing days only
  missing: string[];
}

export interface BaselineReport {
  year: number;
  totalDays: number;
  recordedDays: number;
  missingDates: string[];
  complete: boolean;
  recordedTotal: number;
  totalWithEstimates: number;
  months: MonthBaseline[];
}

export function analyzeBaseline(records: Records, year: number): BaselineReport {
  const estimate = makeEstimator(observations(records, year));
  const months = Array.from({ length: 12 }, (_, i): MonthBaseline => {
    const m: MonthBaseline = { month: i + 1, recordedDays: 0, recorded: 0, estimated: 0, missing: [] };
    for (const date of monthDates(year, i + 1)) {
      const v = records.get(date)?.closing;
      if (v === null || v === undefined) {
        m.missing.push(date);
        m.estimated += estimate(i + 1, weekday(date))?.value ?? 0;
      } else {
        m.recordedDays += 1;
        m.recorded += v;
      }
    }
    return m;
  });
  const missingDates = months.flatMap((m) => m.missing);
  const totalDays = yearDates(year).length;
  const recordedTotal = sum(months.map((m) => m.recorded));
  return {
    year,
    totalDays,
    recordedDays: totalDays - missingDates.length,
    missingDates,
    complete: missingDates.length === 0,
    recordedTotal,
    totalWithEstimates: recordedTotal + sum(months.map((m) => m.estimated)),
    months,
  };
}

/** Which baseline date supplies the weight of a target date. */
export function mapToBaseline(date: string, baselineYear: number, method: AllocationMethod): string | null {
  const same = sameDateInYear(date, baselineYear);
  if (method === 'same_date') return same;
  // Nearest date with the same weekday, kept inside the same month.
  const anchor = same ?? `${baselineYear}-02-28`;
  let shift = (weekday(date) - weekday(anchor) + 7) % 7;
  if (shift > 3) shift -= 7;
  let mapped = addDays(anchor, shift);
  if (monthOf(mapped) !== monthOf(anchor) || yearOf(mapped) !== baselineYear) mapped = addDays(mapped, shift > 0 ? -7 : 7);
  return mapped;
}

export interface PlanInput {
  records: Records;
  year: number;
  baselineYear: number;
  growthPct: number;
  allocationMethod: AllocationMethod;
  baselineMethod: BaselineMethod;
  confirmIncomplete: boolean;
  generatedAt?: string;
}

export class BaselineConfirmationRequired extends Error {
  readonly report: BaselineReport;
  constructor(report: BaselineReport) {
    super(`Baseline ${report.year} belum lengkap (${report.missingDates.length} hari kosong). Konfirmasi manajemen diperlukan.`);
    this.name = 'BaselineConfirmationRequired';
    this.report = report;
  }
}

export function generatePlan(input: PlanInput): TargetPlan {
  const { records, year, baselineYear, growthPct, allocationMethod, baselineMethod } = input;
  if (baselineYear >= year) throw new Error('Tahun baseline harus lebih awal dari tahun target');
  if (!Number.isFinite(growthPct) || growthPct < -50 || growthPct > 500) throw new Error('Persentase pertumbuhan di luar batas (-50% s.d. 500%)');

  const report = analyzeBaseline(records, baselineYear);
  if (report.recordedDays === 0) throw new Error(`Belum ada data penjualan ${baselineYear}. Impor data historis terlebih dahulu.`);
  if (!report.complete && !input.confirmIncomplete) throw new BaselineConfirmationRequired(report);

  const withEstimates = !report.complete && baselineMethod === 'include_estimates';
  const monthBaselines = report.months.map((m) => m.recorded + (withEstimates ? m.estimated : 0));
  const emptyMonth = report.months.find((m, i) => m.recordedDays === 0 && monthBaselines[i] === 0);
  if (emptyMonth)
    throw new Error(`Bulan ${emptyMonth.month}/${baselineYear} tidak punya data sama sekali. Pilih metode baseline "sertakan estimasi" atau lengkapi data.`);

  const baselineTotal = sum(monthBaselines);
  const annualTarget = applyGrowth(baselineTotal, growthPct);
  const months = allocate(annualTarget, monthBaselines);
  const estimate = makeEstimator(observations(records, baselineYear));

  const days: TargetDay[] = [];
  for (let month = 1; month <= 12; month++) {
    const weights = monthDates(year, month).map((date) => {
      const mappedDate = mapToBaseline(date, baselineYear, allocationMethod);
      const actual = mappedDate ? records.get(mappedDate)?.closing : undefined;
      if (actual !== null && actual !== undefined) return { date, mappedDate, value: actual, source: 'historical' as WeightSource };
      const est = estimate(month, weekday(mappedDate ?? date))!;
      return { date, mappedDate, value: est.value, source: est.source };
    });
    const monthTarget = months[month - 1]!;
    let values = weights.map((w) => w.value);
    const total = sum(values);
    if (total === 0 && monthTarget > 0) values = Array(daysInMonth(year, month)).fill(1);
    const daily = allocate(monthTarget, values);
    const valueSum = sum(values);
    weights.forEach((w, i) => {
      days.push({
        date: w.date,
        mappedDate: w.mappedDate,
        monthTarget,
        dailyTarget: daily[i]!,
        weightValue: w.value,
        weight: valueSum === 0 ? 0 : values[i]! / valueSum,
        source: w.source,
      });
    });
  }

  return {
    year,
    baselineYear,
    growthPct,
    allocationMethod,
    baselineMethod: report.complete ? 'recorded_only' : baselineMethod,
    baselineTotal,
    recordedTotal: report.recordedTotal,
    annualTarget,
    months,
    monthBaselines,
    baselineIncomplete: !report.complete,
    missingDays: report.missingDates.length,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    confirmedBy: null,
    days,
  };
}
