'use client';
// Small dependency-free SVG charts. Missing values are gaps: lines never bridge them.
import { useEffect, useRef, useState } from 'react';
import { rupiah, rupiahShort } from '../lib/format';

export const SERIES = { current: '#1f4d3a', previous: '#86a68f', target: '#252927' };
const GRID = '#ebe6dc', AXIS = '#636862';

export interface Series {
  name: string;
  color: string;
  values: (number | null)[];
  kind: 'line' | 'bar';
  dashed?: boolean;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(260, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(v));
  return [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((m) => m * step >= v)! * step;
}

export function Chart({ labels, series, height = 260, reference, title, noTable, ticks }: {
  noTable?: boolean;
  /** Axis text per position when the labels are too dense to thin out evenly; '' leaves a gap. */
  ticks?: string[];
  labels: string[];
  series: Series[];
  height?: number;
  reference?: { value: number; label: string } | null;
  title: string;
}) {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const left = 66, right = 12, top = 14, bottom = 28;
  const w = width - left - right, h = height - top - bottom;
  const noData = !reference && !series.some((s) => s.values.some((v) => v)); // axis labels would be meaningless
  const max = niceMax(Math.max(0, reference?.value ?? 0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))));
  const slot = w / Math.max(labels.length, 1);
  const x = (i: number) => left + slot * (i + 0.5);
  const y = (v: number) => top + h - (v / max) * h;
  const bars = series.filter((s) => s.kind === 'bar');
  const barW = Math.max(1, Math.min(24, (slot * 0.7) / Math.max(bars.length, 1)));
  // Every label when they all fit (weekdays, months); only crowded axes are thinned.
  const fitsAll = slot >= Math.max(0, ...labels.map((l) => l.length)) * 6.2 + 6;
  // A dozen months on a phone: initials (J F M A …) rather than dropping months; the tooltip keeps the full name.
  const initials = !fitsAll && labels.length <= 12 && slot >= 14 && !ticks;
  const every = fitsAll || initials ? 1 : Math.max(1, Math.ceil(labels.length / Math.floor(w / 56)));
  const short = (l: string) => (initials ? l.slice(0, 1) + (l.endsWith('*') ? '*' : '') : l);
  const gaps = ticks ? ticks.flatMap((t, i) => (t ? [i] : [])).map((i, k, a) => (k ? (i - a[k - 1]!) * slot : Infinity)) : [];
  const tickInitials = Boolean(ticks) && Math.min(...gaps) < 30;
  const path = (vals: (number | null)[]) =>
    vals.map((v, i) => (v === null ? '' : `${i === 0 || vals[i - 1] === null ? 'M' : 'L'}${x(i)},${y(v)}`)).join('');

  return (
    <figure>
      <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-mute">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-2">
            <svg width="18" height="8" aria-hidden>
              {s.kind === 'bar' ? <rect x="5" width="8" height="8" rx="2" fill={s.color} /> : <line x1="0" x2="18" y1="4" y2="4" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 3' : undefined} />}
            </svg>
            {s.name}
          </span>
        ))}
        {reference && <span className="num">··· {reference.label}: {rupiahShort(reference.value)}</span>}
      </div>
      <div ref={ref} className="relative w-full">
        <svg width={width} height={height} role="img" aria-label={title} className="block max-w-full" onMouseLeave={() => setHover(null)}>
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line x1={left} x2={width - right} y1={y(max * f)} y2={y(max * f)} stroke={GRID} />
              <text x={left - 8} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill={AXIS}>{noData ? '' : rupiahShort(max * f).replace(',0 ', ' ')}</text>
            </g>
          ))}
          {(ticks ?? labels).map((l, i) => ((ticks ? l : i % every === 0) ? <text key={i} x={x(i)} y={height - 8} textAnchor={ticks ? 'start' : 'middle'} fontSize="11" fill={AXIS}>{tickInitials ? l.slice(0, 1) : short(l)}</text> : null))}
          {reference && <line x1={left} x2={width - right} y1={y(reference.value)} y2={y(reference.value)} stroke={SERIES.target} strokeDasharray="1 4" strokeWidth="1.5" />}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={top} y2={top + h} stroke="#d3ccbd" />}
          {bars.map((s, k) =>
            s.values.map((v, i) => {
              if (v === null) return null;
              const bx = x(i) - (bars.length * barW) / 2 + k * barW + 1, bw = Math.max(1, barW - 2), by = y(v), bh = top + h - by;
              const r = Math.min(4, bw / 2, bh);
              return <path key={`${s.name}${i}`} fill={s.color} d={`M${bx},${top + h}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + bw - r}Q${bx + bw},${by} ${bx + bw},${by + r}V${top + h}Z`} />;
            }),
          )}
          {series.filter((s) => s.kind === 'line').map((s) => (
            <g key={s.name}>
              <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeDasharray={s.dashed ? '5 4' : undefined} />
              {s.values.map((v, i) => {
                const lonely = (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null;
                return v !== null && (labels.length <= 12 || lonely || hover === i) ? <circle key={i} cx={x(i)} cy={y(v)} r={s.dashed ? 3.5 : 4.5} fill={s.color} stroke="#fff" strokeWidth="2" /> : null;
              })}
            </g>
          ))}
          {labels.map((_, i) => <rect key={i} x={left + slot * i} y={top} width={slot} height={h} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />)}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-2 z-10 rounded-lg border border-line bg-card px-3 py-2 text-xs" style={x(hover) > width / 2 ? { right: width - x(hover) + 10 } : { left: x(hover) + 10 }}>
            <div className="mb-1 font-semibold">{labels[hover]}</div>
            {series.map((s) => (
              <div key={s.name} className="num flex items-center justify-between gap-4">
                <span className="flex items-center gap-1.5 text-mute"><i className="inline-block size-2 rounded-full" style={{ background: s.color }} />{s.name}</span>
                <span>{rupiah(s.values[hover] ?? null)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      {!noTable && <details className="mt-2 text-xs text-mute">
        <summary className="w-fit rounded hover:text-ink">Tabel</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="compact">
            <thead><tr><th>Periode</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
            <tbody>{labels.map((l, i) => <tr key={i}><td>{l}</td>{series.map((s) => <td key={s.name} className="num">{rupiah(s.values[i] ?? null)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>}
    </figure>
  );
}
