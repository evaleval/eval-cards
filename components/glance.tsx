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
import { categoryLabel } from "@/lib/benchmark-tags"
import type { BenchmarkField, BenchmarkGlance, ModelGlance } from "@/lib/glance"
import { collapseGlanceBenchmarksBySuite } from "@/lib/model-suite-groups"
import { routeIdToPath } from "@/lib/utils"

const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`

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

export function fetchGlanceCached<T>(url: string): Promise<T | null> {
  if (resolvedGlanceCache.has(url)) {
    return Promise.resolve(resolvedGlanceCache.get(url) as T | null)
  }
  const existing = inflightGlanceCache.get(url)
  if (existing) {
    return existing as Promise<T | null>
  }
  const promise = fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .then((payload) => {
      setBoundedCache(resolvedGlanceCache, url, payload)
      inflightGlanceCache.delete(url)
      return payload as T | null
    })
    .catch(() => {
      inflightGlanceCache.delete(url)
      return null
    })
  inflightGlanceCache.set(url, promise)
  return promise
}

export function fetchModelGlanceCached(routeId: string): Promise<ModelGlance | null> {
  return fetchGlanceCached<ModelGlance>(`/api/model-glance?id=${encodeURIComponent(routeId)}`)
}

export function fetchBenchmarkGlanceCached(benchmarkId: string): Promise<BenchmarkGlance | null> {
  return fetchGlanceCached<BenchmarkGlance>(`/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}`)
}

function useGlance<T>(url: string | null): T | null {
  const [data, setData] = useState<T | null>(() =>
    url && resolvedGlanceCache.has(url) ? (resolvedGlanceCache.get(url) as T | null) : null,
  )
  useEffect(() => {
    if (!url) {
      setData(null)
      return
    }
    if (resolvedGlanceCache.has(url)) {
      setData(resolvedGlanceCache.get(url) as T | null)
      return
    }
    setData(null)
    let active = true
    fetchGlanceCached<T>(url).then((payload) => {
      if (active) setData(payload)
    })
    return () => {
      active = false
    }
  }, [url])
  return data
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
  metricSwitcher,
  defaultDistributionStyle = "histogram",
}: {
  benchmarkId: string | null | undefined
  metricSwitcher?: GlanceMetricSwitcher | null
  defaultDistributionStyle?: "beeswarm" | "histogram"
}) {
  const router = useRouter()
  const g = useGlance<BenchmarkGlance>(
    benchmarkId ? `/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}` : null,
  )
  // One fetch feeds both charts: every model's score and date.
  const field = useGlance<BenchmarkField>(
    benchmarkId ? `/api/benchmark-field?id=${encodeURIComponent(benchmarkId)}` : null,
  )
  const [distStyle, setDistStyle] = useState<"beeswarm" | "histogram">(defaultDistributionStyle)
  useEffect(() => {
    const fromUrl = readStyleFromUrl(defaultDistributionStyle)
    if (fromUrl !== defaultDistributionStyle) setDistStyle(fromUrl)
  }, [defaultDistributionStyle])

  if (!benchmarkId) return null
  // A placeholder holds the band's place while it loads, so a slow first
  // request reads as loading rather than as a page with no summary.
  if (!g) return <section className="glance glance-pending" aria-busy="true" aria-label="At a glance" />
  const leader = g.top[0]
  const runnerUp = g.top[1]
  const color = areaColor(g.area)

  const showMetricSwitcher = Boolean(metricSwitcher && metricSwitcher.items.length > 1)

  return (
    <section className="glance" aria-label="At a glance">
      <div className="glance-head">
        <div>
          <div className="kicker mb-2">At a glance</div>
          {leader ? (
            <h2 className="glance-finding">
              <strong>{leader.model}</strong> leads with <strong>{pct(leader.score)}</strong>
              {runnerUp && <span>, ahead of {runnerUp.model} ({pct(runnerUp.score)})</span>}.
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

      {showMetricSwitcher && metricSwitcher && (
        <div
          className="glance-metric-bar"
          data-glance-metric-switcher=""
          role="group"
          aria-label="Switch benchmark metric"
        >
          <span className="kicker mr-1">Metric</span>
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

      <div className="glance-tiles">
        <Tile value={g.modelsCount.toLocaleString()} label="Models" />
        <Tile value={String(g.sourcesCount)} label={g.sourcesCount === 1 ? "Source" : "Sources"} />
        <Tile value={monthLabel(g.newestModelDate) ?? "—"} label="Newest model" detail={g.newestModelName ?? undefined} />
        <Tile
          value={g.recordHolders > 0 ? String(g.recordHolders) : "—"}
          label="Record-holders"
          detail={g.frontier[0] ? `since ${monthLabel(g.frontier[0].month)}` : undefined}
        />
      </div>

      <div className="glance-cols">
        <div>
          <h3 className="glance-h3">
            Best score over time
            <a
              className="glance-embed"
              href={`/embed/eval/frontier/${g.embedId}`}
              target="_blank"
              rel="noreferrer"
              title="Open the embeddable frontier chart"
            >
              embed ↗
            </a>
          </h3>
          <FrontierChart field={field} color={color} />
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
                  Histogram
                </button>
              </span>
              <a
                className="glance-embed"
                href={`/embed/eval/distribution/${g.embedId}${distStyle === "beeswarm" ? "?style=beeswarm" : ""}`}
                target="_blank"
                rel="noreferrer"
                title="Open the embeddable distribution chart"
              >
                embed ↗
              </a>
            </span>
          </h3>
          <DistributionChart
            field={field}
            color={color}
            styleMode={distStyle}
            onSelectModel={(key) => router.push(`/models/${routeIdToPath(key)}`)}
          />
        </div>
      </div>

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
function FrontierChart({ field, color }: { field: BenchmarkField | null; color: string }) {
  const router = useRouter()
  const [hover, setHover] = useState<number | null>(null)
  const points = useMemo(() => {
    const dated = (field?.points ?? [])
      .filter((p) => p.date)
      .map((p) => ({ ...p, t: Date.parse(`${p.date}T00:00:00Z`) }))
      .filter((p) => Number.isFinite(p.t))
      .sort((a, b) => a.t - b.t || b.score - a.score)
    if (dated.length === 0) return []
    const first = dated[0].t
    const span = Math.max(1, dated[dated.length - 1].t - first)
    let best = -1
    return dated.map((p) => {
      const record = p.score > best
      if (record) best = p.score
      return { ...p, record, x: ((p.t - first) / span) * 100, y: 100 - p.score * 100 }
    })
  }, [field])
  if (!field) return <p className="glance-note">Loading…</p>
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
          <line x1="0" x2="100" y1="15" y2="15" className="threshold" vectorEffect="non-scaling-stroke" />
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
        <span className="y y100">100%</span>
        <span className="y y85">85%</span>
        <span className="y y0">0%</span>
      </div>
      <div className="axis">
        <span>{monthLabel(points[0].date)}</span>
        <span>{monthLabel(points[points.length - 1].date)}</span>
      </div>
      <p className="glance-note" aria-live="polite">
        {hover != null ? (
          <>
            <strong>{active.model}</strong>: {pct(active.score)} · {dayLabel(active.date!, active.dateKind)}
            {active.record ? " · best score at the time" : ` · #${active.rank} of ${field.total}`}
          </>
        ) : (
          <>
            {points.length.toLocaleString()} models; solid dots set a record. Best: <strong>{latest.model}</strong>,{" "}
            {pct(latest.score)}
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
  color,
  styleMode = "histogram",
  onSelectModel,
}: {
  field: BenchmarkField | null
  color: string
  styleMode?: "beeswarm" | "histogram"
  onSelectModel?: (modelKey: string) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const [hoveredBin, setHoveredBin] = useState<number | null>(null)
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

  const points = useMemo(() => [...(field?.points ?? [])].sort((a, b) => a.score - b.score), [field])

  const histogramBins = useMemo(() => {
    if (!density || !shape || points.length === 0) return []
    const binCount = Math.min(24, Math.max(10, Math.round(Math.sqrt(points.length))))
    return buildHistogramBins(
      points.map((p) => p.score),
      density.lo,
      density.hi,
      binCount,
      88,
      4,
    )
  }, [density, shape, points])

  const beeswarmOffsets = useMemo(() => {
    if (styleMode !== "beeswarm" || !density || !shape || points.length === 0) return []
    const dotSize = points.length > 220 ? 5.5 : points.length > 100 ? 6.5 : 8
    const normXs = points.map((p) => Math.max(0, Math.min(1, (p.score - density.lo) / shape.span)))
    return beeswarm(normXs, plotSize.w, Math.max(120, plotSize.h - 14), dotSize)
  }, [styleMode, density, shape, points, plotSize.w, plotSize.h])

  if (!field) return <p className="glance-note">Loading…</p>
  if (!density || !shape) return <p className="glance-note">Too few models with a 0–100% score to chart.</p>

  const active = hover != null ? points[hover] : null
  const activeBin = hoveredBin != null ? histogramBins[hoveredBin] ?? null : null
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
            setHoveredBin(null)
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
            <i>median {pct(density.median)}</i>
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
                {pct(active.score)} · #{active.rank} of {field.total.toLocaleString()}
                {active.developer ? ` · ${active.developer}` : ""}
              </span>
            </span>
          )}
        </div>
      ) : (
        <div
          ref={setPlotNode}
          className="plot histogram-plot"
          style={{ height: 170 }}
          onMouseLeave={() => {
            setHover(null)
            setHoveredBin(null)
          }}
          onMouseMove={(e) => {
            if (points.length === 0) return
            const rect = e.currentTarget.getBoundingClientRect()
            const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100))
            if (histogramBins.length > 0) {
              const binIdx = Math.max(
                0,
                Math.min(histogramBins.length - 1, Math.floor((x / 100) * histogramBins.length)),
              )
              setHoveredBin(binIdx)
            }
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
                <stop offset="0%" stopColor={color} stopOpacity="0.18" />
                <stop offset="100%" stopColor={color} stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {histogramBins.map((bin) =>
              bin.count > 0 ? (
                <rect
                  key={bin.idx}
                  x={bin.x + 0.4}
                  y={bin.y}
                  width={Math.max(0.5, bin.w - 0.8)}
                  height={bin.h}
                  fill={color}
                  fillOpacity={hoveredBin === bin.idx ? 0.82 : 0.48}
                  stroke={color}
                  strokeOpacity={hoveredBin === bin.idx ? 0.95 : 0.58}
                  strokeWidth={0.85}
                  vectorEffect="non-scaling-stroke"
                  className={`hist-bar-rect${hoveredBin === bin.idx ? " on" : ""}`}
                />
              ) : null,
            )}
            <path d={shape.area} fill={`url(#${gid})`} style={{ pointerEvents: "none" }} />
            <path
              d={shape.line}
              fill="none"
              stroke={color}
              strokeWidth="1.8"
              vectorEffect="non-scaling-stroke"
              style={{ pointerEvents: "none" }}
            />
          </svg>
          <span className="med" style={{ left: `${shape.xOf(density.median)}%` }}>
            <i>median {pct(density.median)}</i>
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
                  {pct(active.score)} · #{active.rank} of {field.total.toLocaleString()}
                  {activeBin ? ` · ${activeBin.count} in ${pct(activeBin.lo)}–${pct(activeBin.hi)}` : ""}
                </span>
              </span>
            </>
          )}
        </div>
      )}
      <div className="axis">
        <span>{pct(density.lo)}</span>
        <span>{pct(density.hi)}</span>
      </div>
      <p className="glance-note" aria-live="polite">
        {active ? (
          <>
            <strong>{active.model}</strong>: {pct(active.score)} · #{active.rank} of {field.total.toLocaleString()}
            {active.developer ? ` · ${active.developer}` : ""}
            {styleMode === "histogram" && activeBin && (
              <> · {activeBin.count} {activeBin.count === 1 ? "model" : "models"} in {pct(activeBin.lo)}–{pct(activeBin.hi)}</>
            )}
          </>
        ) : (
          <>
            {field.total.toLocaleString()} models · middle half {pct(density.q1)}–{pct(density.q3)} · range{" "}
            {pct(density.min)}–{pct(density.max)}
          </>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

type RolledAreaBenchmark = ReturnType<typeof collapseGlanceBenchmarksBySuite>[number]

const AREA_HIST_BINS = 12
const INLINE_HIST_BINS = 20

function AreaRankTrack({
  area,
  benchmarks,
  styleMode,
}: {
  area: AreaId
  benchmarks: RolledAreaBenchmark[]
  styleMode: "beeswarm" | "histogram"
}) {
  const color = areaColor(area)
  const [hoveredBin, setHoveredBin] = useState<number | null>(null)

  const standings = useMemo(
    () =>
      benchmarks.map((b) => ({
        benchmark: b,
        pos: Math.max(0, Math.min(1, 1 - (b.rank - 1) / Math.max(1, b.total - 1))),
      })),
    [benchmarks],
  )

  const medianPos = useMemo(() => {
    if (standings.length === 0) return 0.5
    const sorted = standings.map((s) => s.pos).sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  }, [standings])

  const bins = useMemo(() => {
    if (styleMode !== "histogram") return []
    const base = buildHistogramBins(
      standings.map((s) => s.pos),
      0,
      1,
      AREA_HIST_BINS,
      86,
      14,
    )
    const members: RolledAreaBenchmark[][] = Array.from({ length: AREA_HIST_BINS }, () => [])
    for (const item of standings) {
      const idx = Math.max(0, Math.min(AREA_HIST_BINS - 1, Math.floor(Math.min(0.999999, item.pos) * AREA_HIST_BINS)))
      members[idx].push(item.benchmark)
    }
    return base.map((bin, i) => ({ ...bin, members: members[i] }))
  }, [styleMode, standings])

  if (styleMode === "beeswarm") {
    return (
      <div className="track" data-rank-style="beeswarm">
        {standings.map(({ benchmark: b, pos }, i) => (
          <Link
            key={b.id}
            href={b.href}
            prefetch={false}
            className={`dot${b.rank === 1 ? " first" : ""}`}
            style={{
              left: `${pos * 100}%`,
              top: `${22 + ((i * 41) % 56)}%`,
              background: color,
            }}
            title={`${b.name}${b.isSuiteRollup && b.subtaskCount > 0 ? ` (${b.subtaskCount} subtasks)` : ""}: #${b.rank} of ${b.total} (${pct(b.score)})`}
            aria-label={`${b.name}: rank ${b.rank} of ${b.total}`}
          />
        ))}
      </div>
    )
  }

  const activeBin = hoveredBin != null ? bins[hoveredBin] ?? null : null
  const medianTopPct = Math.max(1, Math.round((1 - medianPos) * 100))

  return (
    <div
      className="track is-histogram"
      data-rank-style="histogram"
      onMouseLeave={() => setHoveredBin(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const ratio = Math.max(0, Math.min(0.999999, (e.clientX - rect.left) / Math.max(1, rect.width)))
        setHoveredBin(Math.floor(ratio * AREA_HIST_BINS))
      }}
    >
      <svg className="glance-area-hist-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {bins.map((bin) =>
          bin.count > 0 ? (
            <rect
              key={bin.idx}
              x={bin.x + 0.55}
              y={bin.y}
              width={Math.max(0.6, bin.w - 1.1)}
              height={bin.h}
              fill={color}
              fillOpacity={hoveredBin === bin.idx ? 0.85 : 0.42}
              stroke={color}
              strokeOpacity={hoveredBin === bin.idx ? 0.95 : 0.58}
              strokeWidth={0.8}
              vectorEffect="non-scaling-stroke"
              className={`hist-bar-rect${hoveredBin === bin.idx ? " on" : ""}`}
            />
          ) : null,
        )}
      </svg>
      <span
        className="mchart-hist-pin"
        style={{ left: `${medianPos * 100}%` }}
        title={`Area median standing: Top ${medianTopPct}%`}
        aria-hidden
      />
      <span
        className="mchart-hist-dot"
        style={{ left: `${medianPos * 100}%`, background: color }}
        aria-hidden
      />
      {activeBin && (
        <span
          className="mchart-tip"
          style={{
            left: `${activeBin.x + activeBin.w / 2}%`,
            transform: `translate(${activeBin.x + activeBin.w / 2 > 70 ? "-100%" : activeBin.x + activeBin.w / 2 < 30 ? "0" : "-50%"}, -100%)`,
          }}
        >
          <strong>
            {Math.round(activeBin.lo * 100)}–{Math.round(activeBin.hi * 100)}th pct · {activeBin.count}{" "}
            {activeBin.count === 1 ? "benchmark" : "benchmarks"}
          </strong>
          <span>
            {activeBin.members.length > 0
              ? activeBin.members
                  .slice(0, 3)
                  .map((m) => `${m.name} (#${m.rank}/${m.total}, ${pct(m.score)})`)
                  .join(" · ") + (activeBin.members.length > 3 ? ` +${activeBin.members.length - 3} more` : "")
              : `Area median: Top ${medianTopPct}%`}
          </span>
        </span>
      )}
    </div>
  )
}

