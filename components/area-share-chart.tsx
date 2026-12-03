"use client"

import { useState } from "react"

import { AREAS, areaColor, type AreaId } from "@/lib/benchmark-areas"

export interface AreaSharePeriod {
  period: string
  total: number
  /** Results per area in this period. */
  byArea: Partial<Record<AreaId, number>>
}

const SERIES: Array<{ id: AreaId; label: string }> = [
  ...AREAS.map((a) => ({ id: a.id as AreaId, label: a.label })),
  { id: "other", label: "Uncategorised" },
]

const H = 220

/**
 * Share of reported results by evaluation area, per half-year of model
 * release: where evaluation effort goes as models change. 100% stacked
 * columns, one per period; a 2px surface gap separates segments.
 */
export function AreaShareChart({ periods }: { periods: AreaSharePeriod[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  const active = hover ?? periods.length - 1
  const focus = periods[active]

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="Legend">
        {SERIES.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5 text-[12px] text-[color:var(--fg-muted)]">
            <span className="area-dot" style={{ width: 9, height: 9, background: areaColor(s.id) }} />
            {s.label}
          </span>
        ))}
        <button
          type="button"
          className="ml-auto font-mono text-[10px] uppercase tracking-[0.12em] text-[color:var(--fg-muted)] underline-offset-2 hover:underline"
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
                  <th key={s.id} className="num">{s.label}</th>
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
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_260px]">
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
                    return <span key={s.id} style={{ flexGrow: share, background: areaColor(s.id) }} />
                  })}
                </span>
                <span className="area-share-x">{p.period.replace(" ", " ")}</span>
              </button>
            ))}
          </div>

          {focus && (
            <div className="area-share-readout" aria-live="polite">
              <div className="kicker mb-1">Models released {focus.period}</div>
              <div className="mb-3 font-mono text-[12px] text-[color:var(--fg-muted)]">
                {focus.total.toLocaleString()} reported results
              </div>
              {[...SERIES]
                .map((s) => ({ ...s, share: (focus.byArea[s.id] ?? 0) / Math.max(1, focus.total) }))
                .sort((a, b) => b.share - a.share)
                .map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-3 py-[3px] text-[13px]">
                    <span className="inline-flex items-center gap-2 text-[color:var(--fg)]">
                      <span className="area-dot" style={{ background: areaColor(s.id) }} />
                      {s.label}
                    </span>
                    <span className="font-mono text-[12px] tabular-nums text-[color:var(--fg-muted)]">
                      {Math.round(s.share * 100)}%
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
