"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"

import { LabLogo } from "@/components/lab-logo"
import { areaColor, type AreaId } from "@/lib/benchmark-areas"

export type LifecycleStatus = "In use" | "Fading" | "Dropped"
export type HeadroomBucket = "moving" | "saturated" | "dormant"
export type HeadroomFilter = "all" | HeadroomBucket

export interface LifecycleLeader {
  model: string
  developer: string | null
}

/** Compact run-length encoded leader stretch: `[startMonth, endMonth, leaderCatalogIndex]`. */
export type LifecycleLeaderRun = [start: number, end: number, leaderIndex: number]

export interface LifecycleRow {
  id: string
  /** Position in the default order: newest models first, then popularity. */
  rank: number
  name: string
  href: string
  area: AreaId
  /** Models with a result on the benchmark, all time. */
  totalModels: number
  /** Per month: models released that month that were reported on it. */
  models: number[]
  /** Per month: best score any model released up to then reached (0–1);
   *  null before the first report. */
  best: Array<number | null>
  /** Per month: the model holding that best score, and who made it.
   *  Optional when `leaderRuns` (+ `leaderCatalog`) or `reigns` is provided. */
  leaders?: Array<LifecycleLeader | null>
  /** Deduplicated run-length encoded leader stretches indexing `leaderCatalog`. */
  leaderRuns?: LifecycleLeaderRun[]
  /** Inline run-length encoded leader stretches. */
  reigns?: Reign[]
  /** Month index a model first reached 85% / 95%; -1 = before the chart
   *  starts; null = never. */
  passed85: number | null
  passed95: number | null
  firstMonth: number
  status: LifecycleStatus
  /** Optional statistical saturation index in [0, 1] from BenchmarkIndexEntry. */
  saturationIndex?: number | null
  /** Optional statistical saturation flag (`isSaturated(entry)` — index >= 0.7). */
  saturated?: boolean
  /** Optional latest known best 0–1 score across all models. */
  latestBest?: number | null
  /** Optional release date (YYYY-MM-DD) of newest model reported on this benchmark. */
  newestModelDate?: string | null
  /** Optional activity classification from BenchmarkIndexEntry ("active" | "dormant" | "unknown"). */
  activity?: "active" | "dormant" | "unknown"
  /** Optional pre-classified headroom bucket matching the homepage Still moving / Running out of headroom logic. */
  headroomState?: HeadroomBucket
}

const CEILING_SCORE = 0.85
const SATURATED_INDEX_THRESHOLD = 0.7

export interface LifecycleHeadroomInfo {
  bucket: HeadroomBucket
  isSaturatedOrCeiling: boolean
  isDormant: boolean
  latestBest: number | null
  badgeLabel: string
  badgeTitle: string
}

function latestBestOf(row: LifecycleRow): number | null {
  if (typeof row.latestBest === "number" && Number.isFinite(row.latestBest)) {
    return row.latestBest
  }
  for (let i = row.best.length - 1; i >= 0; i--) {
    const v = row.best[i]
    if (typeof v === "number" && Number.isFinite(v)) return v
  }
  return null
}

/**
 * Classify a lifecycle benchmark row into headroom & saturation status using
 * the homepage's exact Still moving / Running out of headroom / Dormant logic,
 * with a clean fallback when optional index metadata is omitted (e.g. embeds).
 */
