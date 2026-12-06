"use client"

import { useState } from "react"
import Link from "next/link"

import { AREAS, areaColor, type AreaId } from "@/lib/benchmark-areas"

export interface AreaSharePeriod {
  period: string
  total: number
  /** Results per area in this period. */
  byArea: Partial<Record<AreaId, number>>
}

export interface AreaCorpusSummary {
  id: AreaId
  label: string
  benchmarks: number
  active: number
  results: number
  sharePct: number
  href: string
}

const SERIES: Array<{ id: AreaId; label: string }> = [
  ...AREAS.map((a) => ({ id: a.id as AreaId, label: a.label })),
  { id: "other", label: "Uncategorised" },
]

const H = 210

/**
 * Share of reported results by evaluation area, per half-year of model
 * release: where evaluation effort goes as models change. 100% stacked
 * columns, one per period; optionally fused with the overall corpus
 * capability-area breakdown underneath so readers see both overall share
 * and evolution over time in one unified visual.
 */
export function AreaShareChart({
  periods,
  areaTotals,
  totalBenchmarks,
}: {
  periods: AreaSharePeriod[]
  areaTotals?: AreaCorpusSummary[]
  totalBenchmarks?: number
}) {
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  const active = hover ?? periods.length - 1
  const focus = periods[active]
  const corpusTotal =
    totalBenchmarks ?? (areaTotals ? areaTotals.reduce((sum, a) => sum + a.benchmarks, 0) : 0)

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5" aria-label="Legend">
        {SERIES.map((s) => (
          <span
            key={s.id}
            className="inline-flex items-center gap-1.5 text-[12px] text-[color:var(--fg-muted)]"
          >
            <span className="area-dot" style={{ width: 8, height: 8, background: areaColor(s.id) }} />
            {s.label}
          </span>
        ))}
        <button
          type="button"
          className="ml-auto font-mono text-[10px] uppercase tracking-[0.1em] text-[color:var(--fg-muted)] underline-offset-2 hover:text-[color:var(--accent)] hover:underline"
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {asTable ? (
        <div className="overflow-x-auto">
          <table className="ec-htable">
            <thead>
              <tr>
                <th>Models released</th>
                {SERIES.map((s) => (
                  <th key={s.id} className="num">
                    {s.label}
                  </th>
                ))}
                <th className="num">Results</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((p) => (
                <tr key={p.period}>
                  <td className="font-mono text-[12px]">{p.period}</td>
                  {SERIES.map((s) => (
                    <td key={s.id} className="num font-mono text-[12px]">
                      {Math.round(((p.byArea[s.id] ?? 0) / Math.max(1, p.total)) * 100)}%
                    </td>
                  ))}
                  <td className="num font-mono text-[12px]">{p.total.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_205px]">
          <div
            className="area-share"
            style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))` }}
            onMouseLeave={() => setHover(null)}
          >
            {periods.map((p, i) => (
              <button
                key={p.period}
                type="button"
                className={`area-share-col${i === active ? " on" : ""}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                aria-label={`${p.period}: ${SERIES.map((s) => `${s.label} ${Math.round(((p.byArea[s.id] ?? 0) / Math.max(1, p.total)) * 100)}%`).join(", ")}`}
              >
                <span className="area-share-stack" style={{ height: H }}>
                  {SERIES.map((s) => {
                    const share = (p.byArea[s.id] ?? 0) / Math.max(1, p.total)
                    if (share <= 0) return null
                    return (
                      <span key={s.id} style={{ flexGrow: share, background: areaColor(s.id) }} />
                    )
                  })}
                </span>
                <span className="area-share-x">{p.period.replace(" ", "\u00a0")}</span>
              </button>
            ))}
          </div>

          {focus && (
            <div className="area-share-readout" aria-live="polite">
              <div className="kicker mb-0.5">Released {focus.period}</div>
              <div className="mb-2.5 font-mono text-[11.5px] text-[color:var(--fg-muted)]">
                {focus.total.toLocaleString()} results
              </div>
              {[...SERIES]
                .map((s) => ({
                  ...s,
                  share: (focus.byArea[s.id] ?? 0) / Math.max(1, focus.total),
                }))
                .sort((a, b) => b.share - a.share)
                .map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 py-[2.5px] text-[12.5px]"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[color:var(--fg)]">
                      <span className="area-dot" style={{ background: areaColor(s.id) }} />
                      <span className="truncate">{s.label}</span>
                    </span>
                    <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--fg-muted)]">
                      {Math.round(s.share * 100)}%
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Fused overall capability-area corpus breakdown */}
      {areaTotals && areaTotals.length > 0 && (
        <div className="area-share-corpus" aria-label="Overall corpus breakdown by capability area">
          <div className="area-share-corpus-head">
            <span className="area-share-corpus-title">Corpus share by capability area</span>
            {corpusTotal > 0 && (
              <span className="area-share-corpus-sub">
                {corpusTotal.toLocaleString("en-US")} benchmarks with results · click an area to browse
              </span>
            )}
          </div>
          <div
            className="area-share-corpus-bar"
            role="img"
            aria-label={`Overall capability area shares: ${areaTotals.map((a) => `${a.label} ${a.sharePct}%`).join(", ")}`}
          >
            {areaTotals.map((area) => (
              <span
                key={area.id}
                style={{ flexGrow: Math.max(1, area.benchmarks), background: areaColor(area.id) }}
                title={`${area.label}: ${area.benchmarks.toLocaleString("en-US")} benchmarks (${area.sharePct}%)`}
              />
            ))}
          </div>
          <div className="area-share-corpus-grid">
            {areaTotals.map((area) => (
              <Link
                key={area.id}
                href={area.href}
                className="area-share-corpus-item"
                title={`${area.label}: ${area.benchmarks.toLocaleString("en-US")} benchmarks (${area.sharePct}% of corpus, ${area.results.toLocaleString("en-US")} results)`}
              >
                <span className="area-share-corpus-item-left">
                  <span
                    className="area-dot"
                    style={{ width: 8, height: 8, background: areaColor(area.id) }}
                    aria-hidden
                  />
                  <span className="area-share-corpus-item-name">{area.label}</span>
                </span>
                <span className="area-share-corpus-item-meta">
                  <strong>{area.benchmarks.toLocaleString("en-US")}</strong> · {area.sharePct}%
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
