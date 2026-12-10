'use client';
import { useApp } from './context';
import { Badge, Card, Fact, Growth, Link, PageTitle, STATUS, buttonClass, cx, toneClass } from './ui';
import { DayTable } from './day-table';
import { MONTHS, WEEKDAYS, WEEKDAYS_SHORT, dayOf, fmtDate, fmtDateLong, isValidDate, monthDates, monthOf, weekday, yearOf } from '../lib/dates';
import { countStatus, dayStatus, dayView, lastClosingDate, latestSlot, monthSummary, ratio, valueAt } from '../lib/metrics';
import { percent, rupiah, rupiahShort } from '../lib/format';

export function availableYears(app: ReturnType<typeof useApp>): number[] {
  const years = new Set<number>([yearOf(app.today), app.data.settings.businessYear]);
  for (const d of app.data.records.keys()) years.add(yearOf(d));
  for (const p of app.data.plans) years.add(p.year);
  return [...years].sort((a, b) => b - a);
}

function Detail({ date, className }: { date: string; className?: string }) {
  const app = useApp();
  const v = dayView(app.metrics, date);
  const times = app.data.settings.checkpointTimes;
  const year = yearOf(date);
  const note = app.data.notes.get(date)?.text;
  return (
    <Card flush className={className} title={fmtDateLong(date)} action={
      <div className="flex items-center gap-2">
        {v.status !== 'future' && (v.isFinal && !v.target ? <Badge>Tanpa target</Badge> : <Badge tone={STATUS[v.status].tone}>{STATUS[v.status].short}</Badge>)}
        {app.canEdit && date <= app.today && <Link to="input" params={{ date }} className={buttonClass('secondary')}>Edit</Link>}
      </div>}>
      <div className="grid grid-cols-3 divide-x divide-line border-b border-line [&>*]:px-3 [&>*]:py-4 sm:[&>*]:px-5">
        <Fact label={v.isFinal ? 'Closing' : 'Terakhir'}>{rupiahShort(v.actual)}</Fact>
        <Fact label={`Target${v.target && v.target.source !== 'historical' ? ' (estimasi)' : ''}`} hint={v.achievement === null ? undefined : percent(v.achievement)}>{rupiahShort(v.target?.dailyTarget)}</Fact>
        <Fact label="YoY" hint={`${year - 1}: ${rupiahShort(v.lastYearClosing)}`}><Growth value={v.yoy} /></Fact>
      </div>
      <div className="p-4 sm:p-5">
        {note && <p className="mb-4 rounded-lg bg-soft px-3 py-2.5 text-sm [overflow-wrap:anywhere]"><span className="text-mute">Catatan:</span> {note}</p>}
        <div className="overflow-x-auto">
          <table className="compact">
            <thead><tr><th>Jam</th><th>{year - 1}</th><th>{year}</th><th>YoY</th><th>Target</th></tr></thead>
            <tbody className="num">
              {v.rows.map((r) => (
                <tr key={r.slot}><td>{times[r.slot - 1]}</td><td className="text-mute">{rupiahShort(r.lastYear)}</td><td className="font-medium">{rupiahShort(r.actual)}{r.slot > 1 && r.increment !== null && <div className="text-xs font-normal text-mute" title="Tambahan sejak checkpoint sebelumnya">{r.increment >= 0 ? '+' : ''}{rupiahShort(r.increment)}</div>}</td><td><Growth value={r.growth} /></td><td>{rupiahShort(r.target)}{r.pacing.provisional ? ' *' : ''}</td></tr>
              ))}
            </tbody>
          </table>
          {v.rows.some((r) => r.pacing.provisional) && <p className="mt-1 text-xs text-mute">* provisional</p>}
        </div>
        <p className="num mt-4 border-t border-line pt-3 text-xs text-mute">Rata-rata {WEEKDAYS[weekday(date)]}, {MONTHS[v.weekdayAverage.month - 1]} {v.weekdayAverage.year}: <strong className="text-ink">{rupiahShort(v.weekdayAverage.value)}</strong></p>
      </div>
    </Card>
  );
}

