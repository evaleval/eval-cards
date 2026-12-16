"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"

import { ExpandablePanel, usePanelParam } from "@/components/expandable-panel"
import { LabLogo } from "@/components/lab-logo"
import { areaColor, areaLabel, type AreaId } from "@/lib/benchmark-areas"
import type { LifecycleMemberKind } from "@/lib/lifecycle-groups"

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
  /** Optional published saturation index in [0, 1] from BenchmarkIndexEntry. */
  saturationIndex?: number | null
  /** Optional published saturation verdict (`is_saturated`). */
  saturated?: boolean | null
  /** Optional latest known best 0–1 score across all models. */
  latestBest?: number | null
  /** Optional release date (YYYY-MM-DD) of newest model reported on this benchmark. */
  newestModelDate?: string | null
  /** Optional activity classification from BenchmarkIndexEntry ("active" | "dormant" | "unknown"). */
  activity?: "active" | "dormant" | "unknown"
  /** Optional pre-classified headroom bucket matching the homepage Still moving / Running out of headroom logic. */
  headroomState?: HeadroomBucket
  /** Benchmarks merged into this row (subtasks, older versions, other
   *  listings of the same benchmark). Each keeps its own row in `rows`. */
  groupMembers?: Array<{ id: string; kind: LifecycleMemberKind; versionLabel?: string }>
  /** Set on a merged benchmark: the id of the row it is merged into. */
  memberOf?: string | null
}

const CEILING_SCORE = 0.85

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
  const statSat = row.saturated === true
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
const MEASURES: readonly Measure[] = ["best", "models"]
type SortKey = "status" | "recent" | "models" | "first" | "best"
const SORTS: readonly SortKey[] = ["status", "recent", "models", "first", "best"]
const HEADROOM_FILTERS: readonly HeadroomFilter[] = ["all", "moving", "saturated", "dormant"]

const HEADROOM_ORDER: Record<HeadroomBucket, number> = { saturated: 0, moving: 1, dormant: 2 }
const ROW_H = 54
const DEFAULT_TRACK_WIDTH = 820
export const REIGN_LOGO_MIN_PX = 24
export const REIGN_LABEL_MIN_PX = 52

