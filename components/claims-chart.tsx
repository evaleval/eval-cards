"use client"

import { useMemo, useState } from "react"
import Link from "next/link"

import { areaColor, type AreaId } from "@/lib/benchmark-areas"

export interface ClaimPair {
  model: string
  /** The lab's own score and the mean third-party score, both 0–1. */
  lab: number
  others: number
  sources: string[]
}

export interface ClaimRow {
  id: string
  name: string
  href: string
  area: AreaId
  /** Month (YYYY-MM) the benchmark was first used; null when undated. */
  firstUsed: string | null
  /** Whether a model released in the last year was reported on it. */
  usedLastYear: boolean
  pairs: ClaimPair[]
}

type SortKey = "first" | "median" | "pairs" | "same"

/** A third-party number this close to the lab's is the lab's, republished. */
const SAME = 0.0005
const RANGES = [0.15, 0.3, 0.6]

const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`
const pct = (v: number) => `${(v * 100).toFixed(1)}%`

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** Deterministic vertical spread so dots at the same gap stay visible. */
const jitter = (i: number) => 16 + ((i * 37) % 68)

/**
 * Lab minus third party, one dot per model, one row per benchmark.
 * Hovering a dot names the model and both numbers and lights the same
 * model up on every other benchmark, so a lab-friendly pattern for one
 * model is visible across the board.
 */
export function ClaimsChart({ rows }: { rows: ClaimRow[] }) {
  const [sort, setSort] = useState<SortKey>("first")
  const [clip, setClip] = useState(0.3)
  const [showSame, setShowSame] = useState(false)
  const [showOlder, setShowOlder] = useState(false)
  const olderCount = rows.filter((r) => !r.usedLastYear).length
  const [hover, setHover] = useState<{ row: string; pair: ClaimPair } | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)

  const stats = useMemo(
    () =>
      rows.map((row) => {
        const gaps = row.pairs.map((p) => p.lab - p.others)
        const differing = gaps.filter((g) => Math.abs(g) >= SAME).sort((a, b) => a - b)
        return {
          row,
          median: quantile(differing, 0.5),
          q1: quantile(differing, 0.25),
          q3: quantile(differing, 0.75),
          same: gaps.length - differing.length,
          differing: differing.length,
        }
      }),
    [rows],
  )

  const ordered = useMemo(
    () =>
      [...stats.filter((s) => showOlder || s.row.usedLastYear)].sort((a, b) =>
        sort === "first"
          ? (a.row.firstUsed ?? "9999").localeCompare(b.row.firstUsed ?? "9999")
          : sort === "pairs"
          ? b.row.pairs.length - a.row.pairs.length
          : sort === "same"
            ? b.same / b.row.pairs.length - a.same / a.row.pairs.length
            : b.median - a.median,
      ),
    [stats, sort, showOlder],
  )

  const models = useMemo(() => {
    const count = new Map<string, number>()
    for (const row of rows) for (const p of row.pairs) count.set(p.model, (count.get(p.model) ?? 0) + 1)
    return [...count.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [rows])

  const lit = hover?.pair.model ?? pinned
  const x = (gap: number) => ((Math.max(-clip, Math.min(clip, gap)) + clip) / (2 * clip)) * 100

  // The lit model across every benchmark, for the readout.
  const litPairs = lit
    ? rows.flatMap((row) => row.pairs.filter((p) => p.model === lit).map((p) => ({ row, p })))
    : []
  const litMean = litPairs.length
    ? litPairs.reduce((t, { p }) => t + (p.lab - p.others), 0) / litPairs.length
    : 0

  return (
    <div className="claims">
      <div className="life-controls">
        <label className="life-sort">
          <span>Order</span>
          <select className="ec-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="first">First used</option>
            <option value="median">Largest lab lead</option>
            <option value="pairs">Most models</option>
            <option value="same">Most republished</option>
          </select>
        </label>
        <div className="ec-mode-toggle" role="group" aria-label="Horizontal range">
          {RANGES.map((r) => (
            <button key={r} type="button" className={clip === r ? "on" : ""} aria-pressed={clip === r} onClick={() => setClip(r)}>
              ±{r * 100} pts
            </button>
          ))}
        </div>
        <label className="claims-check">
          <input type="checkbox" checked={showSame} onChange={(e) => setShowSame(e.target.checked)} />
          Show exact matches
        </label>
        {olderCount > 0 && (
          <label className="claims-check">
            <input type="checkbox" checked={showOlder} onChange={(e) => setShowOlder(e.target.checked)} />
            Show older benchmarks ({olderCount})
          </label>
        )}
        <label className="life-sort">
          <span>Follow a model</span>
          <select className="ec-select" value={pinned ?? ""} onChange={(e) => setPinned(e.target.value || null)}>
            <option value="">None</option>
            {models.map(([model, n]) => (
              <option key={model} value={model}>
                {model} ({n})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="claims-legend">
        <span><span className="claims-dot lower" /> Lab reported less</span>
        <span><span className="claims-dot higher" /> Lab reported more</span>
        <span><span className="claims-band" /> Middle half of models</span>
        <span><span className="claims-median" /> Median</span>
      </div>

      <div className={`claims-chart${lit ? " has-lit" : ""}`} onMouseLeave={() => setHover(null)}>
        <div className="claims-grid claims-axis">
          <span />
          <div>
            <span>−{clip * 100}</span>
            <span className="hidden sm:inline">lab lower</span>
            <span>0</span>
            <span className="hidden sm:inline">lab higher</span>
            <span>+{clip * 100}</span>
          </div>
          <span />
        </div>

        {ordered.map(({ row, median, q1, q3, same, differing }) => {
          const color = areaColor(row.area)
          return (
            <div key={row.id} className={`claims-grid claims-row${hover?.row === row.id ? " focus" : ""}`}>
              <Link href={row.href} className="ins-row-label">
                <span className="area-dot" style={{ background: color }} />
                {row.name}
              </Link>
              <div className="claims-track">
                <span className="claims-zero" />
                {differing >= 4 && (
                  <span
                    className="claims-iqr"
                    style={{ left: `${x(q1)}%`, width: `${Math.max(0.4, x(q3) - x(q1))}%` }}
                  />
                )}
                {row.pairs.map((pair, i) => {
                  const gap = pair.lab - pair.others
                  const isSame = Math.abs(gap) < SAME
                  if (isSame && !showSame) return null
                  const clipped = Math.abs(gap) > clip
                  const isLit = lit === pair.model
                  return (
                    <button
                      key={`${pair.model}-${i}`}
                      type="button"
                      className={`claims-pt ${isSame ? "same" : gap > 0 ? "higher" : "lower"}${clipped ? " clipped" : ""}${isLit ? " lit" : ""}`}
                      style={{ left: `${x(gap)}%`, top: `${jitter(i)}%` }}
                      onMouseEnter={() => setHover({ row: row.id, pair })}
                      onFocus={() => setHover({ row: row.id, pair })}
                      onClick={() => setPinned((cur) => (cur === pair.model ? null : pair.model))}
                      aria-label={`${pair.model} on ${row.name}: lab ${pct(pair.lab)}, third party ${pct(pair.others)}`}
                    />
                  )
                })}
                {differing > 0 && <span className="claims-med" style={{ left: `${x(median)}%` }} />}

                {hover?.row === row.id && (
                  <div
                    className="claims-tip"
                    style={{
                      left: `${x(hover.pair.lab - hover.pair.others)}%`,
                      transform: `translate(${x(hover.pair.lab - hover.pair.others) > 70 ? "-100%" : x(hover.pair.lab - hover.pair.others) < 30 ? "0" : "-50%"}, -100%)`,
                    }}
                  >
                    <strong>{hover.pair.model}</strong>
                    <span>Lab: {pct(hover.pair.lab)}</span>
                    <span>
                      {hover.pair.sources.join(", ") || "Third party"}: {pct(hover.pair.others)}
                    </span>
                    <span className="gap">
                      {Math.abs(hover.pair.lab - hover.pair.others) < SAME
                        ? "Identical: republished"
                        : `Lab ${pts(hover.pair.lab - hover.pair.others)} pts`}
                    </span>
                  </div>
                )}
              </div>
              <span className="ins-row-meta">
                {differing > 0 ? `${pts(median)}` : "—"} · {same}/{row.pairs.length} same
              </span>
            </div>
          )
        })}
      </div>

      <div className="life-readout" aria-live="polite">
        {lit ? (
          <>
            <strong>{lit}</strong>
            <span>
              appears on {litPairs.length} {litPairs.length === 1 ? "benchmark" : "benchmarks"} here; its lab&apos;s
              number is on average {pts(litMean)} pts against third parties
              {litPairs.length > 1 && (
                <>
                  {" "}(
                  {litPairs
                    .slice()
                    .sort((a, b) => b.p.lab - b.p.others - (a.p.lab - a.p.others))
                    .slice(0, 4)
                    .map(({ row, p }) => `${row.name} ${pts(p.lab - p.others)}`)
                    .join(", ")}
                  {litPairs.length > 4 ? ", …" : ""})
                </>
              )}
              .{pinned === lit && " Click the dot again to stop following."}
            </span>
          </>
        ) : (
          <span>Hover a dot for the model and both numbers. Click it to follow that model across every benchmark.</span>
        )}
      </div>
    </div>
  )
}
