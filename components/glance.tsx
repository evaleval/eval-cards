"use client"

// "At a glance" bands for a benchmark page and a model page: what the
// record says, before the reader reaches the metadata below. Each fetches
// its own small payload (deduplicated via a shared in-flight/resolved cache)
// and renders nothing until it arrives, so a page with no comparable scores
// simply has no band.

import "./detail-redesign.css"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { LabLogo } from "@/components/lab-logo"
import { AREAS, areaColor, areaLabel, type AreaId } from "@/lib/benchmark-areas"
import { glanceHeadlineName, selectGlanceHeadline } from "@/lib/benchmark-glance"
import { categoryLabel } from "@/lib/benchmark-tags"
import type { BenchmarkField, BenchmarkFieldScale, BenchmarkGlance, ModelGlance } from "@/lib/glance"
import { routeIdToPath } from "@/lib/utils"

function embedQuery(params: Record<string, string | null | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v)
  const s = qs.toString()
  return s ? `?${s}` : ""
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`

export function formatFieldScore(v: number, scale?: BenchmarkFieldScale | null): string {
  if (!scale || scale.isPercent) return pct(v)
  const abs = Math.abs(v)
  let num: string
  if (abs >= 1000) num = Math.round(v).toLocaleString("en-US")
  else if (abs >= 100) num = v.toFixed(1).replace(/\.0$/, "")
  else num = v.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")
  const unit = scale.unit?.trim().toLowerCase()
  if (unit === "percent" || unit === "%") return `${num}%`
  if (unit === "ms" || unit === "milliseconds" || unit === "millisecond") return `${num} ms`
  if (unit === "s" || unit === "sec" || unit === "seconds" || unit === "second") return `${num} s`
  if (unit === "usd") return `$${num}`
  return num
}

function monthLabel(value: string | null): string | null {
  if (!value) return null
  const d = new Date(`${value.slice(0, 7)}-01T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

// ---------------------------------------------------------------------------
// Shared client fetch deduplication cache
//
// Eliminates double `/api/model-glance` (ModelGlanceBand + BenchmarkDetail)
// and double `/api/benchmark-glance` (BenchmarkGlanceBand + useBenchmarkDisplayName)
// fetches on detail pages.
// ---------------------------------------------------------------------------

const MAX_GLANCE_CACHE_ENTRIES = 96
const inflightGlanceCache = new Map<string, Promise<unknown>>()
const resolvedGlanceCache = new Map<string, unknown>()

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T) {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > MAX_GLANCE_CACHE_ENTRIES) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

/** Resolves to the payload (null when the route answers null); rejects on an
 *  HTTP or network failure, which is not cached so the next caller retries. */
function fetchGlance<T>(url: string): Promise<T | null> {
  if (resolvedGlanceCache.has(url)) {
    return Promise.resolve(resolvedGlanceCache.get(url) as T | null)
  }
  const existing = inflightGlanceCache.get(url)
  if (existing) {
    return existing as Promise<T | null>
  }
  const promise = fetch(url)
    .then((r) => {
      if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
      return r.json()
    })
    .then((payload) => {
      setBoundedCache(resolvedGlanceCache, url, payload)
      return payload as T | null
    })
    .finally(() => {
      inflightGlanceCache.delete(url)
    })
  inflightGlanceCache.set(url, promise)
  return promise
}

export function fetchGlanceCached<T>(url: string): Promise<T | null> {
  return fetchGlance<T>(url).catch(() => null)
}

export function fetchModelGlanceCached(routeId: string): Promise<ModelGlance | null> {
  return fetchGlanceCached<ModelGlance>(`/api/model-glance?id=${encodeURIComponent(routeId)}`)
}

export function fetchBenchmarkGlanceCached(benchmarkId: string): Promise<BenchmarkGlance | null> {
  return fetchGlanceCached<BenchmarkGlance>(`/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}`)
}

type GlanceStatus = "idle" | "pending" | "loaded" | "failed"

function useGlanceState<T>(url: string | null): { data: T | null; status: GlanceStatus } {
  const cachedState = (u: string | null) =>
    u && resolvedGlanceCache.has(u)
      ? { url: u, data: resolvedGlanceCache.get(u) as T | null, status: "loaded" as GlanceStatus }
      : { url: u, data: null, status: (u ? "pending" : "idle") as GlanceStatus }
  const [state, setState] = useState(() => cachedState(url))
  useEffect(() => {
    const initial = cachedState(url)
    setState(initial)
    if (!url || initial.status === "loaded") return
    let active = true
    fetchGlance<T>(url).then(
      (payload) => {
        if (active) setState({ url, data: payload, status: "loaded" })
      },
      () => {
        if (active) setState({ url, data: null, status: "failed" })
      },
    )
    return () => {
      active = false
    }
  }, [url])
  return state.url === url ? { data: state.data, status: state.status } : cachedState(url)
}

function useGlance<T>(url: string | null): T | null {
  return useGlanceState<T>(url).data
}

export function readStyleFromUrl(fallback: "beeswarm" | "histogram"): "beeswarm" | "histogram" {
  if (typeof window === "undefined") return fallback
  try {
    const param = new URLSearchParams(window.location.search).get("style")?.toLowerCase()
    if (param === "beeswarm" || param === "histogram") return param
  } catch {
    // Opaque origin or malformed search string — fall back cleanly.
  }
  return fallback
}

export interface HistogramBin {
  idx: number
  count: number
  x: number
  w: number
  y: number
  h: number
  lo: number
  hi: number
}

/**
 * Bin a list of numeric scores across `[lo, hi]` into `binCount` equal-width
 * vertical histogram bars in a 0–100 SVG coordinate space.
 */
export function buildHistogramBins(
  scores: readonly number[],
  lo: number,
  hi: number,
  binCount: number,
  maxHeight = 86,
  minNonEmptyHeight = 4,
): HistogramBin[] {
  const safeCount = Math.max(1, Math.round(binCount))
  const span = hi - lo > 0 ? hi - lo : 1
  const counts = new Array<number>(safeCount).fill(0)
  for (const s of scores) {
    if (!Number.isFinite(s)) continue
    const ratio = Math.max(0, Math.min(0.999999, (s - lo) / span))
    counts[Math.floor(ratio * safeCount)] += 1
  }
  const maxCount = Math.max(...counts, 1)
  const binW = 100 / safeCount
  return counts.map((count, idx) => {
    const height = count > 0 ? Math.max(minNonEmptyHeight, (count / maxCount) * maxHeight) : 0
    return {
      idx,
      count,
      x: idx * binW,
      w: binW,
      y: 100 - height,
      h: height,
      lo: lo + (idx / safeCount) * span,
      hi: lo + ((idx + 1) / safeCount) * span,
    }
  })
}

// ---------------------------------------------------------------------------
// Benchmark
// ---------------------------------------------------------------------------

export interface GlanceMetricSwitcher {
  items: Array<{
    key: string
    label: string
    count?: number
    isDefault?: boolean
  }>
  activeKey: string | null
  onSelect: (key: string | null) => void
}