function monthLabel(month: string): string {
  const d = new Date(`${month}-01T00:00:00Z`)
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

function reignDatesLabel(months: readonly string[], reign: Reign, axisEndsNow = true): string {
  const start = monthLabel(months[reign.start])
  if (reign.end <= reign.start) return start
  const end = axisEndsNow && reign.end === months.length - 1 ? "now" : monthLabel(months[reign.end])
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
export const LIFECYCLE_DEFAULT_COUNT = 15

/** Models released in the last twelve months that were reported on it. */
export function recentModelsOf(row: LifecycleRow): number {
  let total = 0
  for (let i = Math.max(0, row.models.length - 12); i < row.models.length; i++) total += row.models[i] ?? 0
  return total
}

/** Months since the newest model reported on it; null when none is. */
export function monthsSinceLastUse(row: LifecycleRow): number | null {
  for (let i = row.models.length - 1; i >= 0; i--) {
    if (row.models[i] > 0) return row.models.length - 1 - i
  }
  return null
}

/** Near ceiling first, then still moving, then dormant; highest best score
 *  first within each. */
export function compareByHeadroom(a: LifecycleRow, b: LifecycleRow): number {
  const ha = classifyLifecycleHeadroom(a)
  const hb = classifyLifecycleHeadroom(b)
  return (
    HEADROOM_ORDER[ha.bucket] - HEADROOM_ORDER[hb.bucket] ||
    (hb.latestBest ?? -1) - (ha.latestBest ?? -1) ||
    b.totalModels - a.totalModels
  )
}

/**
 * The rows the chart opens with: of the rows that are not merged into
 * another, the `count` with the most models from the last year (ties: most
 * models all time).
 */
export function topRecentRows(rows: readonly LifecycleRow[], count: number): LifecycleRow[] {
  return rows
    .filter((r) => !r.memberOf && recentModelsOf(r) > 0)
    .sort((a, b) => recentModelsOf(b) - recentModelsOf(a) || b.totalModels - a.totalModels || a.id.localeCompare(b.id))
    .slice(0, count)
}

/**
 * The months the axis shows, as indexes into the chart's months: from
 * `begin`, or by default the first month any of `rows` was used, to `end`,
 * or by default the last month. A begin after the end is swapped.
 */
export function lifecycleWindow(
  rows: readonly LifecycleRow[],
  monthCount: number,
  begin: number | null = null,
  end: number | null = null,
): { start: number; end: number } {
  const last = Math.max(0, monthCount - 1)
  const clamp = (i: number) => Math.max(0, Math.min(last, i))
  const firstUse = rows.length > 0 ? Math.min(...rows.map((r) => r.firstMonth)) : 0
  const a = clamp(begin ?? firstUse)
  const b = clamp(end ?? last)
  return a <= b ? { start: a, end: b } : { start: b, end: a }
}

/**
 * The row between months `start` and `end` (inclusive): its arrays cut to the
 * window and month indexes shifted. A mark reached before the window is kept
 * as -1; one first reached after it is null, as it is not reached in view.
 */
export function windowLifecycleRow(row: LifecycleRow, start: number, end = row.models.length - 1): LifecycleRow {
  const last = row.models.length - 1
  if (start <= 0 && end >= last) return row
  const shift = (i: number | null) => (i == null || i > end ? null : i < start ? -1 : i - start)
  const inView = (s: number, e: number) => e >= start && s <= end
  const clip = (s: number, e: number): [number, number] => [Math.max(s, start) - start, Math.min(e, end) - start]
  return {
    ...row,
    models: row.models.slice(start, end + 1),
    best: row.best.slice(start, end + 1),
    leaders: row.leaders?.slice(start, end + 1),
    leaderRuns: row.leaderRuns
      ?.filter(([s, e]) => inView(s, e))
      .map(([s, e, idx]): LifecycleLeaderRun => [...clip(s, e), idx]),
    reigns: row.reigns
      ?.filter((r) => inView(r.start, r.end))
      .map((r) => {
        const [s, e] = clip(r.start, r.end)
        return { ...r, start: s, end: e }
      }),
    passed85: shift(row.passed85),
    passed95: shift(row.passed95),
    firstMonth: Math.max(0, Math.min(end - start, row.firstMonth - start)),
  }
}

export interface LifecycleCount {
  /** Rows on the chart: benchmarks not merged into another row. */
  rows: number
  /** Benchmarks those rows stand for, their merged members included. */
  benchmarks: number
}

/**
 * Rows and benchmarks per headroom filter, over the rows `include` keeps. A
 * merged benchmark is counted with its row, in that row's headroom group.
 */
export function countLifecycleRows(
  rows: readonly LifecycleRow[],
  include: (row: LifecycleRow) => boolean = () => true,
): Record<HeadroomFilter, LifecycleCount> {
  const ids = new Set(rows.map((r) => r.id))
  const counts: Record<HeadroomFilter, LifecycleCount> = {
    all: { rows: 0, benchmarks: 0 },
    moving: { rows: 0, benchmarks: 0 },
    saturated: { rows: 0, benchmarks: 0 },
    dormant: { rows: 0, benchmarks: 0 },
  }
  for (const r of rows) {
    // A member whose row is missing stands on its own.
    if ((r.memberOf && ids.has(r.memberOf)) || !include(r)) continue
    const benchmarks = 1 + (r.groupMembers ?? []).filter((m) => ids.has(m.id) && m.id !== r.id).length
    for (const filter of HEADROOM_FILTERS) {
      if (!matchesHeadroomFilter(r, filter)) continue
      counts[filter].rows += 1
      counts[filter].benchmarks += benchmarks
    }
  }
  return counts
}

const MEMBER_KIND_LABEL: Record<LifecycleMemberKind, string> = {
  subtask: "subtask",
  version: "older version",
  copy: "other listing",
}

function membersSummary(members: NonNullable<LifecycleRow["groupMembers"]>): string {
  const counts = new Map<LifecycleMemberKind, number>()
  for (const m of members) counts.set(m.kind, (counts.get(m.kind) ?? 0) + 1)
  return [...counts]
    .map(([kind, n]) => `${n} ${MEMBER_KIND_LABEL[kind]}${n === 1 ? "" : "s"}`)
    .join(", ")
}

const SINCE_OPTIONS = ["any", "3", "6", "12"] as const
type SinceOption = (typeof SINCE_OPTIONS)[number]
const MIN_MODEL_OPTIONS = ["20", "50", "100", "250"] as const
type MinModelsOption = (typeof MIN_MODEL_OPTIONS)[number]
const COUNT_OPTIONS = ["15", "30", "60", "all"] as const
type CountOption = (typeof COUNT_OPTIONS)[number]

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
  months: allMonths,
  rows,
  leaderCatalog,
  variant = "inline",
}: {
  months: string[]
  rows: LifecycleRow[]
  leaderCatalog?: LifecycleLeader[]
  /** "expanded" adds the deep-dive filters and keeps them in the URL. */
  variant?: "inline" | "expanded"
}) {
  const expanded = variant === "expanded"
  const [measure, setMeasure] = usePanelParam<Measure>("measure", "best", MEASURES)
  const [sort, setSort] = usePanelParam<SortKey>("sort", "status", SORTS)
  const [headroomFilter, setHeadroomFilter] = usePanelParam<HeadroomFilter>("status", "all", HEADROOM_FILTERS)
  const [since, setSince] = usePanelParam<SinceOption>("since", "any", SINCE_OPTIONS)
  const [area, setArea] = usePanelParam<string>("area", "all")
  const [minModels, setMinModels] = usePanelParam<MinModelsOption>("min", "20", MIN_MODEL_OPTIONS)
  const [countParam, setCount] = usePanelParam<CountOption>("rows", "15", COUNT_OPTIONS)
  // The axis range, as "YYYY-MM"; empty means from first use to now.
  const [beginParam, setBeginParam] = usePanelParam<string>("begin", "")
  const [endParam, setEndParam] = usePanelParam<string>("end", "")
  const [addedParam, setAddedParam] = usePanelParam<string>("add", "")
  const [openParam, setOpenParam] = usePanelParam<string>("open", "")
  const added = useMemo(() => (addedParam ? addedParam.split(",") : []), [addedParam])
  const openGroups = useMemo(() => new Set(openParam ? openParam.split(",") : []), [openParam])
  const [removed, setRemoved] = useState<string[]>([])
  const [query, setQuery] = useState("")
  const [pickerOpen, setPickerOpen] = useState(false)

  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows])
  const headroomById = useMemo(
    () => new Map(rows.map((r) => [r.id, classifyLifecycleHeadroom(r)])),
    [rows],
  )
  const areas = useMemo(() => {
    const present = new Set(rows.map((r) => r.area))
    return [...present].sort((a, b) => areaLabel(a).localeCompare(areaLabel(b)))
  }, [rows])

  // The expanded view's filters narrow which rows compete for a place; the
  // headroom pills apply in both views.
  const passesFilters = useCallback(
    (r: LifecycleRow) => {
      if (!expanded) return true
      if (since !== "any") {
        const ago = monthsSinceLastUse(r)
        if (ago == null || ago >= Number(since)) return false
      }
      if (area !== "all" && r.area !== area) return false
      return r.totalModels >= Number(minModels)
    },
    [expanded, since, area, minModels],
  )

  const filterCounts = useMemo(() => countLifecycleRows(rows, passesFilters), [rows, passesFilters])

  const count = expanded
    ? countParam === "all"
      ? Number.POSITIVE_INFINITY
      : Number(countParam)
    : LIFECYCLE_DEFAULT_COUNT

  const baseIds = useMemo(() => {
    const eligible = rows.filter((r) => passesFilters(r) && matchesHeadroomFilter(r, headroomFilter))
    return topRecentRows(eligible, count).map((r) => r.id)
  }, [rows, passesFilters, headroomFilter, count])

  const removedSet = useMemo(() => new Set(removed), [removed])
  const shownIds = useMemo(() => {
    const ids = [...baseIds, ...added.filter((id) => rowById.has(id) && !baseIds.includes(id))]
    return ids.filter((id) => !removedSet.has(id))
  }, [baseIds, added, rowById, removedSet])
  const shownSet = useMemo(() => new Set(shownIds), [shownIds])
  const customised = added.length > 0 || removed.length > 0

  const add = (id: string) => {
    setRemoved((cur) => cur.filter((x) => x !== id))
    if (!added.includes(id) && !baseIds.includes(id)) setAddedParam([...added, id].join(","))
    setQuery("")
  }
  const remove = (id: string) => {
    if (added.includes(id)) setAddedParam(added.filter((x) => x !== id).join(","))
    else setRemoved((cur) => [...cur, id])
  }
  const reset = () => {
    setAddedParam("")
    setRemoved([])
  }
  const toggleGroup = (id: string) => {
    const next = new Set(openGroups)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpenParam([...next].join(","))
  }

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows
      .filter(
        (r) =>
          !shownSet.has(r.id) &&
          matchesHeadroomFilter(r, headroomFilter) &&
          (!q || r.name.toLowerCase().includes(q) || r.id.includes(q)),
      )
      .sort((a, b) => recentModelsOf(b) - recentModelsOf(a) || b.totalModels - a.totalModels)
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

  const fullRows = useMemo(() => {
    const list = shownIds.map((id) => rowById.get(id)!).sort((a, b) =>
      sort === "recent"
        ? recentModelsOf(b) - recentModelsOf(a)
        : sort === "models"
          ? b.totalModels - a.totalModels
          : sort === "first"
            ? a.firstMonth - b.firstMonth
            : sort === "best"
              ? (headroomById.get(b.id)?.latestBest ?? -1) - (headroomById.get(a.id)?.latestBest ?? -1)
              : compareByHeadroom(a, b),
    )
    // An opened row lists its merged benchmarks right beneath it, each on
    // its own curve.
    const out: Array<{ row: LifecycleRow; memberKind?: LifecycleMemberKind; versionLabel?: string }> = []
    const placed = new Set<string>()
    for (const row of list) {
      if (placed.has(row.id)) continue
      placed.add(row.id)
      out.push({ row })
      if (!openGroups.has(row.id)) continue
      for (const m of row.groupMembers ?? []) {
        const member = rowById.get(m.id)
        if (!member || placed.has(m.id)) continue
        placed.add(m.id)
        out.push({ row: member, memberKind: m.kind, versionLabel: m.versionLabel })
      }
    }
    return out
  }, [shownIds, rowById, sort, headroomById, openGroups])

  // The axis starts where the earliest row on the chart was first used, so
  // no curve is cut; the expanded view can set its own begin and end. Which
  // rows are shown (last used, area, …) never changes a row's own curve.
  const monthIndex = (m: string) => {
    const i = allMonths.indexOf(m)
    return i >= 0 ? i : null
  }
  const win = lifecycleWindow(
    fullRows.map((item) => item.row),
    allMonths.length,
    expanded && beginParam ? monthIndex(beginParam) : null,
    expanded && endParam ? monthIndex(endParam) : null,
  )
  const months = useMemo(() => allMonths.slice(win.start, win.end + 1), [allMonths, win.start, win.end])
  const visible = useMemo(
    () => fullRows.map((item) => ({ ...item, row: windowLifecycleRow(item.row, win.start, win.end) })),
    [fullRows, win.start, win.end],
  )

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

  // The hovered row as drawn (cut to the window) and in full.
  const focusRow = hoverRow ? visible.find((v) => v.row.id === hoverRow)?.row : undefined
  const focusFull = focusRow ? rowById.get(focusRow.id) : undefined
  const focusHeadroom = focusRow ? headroomById.get(focusRow.id) : undefined
  const xPct = (i: number) => ((i + 0.5) / months.length) * 100

  return (
    <div className="life">
      {/* HEADROOM / SATURATION FILTER PILL STRIP ------------------------- */}
      <div className="life-filter-strip" role="group" aria-label="Filter benchmarks by headroom and saturation">
        {FILTER_PILLS.map((pill) => {
          const active = headroomFilter === pill.id
          const pillCount = filterCounts[pill.id]
          return (
            <button
              key={pill.id}
              type="button"
              className={`life-filter-pill${active ? " on" : ""}`}
              aria-pressed={active}
              onClick={() => setHeadroomFilter(pill.id)}
              title={`${pillCount.rows.toLocaleString()} rows covering ${pillCount.benchmarks.toLocaleString()} benchmarks`}
            >
              {pill.dot && <span className={`life-filter-dot ${pill.dot}`} aria-hidden />}
              <span>{pill.label}</span>
              <span className="life-filter-pill-count">
                {pillCount.rows.toLocaleString()}
                {pillCount.benchmarks > pillCount.rows && (
                  <span className="life-filter-pill-sub"> · {pillCount.benchmarks.toLocaleString()}</span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      {(() => {
        const c = filterCounts[headroomFilter]
        const merged = c.benchmarks - c.rows
        return (
          <p className="life-count-note">
            {c.rows.toLocaleString()} {c.rows === 1 ? "row" : "rows"} covering {c.benchmarks.toLocaleString()}{" "}
            {c.benchmarks === 1 ? "benchmark" : "benchmarks"}
            {merged > 0
              ? `; ${merged.toLocaleString()} ${merged === 1 ? "is a subtask, older version or other listing" : "are subtasks, older versions or other listings"} merged into another row.`
              : "."}
          </p>
        )
      })()}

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
            placeholder={`+ Add a benchmark (${Math.max(0, rows.length - shownIds.length).toLocaleString()} more)`}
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
                      {r.memberOf && rowById.get(r.memberOf) ? ` · part of ${rowById.get(r.memberOf)!.name}` : ""}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
        {customised && (
          <button type="button" className="ec-pill" onClick={reset}>
            Reset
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
            <option value="status">Near ceiling first</option>
            <option value="best">Best score</option>
            <option value="recent">Most models, last year</option>
            <option value="models">Most models, all time</option>
            <option value="first">First used</option>
          </select>
        </label>
      </div>

      {expanded && (
        <div className="life-controls life-controls-more" role="group" aria-label="More filters">
          <label className="life-sort">
            <span>Last used</span>
            <select className="ec-select" value={since} onChange={(e) => setSince(e.target.value as SinceOption)}>
              <option value="any">Any time</option>
              <option value="3">Last 3 months</option>
              <option value="6">Last 6 months</option>
              <option value="12">Last 12 months</option>
            </select>
          </label>
          <label className="life-sort">
            <span>Area</span>
            <select className="ec-select" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="all">All areas</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {areaLabel(a)}
                </option>
              ))}
            </select>
          </label>
          <label className="life-sort">
            <span>At least</span>
            <select
              className="ec-select"
              value={minModels}
              onChange={(e) => setMinModels(e.target.value as MinModelsOption)}
            >
              {MIN_MODEL_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} models
                </option>
              ))}
            </select>
          </label>
          <label className="life-sort">
            <span>Rows</span>
            <select className="ec-select" value={countParam} onChange={(e) => setCount(e.target.value as CountOption)}>
              {COUNT_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c === "all" ? "All" : c}
                </option>
              ))}
            </select>
          </label>
          <label className="life-sort">
            <span>Begin</span>
            <input
              type="month"
              className="ec-select"
              min={allMonths[0]}
              max={allMonths[allMonths.length - 1]}
              value={beginParam || (allMonths[win.start] ?? "")}
              onChange={(e) => setBeginParam(e.target.value)}
              aria-label="First month on the axis"
            />
          </label>
          <label className="life-sort">
            <span>End</span>
            <input
              type="month"
              className="ec-select"
              min={allMonths[0]}
              max={allMonths[allMonths.length - 1]}
              value={endParam || (allMonths[win.end] ?? "")}
              onChange={(e) => setEndParam(e.target.value)}
              aria-label="Last month on the axis"
            />
          </label>
          {(beginParam || endParam) && (
            <button
              type="button"
              className="ec-pill"
              onClick={() => {
                setBeginParam("")
                setEndParam("")
              }}
            >
              Full range
            </button>
          )}
        </div>
      )}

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
            {months.map((m, i) => {
              // Years at each January; the first month is labelled too when
              // the axis starts mid-year and the next January is not close.
              const startLabel =
                i === 0 && !m.endsWith("-01") && !months.slice(1, 4).some((x) => x.endsWith("-01"))
              if (!m.endsWith("-01") && !startLabel) return null
              return (
                <span key={m} style={{ left: `${(i / months.length) * 100}%` }}>
                  {startLabel ? monthLabel(m) : m.slice(0, 4)}
                </span>
              )
            })}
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

          {visible.map(({ row, memberKind, versionLabel }, rowIndex) => {
            const color = areaColor(row.area)
            const values = months.map((_, i) => valueAt(row, i))
            const { area: areaPath, line } = ridgePath(values)
            const gid = `life-g-${variant}-${row.id.replace(/[^a-zA-Z0-9]/g, "-")}`
            const members = (row.groupMembers ?? []).filter((m) => rowById.has(m.id))
            const groupOpen = openGroups.has(row.id)
            const focused = hoverRow === row.id
            const hv = hoverMonth != null ? values[hoverMonth] : null
            const headroom = headroomById.get(row.id) ?? classifyLifecycleHeadroom(row)
            return (
              <div
                key={row.id}
                className={`life-grid life-row${focused ? " focus" : ""}${memberKind ? " member" : ""}`}
                style={{ height: measure === "best" ? ROW_H + 24 : ROW_H, animationDelay: `${Math.min(rowIndex, 20) * 18}ms` }}
                onMouseEnter={() => setHoverRow(row.id)}
              >
                <span className="life-label-wrap">
                  <Link href={row.href} className="life-label" onFocus={() => setHoverRow(row.id)}>
                    <span className="area-dot" style={{ background: color }} />
                    <span className="truncate">{row.name}</span>
                  </Link>
                  {memberKind && (
                    <span className="life-member-kind">
                      {memberKind === "version" && versionLabel ? `v${versionLabel.replace(/^v/i, "")}` : MEMBER_KIND_LABEL[memberKind]}
                    </span>
                  )}
                  {!memberKind && members.length > 0 && (
                    <button
                      type="button"
                      className={`life-group-chip${groupOpen ? " on" : ""}`}
                      aria-expanded={groupOpen}
                      onClick={() => toggleGroup(row.id)}
                      title={`${groupOpen ? "Hide" : "Show"} ${membersSummary(members)}, each with its own curve`}
                    >
                      +{members.length}
                    </button>
                  )}
                  {!memberKind && (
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
                      <path d={areaPath} fill={`url(#${gid})`} className="life-area" />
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
                        const dates = reignDatesLabel(months, reign, win.end === allMonths.length - 1)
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
            {headroomFilter === "all" && !expanded
              ? "No benchmarks on the chart. Add one above."
              : "No benchmarks match these filters."}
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
                      {reignDatesLabel(months, reign, win.end === allMonths.length - 1)}
                      {bestScore != null ? ` · Best ${(bestScore * 100).toFixed(1)}%` : ""}
                      {" · "}
                      {focusHeadroom ? focusHeadroom.badgeLabel : focusRow.status.toLowerCase()}
                    </>
                  )
                })()
              ) : (
                <>
                  {focusHeadroom ? focusHeadroom.badgeLabel : focusRow.status.toLowerCase()} · first used{" "}
                  {monthLabel(allMonths[(focusFull ?? focusRow).firstMonth])} · {focusRow.totalModels.toLocaleString()}{" "}
                  models all time
                  {typeof focusRow.saturationIndex === "number"
                    ? ` · S ${Math.round(focusRow.saturationIndex * 100)}%`
                    : ""}
                  {(() => {
                    const full = focusFull ?? focusRow
                    if (full.passed85 == null) return " · no model has reached 85%"
                    if (full.passed85 < 0) return ` · passed 85% before ${allMonths[0]?.slice(0, 4) ?? "the chart starts"}`
                    const leader85 = leaderAt(full, full.passed85, leaderCatalog)
                    return ` · first 85% in ${monthLabel(allMonths[full.passed85])}${leader85 ? ` by ${leader85.model}` : ""}`
                  })()}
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
            Hover any benchmark to read it month by month and see which model led. A +N button shows
            the subtasks and older versions merged into a row, each with its own curve. The 85 and 95
            flags mark when a model first reached that score.
          </span>
        )}
      </div>
    </div>
  )
}

/** The chart with a full-screen view that adds filters and more rows. */
export function LifecycleChartPanel(props: {
  months: string[]
  rows: LifecycleRow[]
  leaderCatalog?: LifecycleLeader[]
}) {
  return (
    <ExpandablePanel
      id="lifecycle"
      title="Who led each benchmark, and when"
      description="Filter by when a benchmark was last used, its area and how many models it has, or show more rows; these choose which benchmarks appear and never cut a curve. Begin and End set the months on the axis, which by default run from the first use of any benchmark shown to now. The settings are kept in the link."
      expanded={<LifecycleChart {...props} variant="expanded" />}
    >
      <LifecycleChart {...props} />
    </ExpandablePanel>
  )
}
