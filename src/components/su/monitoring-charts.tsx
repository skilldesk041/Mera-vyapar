"use client";

import React, { useState } from "react";

export interface SeriesConfig {
  key: string;
  label: string;
  color: string;
}

export function TimeSeriesChart({
  title,
  subtitle,
  data,
  series,
  unit = "",
}: {
  title: string;
  subtitle?: string;
  data: Array<Record<string, unknown>>;
  series: SeriesConfig[];
  unit?: string;
}) {
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visibleSeries = series.filter((s) => !hidden[s.key]);
  const width = 760;
  const height = 220;
  const padL = 46;
  const padR = 16;
  const padT = 14;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  let maxVal = 0;
  for (const row of data) {
    for (const s of visibleSeries) {
      const v = Number(row[s.key] ?? 0);
      if (v > maxVal) maxVal = v;
    }
  }
  if (maxVal === 0) maxVal = 1;

  const getX = (i: number) =>
    data.length <= 1 ? padL + plotW / 2 : padL + (i / (data.length - 1)) * plotW;
  const getY = (val: number) => padT + plotH - (val / maxVal) * plotH;

  return (
    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {series.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setHidden((prev) => ({ ...prev, [s.key]: !prev[s.key] }))}
              className={`inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded border ${
                hidden[s.key]
                  ? "opacity-40 border-slate-300 dark:border-slate-700"
                  : "border-slate-200 dark:border-slate-700"
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          No telemetry observations in this time window.
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 overflow-visible">
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padT + plotH * (1 - frac);
              const labelVal = (maxVal * frac).toFixed(maxVal < 10 ? 1 : 0);
              return (
                <g key={frac}>
                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="currentColor" className="text-slate-100 dark:text-slate-800" />
                  <text x={padL - 6} y={y + 3} textAnchor="end" className="text-[10px] fill-slate-400">
                    {labelVal}
                  </text>
                </g>
              );
            })}

            {visibleSeries.map((s) => {
              const pts = data.map((row, i) => `${getX(i)},${getY(Number(row[s.key] ?? 0))}`).join(" ");
              return (
                <polyline
                  key={s.key}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2"
                  points={pts}
                />
              );
            })}

            {data.map((row, i) => {
              const x = getX(i);
              return (
                <rect
                  key={i}
                  x={x - plotW / Math.max(1, data.length * 2)}
                  y={padT}
                  width={Math.max(8, plotW / Math.max(1, data.length))}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(i)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
              );
            })}

            {hoverIdx !== null && data[hoverIdx] && (
              <line
                x1={getX(hoverIdx)}
                y1={padT}
                x2={getX(hoverIdx)}
                y2={padT + plotH}
                stroke="#6366f1"
                strokeDasharray="3 3"
              />
            )}

            {data.length > 0 && (
              <>
                <text x={padL} y={height - 6} className="text-[10px] fill-slate-400">
                  {new Date(String(data[0].timestamp)).toLocaleTimeString()}
                </text>
                <text x={width - padR} y={height - 6} textAnchor="end" className="text-[10px] fill-slate-400">
                  {new Date(String(data[data.length - 1].timestamp)).toLocaleTimeString()}
                </text>
              </>
            )}
          </svg>

          {hoverIdx !== null && data[hoverIdx] && (
            <div className="mt-1 p-2 rounded-lg bg-slate-900 text-white text-xs flex flex-wrap gap-3">
              <span className="font-mono text-slate-300">
                {new Date(String(data[hoverIdx].timestamp)).toLocaleString()}
              </span>
              {visibleSeries.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                  {s.label}: <strong>{String(data[hoverIdx][s.key] ?? 0)}{unit}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function StatusBarChart({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; value: number; color?: string }>;
}) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">{title}</h3>
      {items.length === 0 ? (
        <p className="text-xs text-slate-400">No data recorded in this window.</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.label} className="space-y-1">
              <div className="flex justify-between text-xs">
                <span className="font-mono text-slate-700 dark:text-slate-300">{item.label}</span>
                <span className="font-semibold text-slate-900 dark:text-white">{item.value}</span>
              </div>
              <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(2, (item.value / max) * 100)}%`,
                    backgroundColor: item.color || "#6366f1",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function RequestWaterfall({
  totalMs,
  dbMs,
}: {
  totalMs: number;
  dbMs: number;
}) {
  const safeTotal = Math.max(0.1, totalMs);
  const appMs = Math.max(0, safeTotal - dbMs);
  const dbPct = Math.min(100, (dbMs / safeTotal) * 100);
  const appPct = Math.max(0, 100 - dbPct);

  return (
    <div className="space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
      <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
        Execution Waterfall ({totalMs.toFixed(2)} ms total)
      </div>
      <div className="h-4 w-full rounded bg-slate-200 dark:bg-slate-700 overflow-hidden flex">
        <div
          className="bg-indigo-500 h-full"
          style={{ width: `${appPct}%` }}
          title={`App/Middleware: ${appMs.toFixed(2)} ms`}
        />
        <div
          className="bg-amber-500 h-full"
          style={{ width: `${dbPct}%` }}
          title={`Database: ${dbMs.toFixed(2)} ms`}
        />
      </div>
      <div className="flex gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 bg-indigo-500 rounded-sm" /> App & Middleware: {appMs.toFixed(2)} ms
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-2.5 h-2.5 bg-amber-500 rounded-sm" /> SQLite DB: {dbMs.toFixed(2)} ms
        </span>
      </div>
    </div>
  );
}
