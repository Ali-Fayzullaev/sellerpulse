'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { niceTicks } from '@/lib/chart';

export interface BarDatum {
  key: string;
  /** Short axis label, e.g. "15 мар". */
  label: string;
  value: number;
}

interface Props {
  data: BarDatum[];
  /** Name of the measure, read by screen readers and shown in the tooltip. */
  name: string;
  format: (value: number) => string;
  /** Compact format for the Y axis. */
  formatAxis?: (value: number) => string;
  height?: number;
  variant?: 'bar' | 'alt';
}

const PAD = { top: 12, right: 8, bottom: 24, left: 52 };
const GAP = 2;
const RADIUS = 4;

/** Bar with rounded top corners only: the bottom stays anchored to the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0) return '';
  const r = Math.min(RADIUS, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function BarChart({
  data,
  name,
  format,
  formatAxis = format,
  height = 220,
  variant = 'bar',
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const max = Math.max(0, ...data.map((d) => d.value));
  const ticks = niceTicks(max);
  const top = ticks.at(-1) ?? 1;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const step = data.length ? plotW / data.length : 0;
  const barW = Math.max(1, Math.min(52, step - Math.max(GAP, step * 0.28)));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  // About one X label per 56px, always including the last day.
  const labelEvery = Math.max(1, Math.ceil(56 / Math.max(step, 1)));

  function onKeyDown(event: KeyboardEvent) {
    if (!data.length) return;
    const last = data.length - 1;
    const moves: Record<string, number> = {
      ArrowRight: Math.min(last, (active ?? -1) + 1),
      ArrowLeft: Math.max(0, (active ?? data.length) - 1),
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next);
    const parent = box.current?.parentElement;
    if (parent && parent.scrollWidth > parent.clientWidth)
      parent.scrollLeft = PAD.left + step * next - parent.clientWidth / 2;
  }

  const current = active !== null ? data[active] : undefined;
  const tipX = active !== null ? PAD.left + step * active + step / 2 : 0;

  return (
    <div className="overflow-x-auto py-1">
      <div ref={box} className="relative w-full" style={{ height, minWidth: data.length * 6 + 60 }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${name} по дням. Стрелки влево и вправо показывают значения.`}
            tabIndex={0}
            onKeyDown={onKeyDown}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="var(--chart-grid)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize={11}
                  fill="var(--chart-text)"
                >
                  {formatAxis(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = PAD.left + step * i + (step - barW) / 2;
              const showLabel = (data.length - 1 - i) % labelEvery === 0;
              return (
                <g key={d.key} onPointerEnter={() => setActive(i)}>
                  {/* Hit target: the whole column, not only the painted bar. */}
                  <rect
                    x={PAD.left + step * i}
                    y={PAD.top}
                    width={step}
                    height={plotH}
                    fill="transparent"
                  />
                  <path
                    d={barPath(x, y(d.value), barW, PAD.top + plotH - y(d.value))}
                    fill={`var(--chart-${variant}${active === i ? '-hover' : ''})`}
                  />
                  {showLabel && (
                    <text
                      x={Math.min(x + barW / 2, width - 23)}
                      y={height - 6}
                      textAnchor="middle"
                      fontSize={11}
                      fill="var(--chart-text)"
                    >
                      {d.label}
                    </text>
                  )}
                </g>
              );
            })}
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={PAD.top + plotH}
              y2={PAD.top + plotH}
              stroke="var(--chart-text)"
              strokeOpacity={0.5}
            />
          </svg>
        )}
        {current && (
          <div
            role="status"
            className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs whitespace-nowrap shadow-sm dark:border-zinc-700 dark:bg-zinc-900"
            style={{ left: Math.min(Math.max(tipX, 70), width - 70) }}
          >
            <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              {format(current.value)}
            </div>
            <div className="text-zinc-500">
              {name}, {current.label}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