export function classifyLifecycleHeadroom(row: LifecycleRow): LifecycleHeadroomInfo {
  const latestBest = latestBestOf(row)
  const bestPct = latestBest != null ? Math.round(latestBest * 100) : null
  const statSat =
    row.saturated === true ||
    (typeof row.saturationIndex === "number" && row.saturationIndex >= SATURATED_INDEX_THRESHOLD)
  const ceilingSat =
    (latestBest != null && latestBest >= CEILING_SCORE) ||
    row.passed85 != null ||
    row.passed95 != null
  const isSaturatedOrCeiling = statSat || ceilingSat
  const isDormant = row.activity === "dormant" || row.status === "Dropped"

  const bucket: HeadroomBucket =
    row.headroomState ??
    (isSaturatedOrCeiling ? "saturated" : isDormant ? "dormant" : "moving")

  if (bucket === "saturated") {
    const label =
      bestPct != null
        ? `Near ceiling · ${bestPct}%`
        : typeof row.saturationIndex === "number"
          ? `Near ceiling · S ${Math.round(row.saturationIndex * 100)}%`
          : "Near ceiling"
    const parts = ["Running out of headroom"]
    if (bestPct != null) parts.push(`best score ${bestPct}%`)
    if (typeof row.saturationIndex === "number") {
      parts.push(`saturation index ${Math.round(row.saturationIndex * 100)}%`)
    }
    return {
      bucket,
      isSaturatedOrCeiling: true,
      isDormant,
      latestBest,
      badgeLabel: label,
      badgeTitle: parts.join(" — "),
    }
  }

  if (bucket === "dormant") {
    const label = bestPct != null ? `Dormant · ${bestPct}%` : "Dormant"
    return {
      bucket,
      isSaturatedOrCeiling,
      isDormant: true,
      latestBest,
      badgeLabel: label,
      badgeTitle: `Dormant — no recent frontier models reported${bestPct != null ? ` (best score ${bestPct}%)` : ""}`,
    }
  }

  const label = bestPct != null ? `Moving · ${bestPct}%` : "Moving"
  return {
    bucket: "moving",
    isSaturatedOrCeiling: false,
    isDormant: false,
    latestBest,
    badgeLabel: label,
    badgeTitle: `Still moving — active benchmark with headroom below 85%${bestPct != null ? ` (best score ${bestPct}%)` : ""}`,
  }
}

export function matchesHeadroomFilter(row: LifecycleRow, filter: HeadroomFilter): boolean {
  if (filter === "all") return true
  const info = classifyLifecycleHeadroom(row)
  if (filter === "moving") return info.bucket === "moving"
  if (filter === "saturated") return info.bucket === "saturated" || info.isSaturatedOrCeiling
  return info.bucket === "dormant" || info.isDormant
}

type Measure = "models" | "best"
type SortKey = "recent" | "first" | "models" | "status"

const STATUS_ORDER: Record<LifecycleStatus, number> = { "In use": 0, Fading: 1, Dropped: 2 }
const ROW_H = 54
const DEFAULT_TRACK_WIDTH = 820
export const REIGN_LOGO_MIN_PX = 24
export const REIGN_LABEL_MIN_PX = 52