/** Month totals above the calendar: what was sold and how the days turned out. */
function MonthStrip({ year, month }: { year: number; month: number }) {
  const { metrics, today } = useApp();
  // Closed days only, so the total matches the Overview.
  const s = monthSummary(metrics, year, month, lastClosingDate(metrics) ?? today);
  const count = countStatus(metrics, monthDates(year, month));
  const cell = 'min-w-0 bg-card px-4 py-3.5';
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4 lg:grid-cols-6">
      <div className={cx(cell, 'col-span-2 sm:col-span-4 lg:col-span-2')}>
        <div className="eyebrow">Total {MONTHS[month - 1]}</div>
        <div className="num mt-1 text-2xl font-semibold tracking-tight text-forest">{rupiahShort(s.total)}</div>
        <div className="num text-xs text-mute">{s.target === null ? 'Tanpa target' : `${percent(ratio(s.total, s.target))} dari target ${rupiahShort(s.target)}`}</div>
      </div>
      {/* A year without targets (the baseline) has nothing to score, only days recorded or not. */}
      {s.target === null ? ([['Tercatat', s.closedDays], ['Tanpa data', s.missingDays]] as const).map(([label, n]) => (
        <div key={label} className={cx(cell, 'sm:col-span-2')}>
          <div className="eyebrow">{label}</div>
          <div className="num mt-1 text-2xl font-semibold">{n}</div>
          <div className="text-xs text-mute">hari</div>
        </div>
      )) : (['achieved', 'near', 'below', 'incomplete'] as const).map((k) => (
        <div key={k} className={cell}>
          <div className="eyebrow flex items-center gap-1.5"><i className={cx('inline-block size-2.5 shrink-0 rounded-sm border border-black/5', toneClass(STATUS[k].tone), k === 'incomplete' && '!bg-lineink')} /><span className="truncate">{STATUS[k].short}</span></div>
          <div className="num mt-1 text-2xl font-semibold">{count[k]}</div>
          <div className="text-xs text-mute">hari</div>
        </div>
      ))}
    </div>
  );
}

