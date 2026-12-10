'use client';
import { Fragment } from 'react';
import { useApp } from './context';
import { Badge, Growth, STATUS, cx } from './ui';
import { WEEKDAYS, WEEKDAYS_SHORT, dayOf, fmtDate, monthOf, weekday, yearOf, MONTHS_SHORT } from '../lib/dates';
import { dayView, ratio } from '../lib/metrics';
import { percent, rupiah, rupiahShort } from '../lib/format';

/** Full amount on wide screens, short amount below that. */
const Money = ({ value }: { value: number | null | undefined }) => (
  <>
    <span className="xl:hidden">{rupiahShort(value)}</span>
    <span className="hidden xl:inline">{rupiah(value)}</span>
  </>
);

function Checkpoints({ date }: { date: string }) {
  const { metrics, data } = useApp();
  const v = dayView(metrics, date);
  const year = yearOf(date);
  return (
    <div className="max-w-xl">
      <table className="compact">
        <thead><tr><th>Jam</th><th>{year - 1}</th><th>{year}</th><th>Target</th><th>YoY</th></tr></thead>
        <tbody className="num">
          {v.rows.map((r) => (
            <tr key={r.slot}><td>{data.settings.checkpointTimes[r.slot - 1]}</td><td>{rupiahShort(r.lastYear)}</td><td className="font-medium">{rupiahShort(r.actual)}</td><td>{rupiahShort(r.target)}{r.pacing.provisional ? ' *' : ''}</td><td><Growth value={r.growth} /></td></tr>
          ))}
        </tbody>
      </table>
      {v.rows.some((r) => r.pacing.provisional) && <p className="mt-1 text-xs text-mute">* provisional</p>}
      {v.rows.map((r) => v.record?.checkpoints[r.slot]?.decreaseReason && <p key={r.slot} className="mt-1 whitespace-normal text-xs text-warn">Koreksi {data.settings.checkpointTimes[r.slot - 1]}: {v.record.checkpoints[r.slot]!.decreaseReason}</p>)}
    </div>
  );
}

/** One row per date: day name in its own column, weekends tinted, last year always to the left. */
export function DayTable({ dates, onPick, selected, expanded }: { dates: string[]; onPick(date: string): void; selected?: string; expanded?: string | null }) {
  const { metrics, data } = useApp();
  const year = dates.length ? yearOf(dates[0]!) : null;
  const sameYear = dates.every((d) => yearOf(d) === year);
  const wide = 'hidden sm:table-cell';
  return (
    <div className="overflow-x-auto">
      <table className="compact">
        <thead>
          <tr>
            <th>Tanggal</th><th>Hari</th>
            <th className={wide}>{sameYear && year ? year - 1 : 'Tahun lalu'}</th>
            <th>{sameYear && year ? year : 'Closing'}</th>
            <th className={wide}>Target</th><th>Capaian</th><th>YoY</th>
          </tr>
        </thead>
        <tbody className="num">
          {dates.map((date) => {
            const v = dayView(metrics, date);
            const closing = v.record?.closing ?? null;
            const day = weekday(date);
            const weekend = data.settings.weekendDays.includes(day);
            const open = expanded === date;
            const note = data.notes.get(date)?.text;
            // A day that has not started (or today before any entry) is blank, not "incomplete".
            const upcoming = date > metrics.today || (date === metrics.today && v.latest === null);
            return (
              <Fragment key={date}>
                <tr data-weekend={weekend || undefined} className={cx('cursor-pointer', weekend ? 'bg-weekend' : 'hover:bg-soft', selected === date && 'font-semibold', note && '[&>td]:!pb-1')} onClick={() => onPick(date)}>
                  <td>
                    <button type="button" aria-expanded={expanded === undefined ? undefined : open} className="text-left underline-offset-2 hover:underline">
                      <span className="sm:hidden">{dayOf(date)} {MONTHS_SHORT[monthOf(date) - 1]}</span>
                      <span className="hidden sm:inline">{fmtDate(date)}</span>
                    </button>
                  </td>
                  <td className={cx(weekend && 'font-medium text-weekendink')}><span className="sm:hidden">{WEEKDAYS_SHORT[day]}</span><span className="hidden sm:inline">{WEEKDAYS[day]}</span></td>
                  <td className={cx(wide, 'text-mute')}><Money value={v.lastYearClosing} /></td>
                  <td className="font-medium">{upcoming ? <span className="text-mute">—</span> : <Money value={closing} />}</td>
                  <td className={wide}><Money value={v.target?.dailyTarget} /></td>
                  <td>{upcoming ? null : closing === null ? <Badge><span className="leading-tight sm:whitespace-nowrap max-sm:whitespace-normal">Tidak lengkap</span></Badge> : <Badge tone={STATUS[v.status].tone}>{STATUS[v.status].mark} {percent(ratio(closing, v.target?.dailyTarget ?? null))}</Badge>}</td>
                  <td>{upcoming ? null : <Growth value={v.isFinal ? v.yoy : null} />}</td>
                </tr>
                {note && (
                  <tr data-note className={cx('cursor-pointer', weekend && 'bg-weekend')} onClick={() => onPick(date)}>
                    <td colSpan={7} className="!whitespace-normal !border-t-0 !pt-0 text-xs font-normal text-mute [overflow-wrap:anywhere]">Catatan: <span className="text-ink">{note}</span></td>
                  </tr>
                )}
                {open && <tr><td colSpan={7} className="bg-paper !p-1 sm:!p-3"><Checkpoints date={date} /></td></tr>}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