export function ModelGlanceBand({
  routeId,
  modelName,
  styleMode,
  onStyleModeChange,
  initialGlance,
}: {
  routeId: string | null | undefined
  modelName: string
  styleMode?: "beeswarm" | "histogram"
  onStyleModeChange?: (mode: "beeswarm" | "histogram") => void
  initialGlance?: ModelGlance | null
}) {
  const fetched = useGlance<ModelGlance>(
    !initialGlance && routeId ? `/api/model-glance?id=${encodeURIComponent(routeId)}` : null,
  )
  const g = initialGlance ?? fetched
  const [includeSubtasks, setIncludeSubtasks] = useState(false)
  const [internalStyle, setInternalStyle] = useState<"beeswarm" | "histogram">("beeswarm")

  useEffect(() => {
    if (styleMode !== undefined) return
    const fromUrl = readStyleFromUrl("beeswarm")
    if (fromUrl !== "beeswarm") setInternalStyle(fromUrl)
  }, [styleMode])

  const activeStyle = styleMode ?? internalStyle
  const handleStyleChange = (next: "beeswarm" | "histogram") => {
    setInternalStyle(next)
    onStyleModeChange?.(next)
  }

  const rolledAreas = useMemo(() => {
    if (!g) return []
    return [...AREAS.map((a) => a.id as AreaId), "other" as AreaId]
      .map((id) => g.byArea.find((a) => a.area === id))
      .filter((a): a is ModelGlance["byArea"][number] => Boolean(a))
      .map((a) => ({
        area: a.area,
        rawCount: a.benchmarks.length,
        benchmarks: includeSubtasks
          ? a.benchmarks.map((b) => ({
              ...b,
              subtaskCount: 0,
              subtaskFirstCount: 0,
              isSuiteRollup: false,
            }))
          : collapseGlanceBenchmarksBySuite(a.benchmarks),
      }))
  }, [g, includeSubtasks])

  const rolledLeads = useMemo(() => {
    if (!g) return []
    if (includeSubtasks) {
      return g.leads.map((b) => ({
        ...b,
        rank: 1,
        subtaskCount: 0,
        subtaskFirstCount: 0,
        isSuiteRollup: false,
      }))
    }
    const allRolled = rolledAreas.flatMap((a) => a.benchmarks)
    return allRolled
      .filter((b) => b.rank === 1)
      .sort((a, b) => b.total - a.total)
  }, [g, includeSubtasks, rolledAreas])

  const hasCollapsedSubtasks = useMemo(() => {
    if (!g) return false
    const rawTotal = g.byArea.reduce((acc, a) => acc + a.benchmarks.length, 0)
    const collapsedTotal = g.byArea.reduce(
      (acc, a) => acc + collapseGlanceBenchmarksBySuite(a.benchmarks).length,
      0,
    )
    return collapsedTotal < rawTotal
  }, [g])

  if (!g || g.scored === 0) return null

  const measured = g.measuredBy.labOnly + g.measuredBy.thirdPartyOnly + g.measuredBy.both
  const displayedRanked = includeSubtasks
    ? g.ranked
    : rolledAreas.reduce((acc, a) => acc + a.benchmarks.length, 0)
  const displayedFirst = includeSubtasks
    ? g.first
    : rolledAreas.reduce((acc, a) => acc + a.benchmarks.filter((b) => b.rank === 1).length, 0)
  const displayedTopThree = includeSubtasks
    ? g.topThree
    : rolledAreas.reduce((acc, a) => acc + a.benchmarks.filter((b) => b.rank <= 3).length, 0)

  return (
    <section className="glance" aria-label="At a glance">
      <div className="glance-head">
        <div>
          <div className="kicker mb-2">At a glance</div>
          {displayedRanked > 0 ? (
            <h2 className="glance-finding">
              <strong>#1 on {displayedFirst}</strong> of {displayedRanked}{" "}
              {!includeSubtasks && hasCollapsedSubtasks ? "suites & benchmarks" : "benchmarks"}.
            </h2>
          ) : (
            <h2 className="glance-finding">
              Scored on <strong>{g.scored}</strong> {g.scored === 1 ? "benchmark" : "benchmarks"}; too few models to rank.
            </h2>
          )}
        </div>
        {hasCollapsedSubtasks && (
          <label
            className="glance-subtask-toggle"
            title="By default, subtasks like FAB v2.1 or Legal Index are rolled into their parent suite."
          >
            <input
              type="checkbox"
              checked={includeSubtasks}
              onChange={(e) => setIncludeSubtasks(e.target.checked)}
            />
            Include subtasks ({g.ranked})
          </label>
        )}
      </div>

      <div className="glance-tiles">
        <Tile
          value={String(!includeSubtasks && hasCollapsedSubtasks ? displayedRanked : g.scored)}
          label={!includeSubtasks && hasCollapsedSubtasks ? "Suites & benchmarks" : "Benchmarks"}
          detail={!includeSubtasks && hasCollapsedSubtasks ? `${g.scored} incl. subtasks` : undefined}
        />
        <Tile
          value={String(displayedFirst)}
          label="Ranked first"
          detail={!includeSubtasks && hasCollapsedSubtasks && g.first !== displayedFirst ? `${g.first} incl. subtasks` : undefined}
        />
        <Tile value={String(displayedTopThree)} label="Top three" />
        <Tile
          value={g.medianStanding != null ? `Top ${Math.max(1, Math.round(g.medianStanding * 100))}%` : "—"}
          label="Median standing"
        />
      </div>

      {rolledAreas.length > 0 && (
        <div>
          <h3 className="glance-h3">
            <span>Where it ranks</span>
            <span className="inline-flex flex-wrap items-center gap-2.5">
              {hasCollapsedSubtasks && !includeSubtasks && (
                <span className="font-mono text-[10px] font-normal text-[color:var(--fg-subtle)]">
                  subtasks rolled into parent suites
                </span>
              )}
              <span className="dist-style-toggle" role="group" aria-label="Where it ranks plot style">
                <button
                  type="button"
                  className={activeStyle === "beeswarm" ? "on" : ""}
                  aria-pressed={activeStyle === "beeswarm"}
                  onClick={() => handleStyleChange("beeswarm")}
                >
                  Beeswarm
                </button>
                <button
                  type="button"
                  className={activeStyle === "histogram" ? "on" : ""}
                  aria-pressed={activeStyle === "histogram"}
                  onClick={() => handleStyleChange("histogram")}
                >
                  Histogram
                </button>
              </span>
            </span>
          </h3>
          <p className="glance-note mb-2">
            {activeStyle === "histogram"
              ? `Binned percentile standings per ${!includeSubtasks && hasCollapsedSubtasks ? "suite or benchmark" : "benchmark"}; vertical pin marks area median. Right edge = first place.`
              : `One dot per ${!includeSubtasks && hasCollapsedSubtasks ? "suite or benchmark" : "benchmark"}. Right edge = first place.`}
          </p>
          <div className="glance-areas">
            <div className="glance-area axis">
              <span />
              <div>
                <span>last</span>
                <span>middle</span>
                <span>first</span>
              </div>
              <span />
            </div>
            {rolledAreas.map((a) => (
              <div key={a.area} className="glance-area">
                <span className="label">
                  <span className="area-dot" style={{ background: areaColor(a.area) }} />
                  {areaLabel(a.area)}
                </span>
                <AreaRankTrack area={a.area} benchmarks={a.benchmarks} styleMode={activeStyle} />
                <span className="meta">
                  {a.benchmarks.filter((b) => b.rank === 1).length}/{a.benchmarks.length} first
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {rolledLeads.length > 0 && (
        <div className="glance-related">
          <span className="kicker">Number one on</span>
          {rolledLeads.slice(0, 12).map((b) => (
            <Link
              key={b.id}
              href={b.href}
              prefetch={false}
              className="bench-version"
              title={`${pct(b.score)} · first of ${b.total} models${b.isSuiteRollup && b.subtaskCount > 0 ? ` · ${b.subtaskCount} subtasks rolled in` : ""}`}
            >
              {b.name}
              {b.isSuiteRollup && b.subtaskCount > 0 && (
                <span className="ml-1 opacity-65">({b.subtaskCount})</span>
              )}
            </Link>
          ))}
          {rolledLeads.length > 12 && <span className="glance-more">+{rolledLeads.length - 12} more</span>}
        </div>
      )}

      {measured > 0 && (
        <p className="glance-claims">
          <strong>Measured by:</strong> lab only {g.measuredBy.labOnly} · third party only{" "}
          {g.measuredBy.thirdPartyOnly} · both {g.measuredBy.both}
          {g.claims && g.claims.differ > 0 && (
            <> · lab higher in {g.claims.labHigher} of {g.claims.differ} that differ</>
          )}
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
  const points = field?.points ?? []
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
