'use client';
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { useApp, type Page, type Params } from './context';
import { NA, percent, rupiahShort, signedPercent } from '../lib/format';
import type { DayStatus } from '../lib/metrics';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** The one card used everywhere: hairline border, no shadow, optional titled header. */
export function Card({ title, action, children, className, flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cx('min-w-0 overflow-hidden rounded-xl border border-line bg-card', className)}>
      {(title || action) && <SectionBar title={title} action={action} />}
      {flush ? children : <div className="p-4 sm:p-6">{children}</div>}
    </section>
  );
}

export function SectionBar({ title, action, className }: { title?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <header className={cx('flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:px-6', className)}>
      <h2 className="font-display text-lg leading-snug text-forest">{title}</h2>
      {action}
    </header>
  );
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-4">
      <div className="min-w-0">
        <h1 className="font-display text-[1.75rem] leading-tight text-forest sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-mute">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export const Spinner = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={cx('size-4 shrink-0 animate-spin motion-reduce:animate-none', className)} fill="none" aria-hidden>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

const BUTTON = {
  primary: 'bg-forest text-white hover:bg-forestdeep active:bg-forestdeep',
  secondary: 'border border-line bg-card text-ink hover:border-lineink hover:bg-soft active:bg-nonebg',
};
export const buttonClass = (variant: keyof typeof BUTTON = 'primary', size: 'md' | 'lg' = 'md') =>
  cx(
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,border-color,transform] active:translate-y-px',
    'disabled:cursor-not-allowed disabled:opacity-40 disabled:active:translate-y-0',
    size === 'lg' ? 'min-h-13 px-6 text-base' : 'min-h-9 px-4 py-2 text-sm',
    BUTTON[variant],
  );

export function Button({ variant = 'primary', size, busy, className, children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON; size?: 'md' | 'lg'; busy?: boolean }) {
  return (
    <button type="button" {...props} disabled={disabled || busy} aria-busy={busy || undefined} className={cx(buttonClass(variant, size), busy && '!cursor-progress !opacity-70', className)}>
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Link({ to, params, children, className }: { to: Page; params?: Params; children: ReactNode; className?: string }) {
  const app = useApp();
  return (
    <a
      href={app.href(to, params)}
      className={className}
      onClick={(e: MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        app.go(to, params);
      }}
    >
      {children}
    </a>
  );
}

const TONES = {
  good: 'bg-goodbg text-good',
  warn: 'bg-warnbg text-warn',
  bad: 'bg-badbg text-bad',
  none: 'bg-nonebg text-mute',
};
export type Tone = keyof typeof TONES;

export const Badge = ({ tone = 'none', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', TONES[tone])}>{children}</span>
);

const EDGE: Record<Tone, string> = { good: 'border-l-good', warn: 'border-l-warn', bad: 'border-l-bad', none: 'border-l-mute' };

export const Notice = ({ tone = 'warn', children }: { tone?: Tone; children: ReactNode }) => (
  <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('rounded-lg border-l-[3px] px-4 py-3 text-sm', TONES[tone], EDGE[tone])}>{children}</div>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="rounded-lg border border-dashed border-lineink bg-tint px-4 py-8 text-center text-sm text-mute">{children}</div>
);

export function Growth({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return <span className={cx('text-mute', className)}>{NA}</span>;
  return (
    <span className={cx('num font-medium', value > 0 ? 'text-good' : value < 0 ? 'text-bad' : 'text-mute', className)}>
      {value > 0 ? '▲ ' : value < 0 ? '▼ ' : ''}{signedPercent(value)}
    </span>
  );
}

export const PACE_HINT = 'Penjualan dibanding target hari-hari yang sudah closing. Hari tanpa data tidak dihitung.';

/** Rupiah short of, or past, the target of the days closed so far; coloured like the day statuses. */
export function PaceGap({ gap, pace, className }: { gap: number | null; pace: number | null; className?: string }) {
  const { data } = useApp();
  if (gap === null || pace === null) return null;
  const color = pace >= 1 ? 'text-good' : pace * 100 >= data.settings.nearTargetPct ? 'text-warn' : 'text-bad';
  return <span className={cx('num font-medium', color, className)}>{gap === 0 ? 'pas target' : `${gap < 0 ? 'di bawah' : 'di atas'} target ${rupiahShort(Math.abs(gap))}`}</span>;
}

export function Progress({ value, label, marker, markerLabel }: { value: number | null; label: string; marker?: number | null; markerLabel?: string }) {
  const pct = value === null ? 0 : Math.min(value, 1) * 100;
  return (
    <div className="relative">
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-valuetext={percent(value)} className="h-2 overflow-hidden rounded-full bg-soft">
        <div className="h-full rounded-full bg-forest transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
      {marker !== null && marker !== undefined && marker < 1 && (
        <>
          <i className="absolute -top-1 h-4 w-0.5 bg-ink" style={{ left: `${marker * 100}%` }} />
          {markerLabel && <span className="absolute top-4 -translate-x-1/2 whitespace-nowrap text-[11px] text-mute" style={{ left: `${Math.min(Math.max(marker, 0.1), 0.9) * 100}%` }}>{markerLabel}</span>}
        </>
      )}
    </div>
  );
}

export const STATUS: Record<DayStatus, { label: string; short: string; tone: Tone; mark: string }> = {
  achieved: { label: 'Target tercapai', short: 'Tercapai', tone: 'good', mark: '✓' },
  near: { label: 'Mendekati target', short: 'Mendekati', tone: 'warn', mark: '≈' },
  below: { label: 'Jauh di bawah target', short: 'Di bawah', tone: 'bad', mark: '↓' },
  incomplete: { label: 'Data tidak lengkap', short: 'Tidak lengkap', tone: 'none', mark: '–' },
  future: { label: 'Belum berlangsung', short: '', tone: 'none', mark: '' },
};
export const toneClass = (t: Tone) => TONES[t];

export function Fact({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="eyebrow">{label}</div>
      <div className="num mt-1.5 text-lg font-semibold">{children}</div>
      {hint && <div className="num mt-0.5 text-xs text-mute">{hint}</div>}
    </div>
  );
}

/** Headline figure with its context on a footer strip. */
export function Kpi({ label, value, foot, children }: { label: string; value: ReactNode; foot?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card">
      <div className="flex-1 px-4 py-4 sm:px-5">
        <div className="eyebrow">{label}</div>
        <div className="num mt-2 text-2xl font-semibold tracking-tight sm:text-[1.7rem]">{value}</div>
        {children}
      </div>
      {foot && <div className="num border-t border-line bg-tint px-4 py-2.5 text-xs text-mute sm:px-5">{foot}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-xs font-medium text-mute">
      {label}
      <span className="flex flex-col font-normal text-ink">{children}</span>
      {hint && <span className="font-normal">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange(v: T): void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-lg border border-line bg-card p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className={cx('min-h-8 whitespace-nowrap rounded-md px-3 text-sm transition-colors', v === value ? 'bg-forest font-medium text-white' : 'text-mute hover:bg-soft hover:text-ink active:bg-nonebg')}>
          {text}
        </button>
      ))}
    </div>
  );
}
