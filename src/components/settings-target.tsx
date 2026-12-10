'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { useApp } from './context';
import { Badge, Button, Card, Empty, Fact, Field, Notice } from './ui';
import { MONTHS, WEEKDAYS, fmtDate, fmtDateTime, monthOf, weekday, yearOf } from '../lib/dates';
import { percent, rupiah, rupiahShort } from '../lib/format';
import { pacingProfiles } from '../lib/metrics';
import { analyzeBaseline, generatePlan } from '../lib/targets';
import type { AllocationMethod, TargetPlan, WeightSource } from '../lib/types';

const SOURCE: Record<WeightSource, string> = {
  historical: 'Historis',
  fallback_month_weekday: 'Estimasi hari/bulan',
  fallback_year_weekday: 'Estimasi hari/tahun',
  fallback_year_average: 'Estimasi rata-rata',
};
const METHOD: Record<AllocationMethod, string> = {
  same_date: 'Tanggal sama',
  weekday_aligned: 'Hari sama (tanggal terdekat)',
};

export function Fold({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group overflow-hidden rounded-xl border border-line bg-card">
      <summary className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 font-display text-lg text-forest hover:bg-tint sm:px-6">{title}<span aria-hidden className="text-mute transition-transform group-open:rotate-180">⌄</span></summary>
      <div className="border-t border-line p-4 sm:p-6">{children}</div>
    </details>
  );
}

const Amount = ({ value }: { value: number | undefined }) => (
  <>
    <span className="sm:hidden">{rupiahShort(value)}</span>
    <span className="hidden sm:inline">{rupiah(value)}</span>
  </>
);

