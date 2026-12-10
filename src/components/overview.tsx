'use client';
import { Fragment, useState, type ReactNode } from 'react';
import { useApp } from './context';
import { Card, Empty, Growth, Link, Notice, PageTitle, Progress, buttonClass, PaceGap, PACE_HINT } from './ui';
import { Chart, SERIES } from './charts';
import { DayTable } from './day-table';
import { CheckpointBoard } from './checkpoint-board';
import { MONTHS, MONTHS_SHORT, dayOf, fmtDate, fmtDateLong, monthDates, monthOf, yearOf } from '../lib/dates';
import { incompleteDays, lastClosingDate, latestEntryDate, monthCompare, monthPair, monthSummary, monthlyTable, yearSummary, type MonthCompare, type PeriodSummary } from '../lib/metrics';
import { percent, rupiah, rupiahShort } from '../lib/format';

function Compare({ label, value, against }: { label: string; value: number | null; against: string }) {
  return (
    <div className="min-w-0 flex-1 py-3 pr-4">
      <div className="eyebrow">{label}</div>
      <Growth value={value} className="mt-1 block text-xl" />
      <div className="mt-0.5 text-xs text-mute">{against}</div>
    </div>
  );
}

const SHOWN_GAPS = 6;

function Incomplete() {
  const { metrics, data, canEdit } = useApp();
  const [all, setAll] = useState(false);
  const gaps = incompleteDays(metrics);
  if (!gaps.length) return null;
  const hidden = all ? 0 : Math.max(gaps.length - SHOWN_GAPS, 0);
  return (
    <Notice>
      <strong>Data sales tidak lengkap:</strong>{' '}
      {hidden > 0 && <><button type="button" className="underline" onClick={() => setAll(true)}>{hidden} tanggal sebelumnya</button>, </>}
      {gaps.slice(hidden).map((g, i) => {
        const hint = `Belum diisi: ${g.missing.map((s) => data.settings.checkpointTimes[s - 1]).join(', ')}`;
        return (
          <Fragment key={g.date}>
            {i > 0 && ', '}
            {canEdit ? <Link to="input" params={{ date: g.date }} className="whitespace-nowrap font-medium underline"><span title={hint}>{fmtDate(g.date)}</span></Link> : <span className="whitespace-nowrap" title={hint}>{fmtDate(g.date)}</span>}
          </Fragment>
        );
      })}
    </Notice>
  );
}

function Period({ title, range, until, full, summary: s, children }: { title: string; range: string; until: string; full: string; summary: PeriodSummary; children: ReactNode }) {
  return (
    <Card flush className="flex flex-col" title={title} action={<span className="num eyebrow">{range}</span>}>
      <div className="flex-1 px-4 pt-5 sm:px-6">
        <div className="eyebrow">Total penjualan</div>
        <div className="num mt-1.5 text-3xl font-semibold tracking-tight text-forest sm:text-[2.6rem] sm:leading-tight">{s.total === null ? '—' : rupiah(s.total)}</div>
        <div className="num mt-3 flex divide-x divide-line border-t border-line [&>*+*]:pl-4">{children}</div>
      </div>
      <div className="border-t border-line bg-tint px-4 py-4 sm:px-6">
        <div className="num flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1" title={PACE_HINT}>
          <span className="text-sm text-mute">Target s.d. {until}: <strong className="ml-0.5 text-xl text-ink">{percent(s.pace)}</strong></span>
          <PaceGap gap={s.paceGap} pace={s.pace} className="text-sm" />
        </div>
        <div className="num mb-2 mt-2 text-xs text-mute">Target {full} penuh: <strong className="text-ink">{percent(s.achievement)}</strong> dari {rupiahShort(s.target)}</div>
        <Progress value={s.achievement} label={`Pencapaian ${title}`} />
      </div>
    </Card>
  );
}

