'use client';
import { useApp } from './context';
import { Badge, Card, Growth, Link, Progress, cx, type Tone } from './ui';
import { fmtDateLong, yearOf } from '../lib/dates';
import { dayView } from '../lib/metrics';
import { percent, rupiahShort } from '../lib/format';

const reached = (value: number, nearPct: number): [Tone, string] => (value >= 1 ? ['good', '✓'] : value * 100 >= nearPct ? ['warn', '≈'] : ['bad', '↓']);

/** The three cumulative checkpoints of one business day, each against its own target and last year. */
export function CheckpointBoard({ date, className }: { date: string; className?: string }) {
  const app = useApp();
  const view = dayView(app.metrics, date);
  const { checkpointTimes: times, nearTargetPct } = app.data.settings;
  const today = date === app.today;
  return (
    <Card flush className={cx('flex flex-col', className)} title="Checkpoint" action={
      <Link to="tracker" params={{ date }} className="text-sm text-mute underline underline-offset-2 hover:text-forest">{fmtDateLong(date)}{today ? ' · hari ini' : ''}</Link>
    }>
      <ol className="grid flex-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {view.rows.map((r) => {
          const waiting = today && (view.latest === null || r.slot > view.latest);
          const [tone, mark] = r.achievement === null ? (['none', ''] as const) : reached(r.achievement, nearTargetPct);
          return (
            <li key={r.slot} className="flex min-w-0 flex-col px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="num text-sm font-semibold">{times[r.slot - 1]}{r.slot === 3 && <span className="ml-1.5 font-normal text-mute">Closing</span>}</span>
                {r.actual === null ? <Badge>{waiting ? 'Menunggu' : 'Belum diisi'}</Badge> : r.achievement !== null && <Badge tone={tone}>{mark} {percent(r.achievement)}</Badge>}
              </div>
              <div className={cx('num mt-3 text-2xl font-semibold tracking-tight', r.actual === null ? 'text-lineink' : 'text-ink')}>{r.actual === null ? '—' : rupiahShort(r.actual)}</div>
              <div className="mt-3"><Progress value={r.achievement} label={`Capaian ${times[r.slot - 1]}`} /></div>
              <dl className="num mt-3 space-y-1 text-xs text-mute">
                <div className="flex justify-between gap-2"><dt>Target{r.pacing.provisional ? ' *' : ''}</dt><dd className="text-ink">{rupiahShort(r.target)}</dd></div>
                <div className="flex justify-between gap-2"><dt>{yearOf(date) - 1}</dt><dd className="text-ink">{rupiahShort(r.lastYear)}</dd></div>
                <div className="flex justify-between gap-2"><dt>YoY</dt><dd><Growth value={r.growth} /></dd></div>
              </dl>
            </li>
          );
        })}
      </ol>
      {view.rows.some((r) => r.pacing.provisional) && <p className="border-t border-line px-5 py-2 text-xs text-mute">* provisional</p>}
    </Card>
  );
}