export function Tracker() {
  const app = useApp();
  const { metrics, data, today } = app;
  const requested = app.params.date && isValidDate(app.params.date) ? app.params.date : null;
  const year = Number(app.params.year) || (requested ? yearOf(requested) : yearOf(today));
  const month = Number(app.params.month) || (requested ? monthOf(requested) : monthOf(today));
  const dates = monthDates(year, month);
  const selected = requested && yearOf(requested) === year && monthOf(requested) === month ? requested : dates.includes(today) ? today : dates[0]!;
  const offset = (weekday(dates[0]!) + 6) % 7;
  const open = (date: string) => {
    app.go('tracker', { date });
    // Below the two-column layout the detail sits under the calendar, so bring it into view.
    if (window.innerWidth < 1280) setTimeout(() => document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const setPeriod = (y: number, m: number) => app.go('tracker', { year: String(y), month: String(m) });
  const step = (n: number) => { const d = new Date(Date.UTC(year, month - 1 + n, 1)); setPeriod(d.getUTCFullYear(), d.getUTCMonth() + 1); };
  const arrow = 'grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-card hover:border-lineink hover:bg-soft active:bg-nonebg';

  return (
    <div className="min-w-0 space-y-5">
      <PageTitle title="Tracker" subtitle={`${MONTHS[month - 1]} ${year}`}
        action={
          <div className="flex gap-2">
            <button type="button" aria-label="Bulan sebelumnya" className={arrow} onClick={() => step(-1)}>‹</button>
            <select aria-label="Bulan" value={month} onChange={(e) => setPeriod(year, Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
            <select aria-label="Tahun" value={year} onChange={(e) => setPeriod(Number(e.target.value), month)}>{[...new Set([year, ...availableYears(app)])].sort((a, b) => b - a).map((y) => <option key={y}>{y}</option>)}</select>
            <button type="button" aria-label="Bulan berikutnya" className={arrow} onClick={() => step(1)}>›</button>
          </div>
        } />
      <MonthStrip year={year} month={month} />
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <Card title="Kalender">
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className={cx('eyebrow rounded py-1 text-center !tracking-wider', data.settings.weekendDays.includes(d) && 'bg-weekend !text-weekendink')}>{WEEKDAYS_SHORT[d]}</div>)}
            {Array.from({ length: offset }, (_, i) => <div key={i} />)}
            {dates.map((date) => {
              const status = dayStatus(metrics, date);
              const r = data.records.get(date);
              const s = latestSlot(r);
              const value = s ? valueAt(r, s) : null;
              const note = data.notes.get(date)?.text;
              const target = metrics.targetByDate.get(date)?.dailyTarget ?? null;
              // A closed day in a year without targets (the baseline) is recorded, not missing.
              const untargeted = status === 'incomplete' && target === null && (r?.closing ?? null) !== null;
              const share = status === 'achieved' || status === 'near' || status === 'below' ? ratio(r?.closing ?? null, target) : null;
              return (
                <button key={date} type="button" onClick={() => open(date)} aria-pressed={date === selected}
                  aria-label={`${fmtDate(date)}: ${untargeted ? 'Tanpa target' : STATUS[status].label}${value === null ? '' : ', ' + rupiah(value)}${note ? ', catatan: ' + note : ''}`}
                  title={note}
                  className={cx('flex min-h-14 min-w-0 flex-col items-start justify-between rounded-lg border p-1.5 text-left transition-[box-shadow,filter] hover:brightness-[0.97] active:brightness-95 sm:min-h-20 sm:p-2',
                    status === 'future' ? 'border-dashed border-line bg-card text-mute' : untargeted ? 'border-line bg-tint' : cx('border-transparent', toneClass(STATUS[status].tone)),
                    date === selected && '!border-solid !border-forest shadow-[0_0_0_1px_var(--color-forest)]')}>
                  <span className="flex w-full justify-between text-xs font-semibold"><span className={cx(date === today && 'underline decoration-2 underline-offset-4')}>{dayOf(date)}{note && <i data-dot className="ml-1 inline-block size-1.5 rounded-full bg-ink align-middle" />}</span><span aria-hidden>{untargeted ? '' : STATUS[status].mark}</span></span>
                  <span className="num hidden w-full sm:block">
                    <span className="block truncate text-xs font-medium text-ink">{value === null ? '' : rupiahShort(value).replace('Rp', '')}</span>
                    {share !== null && <span className="block text-[11px]">{percent(share)}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-mute">
            {([['good', '✓ Tercapai ≥100%'], ['warn', `≈ Mendekati ≥${data.settings.nearTargetPct}%`], ['bad', `↓ Di bawah ${data.settings.nearTargetPct}%`], ['none', '– Tidak lengkap']] as const).map(([tone, text]) => (
              <span key={tone} className="inline-flex items-center gap-1.5"><i className={cx('inline-block size-3 rounded-sm border border-black/5', toneClass(tone), tone === 'none' && '!bg-lineink')} />{text}</span>
            ))}
            <span className="inline-flex items-center gap-1.5"><i className="inline-block size-1.5 rounded-full bg-ink" />Ada catatan</span>
          </div>
        </Card>
        <div id="detail" className="min-w-0 scroll-mt-4"><Detail date={selected} /></div>
      </div>
      <Card title={`Harian · ${MONTHS[month - 1]} ${year}`}>
        <DayTable dates={dates} selected={selected} onPick={(d) => { app.go('tracker', { date: d }); setTimeout(() => document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }} />
      </Card>
    </div>
  );
}
