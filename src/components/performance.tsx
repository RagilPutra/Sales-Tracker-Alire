'use client';
import { useState, type ReactNode } from 'react';
import { useApp } from './context';
import { Badge, Card, Empty, Growth, Kpi, Link, PageTitle, Segmented, STATUS, PaceGap, PACE_HINT } from './ui';
import { Chart, SERIES } from './charts';
import { availableYears } from './tracker';
import { MONTHS_SHORT, WEEKDAYS_SHORT, dayOf, fmtDate, makeDate, monthDates, monthOf, sameDateInYear, yearOf } from '../lib/dates';
import { countStatus, insights, lastClosingDate, monthCompare, monthPair, monthlyTable, rangeDates, ratio, runningTotals, trend, weekdayProfile, yearSummary, type Granularity, type MonthRow } from '../lib/metrics';
import { percent, rupiahShort } from '../lib/format';

export function Performance() {
  const app = useApp();
  const { metrics, today } = app;
  const years = availableYears(app);
  const [year, setYear] = useState(yearOf(today));
  const [compare, setCompare] = useState<number | null>(null);
  const [granularity, setGranularity] = useState<Granularity>('weekly');
  const last = lastClosingDate(metrics);
  const asOf = year < yearOf(today) ? makeDate(year, 12, 31) : last && yearOf(last) === year ? last : today;
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const from = range?.from ?? makeDate(year, 1, 1);
  const to = range?.to ?? (asOf < from ? from : asOf);
  const prior = compare !== null && compare < year ? compare : year - 1;

  const annual = yearSummary(metrics, year, asOf, prior);
  const months = monthlyTable(metrics, year, asOf, prior);
  const pairs = months.map((m) => monthPair(m, year, asOf));
  const points = trend(metrics, from, to, granularity);
  const info = insights(metrics, from, to);
  const week = weekdayProfile(metrics, from, to, year - prior);
  const totals = runningTotals(metrics, year, prior, asOf);
  const label = (p: { key: string; from: string }) =>
    granularity === 'monthly' ? `${MONTHS_SHORT[monthOf(p.from) - 1]} ${String(yearOf(p.from)).slice(2)}` : `${dayOf(p.from)} ${MONTHS_SHORT[monthOf(p.from) - 1]}`;
  const earlier = years.filter((y) => y < year);

  const shown = months.filter((m) => makeDate(year, m.month, 1) <= asOf);
  const shownTarget = shown.every((m) => m.target !== null) ? shown.reduce((sum, m) => sum + m.target!, 0) : null;

  const dayStat = (title: string, x: { date: string; value: number } | null) => {
    const note = x ? app.data.notes.get(x.date)?.text : undefined;
    return (
      <Stat label={title} value={rupiahShort(x?.value)}>
        {x && <Link to="tracker" params={{ date: x.date }} className="underline">{fmtDate(x.date)}</Link>}
        {note && <span className="mt-0.5 block text-ink [overflow-wrap:anywhere]">{note}</span>}
      </Stat>
    );
  };

  return (
    <div className="min-w-0 space-y-5">
      <PageTitle title="Performance" subtitle={`${year} dibanding ${prior}`}
        action={
          <div className="flex items-center gap-2 text-sm text-mute">
            <select aria-label="Tahun" value={year} onChange={(e) => { setYear(Number(e.target.value)); setRange(null); setCompare(null); }}>{years.map((y) => <option key={y}>{y}</option>)}</select>
            vs
            <select aria-label="Bandingkan dengan" value={prior} onChange={(e) => setCompare(Number(e.target.value))}>{(earlier.length ? earlier : [year - 1]).map((y) => <option key={y}>{y}</option>)}</select>
          </div>
        } />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Kpi label={`Total ${year}`} value={<span className="text-forest">{rupiahShort(annual.total)}</span>} foot={`s.d. ${fmtDate(asOf)}`} />
        <Kpi label={`Target ${year}`} value={rupiahShort(annual.target)} foot={`Sisa ${rupiahShort(annual.remaining)}`} />
        <Kpi label={`Target s.d. ${dayOf(asOf)} ${MONTHS_SHORT[monthOf(asOf) - 1]}`} value={<span title={PACE_HINT}>{percent(annual.pace)}</span>} foot={`Setahun penuh: ${percent(annual.achievement)}`}>
          <PaceGap gap={annual.paceGap} pace={annual.pace} className="mt-1 block text-sm" />
        </Kpi>
        <Kpi label={`YoY vs ${prior}`} value={<Growth value={annual.yoy} />} foot={`${prior}: ${rupiahShort(annual.matchedPrevious)} (periode sama)`} />
      </div>

      <Card flush title="Penjualan bulanan">
        <div className="px-4 py-4 sm:px-6">
          <Chart noTable title={`Penjualan bulanan ${prior} dan ${year}`} height={260} labels={months.map((m, i) => MONTHS_SHORT[m.month - 1] + (pairs[i]!.partial ? '*' : ''))} series={[
            { name: String(prior), color: SERIES.previous, kind: 'bar', values: pairs.map((p) => p.previous) },
            { name: String(year), color: SERIES.current, kind: 'bar', values: pairs.map((p) => p.current) },
            { name: 'Target', color: SERIES.target, kind: 'line', dashed: true, values: months.map((m) => m.target) },
          ]} />
          {pairs.some((p) => p.partial) && <p className="mt-1 text-xs text-mute">* s.d. {fmtDate(asOf)}</p>}
        </div>
        <div className="overflow-x-auto">
          <table className="compact ruled">
            <thead><tr><th>Bulan</th><th>{prior}</th><th>{year}</th><th className="hidden sm:table-cell">Target</th><th className="hidden sm:table-cell">Capaian</th><th>YoY</th><th className="hidden lg:table-cell">MoM</th></tr></thead>
            <tbody className="num">
              {shown.map((m) => (
                <tr key={m.month}><td>{MONTHS_SHORT[m.month - 1]}{pairs[m.month - 1]!.partial ? '*' : ''}{m.missingDays > 0 && <span className="ml-1.5" title={`${m.missingDays} hari tidak lengkap`}><Badge tone="warn">{m.missingDays}<span className="hidden sm:inline">&nbsp;tidak lengkap</span></Badge></span>}</td><td className="text-mute">{rupiahShort(pairs[m.month - 1]!.previous)}</td><td className="font-medium">{rupiahShort(m.total)}</td><td className="hidden sm:table-cell">{rupiahShort(m.target)}</td><td className="hidden sm:table-cell">{percent(m.achievement)}</td><td><Growth value={m.yoy} /></td><td className="hidden lg:table-cell"><Growth value={monthCompare(metrics, year, m.month, asOf).change} /></td></tr>
              ))}
            </tbody>
            {shown.length > 0 && (
              <tfoot className="num">
                <tr><td>Total</td><td>{rupiahShort(annual.matchedPrevious)}</td><td>{rupiahShort(annual.total)}</td><td className="hidden sm:table-cell">{rupiahShort(shownTarget)}</td><td className="hidden sm:table-cell">{percent(ratio(annual.total, shownTarget))}</td><td><Growth value={annual.yoy} /></td><td className="hidden lg:table-cell" /></tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3" title="Perjalanan tahunan">
          <Chart noTable title={`Penjualan kumulatif ${prior}, ${year} dan target`} height={270}
            labels={totals.map((t) => fmtDate(t.date))}
            ticks={totals.map((t) => (dayOf(t.date) === 1 ? MONTHS_SHORT[monthOf(t.date) - 1]! : ''))}
            series={[
              { name: String(prior), color: SERIES.previous, kind: 'line', values: totals.map((t) => t.previous) },
              { name: String(year), color: SERIES.current, kind: 'line', values: totals.map((t) => t.current) },
              { name: 'Target', color: SERIES.target, kind: 'line', dashed: true, values: totals.map((t) => t.target) },
            ]} />
          <p className="mt-2 text-xs text-mute">Kumulatif dari hari yang tercatat.{annual.missingDays > 0 && ` ${annual.missingDays} hari ${year} belum lengkap, belum ikut dijumlah.`}</p>
        </Card>
        <TargetOutcome className="xl:col-span-2" year={year} months={shown} />
      </div>

      <Card flush title="Analisis" action={
        <div className="flex max-w-full flex-wrap items-center gap-2 text-sm text-mute">
          <input type="date" aria-label="Dari tanggal" value={from} max={to} onChange={(e) => e.target.value && setRange({ from: e.target.value, to })} />
          –
          <input type="date" aria-label="Sampai tanggal" value={to} min={from} onChange={(e) => e.target.value && setRange({ from, to: e.target.value })} />
        </div>}>
        {info.recorded === 0 ? <div className="p-4"><Empty>Belum ada data.</Empty></div> : (
          <>
            {/* The 1px gap over a line-coloured background draws the dividers between cells. */}
            <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3">
              {dayStat('Hari terbaik', info.highest)}
              {dayStat('Hari terendah', info.lowest)}
              <Stat label="Hari capai / di bawah target" value={<><span className="text-good">{info.daysAchieved}</span> <span className="text-mute">/</span> <span className="text-bad">{info.daysBelow}</span></>} />
              <Stat label="Rata-rata harian" value={rupiahShort(info.average)}>{info.recorded} dari {rangeDates(from, to).length} hari</Stat>
              <Stat label="Rata-rata hari kerja" value={rupiahShort(info.weekdayAverage)}>{info.weekdayCount} hari</Stat>
              <Stat label="Rata-rata akhir pekan" value={rupiahShort(info.weekendAverage)}>{info.weekendCount} hari</Stat>
            </div>
            <div className="grid grid-cols-1 divide-y divide-line border-t border-line xl:grid-cols-2 xl:divide-x xl:divide-y-0">
              <div className="min-w-0 px-4 py-5 sm:px-6">
                <h3 className="mb-3 flex min-h-10 items-center font-display text-base text-forest">Rata-rata per hari dalam seminggu</h3>
                <Chart title="Rata-rata penjualan per hari dalam seminggu" height={240} labels={week.map((w) => WEEKDAYS_SHORT[w.weekday]!)} series={[
                  { name: String(yearOf(from) - (year - prior)), color: SERIES.previous, kind: 'bar', values: week.map((w) => w.previous) },
                  { name: String(yearOf(from)), color: SERIES.current, kind: 'bar', values: week.map((w) => w.current) },
                ]} />
              </div>
              <div className="min-w-0 px-4 py-5 sm:px-6">
                <div className="mb-3 flex min-h-10 flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base text-forest">Tren pertumbuhan</h3>
                  <Segmented<Granularity> label="Satuan tren" value={granularity} onChange={setGranularity} options={[['daily', 'Harian'], ['weekly', 'Mingguan'], ['monthly', 'Bulanan']]} />
                </div>
                <Chart title="Tren penjualan" height={240} labels={points.map(label)} series={[
                  ...(granularity === 'daily'
                    ? [{ name: String(prior), color: SERIES.previous, kind: 'line' as const, values: points.map((p) => { const d = sameDateInYear(p.from, yearOf(p.from) - (year - prior)); return d ? (metrics.records.get(d)?.closing ?? null) : null; }) }]
                    : []),
                  { name: String(year), color: SERIES.current, kind: granularity === 'daily' ? 'line' : 'bar', values: points.map((p) => p.actual) },
                  { name: 'Target', color: SERIES.target, kind: 'line', dashed: true, values: points.map((p) => p.target) },
                ]} />
                {granularity !== 'daily' && points.some((p) => p.recorded < p.days) && <p className="mt-1 text-xs text-mute">Ada periode dengan data tidak lengkap.</p>}
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

const OUTCOMES = [['achieved', 'bg-good'], ['near', 'bg-[#d3a344]'], ['below', 'bg-[#a9594f]'], ['incomplete', 'bg-lineink']] as const;

/** One bar per month showing how its days turned out against target. */
function TargetOutcome({ year, months, className }: { year: number; months: MonthRow[]; className?: string }) {
  const { metrics } = useApp();
  const planned = metrics.planByYear.has(year);
  return (
    <Card className={className} title="Capaian target">
      {!planned || !months.length ? <Empty>Belum ada target {year}.</Empty> : (
        <>
          <div className="eyebrow mb-3 flex justify-between"><span>Hasil harian</span><span title={PACE_HINT}>vs target hari terisi</span></div>
          <ul className="space-y-3">
            {months.map((m) => {
              const count = countStatus(metrics, monthDates(year, m.month));
              const text = OUTCOMES.map(([k]) => `${STATUS[k].short} ${count[k]}`).join(', ');
              return (
                <li key={m.month} className="num flex items-center gap-3 text-sm">
                  <span className="w-8 shrink-0 text-mute">{MONTHS_SHORT[m.month - 1]}</span>
                  <span role="img" aria-label={`${MONTHS_SHORT[m.month - 1]}: ${text}`} title={text} className="flex h-5 min-w-0 flex-1 gap-0.5 overflow-hidden rounded">
                    {OUTCOMES.map(([k, color]) => count[k] > 0 && <i key={k} className={`grid place-items-center overflow-hidden text-[10px] font-semibold not-italic ${color} ${k === 'achieved' || k === 'below' ? 'text-white' : 'text-ink'}`} style={{ flexGrow: count[k], flexBasis: 0 }}>{count[k]}</i>)}
                  </span>
                  <span className="w-14 shrink-0 text-right font-medium">{percent(m.pace)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-mute">
            {OUTCOMES.map(([k, color]) => <span key={k} className="inline-flex items-center gap-1.5"><i className={`inline-block size-3 rounded-sm ${color}`} />{STATUS[k].short}</span>)}
          </div>
        </>
      )}
    </Card>
  );
}

function Stat({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-w-0 bg-card px-4 py-4 sm:px-6">
      <div className="eyebrow">{label}</div>
      <div className="num mt-1.5 text-xl font-semibold">{value}</div>
      {children && <div className="mt-1 text-xs text-mute">{children}</div>}
    </div>
  );
}