function PlanDetail({ plan }: { plan: TargetPlan }) {
  const app = useApp();
  const [month, setMonth] = useState(yearOf(app.today) === plan.year ? monthOf(app.today) : 1);
  const days = plan.days.filter((d) => monthOf(d.date) === month);
  const estimated = plan.days.filter((d) => d.source !== 'historical').length;
  const current = analyzeBaseline(app.data.records, plan.baselineYear);
  return (
    <div className="space-y-4">
      {current.recordedTotal !== plan.recordedTotal && <Notice>Data {plan.baselineYear} berubah. Hitung ulang bila perlu.</Notice>}
      {plan.baselineIncomplete && <Notice>Baseline belum lengkap ({plan.missingDays} hari, {plan.baselineMethod === 'include_estimates' ? 'diestimasi' : 'hanya data tercatat'}). Dikonfirmasi {app.userName(plan.confirmedBy)}.</Notice>}
      <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
        <Fact label={`Baseline ${plan.baselineYear}`}>{rupiahShort(plan.baselineTotal)}</Fact>
        <Fact label="Pertumbuhan">{plan.growthPct}%</Fact>
        <Fact label={`Target ${plan.year}`}>{rupiahShort(plan.annualTarget)}</Fact>
        {estimated > 0 && <Fact label="Hari estimasi">{estimated}</Fact>}
      </div>
      <p className="text-xs text-mute">{METHOD[plan.allocationMethod]} · {fmtDateTime(plan.generatedAt, app.data.settings.timezone)}</p>
      <div className="overflow-x-auto">
        <table className="compact">
          <thead><tr><th>Bulan</th><th>{plan.baselineYear}</th><th>Bobot</th><th>Target</th></tr></thead>
          <tbody className="num">{MONTHS.map((m, i) => <tr key={m}><td>{m}</td><td><Amount value={plan.monthBaselines[i]} /></td><td>{percent(plan.baselineTotal ? plan.monthBaselines[i]! / plan.baselineTotal : null)}</td><td className="font-medium"><Amount value={plan.months[i]} /></td></tr>)}</tbody>
        </table>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-semibold">Target harian</summary>
        <div className="mt-3 space-y-3">
          <select aria-label="Bulan" value={month} onChange={(e) => setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          <div className="max-h-96 overflow-auto">
            <table>
              <thead><tr><th>Tanggal</th><th>Hari</th><th>Acuan</th><th>Hari acuan</th><th>Nilai acuan</th><th>Bobot</th><th>Target</th><th>Sumber</th></tr></thead>
              <tbody className="num">{days.map((d) => <tr key={d.date} className={app.data.settings.weekendDays.includes(weekday(d.date)) ? 'bg-weekend' : undefined}><td>{fmtDate(d.date)}</td><td>{WEEKDAYS[weekday(d.date)]}</td><td>{d.mappedDate ? fmtDate(d.mappedDate) : '—'}</td><td>{d.mappedDate ? WEEKDAYS[weekday(d.mappedDate)] : '—'}</td><td>{rupiah(d.weightValue)}</td><td>{(d.weight * 100).toFixed(2)}%</td><td className="font-medium">{rupiah(d.dailyTarget)}</td><td>{d.source === 'historical' ? SOURCE.historical : <Badge tone="warn">{SOURCE[d.source]}</Badge>}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </details>
    </div>
  );
}

function Generator({ year }: { year: number }) {
  const app = useApp();
  const existing = app.metrics.planByYear.get(year);
  const [growth, setGrowth] = useState(String(existing?.growthPct ?? app.data.settings.defaultGrowthPct));
  const [baselineYear, setBaselineYear] = useState(existing?.baselineYear ?? year - 1);
  const [method, setMethod] = useState<AllocationMethod>(existing?.allocationMethod ?? 'same_date');
  const [confirmed, setConfirmed] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const report = useMemo(() => analyzeBaseline(app.data.records, baselineYear), [app.data.records, baselineYear]);
  const preview = useMemo(() => {
    try {
      return { plan: generatePlan({ records: app.data.records, year, baselineYear, growthPct: Number(growth), allocationMethod: method, baselineMethod: 'include_estimates', confirmIncomplete: true }), error: null };
    } catch (e) {
      return { plan: null, error: (e as Error).message };
    }
  }, [app.data.records, year, baselineYear, growth, method]);
  const finished = app.today > `${baselineYear}-12-31`;

  async function save() {
    if (!preview.plan) return;
    setBusy(true);
    setMessage(null);
    try {
      await app.store.saveTargetPlan(preview.plan, confirmed);
      await app.refresh();
      setReplace(false);
      setMessage({ ok: true, text: `Target ${year} tersimpan.` });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Fold title={`${existing ? 'Hitung ulang' : 'Buat'} target ${year}`} open={!existing}>
      <div className="flex flex-wrap gap-4">
        <Field label="Baseline"><select value={baselineYear} onChange={(e) => { setBaselineYear(Number(e.target.value)); setConfirmed(false); }}>{[1, 2, 3].map((n) => <option key={n}>{year - n}</option>)}</select></Field>
        <Field label="Pertumbuhan (%)"><input type="number" step="0.5" value={growth} onChange={(e) => setGrowth(e.target.value)} /></Field>
        <Field label="Alokasi harian"><select value={method} onChange={(e) => setMethod(e.target.value as AllocationMethod)}>{(Object.keys(METHOD) as AllocationMethod[]).map((m) => <option key={m} value={m}>{METHOD[m]}</option>)}</select></Field>
      </div>
      <p className="mt-2 text-xs text-mute">“Hari sama” menjaga pola akhir pekan.</p>
      {/* Only for a baseline with gaps: the brief requires confirmation before saving such a target. */}
      {!report.complete && (
        <div className="mt-4 space-y-2">
          <Notice tone="warn">{finished ? `Data ${baselineYear} belum lengkap (${report.missingDates.length} hari). Hari kosong diisi perkiraan.` : `${baselineYear} belum selesai, target masih sementara.`}</Notice>
          <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Tetap simpan (disetujui manajemen)</label>
        </div>
      )}
      {preview.error ? <div className="mt-4"><Notice tone="bad">{preview.error}</Notice></div> : (
        <div className="mt-4 grid grid-cols-2 gap-4">
          <Fact label="Baseline">{rupiah(preview.plan!.baselineTotal)}</Fact>
          <Fact label="Target baru">{rupiah(preview.plan!.annualTarget)}</Fact>
        </div>
      )}
      <div className="mt-4 space-y-3">
        {message && <Notice tone={message.ok ? 'good' : 'bad'}>{message.text}</Notice>}
        {existing && <label className="flex gap-2 text-sm"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Ganti target {year} yang ada</label>}
        <Button busy={busy} disabled={!preview.plan || (!report.complete && !confirmed) || (Boolean(existing) && !replace)} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan target'}</Button>
      </div>
    </Fold>
  );
}

export function PacingCard({ year }: { year: number }) {
  const app = useApp();
  const baselineYear = app.metrics.planByYear.get(year)?.baselineYear ?? year - 1;
  const p = pacingProfiles(app.metrics, baselineYear);
  const { settings } = app.data;
  return (
    <Card title={`Pacing checkpoint (${baselineYear})`}>
      <div className="overflow-x-auto">
        <table className="compact">
          <thead><tr><th>Jam</th><th>Hari kerja</th><th>Akhir pekan</th><th>Semua</th><th className="hidden sm:table-cell">Cakupan</th></tr></thead>
          <tbody className="num">
            {([1, 2] as const).map((slot) => {
              const s = p.slots[slot];
              return (
                <tr key={slot}><td>{settings.checkpointTimes[slot - 1]}</td>
                  {[s.weekday, s.weekend, s.all].map((x, i) => <td key={i}>{percent(x.ratio)} <span className="block text-xs text-mute sm:inline">n={x.n}</span> {x.n < (i === 2 ? settings.minOverallSamples : settings.minSegmentSamples) && <Badge tone="warn">sampel kurang</Badge>}</td>)}
                  <td className="hidden sm:table-cell">{percent(p.closingDays ? s.all.n / p.closingDays : null)}{s.excluded ? ` · ${s.excluded} anomali diabaikan` : ''}</td></tr>
              );
            })}
            <tr><td>{settings.checkpointTimes[2]}</td><td colSpan={3}>100% target harian</td><td className="hidden sm:table-cell" /></tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-mute">Median. Minimum sampel {settings.minSegmentSamples} per segmen, {settings.minOverallSamples} total.</p>
    </Card>
  );
}

export function TargetSettings() {
  const app = useApp();
  const business = app.data.settings.businessYear;
  const [year, setYear] = useState(business);
  const years = [...new Set([business - 1, business, business + 1, ...app.data.plans.map((p) => p.year)])].sort();
  const plan = app.metrics.planByYear.get(year);
  return (
    <div className="min-w-0 space-y-4">
      <Card title={`Target ${year}`} action={<select aria-label="Tahun target" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y}>{y}</option>)}</select>}>{plan ? <PlanDetail key={year} plan={plan} /> : <Empty>Belum ada target {year}.</Empty>}</Card>
      {app.isMaster && <Generator key={`g${year}`} year={year} />}
    </div>
  );
}