/** Weekday and weekend daily averages, each drawn as this month over last month. */
function Averages({ compare: c, month, previous }: { compare: MonthCompare; month: string; previous: string }) {
  const rows = [['Hari kerja', c.weekday], ['Akhir pekan', c.weekend]] as const;
  const max = Math.max(1, ...rows.flatMap(([, x]) => [x.current ?? 0, x.previous ?? 0]));
  return (
    <Card title="Rata-rata per hari" action={<span className="eyebrow">MoM</span>}>
      <div className="num space-y-6">
        {rows.map(([label, x]) => (
          <div key={label}>
            <div className="eyebrow">{label}</div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3"><span className="text-2xl font-semibold tracking-tight">{rupiahShort(x.current)}</span><Growth value={x.change} /></div>
            <div className="mt-2 space-y-1.5 text-xs text-mute">
              {([[month, x.current, 'bg-forest'], [previous, x.previous, 'bg-sage']] as const).map(([name, v, color]) => (
                <div key={name} className="flex items-center gap-2">
                  <span className="w-7">{name}</span>
                  <span className="h-2 flex-1"><i className={`block h-full rounded-r ${color}`} style={{ width: `${((v ?? 0) / max) * 100}%` }} /></span>
                  <span className="w-16 text-right">{rupiahShort(v)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function Overview() {
  const app = useApp();
  const { metrics } = app;
  const [expanded, setExpanded] = useState<string | null>(null);
  const asOf = lastClosingDate(metrics);

  if (!asOf) {
    return (
      <div className="space-y-5">
        <PageTitle title="Overview" />
        {latestEntryDate(metrics) && <CheckpointBoard date={latestEntryDate(metrics)!} />}
        <Empty>
          {app.isMaster ? (
            <>Belum ada data penjualan. Mulai dengan <Link to="settings" params={{ tab: 'history' }} className="font-medium underline">impor data tahun lalu</Link>, lalu buat target di Settings → Target tahunan.</>
          ) : (
            <>Belum ada data closing. {app.canEdit && <Link to="input" className="font-medium underline">Input penjualan</Link>}</>
          )}
        </Empty>
      </div>
    );
  }

  const year = yearOf(asOf);
  const month = monthOf(asOf);
  const mtd = monthSummary(metrics, year, month, asOf);
  const ytd = yearSummary(metrics, year, asOf);
  const mom = monthCompare(metrics, year, month, asOf);
  const months = monthlyTable(metrics, year, asOf);
  const pairs = months.map((m) => monthPair(m, year, asOf));
  const short = MONTHS_SHORT[month - 1]!;
  const prevShort = MONTHS_SHORT[mom.prevMonth - 1]!;
  const range = `1–${dayOf(asOf)} ${short}`;

  return (
    <div className="min-w-0 space-y-5">
      <PageTitle title="Overview" subtitle={`Data update terakhir: ${fmtDateLong(asOf)}`}
        action={app.canEdit && <Link to="input" className={buttonClass()}>Input penjualan</Link>} />
      <Incomplete />
      {!metrics.planByYear.has(year) && (
        <Notice>Target {year} belum dibuat. {app.isMaster && <Link to="settings" params={{ tab: 'target' }} className="font-medium underline">Buat target</Link>}</Notice>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Period title={`${MONTHS[month - 1]} ${year}`} range={range} until={`${dayOf(asOf)} ${short}`} full={MONTHS[month - 1]!} summary={mtd}>
          <Compare label="MoM" against={mom.complete ? `vs ${prevShort} ${mom.prevYear}` : `vs 1–${mom.toDay} ${prevShort}`} value={mom.change} />
          <Compare label="YoY" against={mom.complete ? `vs ${short} ${year - 1}` : `vs ${range} ${year - 1}`} value={mtd.yoy} />
        </Period>
        <Period title={`Tahun ${year}`} range={`1 Jan – ${dayOf(asOf)} ${short}`} until={`${dayOf(asOf)} ${short}`} full={String(year)} summary={ytd}>
          <Compare label="YoY" against={`vs periode sama ${year - 1}`} value={ytd.yoy} />
        </Period>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <CheckpointBoard date={latestEntryDate(metrics) ?? asOf} className="xl:col-span-2" />
        <Averages compare={mom} month={short} previous={prevShort} />
      </div>

      <Card title="Penjualan bulanan" action={<span className="num eyebrow">{year - 1} · {year} · Target</span>}>
        <Chart noTable title={`Penjualan bulanan ${year - 1} dan ${year}`} height={260} labels={months.map((m, i) => MONTHS_SHORT[m.month - 1] + (pairs[i]!.partial ? '*' : ''))} series={[
          { name: String(year - 1), color: SERIES.previous, kind: 'bar', values: pairs.map((p) => p.previous) },
          { name: String(year), color: SERIES.current, kind: 'bar', values: pairs.map((p) => p.current) },
          { name: 'Target', color: SERIES.target, kind: 'line', dashed: true, values: months.map((m) => m.target) },
        ]} />
        {pairs.some((p) => p.partial) && <p className="mt-1 text-xs text-mute">* {range}</p>}
      </Card>

      <Card title={`Harian · ${MONTHS[month - 1]} ${year}`} action={<Link to="tracker" params={{ year: String(year), month: String(month) }} className="text-sm text-mute underline underline-offset-2 hover:text-forest">Bulan lain</Link>}>
        <DayTable dates={monthDates(year, month)} expanded={expanded} onPick={(d) => setExpanded(expanded === d ? null : d)} />
        <p className="mt-3 text-xs text-mute">Klik tanggal untuk lihat checkpoint.</p>
      </Card>
    </div>
  );
}