export function BenchmarkGlanceBand({
  benchmarkId,
  metric,
  sliceId,
  metricSwitcher,
  defaultDistributionStyle = "histogram",
  initialGlance,
  initialField,
  fieldFallback,
}: {
  benchmarkId: string | null | undefined
  /** The selected metric when it is not the benchmark's default. */
  metric?: string | null
  /** Active slice id for slice-only benchmarks (grain === "slice"). */
  sliceId?: string | null
  metricSwitcher?: GlanceMetricSwitcher | null
  defaultDistributionStyle?: "beeswarm" | "histogram"
  initialGlance?: BenchmarkGlance | null
  initialField?: BenchmarkField | null
  /** Drawn in place of both charts when the benchmark has no comparable
   *  higher-is-better field to plot. */
  fieldFallback?: React.ReactNode
}) {
  const router = useRouter()
  const fetchedGlance = useGlanceState<BenchmarkGlance>(
    !initialGlance && benchmarkId ? `/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}` : null,
  )
  const g = initialGlance ?? fetchedGlance.data
  // One fetch feeds both charts: every model's score and date.
  const fetchedField = useGlanceState<BenchmarkField>(
    !initialField && benchmarkId
      ? `/api/benchmark-field?id=${encodeURIComponent(benchmarkId)}${metric ? `&metric=${encodeURIComponent(metric)}` : ""}${sliceId ? `&slice=${encodeURIComponent(sliceId)}` : ""}`
      : null,
  )
  const field: FieldState = initialField
    ? { data: initialField, status: "loaded" }
    : fetchedField
  const [distStyle, setDistStyle] = useState<"beeswarm" | "histogram">(defaultDistributionStyle)
  useEffect(() => {
    const fromUrl = readStyleFromUrl(defaultDistributionStyle)
    if (fromUrl !== defaultDistributionStyle) setDistStyle(fromUrl)
  }, [defaultDistributionStyle])

  if (!benchmarkId) return null
  // A placeholder holds the band's place while it loads, so a slow first
  // request reads as loading rather than as a page with no summary.
  if (!g) {
    return fetchedGlance.status === "pending" ? (
      <section className="glance glance-pending" aria-busy="true" aria-label="At a glance" />
    ) : null
  }
  const headlineScale = g.top.length > 0 ? null : (field.data?.scale ?? null)
  const hasDirection = headlineScale == null || headlineScale.lowerIsBetter !== null
  const { leader, runnerUp } = !hasDirection
    ? { leader: null, runnerUp: null }
    : g.top.length > 0
      ? selectGlanceHeadline(g.top)
      : selectGlanceHeadline(field.data?.points ?? [])
  const fallbackRecords = (() => {
    if (g.recordHolders > 0 || !field.data?.points.length) return null
    if (field.data.scale?.lowerIsBetter === null) return null
    const lowerIsBetter = field.data.scale?.lowerIsBetter === true
    const dated = field.data.points
      .filter((p) => p.date)
      .slice()
      .sort((a, b) => a.date!.localeCompare(b.date!) || (lowerIsBetter ? a.score - b.score : b.score - a.score))
    let best = lowerIsBetter ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
    let count = 0
    let lastLeader: string | null = null
    let firstMonth: string | null = null
    for (const p of dated) {
      if (lowerIsBetter ? p.score < best : p.score > best) {
        best = p.score
        if (!firstMonth) firstMonth = p.date!.slice(0, 7)
        if (p.model !== lastLeader) count += 1
        lastLeader = p.model
      }
    }
    return count > 0 ? { count, firstMonth } : null
  })()
  const recordHoldersCount = g.recordHolders > 0 ? g.recordHolders : (fallbackRecords?.count ?? 0)
  const firstRecordMonth = g.frontier[0]?.month ?? fallbackRecords?.firstMonth ?? null
  const newestModelName = g.newestModelName ?? undefined
  const color = areaColor(g.area)

  const showMetricSwitcher = Boolean(metricSwitcher && metricSwitcher.items.length > 1)

  return (
    <section className="glance" aria-label="At a glance">
      <div className="glance-head">
        <div>
          <div className="kicker mb-2">At a glance</div>
          {leader ? (
            <h2 className="glance-finding">
              <strong>{leader.model}</strong> leads with{" "}
              <strong>{formatFieldScore(leader.score, headlineScale)}</strong>
              {runnerUp && (
                <span>
                  , ahead of {glanceHeadlineName(runnerUp, leader)} (
                  {formatFieldScore(runnerUp.score, headlineScale)})
                </span>
              )}.
            </h2>
          ) : (
            <h2 className="glance-finding">
              <strong>{g.modelsCount.toLocaleString()}</strong> models reported, from{" "}
              <strong>{g.sourcesCount}</strong> {g.sourcesCount === 1 ? "source" : "sources"}.
            </h2>
          )}
        </div>
        <div className="glance-chips">
          <span className="glance-chip">
            <span className="area-dot" style={{ background: color }} />
            {categoryLabel(g.category)}
          </span>
          <span className={`glance-chip ${g.activity}`}>
            {g.activity === "active" ? "In use" : g.activity === "dormant" ? "Dormant" : "Not dated"}
          </span>
          {g.saturationIndex != null && (
            <span className={`glance-chip${g.saturated ? " warn" : ""}`} title="Saturation index over the top five models; higher means they are harder to tell apart.">
              {g.saturated ? "Saturated" : "Saturation"} {Math.round(g.saturationIndex * 100)}%
            </span>
          )}
        </div>
      </div>

      {(showMetricSwitcher || g.related.length > 1 || Boolean(g.supersededBy)) && (
      <div className="glance-filters">
      {showMetricSwitcher && metricSwitcher && (
        <div
          className="glance-metric-bar"
          data-glance-metric-switcher=""
          role="group"
          aria-label="Switch benchmark metric"
        >
          <span className="kicker">Metric</span>
          {metricSwitcher.items.slice(0, 6).map((item) => {
            const isActive =
              metricSwitcher.activeKey === item.key ||
              (metricSwitcher.activeKey == null && Boolean(item.isDefault))
            return (
              <button
                key={item.key}
                type="button"
                className={`glance-metric-pill${isActive ? " on" : ""}`}
                aria-pressed={isActive}
                onClick={() => metricSwitcher.onSelect(item.isDefault && isActive ? null : item.key)}
              >
                <span>{item.label}</span>
                {typeof item.count === "number" && (
                  <span className="cnt tabular-nums">{item.count}</span>
                )}
              </button>
            )
          })}
          {metricSwitcher.items.length > 6 && (
            <span className="glance-more">+{metricSwitcher.items.length - 6} more below</span>
          )}
        </div>
      )}

      {g.related.length > 1 && (
        <div className="glance-related">
          <span className="kicker">{g.relatedLabel ?? "Related"}</span>
          {g.related.slice(0, 14).map((r) =>
            r.current ? (
              <span key={r.id} className="bench-version on" aria-current="page">
                {r.label}
              </span>
            ) : (
              <Link
                key={r.id}
                href={r.href}
                prefetch={false}
                className="bench-version"
                title={`${r.models.toLocaleString()} models`}
              >
                {r.label}
              </Link>
            ),
          )}
          {g.related.length > 14 && <span className="glance-more">+{g.related.length - 14} more</span>}
        </div>
      )}
      {g.supersededBy && (
        <div className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12.5px] leading-[1.5] text-[color:var(--fg-muted)]">
          <span>
            Viewing{" "}
            <strong className="font-medium text-[color:var(--fg)]">
              {g.supersededBy.currentVersion}
            </strong>{" "}
            — newer {g.supersededBy.kind === "edition" ? "edition" : "revision"}{" "}
            <Link
              href={g.supersededBy.latestHref}
              prefetch={false}
              className="font-medium text-[color:var(--accent)] underline underline-offset-2 hover:text-[color:var(--accent-hover)]"
            >
              {g.supersededBy.latestName} ({g.supersededBy.latestVersion})
            </Link>{" "}
            is available; scores are not directly comparable across versions.
          </span>
        </div>
      )}
      </div>
      )}

      <div className="glance-tiles">
        <Tile value={g.modelsCount.toLocaleString()} label="Models" />
        <Tile value={String(g.sourcesCount)} label={g.sourcesCount === 1 ? "Source" : "Sources"} />
        <Tile value={monthLabel(g.newestModelDate) ?? "—"} label="Newest model" detail={newestModelName} />
        <Tile
          value={recordHoldersCount > 0 ? String(recordHoldersCount) : "—"}
          label="Record-holders"
          detail={firstRecordMonth ? `since ${monthLabel(firstRecordMonth)}` : undefined}
        />
      </div>

      {field.status === "loaded" && !field.data && fieldFallback ? (
        <div className="glance-fallback">{fieldFallback}</div>
      ) : (
      <div className="glance-cols">
        <div>
          <h3 className="glance-h3">
            Best score over time
            <a
              className="glance-embed"
              href={`/embed/eval/frontier/${g.embedId}${embedQuery({ metric })}`}
              target="_blank"
              rel="noreferrer"
              title="Open the embeddable frontier chart"
            >
              embed ↗
            </a>
          </h3>
          <FrontierChart field={field.data} fieldStatus={field.status} color={color} />
        </div>
        <div>
          <h3 className="glance-h3">
            <span>How models score</span>
            <span className="inline-flex items-center gap-2.5">
              <span className="dist-style-toggle" role="group" aria-label="Distribution plot style">
                <button
                  type="button"
                  className={distStyle === "beeswarm" ? "on" : ""}
                  aria-pressed={distStyle === "beeswarm"}
                  onClick={() => setDistStyle("beeswarm")}
                >
                  Beeswarm
                </button>
                <button
                  type="button"
                  className={distStyle === "histogram" ? "on" : ""}
                  aria-pressed={distStyle === "histogram"}
                  onClick={() => setDistStyle("histogram")}
                >
                  Density
                </button>
              </span>
              <a
                className="glance-embed"
                href={`/embed/eval/distribution/${g.embedId}${embedQuery({ style: distStyle === "beeswarm" ? "beeswarm" : null, metric })}`}
                target="_blank"
                rel="noreferrer"
                title="Open the embeddable distribution chart"
              >
                embed ↗
              </a>
            </span>
          </h3>
          <DistributionChart
            field={field.data}
            fieldStatus={field.status}
            color={color}
            styleMode={distStyle}
            onSelectModel={(key) => router.push(`/models/${routeIdToPath(key)}`)}
          />
        </div>
      </div>
      )}

      {g.claims && (
        <p className="glance-claims">
          <strong>Lab vs third party:</strong>{" "}
          {g.claims.differ > 0 && (
            <>
              lab higher in {g.claims.labHigher} of {g.claims.differ} that differ (median{" "}
              {pts(g.claims.medianGap)} pts)
            </>
          )}
          {g.claims.differ > 0 && g.claims.same > 0 && " · "}
          {g.claims.same > 0 && <>{g.claims.same} republished</>}
          {" · "}
          <Link href="/insights" prefetch={false} className="underline underline-offset-2">
            all benchmarks →
          </Link>
        </p>
      )}
    </section>
  )
}