function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00Z`)
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

function reignDatesLabel(months: readonly string[], reign: Reign): string {
  const start = monthLabel(months[reign.start])
  if (reign.end <= reign.start) return start
  const end = reign.end === months.length - 1 ? "now" : monthLabel(months[reign.end])
  return `${start} – ${end}`
}

function reignBestScore(row: LifecycleRow, reign: Reign): number | null {
  let max: number | null = null
  for (let i = reign.start; i <= reign.end; i++) {
    const v = row.best[i]
    if (typeof v === "number" && Number.isFinite(v) && (max == null || v > max)) {
      max = v
    }
  }
  return max
}

export interface Reign {
  start: number
  end: number
  model: string
  developer: string | null
}

/** Stretches of months one model stayed on top. */
export function reignsOf(row: LifecycleRow, leaderCatalog?: readonly LifecycleLeader[]): Reign[] {
  if (row.leaderRuns && leaderCatalog) {
    const out: Reign[] = []
    for (const [start, end, idx] of row.leaderRuns) {
      const leader = leaderCatalog[idx]
      if (!leader) continue
      out.push({ start, end, model: leader.model, developer: leader.developer })
    }
    return out
  }
  if (row.reigns) {
    return row.reigns
  }
  const out: Reign[] = []
  ;(row.leaders ?? []).forEach((leader, i) => {
    if (!leader) return
    const last = out[out.length - 1]
    if (last && last.model === leader.model) last.end = i
    else out.push({ start: i, end: i, model: leader.model, developer: leader.developer })
  })
  return out
}

/** Leader at a specific month index, supporting both compact runs and legacy `leaders`. */
export function leaderAt(
  row: LifecycleRow,
  monthIndex: number,
  leaderCatalog?: readonly LifecycleLeader[],
): LifecycleLeader | null {
  if (row.leaders) {
    return row.leaders[monthIndex] ?? null
  }
  if (row.leaderRuns && leaderCatalog) {
    for (const [start, end, idx] of row.leaderRuns) {
      if (monthIndex >= start && monthIndex <= end) {
        return leaderCatalog[idx] ?? null
      }
    }
    return null
  }
  if (row.reigns) {
    for (const reign of row.reigns) {
      if (monthIndex >= reign.start && monthIndex <= reign.end) {
        return { model: reign.model, developer: reign.developer }
      }
    }
  }
  return null
}

/** How many benchmarks the chart opens with. */
const CURATED = 12

/** The opening set: the most widely reported benchmarks still in use. */
function curatedIds(rows: readonly LifecycleRow[]): string[] {
  return [...rows]
    .filter((r) => r.status === "In use")
    .sort((a, b) => b.totalModels - a.totalModels)
    .slice(0, CURATED)
    .map((r) => r.id)
}

/** A smooth filled curve through one value per month (0–1), in a
 *  `months × 100` box with the baseline at y = 100. */
function ridgePath(values: number[]): { area: string; line: string } {
  const pts = values.map((v, i) => [i + 0.5, 100 - Math.max(0, Math.min(1, v)) * 92] as const)
  if (pts.length === 0) return { area: "", line: "" }
  let line = `M ${pts[0][0]} ${pts[0][1]}`
  for (let i = 1; i < pts.length; i++) {
    const mid = (pts[i - 1][0] + pts[i][0]) / 2
    line += ` C ${mid} ${pts[i - 1][1]}, ${mid} ${pts[i][1]}, ${pts[i][0]} ${pts[i][1]}`
  }
  const area = `${line} L ${pts[pts.length - 1][0]} 100 L ${pts[0][0]} 100 Z`
  return { area, line }
}

const FILTER_PILLS: Array<{ id: HeadroomFilter; label: string; dot?: HeadroomBucket }> = [
  { id: "all", label: "All" },
  { id: "moving", label: "Still moving", dot: "moving" },
  { id: "saturated", label: "Running out of headroom", dot: "saturated" },
  { id: "dormant", label: "Dormant", dot: "dormant" },
]

/**
 * Benchmarks over time as a ridgeline: one shaded curve per benchmark,
 * a shared crosshair that reads every row at the hovered month, headroom &
 * saturation filter pills, and controls for what the height means, which rows
 * show and their order.
 */
export function LifecycleChart({
  months,
  rows,
  leaderCatalog,
}: {
  months: string[]
  rows: LifecycleRow[]
  leaderCatalog?: LifecycleLeader[]
}) {
  const [measure, setMeasure] = useState<Measure>("best")
  const [sort, setSort] = useState<SortKey>("first")
  const [headroomFilter, setHeadroomFilter] = useState<HeadroomFilter>("all")
  // The chart opens on a curated set and the reader adds to it, rather
  // than scrolling through every benchmark with a history.
  const curated = useMemo(() => curatedIds(rows), [rows])
  const [shown, setShown] = useState<string[]>(curated)
  const [query, setQuery] = useState("")
  const [pickerOpen, setPickerOpen] = useState(false)
  const shownSet = useMemo(() => new Set(shown), [shown])

  const headroomById = useMemo(
    () => new Map(rows.map((r) => [r.id, classifyLifecycleHeadroom(r)])),
    [rows],
  )

  const filterCounts = useMemo(() => {
    let moving = 0
    let saturated = 0
    let dormant = 0
    for (const r of rows) {
      if (matchesHeadroomFilter(r, "moving")) moving += 1
      if (matchesHeadroomFilter(r, "saturated")) saturated += 1
      if (matchesHeadroomFilter(r, "dormant")) dormant += 1
    }
    return { all: rows.length, moving, saturated, dormant }
  }, [rows])

  const add = (id: string) => {
    setShown((cur) => (cur.includes(id) ? cur : [...cur, id]))
    setQuery("")
  }
  const remove = (id: string) => setShown((cur) => cur.filter((x) => x !== id))
  const isCurated = shown.length === curated.length && curated.every((id) => shownSet.has(id))
  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows
      .filter(
        (r) =>
          !shownSet.has(r.id) &&
          matchesHeadroomFilter(r, headroomFilter) &&
          (!q || r.name.toLowerCase().includes(q) || r.id.includes(q)),
      )
      .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.totalModels - a.totalModels)
      .slice(0, 12)
  }, [rows, shownSet, headroomFilter, query])
  const [hoverMonth, setHoverMonth] = useState<number | null>(null)
  const [hoverRow, setHoverRow] = useState<string | null>(null)
  const [hoverReign, setHoverReign] = useState<{ rowId: string; reign: Reign } | null>(null)
  const [trackWidth, setTrackWidth] = useState<number>(DEFAULT_TRACK_WIDTH)
  const trackRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const update = () => {
      const width = el.getBoundingClientRect().width
      if (width > 0) setTrackWidth(width)
    }
    update()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const visible = useMemo(() => {
    let list: LifecycleRow[]
    if (headroomFilter === "all") {
      list = rows.filter((r) => shownSet.has(r.id))
    } else {
      const matching = rows.filter((r) => matchesHeadroomFilter(r, headroomFilter))
      const topMatching = [...matching]
        .sort((a, b) => b.totalModels - a.totalModels)
        .slice(0, CURATED)
      const topIds = new Set(topMatching.map((r) => r.id))
      const extraShown = matching.filter((r) => shownSet.has(r.id) && !topIds.has(r.id))
      list = [...topMatching, ...extraShown]
    }
    return [...list].sort((a, b) =>
      sort === "recent"
        ? a.rank - b.rank
        : sort === "models"
          ? b.totalModels - a.totalModels
          : sort === "status"
            ? STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.firstMonth - b.firstMonth
            : a.firstMonth - b.firstMonth,
    )
  }, [rows, shownSet, headroomFilter, sort])

  // Height: models relative to the benchmark's OWN busiest month, so each
  // curve shows that benchmark's rise and fade (a scale shared across rows
  // lets two 4,000-model leaderboards flatten everything else; the counts
  // themselves are in the right-hand column). Or the best score so far, on
  // a plain 0–100% scale that IS shared, since scores are comparable.
  const peaks = useMemo(() => new Map(rows.map((r) => [r.id, Math.max(1, ...r.models)])), [rows])
  const valueAt = (row: LifecycleRow, i: number) =>
    measure === "models" ? row.models[i] / (peaks.get(row.id) ?? 1) : (row.best[i] ?? 0)

  const monthFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return null
    const i = Math.floor(((clientX - rect.left) / rect.width) * months.length)
    return i >= 0 && i < months.length ? i : null
  }

  // A marker sits on the curve at the month the score was first reached.
  const markY = (row: LifecycleRow, i: number) => Math.max(0, Math.min(1, valueAt(row, i))) * 92

  const focusRow = hoverRow ? visible.find((r) => r.id === hoverRow) : undefined
  const focusHeadroom = focusRow ? headroomById.get(focusRow.id) : undefined
  const xPct = (i: number) => ((i + 0.5) / months.length) * 100

  return (
    <div className="life">
      {/* HEADROOM / SATURATION FILTER PILL STRIP ------------------------- */}
      <div className="life-filter-strip" role="group" aria-label="Filter benchmarks by headroom and saturation">
        {FILTER_PILLS.map((pill) => {
          const active = headroomFilter === pill.id
          const count = filterCounts[pill.id]
          return (
            <button
              key={pill.id}
              type="button"
              className={`life-filter-pill${active ? " on" : ""}`}
              aria-pressed={active}
              onClick={() => setHeadroomFilter(pill.id)}
            >
              {pill.dot && <span className={`life-filter-dot ${pill.dot}`} aria-hidden />}
              <span>{pill.label}</span>
              <span className="life-filter-pill-count">{count}</span>
            </button>
          )
        })}
      </div>

      {/* CONTROLS -------------------------------------------------------- */}
      <div className="life-controls">
        <div className="life-add">
          <input
            className="ec-input"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPickerOpen(true)
            }}
            onFocus={() => setPickerOpen(true)}
            onBlur={() => setTimeout(() => setPickerOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && suggestions[0]) add(suggestions[0].id)
              if (e.key === "Escape") setPickerOpen(false)
            }}
            placeholder={`+ Add a benchmark (${Math.max(0, rows.length - shown.length)} more)`}
            aria-label="Add a benchmark to the chart"
          />
          {pickerOpen && suggestions.length > 0 && (
            <div className="life-add-menu" role="listbox">
              {suggestions.map((r) => {
                const h = headroomById.get(r.id)
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => add(r.id)}
                  >
                    <span className="area-dot" style={{ background: areaColor(r.area) }} />
                    <span className="name">{r.name}</span>
                    <span className="meta">
                      {h ? h.badgeLabel : r.status} · {r.totalModels.toLocaleString()} models
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        {!isCurated && headroomFilter === "all" && (
          <button type="button" className="ec-pill" onClick={() => setShown(curated)}>
            Reset to {curated.length}
          </button>
        )}
        <div className="ec-mode-toggle" role="group" aria-label="What the height shows">
          <button
            type="button"
            className={measure === "best" ? "on" : ""}
            aria-pressed={measure === "best"}
            onClick={() => setMeasure("best")}
          >
            Who leads
          </button>
          <button
            type="button"
            className={measure === "models" ? "on" : ""}
            aria-pressed={measure === "models"}
            onClick={() => setMeasure("models")}
          >
            Models reported
          </button>
        </div>
        <label className="life-sort">
          <span>Order</span>
          <select className="ec-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="first">First used</option>
            <option value="models">Most models</option>
            <option value="status">Status</option>
          </select>
        </label>
      </div>

      {/* CHART ------------------------------------------------------------ */}
      <div
        className={`life-chart ${measure}${hoverRow ? " has-focus" : ""}`}
        tabIndex={0}
        role="group"
        aria-label="Benchmark activity by month. Use the left and right arrow keys to move through months."
        onKeyDown={(e) => {
          if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
          e.preventDefault()
          setHoverMonth((cur) => {
            const start = cur ?? months.length - 1
            return Math.max(0, Math.min(months.length - 1, start + (e.key === "ArrowLeft" ? -1 : 1)))
          })
        }}
        onMouseLeave={() => {
          setHoverMonth(null)
          setHoverRow(null)
          setHoverReign(null)
        }}
      >
        {/* Year axis + the shared track geometry every row lines up with. */}
        <div className="life-grid life-axis">
          <span />
          <div ref={trackRef} className="life-years">
            {months.map((m, i) =>
              m.endsWith("-01") ? (
                <span key={m} style={{ left: `${(i / months.length) * 100}%` }}>
                  {m.slice(0, 4)}
                </span>
              ) : null,
            )}
          </div>
          <span />
        </div>

        <div className="life-rows" onMouseMove={(e) => setHoverMonth(monthFromEvent(e.clientX))}>
          {/* Crosshair + month readout, spanning every row. */}
          {hoverMonth != null && (
            <div className="life-grid life-cross-layer" aria-hidden>
              <span />
              <div className="relative">
                <span className="life-cross" style={{ left: `${xPct(hoverMonth)}%` }} />
                <span
                  className="life-cross-label"
                  style={{
                    left: `${xPct(hoverMonth)}%`,
                    transform: `translateX(${hoverMonth > months.length * 0.8 ? "-100%" : hoverMonth < months.length * 0.1 ? "0" : "-50%"})`,
                  }}
                >
                  {monthLabel(months[hoverMonth])}
                </span>
              </div>
              <span />
            </div>
          )}

          {visible.map((row, rowIndex) => {
            const color = areaColor(row.area)
            const values = months.map((_, i) => valueAt(row, i))
            const { area, line } = ridgePath(values)
            const gid = `life-g-${row.id.replace(/[^a-zA-Z0-9]/g, "-")}`
            const focused = hoverRow === row.id
            const hv = hoverMonth != null ? values[hoverMonth] : null
            const headroom = headroomById.get(row.id) ?? classifyLifecycleHeadroom(row)
            return (
              <div
                key={row.id}
                className={`life-grid life-row${focused ? " focus" : ""}`}
                style={{ height: measure === "best" ? ROW_H + 24 : ROW_H, animationDelay: `${Math.min(rowIndex, 20) * 18}ms` }}
                onMouseEnter={() => setHoverRow(row.id)}
              >
                <span className="life-label-wrap">
                  <Link href={row.href} className="life-label" onFocus={() => setHoverRow(row.id)}>
                    <span className="area-dot" style={{ background: color }} />
                    <span className="truncate">{row.name}</span>
                  </Link>
                  {headroomFilter === "all" && (
                    <button
                      type="button"
                      className="life-remove"
                      onClick={() => remove(row.id)}
                      aria-label={`Remove ${row.name} from the chart`}
                      title="Remove from the chart"
                    >
                      ×
                    </button>
                  )}
                </span>

                <div className="life-trackwrap">
                  <div className="life-track">
                    <svg viewBox={`0 0 ${months.length} 100`} preserveAspectRatio="none" aria-hidden>
                      <defs>
                        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={color} stopOpacity="0.85" />
                          <stop offset="100%" stopColor={color} stopOpacity="0.12" />
                        </linearGradient>
                      </defs>
                      {measure === "best" && (
                        <line
                          x1="0"
                          x2={months.length}
                          y1={100 - 0.85 * 92}
                          y2={100 - 0.85 * 92}
                          className="life-threshold"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                      <path d={area} fill={`url(#${gid})`} className="life-area" />
                      <path
                        d={line}
                        fill="none"
                        stroke={color}
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                      />
                    </svg>

                    {row.passed85 != null && row.passed85 >= 0 && (() => {
                      const leader85 = leaderAt(row, row.passed85, leaderCatalog)
                      return (
                        <span
                          className="life-mark"
                          style={{ left: `${xPct(row.passed85)}%`, bottom: `${markY(row, row.passed85)}%` }}
                          title={`First 85%: ${monthLabel(months[row.passed85])}${leader85 ? `, by ${leader85.model}` : ""}`}
                        >
                          85
                        </span>
                      )
                    })()}
                    {row.passed95 != null && row.passed95 >= 0 && row.passed95 !== row.passed85 && (() => {
                      const leader95 = leaderAt(row, row.passed95, leaderCatalog)
                      return (
                        <span
                          className="life-mark hi"
                          style={{ left: `${xPct(row.passed95)}%`, bottom: `${markY(row, row.passed95)}%` }}
                          title={`First 95%: ${monthLabel(months[row.passed95])}${leader95 ? `, by ${leader95.model}` : ""}`}
                        >
                          95
                        </span>
                      )
                    })()}
                    {hoverMonth != null && hv != null && (row.models[hoverMonth] > 0 || measure === "best") && (
                      <span
                        className="life-point"
                        style={{
                          left: `${xPct(hoverMonth)}%`,
                          bottom: `${Math.max(0, Math.min(1, hv)) * 92}%`,
                          background: color,
                        }}
                      />
                    )}
                  </div>
                  {measure === "best" && (
                    // Who held the best score, and for how long. A new name
                    // starts where a model beat the standing record.
                    <div className="life-reigns">
                      {reignsOf(row, leaderCatalog).map((reign, i) => {
                        const reignMonths = reign.end - reign.start + 1
                        const reignWidthPx =
                          months.length > 0 ? (reignMonths / months.length) * trackWidth : 0
                        const showLogo = reignWidthPx >= REIGN_LOGO_MIN_PX
                        const showLabel = reignWidthPx >= REIGN_LABEL_MIN_PX
                        const isDirectHover =
                          hoverReign?.rowId === row.id &&
                          hoverReign.reign.start === reign.start &&
                          hoverReign.reign.end === reign.end
                        const current =
                          isDirectHover ||
                          (hoverReign == null &&
                            hoverMonth != null &&
                            hoverMonth >= reign.start &&
                            hoverMonth <= reign.end)
                        const bestScore = reignBestScore(row, reign)
                        const dates = reignDatesLabel(months, reign)
                        const tooltip = [
                          reign.model,
                          reign.developer,
                          dates,
                          bestScore != null ? `Best ${(bestScore * 100).toFixed(1)}%` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                        return (
                          <span
                            key={`${reign.model}-${reign.start}`}
                            className={`life-reign${i % 2 ? " alt" : ""}${current ? " on" : ""}${showLogo && !showLabel ? " icon-only" : ""}`}
                            style={{
                              left: `${(reign.start / months.length) * 100}%`,
                              width: `${(reignMonths / months.length) * 100}%`,
                              ["--reign" as string]: color,
                            }}
                            title={tooltip}
                            onMouseEnter={() => {
                              setHoverRow(row.id)
                              setHoverReign({ rowId: row.id, reign })
                            }}
                            onMouseLeave={() => {
                              setHoverReign((cur) =>
                                cur?.rowId === row.id && cur.reign.start === reign.start ? null : cur,
                              )
                            }}
                          >
                            {showLogo && (
                              <LabLogo
                                developer={reign.developer}
                                size={16}
                                className={showLabel ? "ml-1" : undefined}
                              />
                            )}
                            {showLabel && <span className="life-reign-label">{reign.model}</span>}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>

                <span className={`life-meta ${row.status.toLowerCase().replace(" ", "-")}`}>
                  {hoverMonth != null ? (
                    measure === "models" ? (
                      `${row.models[hoverMonth]} ${row.models[hoverMonth] === 1 ? "model" : "models"}`
                    ) : row.best[hoverMonth] != null ? (
                      `${(row.best[hoverMonth]! * 100).toFixed(1)}%`
                    ) : (
                      "—"
                    )
                  ) : measure === "models" ? (
                    `${row.status} · peak ${peaks.get(row.id)}`
                  ) : (
                    <span
                      className={`life-headroom-badge is-${headroom.bucket}`}
                      title={headroom.badgeTitle}
                    >
                      {headroom.badgeLabel}
                    </span>
                  )}
                </span>
              </div>
            )
          })}
        </div>

        {visible.length === 0 && (
          <p className="ins-note py-6">
            {headroomFilter === "all"
              ? "No benchmarks on the chart. Add one above."
              : "No benchmarks match this headroom filter."}
          </p>
        )}
      </div>

      {/* READOUT: the hovered benchmark, in words. ----------------------- */}
      <div className="life-readout" aria-live="polite">
        {focusRow ? (
          <>
            <span className="area-dot" style={{ background: areaColor(focusRow.area) }} />
            <strong>{focusRow.name}</strong>
            <span>
              {hoverReign && hoverReign.rowId === focusRow.id ? (
                (() => {
                  const reign = hoverReign.reign
                  const bestScore = reignBestScore(focusRow, reign)
                  return (
                    <>
                      <strong>{reign.model}</strong>
                      {reign.developer ? ` · ${reign.developer}` : ""} ·{" "}
                      {reignDatesLabel(months, reign)}
                      {bestScore != null ? ` · Best ${(bestScore * 100).toFixed(1)}%` : ""}
                      {" · "}
                      {focusHeadroom ? focusHeadroom.badgeLabel : focusRow.status.toLowerCase()}
                    </>
                  )
                })()
              ) : (
                <>
                  {focusHeadroom ? focusHeadroom.badgeLabel : focusRow.status.toLowerCase()} · first used{" "}
                  {monthLabel(months[focusRow.firstMonth])} · {focusRow.totalModels.toLocaleString()} models all
                  time
                  {typeof focusRow.saturationIndex === "number"
                    ? ` · S ${Math.round(focusRow.saturationIndex * 100)}%`
                    : ""}
                  {focusRow.passed85 == null
                    ? " · no model has reached 85%"
                    : focusRow.passed85 < 0
                      ? " · passed 85% before 2023"
                      : ` · first 85% in ${monthLabel(months[focusRow.passed85])}${(() => {
                          const leader85 = leaderAt(focusRow, focusRow.passed85, leaderCatalog)
                          return leader85 ? ` by ${leader85.model}` : ""
                        })()}`}
                  {hoverMonth != null && (() => {
                    const hoverLeader = leaderAt(focusRow, hoverMonth, leaderCatalog)
                    return (
                      <>
                        {" "}
                        · {monthLabel(months[hoverMonth])}: {focusRow.models[hoverMonth]}{" "}
                        {focusRow.models[hoverMonth] === 1 ? "model" : "models"}, best so far{" "}
                        {focusRow.best[hoverMonth] != null
                          ? `${(focusRow.best[hoverMonth]! * 100).toFixed(1)}%`
                          : "—"}
                        {hoverLeader && (
                          <>
                            {" "}
                            held by <strong>{hoverLeader.model}</strong>
                            {hoverLeader.developer ? ` (${hoverLeader.developer})` : ""}
                          </>
                        )}
                      </>
                    )
                  })()}
                </>
              )}
            </span>
          </>
        ) : (
          <span>
            Filter by headroom or hover any benchmark to read it month by month and see which model led.
            The 85 and 95 flags mark when a model first reached that score.
          </span>
        )}
      </div>
    </div>
  )
}