function Tile({ value, label, detail }: { value: string; label: string; detail?: string }) {
  return (
    <div className="glance-tile">
      <div className="v">{value}</div>
      <div className="l">{label}</div>
      {detail && <div className="d" title={detail}>{detail}</div>}
    </div>
  )
}

/** Step chart of the best score so far, hoverable, with each new record
 *  marked; filled with a gradient in the benchmark's area colour. */
const dayLabel = (value: string, kind: "release" | "run" | null) =>
  `${kind === "run" ? "first run" : "released"} ${monthLabel(value) ?? value}`

/**
 * Every dated model as a dot (when it came out, what it scored), with the
 * best-score-so-far line stepped over them. The dots that set a record are
 * solid; hovering picks the nearest model, clicking opens its page.
 */
type FieldState = { data: BenchmarkField | null; status: GlanceStatus }

/** The note a glance chart shows in place of a chart until it has points. */
function fieldNote(status: GlanceStatus): string {
  if (status === "failed") return "Could not load the scores for this chart."
  if (status === "loaded") return "Nothing to chart: no model here has a score on a 0–100% scale where higher is better."
  return "Loading…"
}

function FrontierChart({
  field,
  fieldStatus = "pending",
  color,
}: {
  field: BenchmarkField | null
  fieldStatus?: GlanceStatus
  color: string
}) {
  const router = useRouter()
  const [hover, setHover] = useState<number | null>(null)
  const scale = field?.scale ?? null
  const isPercent = !scale || scale.isPercent
  const lowerIsBetter = Boolean(scale?.lowerIsBetter)
  const { points, yMin, yMax } = useMemo(() => {
    const dated = (field?.points ?? [])
      .filter((p) => p.date)
      .map((p) => ({ ...p, t: Date.parse(`${p.date}T00:00:00Z`) }))
      .filter((p) => Number.isFinite(p.t))
      .sort((a, b) => a.t - b.t || (lowerIsBetter ? a.score - b.score : b.score - a.score))
    if (dated.length === 0) return { points: [], yMin: 0, yMax: 1 }
    let lo = 0
    let hi = 1
    if (!isPercent) {
      if (scale?.min != null && scale?.max != null && scale.max > scale.min) {
        lo = scale.min
        hi = scale.max
      } else {
        const scores = dated.map((p) => p.score)
        const dMin = Math.min(...scores)
        const dMax = Math.max(...scores)
        const pad = dMax > dMin ? (dMax - dMin) * 0.1 : Math.max(Math.abs(dMax) * 0.1, 1)
        lo = dMin >= 0 ? Math.max(0, dMin - pad) : dMin - pad
        hi = dMax + pad
      }
    }
    const ySpan = Math.max(1e-9, hi - lo)
    const first = dated[0].t
    const span = Math.max(1, dated[dated.length - 1].t - first)
    let best = lowerIsBetter ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
    const mapped = dated.map((p) => {
      const record = lowerIsBetter ? p.score < best : p.score > best
      if (record) best = p.score
      const y = Math.max(0, Math.min(100, (1 - (p.score - lo) / ySpan) * 100))
      return { ...p, record, x: ((p.t - first) / span) * 100, y }
    })
    return { points: mapped, yMin: lo, yMax: hi }
  }, [field, isPercent, lowerIsBetter, scale])
  if (!field) return <p className="glance-note">{fieldNote(fieldStatus)}</p>
  const undated = field.points.length - points.length
  if (points.length < 2 || points[0].t === points[points.length - 1].t) {
    return (
      <p className="glance-note">
        {points.length < 2
          ? `Only ${points.length} of ${field.points.length} models here ${points.length === 1 ? "has" : "have"} a release or run date, so there is no timeline to draw.`
          : "Every dated model here shares one date, so there is no timeline to draw."}
      </p>
    )
  }

  const records = points.filter((p) => p.record)
  let line = `M ${records[0].x} ${records[0].y}`
  for (let i = 1; i < records.length; i++) line += ` H ${records[i].x} V ${records[i].y}`
  line += " H 100"
  const area = `${line} V 100 H ${records[0].x} Z`
  const latest = records[records.length - 1]
  const active = hover != null ? points[hover] : latest
  const gid = `gf-${color.replace(/[^a-z0-9]/gi, "")}`
  const fmt = (v: number) => formatFieldScore(v, scale)

  return (
    <div className="glance-frontier">
      <div
        className="plot"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const px = e.clientX - rect.left
          const py = e.clientY - rect.top
          let nearest = 0
          let nearestD = Infinity
          points.forEach((p, i) => {
            const d = ((p.x / 100) * rect.width - px) ** 2 + ((p.y / 100) * rect.height - py) ** 2
            if (d < nearestD) {
              nearest = i
              nearestD = d
            }
          })
          setHover(nearest)
        }}
        onClick={() => hover != null && router.push(`/models/${routeIdToPath(points[hover].key)}`)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.45" />
              <stop offset="100%" stopColor={color} stopOpacity="0.03" />
            </linearGradient>
          </defs>
          {[25, 50, 75].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} className="grid" vectorEffect="non-scaling-stroke" />
          ))}
          {isPercent && (
            <line x1="0" x2="100" y1="15" y2="15" className="threshold" vectorEffect="non-scaling-stroke" />
          )}
          <path d={area} fill={`url(#${gid})`} />
          <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((p, i) => (
          <span
            key={p.key}
            className={`dot${p.record ? " rec" : ""}${p.dateKind === "run" ? " run" : ""}${hover === i ? " on" : ""}`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, ["--c" as string]: color }}
          />
        ))}
        <span className="cursor" style={{ left: `${active.x}%` }} />
        <span className="pt" style={{ left: `${active.x}%`, top: `${active.y}%`, background: color }} />
        {isPercent ? (
          <>
            <span className="y y100">100%</span>
            <span className="y y85">85%</span>
            <span className="y y0">0%</span>
          </>
        ) : (
          <>
            <span className="y y100">{fmt(yMax)}</span>
            <span className="y y50">{fmt((yMin + yMax) / 2)}</span>
            <span className="y y0">{fmt(yMin)}</span>
          </>
        )}
      </div>
      <div className="axis">
        <span>{monthLabel(points[0].date)}</span>
        <span>{monthLabel(points[points.length - 1].date)}</span>
      </div>
      <p className="glance-note" aria-live="polite">
        {hover != null ? (
          <>
            <strong>{active.model}</strong>: {fmt(active.score)} · {dayLabel(active.date!, active.dateKind)}
            {active.record ? " · best score at the time" : ` · #${active.rank} of ${field.total}`}
          </>
        ) : (
          <>
            {points.length.toLocaleString()} models; solid dots set a record. Best: <strong>{latest.model}</strong>,{" "}
            {fmt(latest.score)}
            {undated > 0 && <> · {undated} undated not shown</>}
            {field.sampled && <> · a sample of {field.total.toLocaleString()}</>}
          </>
        )}
      </p>
    </div>
  )
}

/**
 * The spread of scores as either a binned histogram + smoothed KDE overlay
 * ("histogram") or a force-packed non-overlapping beeswarm ("beeswarm").
 * Hovering picks the nearest model; clicking navigates to its profile.
 */
export function DistributionChart({
  field,
  fieldStatus = "pending",
  color,
  styleMode = "histogram",
  onSelectModel,
}: {
  field: BenchmarkField | null
  fieldStatus?: GlanceStatus
  color: string
  styleMode?: "beeswarm" | "histogram"
  onSelectModel?: (modelKey: string) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const [plotNode, setPlotNode] = useState<HTMLDivElement | null>(null)
  const [plotSize, setPlotSize] = useState({ w: 420, h: 170 })

  const navigateToModel = (modelKey: string) => {
    if (onSelectModel) {
      onSelectModel(modelKey)
      return
    }
    if (typeof window !== "undefined") {
      window.location.assign(`/models/${routeIdToPath(modelKey)}`)
    }
  }

  useEffect(() => {
    if (!plotNode || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() =>
      setPlotSize({ w: plotNode.clientWidth || 420, h: plotNode.clientHeight || 170 }),
    )
    observer.observe(plotNode)
    setPlotSize({ w: plotNode.clientWidth || 420, h: plotNode.clientHeight || 170 })
    return () => observer.disconnect()
  }, [plotNode])

  const density = field?.density ?? null
  const shape = useMemo(() => {
    if (!density) return null
    const span = density.hi - density.lo || 1
    const xOf = (score: number) => ((score - density.lo) / span) * 100
    const n = density.ys.length
    const curve = density.ys.map((y, i) => ({ x: (i / (n - 1)) * 100, y: 100 - y * 90 }))
    // Height of the curve above any score, for the hover marker.
    const yAt = (score: number) => {
      const pos = Math.min(n - 1, Math.max(0, ((score - density.lo) / span) * (n - 1)))
      const lo = Math.floor(pos)
      const hi = Math.min(n - 1, lo + 1)
      return 100 - (density.ys[lo] + (density.ys[hi] - density.ys[lo]) * (pos - lo)) * 90
    }
    const line = curve.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ")
    return { xOf, yAt, line, area: `${line} L 100 100 L 0 100 Z`, span }
  }, [density])

  const points = useMemo(
    () => [...(field?.points ?? [])].sort((a, b) => a.score - b.score),
    [field],
  )

  const beeswarmOffsets = useMemo(() => {
    if (styleMode !== "beeswarm" || !density || !shape || points.length === 0) return []
    const dotSize = points.length > 220 ? 5.5 : points.length > 100 ? 6.5 : 8
    const normXs = points.map((p) => Math.max(0, Math.min(1, (p.score - density.lo) / shape.span)))
    return beeswarm(normXs, plotSize.w, Math.max(120, plotSize.h - 14), dotSize)
  }, [styleMode, density, shape, points, plotSize.w, plotSize.h])

  const scale = field?.scale ?? null
  const fmt = (v: number) => formatFieldScore(v, scale)

  if (!field) return <p className="glance-note">{fieldNote(fieldStatus)}</p>
  if (!density || !shape) {
    return (
      <p className="glance-note">
        {!scale || scale.isPercent ? "Too few models with a 0–100% score to chart." : "Too few models to chart."}
      </p>
    )
  }

  const active = hover != null ? points[hover] : null
  const gid = `gd-${color.replace(/[^a-z0-9]/gi, "")}`
  const dotSize = points.length > 220 ? 5.5 : points.length > 100 ? 6.5 : 8

  return (
    <div className="glance-dist" data-dist-style={styleMode}>
      {styleMode === "beeswarm" ? (
        <div
          ref={setPlotNode}
          className="plot beeswarm-plot"
          style={{ height: 170 }}
          onMouseLeave={() => {
            setHover(null)
          }}
          onMouseMove={(e) => {
            if (points.length === 0) return
            const rect = e.currentTarget.getBoundingClientRect()
            const px = e.clientX - rect.left
            const py = e.clientY - rect.top - rect.height / 2
            let nearest = 0
            let best = Infinity
            points.forEach((p, i) => {
              const xPx = (shape.xOf(p.score) / 100) * rect.width
              const yPx = beeswarmOffsets[i] ?? 0
              const d = (xPx - px) ** 2 + (yPx - py) ** 2
              if (d < best) {
                best = d
                nearest = i
              }
            })
            setHover(nearest)
          }}
          onClick={() => active && navigateToModel(active.key)}
        >
          <span
            className="beeswarm-iqr"
            style={{
              left: `${shape.xOf(density.q1)}%`,
              width: `${Math.max(0.5, shape.xOf(density.q3) - shape.xOf(density.q1))}%`,
            }}
          />
          <span className="med" style={{ left: `${shape.xOf(density.median)}%` }}>
            <i>median {fmt(density.median)}</i>
          </span>
          {points.map((p, i) => (
            <span
              key={`${p.key}-${i}`}
              className={`beeswarm-dot third${hover === i ? " on" : ""}`}
              style={{
                left: `${shape.xOf(p.score)}%`,
                top: `calc(50% + ${beeswarmOffsets[i] ?? 0}px)`,
                width: dotSize,
                height: dotSize,
                marginLeft: -dotSize / 2,
                marginTop: -dotSize / 2,
                ["--dot-c" as string]: color,
              }}
            />
          ))}
          {active && (
            <span
              className="beeswarm-tip"
              style={{
                left: `${shape.xOf(active.score)}%`,
                transform: `translate(${shape.xOf(active.score) > 70 ? "-100%" : shape.xOf(active.score) < 30 ? "0" : "-50%"}, -100%)`,
              }}
            >
              <strong className="inline-flex items-center">
                <LabLogo developer={active.developer} size={14} className="mr-1.5" />
                {active.model}
              </strong>
              <span>
                {fmt(active.score)} · #{active.rank} of {field.total.toLocaleString()}
                {active.developer ? ` · ${active.developer}` : ""}
              </span>
            </span>
          )}
        </div>
      ) : (
        <div
          ref={setPlotNode}
          className="plot density-plot"
          style={{ height: 170 }}
          onMouseLeave={() => {
            setHover(null)
          }}
          onMouseMove={(e) => {
            if (points.length === 0) return
            const rect = e.currentTarget.getBoundingClientRect()
            const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100))
            let nearest = 0
            points.forEach((p, i) => {
              if (Math.abs(shape.xOf(p.score) - x) < Math.abs(shape.xOf(points[nearest].score) - x)) nearest = i
            })
            setHover(nearest)
          }}
          onClick={() => active && navigateToModel(active.key)}
        >
          <span
            className="iqr"
            style={{
              left: `${shape.xOf(density.q1)}%`,
              width: `${Math.max(0.5, shape.xOf(density.q3) - shape.xOf(density.q1))}%`,
            }}
          />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.26" />
                <stop offset="100%" stopColor={color} stopOpacity="0.03" />
              </linearGradient>
            </defs>
            <path d={shape.area} fill={`url(#${gid})`} style={{ pointerEvents: "none" }} />
            <path
              d={shape.line}
              fill="none"
              stroke={color}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
              style={{ pointerEvents: "none" }}
            />
          </svg>
          <span className="med" style={{ left: `${shape.xOf(density.median)}%` }}>
            <i>median {fmt(density.median)}</i>
          </span>
          {points.map((p, i) => (
            <span
              key={`${p.key}-${i}`}
              className={`rug${hover === i ? " on" : ""}`}
              style={{ left: `${shape.xOf(p.score)}%`, background: color }}
            />
          ))}
          {active && (
            <>
              <span className="cursor" style={{ left: `${shape.xOf(active.score)}%` }} />
              <span
                className="pt"
                style={{ left: `${shape.xOf(active.score)}%`, top: `${shape.yAt(active.score)}%`, background: color }}
              />
              <span
                className="beeswarm-tip"
                style={{
                  left: `${shape.xOf(active.score)}%`,
                  transform: `translate(${shape.xOf(active.score) > 70 ? "-100%" : shape.xOf(active.score) < 30 ? "0" : "-50%"}, -100%)`,
                }}
              >
                <strong className="inline-flex items-center">
                  <LabLogo developer={active.developer} size={14} className="mr-1.5" />
                  {active.model}
                </strong>
                <span>
                  {fmt(active.score)} · #{active.rank} of {field.total.toLocaleString()}
                  {active.developer ? ` · ${active.developer}` : ""}
                </span>
              </span>
            </>
          )}
        </div>
      )}
      <div className="axis">
        <span>{fmt(density.lo)}</span>
        <span>{fmt(density.hi)}</span>
      </div>
      <p className="glance-note" aria-live="polite">
        {active ? (
          <>
            <strong>{active.model}</strong>: {fmt(active.score)} · #{active.rank} of {field.total.toLocaleString()}
            {active.developer ? ` · ${active.developer}` : ""}
          </>
        ) : (
          <>
            {field.total.toLocaleString()} models · middle half {fmt(density.q1)}–{fmt(density.q3)} · range{" "}
            {fmt(density.min)}–{fmt(density.max)}
          </>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

type AreaBenchmark = ModelGlance["byArea"][number]["benchmarks"][number]

const INLINE_HIST_BINS = 20

interface CapabilityAreaSummary {
  area: AreaId
  rawCount: number
  benchmarks: AreaBenchmark[]
  standings: Array<{ benchmark: AreaBenchmark; pos: number; topPct: number }>
  minPos: number
  maxPos: number
  medianPos: number
  medianTopPct: number
  firstCount: number
}

function medianOfSorted(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0.5
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function CapabilityAreaRow({ summary }: { summary: CapabilityAreaSummary }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const color = areaColor(summary.area)
  const hovered = hoveredIdx != null ? summary.standings[hoveredIdx] ?? null : null
  const rangeLeft = summary.minPos * 100
  const rangeWidth = Math.max(0, (summary.maxPos - summary.minPos) * 100)
  const medianLeft = summary.medianPos * 100

  return (
    <div
      className="cap-row"
      data-capability-area={summary.area}
      style={{ ["--row-area" as string]: color } as React.CSSProperties}
    >
      <span className="cap-label">
        <span className="area-dot" style={{ background: color }} aria-hidden />
        <span className="cap-label-text">{areaLabel(summary.area)}</span>
        <span className="cap-cnt">{summary.benchmarks.length}</span>
      </span>

      <div
        className="cap-track"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <span className="cap-top-zone" aria-hidden />
        <span className="cap-mid-tick" aria-hidden />
        {summary.standings.length > 1 && rangeWidth > 0.5 && (
          <span
            className="cap-range"
            style={{
              left: `${rangeLeft}%`,
              width: `${rangeWidth}%`,
            }}
            aria-hidden
          />
        )}
        {summary.standings.map(({ benchmark: b, pos }, i) => {
          const scoreTitle = `${b.name}: ${pct(b.score)} · #${b.rank} of ${b.total}`
          return (
            <Link
              key={b.id}
              href={b.href}
              prefetch={false}
              className={`cap-dot${hoveredIdx === i ? " on" : ""}${b.rank === 1 ? " lead" : ""}`}
              style={{
                left: `${pos * 100}%`,
                background: color,
              }}
              title={scoreTitle}
              aria-label={scoreTitle}
              onMouseEnter={() => setHoveredIdx(i)}
              onFocus={() => setHoveredIdx(i)}
              onBlur={() => setHoveredIdx((curr) => (curr === i ? null : curr))}
            />
          )
        })}
        <span
          className="cap-median-dot"
          style={{ left: `${medianLeft}%`, background: color }}
          title={`${areaLabel(summary.area)} median: Top ${summary.medianTopPct}%`}
          aria-hidden
        />
        {hovered && (
          <span
            className="cap-tip"
            style={{
              left: `${hovered.pos * 100}%`,
              transform: `translate(${
                hovered.pos > 0.72 ? "-100%" : hovered.pos < 0.28 ? "0" : "-50%"
              }, -100%)`,
            }}
          >
            <strong>{hovered.benchmark.name}</strong>
            <span>
              {pct(hovered.benchmark.score)} · #{hovered.benchmark.rank} of{" "}
              {hovered.benchmark.total.toLocaleString()}
            </span>
          </span>
        )}
      </div>

      <span className="cap-meta">
        {summary.firstCount > 0 ? (
          <span className="cap-badge-lead">#1 on {summary.firstCount}</span>
        ) : (
          <span className="cap-pct">Top {summary.medianTopPct}%</span>
        )}
      </span>
    </div>
  )
}

export function ModelGlanceBand({
  routeId,
  modelName,
  initialGlance,
  verificationRatio,
}: {
  routeId: string | null | undefined
  modelName: string
  /** models_view.independent_verification_ratio, the figure /models shows as Verified. */
  verificationRatio?: number | null
  styleMode?: "beeswarm" | "histogram"
  onStyleModeChange?: (mode: "beeswarm" | "histogram") => void
  initialGlance?: ModelGlance | null
}) {
  const fetched = useGlance<ModelGlance>(
    !initialGlance && routeId ? `/api/model-glance?id=${encodeURIComponent(routeId)}` : null,
  )
  const g = initialGlance ?? fetched

  const profileAreas = useMemo<CapabilityAreaSummary[]>(() => {
    if (!g) return []
    const areas = [...AREAS.map((a) => a.id as AreaId), "other" as AreaId]
      .map((id) => g.byArea.find((a) => a.area === id))
      .filter((a): a is ModelGlance["byArea"][number] => Boolean(a))
      .map((a) => {
        const benchmarks = a.benchmarks
        const standings = benchmarks.map((b) => {
          const pos = Math.max(0, Math.min(1, 1 - (b.rank - 1) / Math.max(1, b.total - 1)))
          const topPct = Math.max(1, Math.round((1 - pos) * 100))
          return { benchmark: b, pos, topPct }
        })
        const sortedPos = standings.map((s) => s.pos).sort((x, y) => x - y)
        const medianPos = medianOfSorted(sortedPos)
        return {
          area: a.area,
          rawCount: a.benchmarks.length,
          benchmarks,
          standings,
          minPos: sortedPos[0] ?? 0,
          maxPos: sortedPos[sortedPos.length - 1] ?? 1,
          medianPos,
          medianTopPct: Math.max(1, Math.round((1 - medianPos) * 100)),
          firstCount: benchmarks.filter((b) => b.rank === 1).length,
        }
      })
      .filter((a) => a.benchmarks.length > 0)

    // Sort strongest -> weakest by median standing (higher medianPos = stronger)
    return areas.sort(
      (a, b) =>
        b.medianPos - a.medianPos ||
        b.firstCount - a.firstCount ||
        b.benchmarks.length - a.benchmarks.length,
    )
  }, [g])

  const leads = useMemo(() => g?.leads ?? [], [g])

  if (!g || g.scored === 0) return null

  const measuredTotal = g.measuredBy.labOnly + g.measuredBy.thirdPartyOnly + g.measuredBy.both
  const thirdPartyCount = g.measuredBy.thirdPartyOnly + g.measuredBy.both
  const thirdPartyPct =
    verificationRatio != null && Number.isFinite(verificationRatio)
      ? Math.round(Math.max(0, Math.min(1, verificationRatio)) * 100)
      : null

  const displayedRanked = g.ranked
  const displayedFirst = g.first
  const displayedTopThree = g.topThree
  const allStandings = profileAreas.flatMap((a) => a.standings)
  const topQuartileCount = allStandings.filter((s) => s.pos >= 0.75).length

  const overallMedianTopPct =
    allStandings.length > 0
      ? Math.max(
          1,
          Math.round(
            (1 - medianOfSorted(allStandings.map((s) => s.pos).sort((x, y) => x - y))) * 100,
          ),
        )
      : g.medianStanding != null
        ? Math.max(1, Math.round(g.medianStanding * 100))
        : null

  const strongestArea = profileAreas[0] ?? null
  const weakestArea =
    profileAreas.length > 1 &&
    profileAreas[profileAreas.length - 1].area !== strongestArea?.area
      ? profileAreas[profileAreas.length - 1]
      : null

  const unitLabel = displayedRanked === 1 ? "benchmark" : "benchmarks"

  return (
    <section
      className="glance"
      aria-label={`Capability profile for ${modelName}`}
      data-capability-profile="true"
    >
      <div className="glance-head">
        <div>
          <div className="kicker mb-2">At a glance</div>
          {displayedRanked > 0 ? (
            <h2 className="glance-finding">
              {displayedFirst > 0 ? (
                <>
                  Leads on <strong>{displayedFirst}</strong> of {displayedRanked} {unitLabel}
                  {strongestArea ? (
                    <>
                      {" "}— strongest in <strong>{areaLabel(strongestArea.area)}</strong> (top{" "}
                      {strongestArea.medianTopPct}%)
                    </>
                  ) : null}
                  .
                </>
              ) : overallMedianTopPct != null ? (
                <>
                  <strong>Top {overallMedianTopPct}%</strong> median standing across{" "}
                  {displayedRanked} {unitLabel}
                  {strongestArea ? (
                    <>
                      {" "}— strongest in <strong>{areaLabel(strongestArea.area)}</strong> (top{" "}
                      {strongestArea.medianTopPct}%)
                      {weakestArea
                        ? `, weakest in ${areaLabel(weakestArea.area)} (top ${weakestArea.medianTopPct}%)`
                        : ""}
                    </>
                  ) : null}
                  .
                </>
              ) : (
                <>
                  Ranked across <strong>{displayedRanked}</strong> {unitLabel}.
                </>
              )}
            </h2>
          ) : (
            <h2 className="glance-finding">
              Scored on <strong>{g.scored}</strong>{" "}
              {g.scored === 1 ? "benchmark" : "benchmarks"}; too few models to rank.
            </h2>
          )}
        </div>
      </div>

      <div className="glance-tiles">
        <Tile value={String(g.scored)} label="Benchmarks" />
        <Tile
          value={overallMedianTopPct != null ? `Top ${overallMedianTopPct}%` : "—"}
          label="Median standing"
          detail={
            displayedTopThree > 0
              ? `${displayedTopThree} in top 3`
              : `${topQuartileCount} in top 25%`
          }
        />
        <div className="glance-tile">
          <div className="v cap-tile-domain">
            {strongestArea ? (
              <>
                <span
                  className="area-dot"
                  style={{ background: areaColor(strongestArea.area), width: 9, height: 9 }}
                  aria-hidden
                />
                <span>{areaLabel(strongestArea.area)}</span>
              </>
            ) : (
              "—"
            )}
          </div>
          <div className="l">Strongest domain</div>
          {strongestArea && <div className="d">Top {strongestArea.medianTopPct}%</div>}
        </div>
        <Tile
          value={thirdPartyPct != null ? `${thirdPartyPct}%` : "—"}
          label="Third-party verified"
          detail={
            measuredTotal > 0
              ? `3rd-party results on ${thirdPartyCount} of ${measuredTotal} benchmarks`
              : undefined
          }
        />
      </div>

      {profileAreas.length > 0 && (
        <div className="cap-profile">
          <h3 className="glance-h3">
            <span>Capability profile</span>
          </h3>
          <div className="cap-rows">
            <div className="cap-axis" aria-hidden>
              <span />
              <div className="cap-axis-scale">
                <span style={{ left: "0%" }}>Bottom</span>
                <span style={{ left: "50%", transform: "translateX(-50%)" }}>Median (50%)</span>
                <span style={{ left: "75%", transform: "translateX(-50%)" }}>Top 25%</span>
                <span style={{ right: "0%" }}>#1</span>
              </div>
              <span />
            </div>
            {profileAreas.map((summary) => (
              <CapabilityAreaRow key={summary.area} summary={summary} />
            ))}
          </div>
        </div>
      )}

      {leads.length > 0 && (
        <div className="glance-related">
          <span className="kicker">Number one on</span>
          {leads.slice(0, 12).map((b) => (
            <Link
              key={b.id}
              href={b.href}
              prefetch={false}
              className="bench-version"
              title={`${pct(b.score)} · first of ${b.total} models`}
            >
              {b.name}
            </Link>
          ))}
          {leads.length > 12 && <span className="glance-more">+{leads.length - 12} more</span>}
        </div>
      )}

      {g.claims && g.claims.differ > 0 && (
        <p className="glance-claims">
          <strong>Lab vs third party:</strong> lab higher in {g.claims.labHigher} of{" "}
          {g.claims.differ} overlapping benchmarks that differ.
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Model charts: one chart per benchmark.
// ---------------------------------------------------------------------------

type ChartBenchmark = ModelGlance["benchmarks"][number]

/**
 * Beeswarm layout for a one-dimensional strip. The x position is the data
 * (the score); the y position carries none. Every dot starts on the centre
 * line and moves outward, alternating above and below, only as far as it
 * must to avoid a dot already placed. So a lone score sits on the line and
 * a crowded score stacks symmetrically, and height reads as "how many
 * models are here", never as a second measurement.
 *
 * Returns each point's vertical offset from the centre line, in pixels.
 */
export function beeswarm(scores: readonly number[], width: number, height: number, diameter: number): number[] {
  const offsets = new Array<number>(scores.length).fill(0)
  if (width <= 0) return offsets
  const step = diameter + 1
  const maxLevel = Math.max(0, Math.floor((height / 2 - diameter / 2) / step))
  // Place in score order so neighbours are the only dots that can collide.
  const order = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b])
  const placed: Array<{ x: number; y: number }> = []
  for (const i of order) {
    const x = scores[i] * width
    let chosen = 0
    for (let level = 0; level <= maxLevel * 2; level++) {
      // 0, +1, -1, +2, -2, …
      const y = level === 0 ? 0 : (level % 2 === 1 ? 1 : -1) * Math.ceil(level / 2) * step
      chosen = y
      let clash = false
      for (let j = placed.length - 1; j >= 0; j--) {
        const dx = x - placed[j].x
        if (dx > diameter) break
        const dy = y - placed[j].y
        if (dx * dx + dy * dy < diameter * diameter) {
          clash = true
          break
        }
      }
      if (!clash) break
    }
    // Out of room: the dot overlaps on the outermost row rather than
    // leaving the strip.
    offsets[i] = chosen
    placed.push({ x, y: chosen })
  }
  return offsets
}

const DOT = 8

/**
 * The same field of models as a row-sized strip, for the model page's
 * list: either force-packed beeswarm dots with this model ringed, or a
 * binned vertical histogram with a high-contrast vertical pin + marker dot
 * showing where this model sits. Dots are not links here (the row itself is a button).
 */
export function InlineField({
  benchmark: b,
  modelKey,
  styleMode,
  initialField,
}: {
  benchmark: Pick<ChartBenchmark, "id" | "name" | "area" | "score" | "rank" | "total" | "spread">
  modelKey: string
  styleMode?: "beeswarm" | "histogram"
  initialField?: BenchmarkField | null
}) {
  const color = areaColor(b.area)
  const [node, setNode] = useState<HTMLSpanElement | null>(null)
  const [visible, setVisible] = useState(Boolean(initialField))
  const [hover, setHover] = useState<number | null>(null)
  const [hoveredBin, setHoveredBin] = useState<number | null>(null)
  const [urlStyle, setUrlStyle] = useState<"beeswarm" | "histogram">("beeswarm")

  useEffect(() => {
    if (styleMode !== undefined) return
    const fromUrl = readStyleFromUrl("beeswarm")
    if (fromUrl !== "beeswarm") setUrlStyle(fromUrl)
  }, [styleMode])

  const activeStyle = styleMode ?? urlStyle

  useEffect(() => {
    if (!node || visible) return
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true)
      },
      { rootMargin: "300px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, visible])

  const fetchedField = useGlance<BenchmarkField>(
    !initialField && visible
      ? `/api/benchmark-field?id=${encodeURIComponent(b.id)}&keep=${encodeURIComponent(modelKey)}`
      : null,
  )
  const field = initialField ?? fetchedField
  const points = useMemo(() => field?.points ?? [], [field])
  const active = hover != null ? points[hover] : null
  const s = b.spread

  // The strip's own size drives the beeswarm layout, so dots never overlap at any column width.
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }))
    observer.observe(node)
    setSize({ w: node.clientWidth, h: node.clientHeight })
    return () => observer.disconnect()
  }, [node])

  const offsets = useMemo(
    () => (activeStyle === "beeswarm" ? beeswarm(points.map((p) => p.score), size.w, size.h, DOT) : []),
    [activeStyle, points, size.w, size.h],
  )

  const histogramBins = useMemo(() => {
    if (activeStyle !== "histogram") return []
    const base = buildHistogramBins(
      points.map((p) => p.score),
      0,
      1,
      INLINE_HIST_BINS,
      86,
      10,
    )
    const topModelByBin: Array<BenchmarkField["points"][number] | null> = new Array(INLINE_HIST_BINS).fill(null)
    for (const p of points) {
      const idx = Math.max(
        0,
        Math.min(INLINE_HIST_BINS - 1, Math.floor(Math.max(0, Math.min(0.999999, p.score)) * INLINE_HIST_BINS)),
      )
      const prev = topModelByBin[idx]
      if (!prev || p.score > prev.score) topModelByBin[idx] = p
    }
    return base.map((bin, i) => ({ ...bin, topModel: topModelByBin[i] }))
  }, [activeStyle, points])

  const clampedScore = Math.max(0, Math.min(1, b.score))
  const modelBinIdx = Math.max(
    0,
    Math.min(INLINE_HIST_BINS - 1, Math.floor(Math.min(0.999999, clampedScore) * INLINE_HIST_BINS)),
  )

  if (activeStyle === "histogram") {
    const activeBin = hoveredBin != null ? histogramBins[hoveredBin] ?? null : null
    const tipCenter = activeBin ? activeBin.x + activeBin.w / 2 : clampedScore * 100
    return (
      <span
        ref={setNode}
        className="mchart-plot inline is-histogram"
        data-strip-style="histogram"
        role="img"
        aria-label={`${b.name} histogram: ${pct(b.score)}, rank ${b.rank} of ${b.total}`}
        onMouseLeave={() => setHoveredBin(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const ratio = Math.max(0, Math.min(0.999999, (e.clientX - rect.left) / Math.max(1, rect.width)))
          setHoveredBin(Math.floor(ratio * INLINE_HIST_BINS))
        }}
      >
        {[25, 50, 75].map((x) => (
          <span key={x} className="tick" style={{ left: `${x}%` }} />
        ))}
        {s && (
          <>
            <span
              className="band"
              style={{ left: `${s.q1 * 100}%`, width: `${Math.max(0.5, (s.q3 - s.q1) * 100)}%`, background: color }}
            />
            <span className="med" style={{ left: `${s.median * 100}%` }} />
          </>
        )}
        <svg className="mchart-hist-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {histogramBins.map((bin) =>
            bin.count > 0 ? (
              <rect
                key={bin.idx}
                x={bin.x + 0.45}
                y={bin.y}
                width={Math.max(0.5, bin.w - 0.9)}
                height={bin.h}
                fill={color}
                fillOpacity={hoveredBin === bin.idx ? 0.86 : bin.idx === modelBinIdx ? 0.56 : 0.34}
                stroke={color}
                strokeOpacity={hoveredBin === bin.idx ? 0.95 : bin.idx === modelBinIdx ? 0.72 : 0.48}
                strokeWidth={0.75}
                vectorEffect="non-scaling-stroke"
                className={`hist-bar-rect${hoveredBin === bin.idx ? " on" : ""}${bin.idx === modelBinIdx ? " model-bin" : ""}`}
              />
            ) : null,
          )}
        </svg>
        <span className="mchart-hist-pin" style={{ left: `${clampedScore * 100}%` }} aria-hidden />
        <span className="mchart-hist-dot" style={{ left: `${clampedScore * 100}%`, background: color }} aria-hidden />
        {activeBin && (
          <span
            className="mchart-tip"
            style={{
              left: `${tipCenter}%`,
              transform: `translate(${tipCenter > 70 ? "-100%" : tipCenter < 30 ? "0" : "-50%"}, -100%)`,
            }}
          >
            <strong>
              {Math.round(activeBin.lo * 100)}%–{Math.round(activeBin.hi * 100)}% · {activeBin.count}{" "}
              {activeBin.count === 1 ? "model" : "models"}
              {activeBin.idx === modelBinIdx ? " · incl. this model" : ""}
            </strong>
            <span>
              This model: {pct(b.score)} · #{b.rank} of {field?.total ?? b.total}
              {activeBin.count === 1 && activeBin.topModel && activeBin.topModel.key !== modelKey
                ? ` · ${activeBin.topModel.model}`
                : ""}
            </span>
          </span>
        )}
      </span>
    )
  }

  return (
    <span
      ref={setNode}
      className="mchart-plot inline"
      data-strip-style="beeswarm"
      role="img"
      aria-label={`${b.name}: ${pct(b.score)}, rank ${b.rank} of ${b.total}`}
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        if (points.length === 0) return
        const rect = e.currentTarget.getBoundingClientRect()
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top - rect.height / 2
        let nearest = 0
        let best = Infinity
        points.forEach((p, i) => {
          const d = (p.score * rect.width - x) ** 2 + ((offsets[i] ?? 0) - y) ** 2
          if (d < best) {
            best = d
            nearest = i
          }
        })
        setHover(nearest)
      }}
    >
      {[25, 50, 75].map((x) => (
        <span key={x} className="tick" style={{ left: `${x}%` }} />
      ))}
      {s && (
        <>
          <span className="band" style={{ left: `${s.q1 * 100}%`, width: `${Math.max(0.5, (s.q3 - s.q1) * 100)}%`, background: color }} />
          <span className="med" style={{ left: `${s.median * 100}%` }} />
        </>
      )}
      {points.map((p, i) =>
        p.key === modelKey ? null : (
          <span
            key={`${p.key}-${i}`}
            className={`pt${hover === i ? " on" : ""}`}
            style={{ left: `${p.score * 100}%`, top: `calc(50% + ${offsets[i] ?? 0}px)`, background: color }}
          />
        ),
      )}
      <span className="me" style={{ left: `${clampedScore * 100}%`, background: color }} />
      {active && (
        <span
          className="mchart-tip"
          style={{
            left: `${active.score * 100}%`,
            transform: `translate(${active.score > 0.7 ? "-100%" : active.score < 0.3 ? "0" : "-50%"}, -100%)`,
          }}
        >
          <strong>
            <LabLogo developer={active.developer} size={15} className="mr-1.5" />
            {active.model}
          </strong>
          <span>
            {pct(active.score)} · #{active.rank} of {field?.total ?? b.total}
            {active.developer ? ` · ${active.developer}` : ""}
            {active.key === modelKey ? " · this model" : ""}
          </span>
        </span>
      )}
    </span>
  )
}

/**
 * The benchmark index's display name for a benchmark: tidied from slugs
 * with spellings learned across the corpus ("healthbench-professional" ->
 * "HealthBench Professional"). Shares the deduplicated benchmark-glance cache
 * with BenchmarkGlanceBand so only one HTTP request fires per benchmark.
 */
export function useBenchmarkDisplayName(benchmarkId: string | null | undefined): string | null {
  const g = useGlance<BenchmarkGlance>(
    benchmarkId ? `/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}` : null,
  )
  return g?.name ?? null
}
