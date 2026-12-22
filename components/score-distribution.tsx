"use client"

import "./detail-redesign.css"

import { useEffect, useMemo, useRef, useState } from "react"

import { type ScaffoldContextPayload } from "@/lib/collections"
import { formatMetricScore, isProportionUnit, scoresAreFractions } from "@/lib/score-format"

export type DistributionPlotStyle = "beeswarm" | "histogram"

interface ScoreSeries {
  /** Stable key — used by the metric dropdown to switch series. */
  key: string
  /** Short label shown in the dropdown and as the panel sub-title. */
  label: string
  /** Optional longer description shown next to the label. */
  caption?: string
  values: number[]
  unit?: string
  /** Set by the panel: a proportion metric whose values are all fractions
   *  is shown as percentages. */
  asPercent?: boolean
  /** Null or absent: the metric reports no direction. */
  lowerIsBetter?: boolean | null
  /**
   * Per-model rows for the optional frontier-plot & beeswarm views. When
   * provided (and at least one row carries a parseable releaseDate), the panel
   * exposes a chip toggle that swaps the distribution for a release-date
   * frontier (cumulative best score over time).
   */
  points?: Array<{
    score: number
    releaseDate?: string | null
    modelName?: string | null
    developer?: string | null
    rank?: number | null
    provenance?: "first_party" | "third_party" | "collaborative" | "unspecified" | null
  }>
}

interface ScoreDistributionProps {
  /** Single-series shorthand. Either pass `values` (single) or `series` (multi). */
  values?: number[]
  label?: string
  unit?: string
  lowerIsBetter?: boolean | null
  /** Multi-series — when provided, a dropdown picker swaps between them. */
  series?: ScoreSeries[]
  /** Initial selected key when multi-series. Defaults to first. */
  initialKey?: string
  /** Controlled active series key when synchronized with a parent leaderboard. */
  activeKey?: string
  /** Fired whenever the user switches series inside the distribution header. */
  onActiveKeyChange?: (key: string) => void
  /** Compact variant — shorter, used for matrix per-column distributions. */
  compact?: boolean
  /** Initial view when the active series supports both modes. Defaults
   *  to "distribution". The /embed/.../frontier route passes "frontier"
   *  to open directly on the Pareto-frontier view. */
  defaultView?: "distribution" | "frontier"
  /** Initial distribution plot style ("beeswarm" | "histogram"). When omitted,
   *  reads `?style=beeswarm|histogram` safely from the URL and defaults to
   *  "histogram" so existing embed routes preserve their default rendering. */
  defaultStyle?: DistributionPlotStyle
  /** When false, the Distribution/Frontier chip toggle is hidden so the
   *  caller can lock the panel to a single view (e.g. inside an embed
   *  iframe that the user explicitly chose to embed as Distribution
   *  *or* Frontier). The metric chips above still appear when the panel
   *  carries more than one series. Defaults to true. */
  showViewToggle?: boolean
  /** Optional Context view: the collection's own score placed among the
   *  community's published measurements. Server-built and carried on
   *  the per-source summary; absent everywhere else. */
  context?: ScaffoldContextPayload
  /** The same view for a page that has no server-built payload but does
   *  know another source measured the same models. Offering the chip
   *  costs nothing; the payload is a large download, so it is fetched
   *  once, when the reader opens the view. Resolving to null means no
   *  comparable measurements, which the panel says rather than treats as
   *  a failure. */
  contextLoader?: (signal: AbortSignal) => Promise<ScaffoldContextPayload | null>
  /** Whether the Context view still describes what the panel is showing.
   *  False hides the chip and falls the panel back to the distribution,
   *  without discarding a payload already fetched: the caller switched
   *  the scores beside it to a subtask or a sibling split, and may switch
   *  back. Defaults to true. */
  contextApplies?: boolean
}

interface SummaryStats {
  n: number
  min: number
  max: number
  mean: number
  median: number
  q1: number
  q3: number
}

function parseReleaseDate(value: string | null | undefined): number | null {
  if (!value) return null
  const raw = String(value).trim()
  if (!raw) return null
  // Numeric epoch — treat seconds-since-epoch values as such, ms otherwise.
  const numeric = Number(raw)
  if (!Number.isNaN(numeric) && !raw.includes("-")) {
    const ms = numeric > 1_000_000_000_000 ? numeric : numeric * 1000
    return Number.isFinite(ms) ? ms : null
  }
  const parsed = new Date(raw).getTime()
  return Number.isFinite(parsed) ? parsed : null
}

const MONTH_LABELS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
function formatMonthYear(ms: number): string {
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ""
  return `${MONTH_LABELS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

function computeStats(values: number[]): SummaryStats | null {
  const sorted = values.filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b)
  const n = sorted.length
  if (n === 0) return null

  const min = sorted[0]
  const max = sorted[n - 1]
  const mean = sorted.reduce((acc, v) => acc + v, 0) / n

  const quantile = (p: number) => {
    if (n === 1) return sorted[0]
    const pos = (n - 1) * p
    const base = Math.floor(pos)
    const rest = pos - base
    return sorted[base + 1] != null
      ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
      : sorted[base]
  }

  return {
    n,
    min,
    max,
    mean,
    median: quantile(0.5),
    q1: quantile(0.25),
    q3: quantile(0.75),
  }
}

function formatValue(v: number, unit?: string, asPercent = false) {
  if (asPercent) {
    return formatMetricScore(v, unit)
  }
  const abs = Math.abs(v)
  let formatted: string
  if (abs >= 100) formatted = v.toFixed(1)
  else if (abs >= 10) formatted = v.toFixed(2)
  else formatted = v.toFixed(3).replace(/0+$/g, "").replace(/\.$/, "")
  return unit ? `${formatted} ${unit}` : formatted
}

function readStyleQueryParam(): DistributionPlotStyle | null {
  if (typeof window === "undefined") return null
  try {
    const param = new URLSearchParams(window.location.search).get("style")?.toLowerCase()
    if (param === "beeswarm" || param === "histogram") return param
  } catch {
    // Opaque-origin sandboxed iframe safety — fall back cleanly.
  }
  return null
}

/** Force-pack non-overlapping vertical offsets for a 1D beeswarm strip. */
function packBeeswarmOffsets(
  normXs: readonly number[],
  widthPx: number,
  heightPx: number,
  diameter: number,
): number[] {
  const offsets = new Array<number>(normXs.length).fill(0)
  if (widthPx <= 0 || normXs.length === 0) return offsets
  const step = diameter + 1.2
  const maxLevel = Math.max(0, Math.floor((heightPx / 2 - diameter / 2 - 2) / step))
  const order = normXs.map((_, i) => i).sort((a, b) => normXs[a] - normXs[b])
  const placed: Array<{ x: number; y: number }> = []
  for (const idx of order) {
    const x = normXs[idx] * widthPx
    let chosen = 0
    for (let level = 0; level <= maxLevel * 2; level++) {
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
    offsets[idx] = chosen
    placed.push({ x, y: chosen })
  }
  return offsets
}

/**
 * Continuous-density distribution plot.
 *
 * Builds a smoothed kernel density estimate (KDE) from the raw values rather
 * than a binned histogram, which reads as a continuous probability-weight
 * curve in the paper's hairline style. Median and mean are rendered as
 * vertical rules on top of the curve; IQR is a bracket along the baseline.
 *
 * Multi-series mode shows a small dropdown inside the panel header so a
 * caller (e.g. a multi-metric leaderboard) can stack metrics into one
 * visualization the user swaps between, instead of rendering N panels.
 */
export function ScoreDistribution({
  values,
  label,
  unit,
  lowerIsBetter,
  series,
  initialKey,
  activeKey: controlledActiveKey,
  onActiveKeyChange,
  compact = false,
  defaultView,
  defaultStyle,
  showViewToggle = true,
  context,
  contextLoader,
  contextApplies = true,
}: ScoreDistributionProps) {
  // Initialize deterministically for SSR; sync `?style=` inside useEffect so direct
  // SSR hits to `?style=beeswarm` never trigger a React hydration mismatch.
  const [plotStyle, setPlotStyle] = useState<DistributionPlotStyle>(defaultStyle ?? "histogram")
  useEffect(() => {
    if (defaultStyle) return
    const fromUrl = readStyleQueryParam()
    if (fromUrl) setPlotStyle(fromUrl)
  }, [defaultStyle])
  const [hoveredDot, setHoveredDot] = useState<number | null>(null)
  const [hoveredBin, setHoveredBin] = useState<number | null>(null)
  const [swarmNode, setSwarmNode] = useState<HTMLDivElement | null>(null)
  const [swarmSize, setSwarmSize] = useState({ w: 460, h: 112 })

  useEffect(() => {
    if (!swarmNode || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() =>
      setSwarmSize({ w: swarmNode.clientWidth || 460, h: swarmNode.clientHeight || 112 }),
    )
    observer.observe(swarmNode)
    setSwarmSize({ w: swarmNode.clientWidth || 460, h: swarmNode.clientHeight || 112 })
    return () => observer.disconnect()
  }, [swarmNode])
  // Normalize: either we got a single series (via values) or many.
  const seriesList: ScoreSeries[] = useMemo(() => {
    const given: ScoreSeries[] =
      series && series.length > 0
        ? series
        : values && values.length > 0
          ? [{ key: "__single", label: label ?? "Score", values, unit, lowerIsBetter }]
          : []
    return given.map((entry) => ({
      ...entry,
      asPercent: isProportionUnit(entry.unit) && scoresAreFractions(entry.values),
    }))
  }, [series, values, label, unit, lowerIsBetter])

  const [uncontrolledKey, setUncontrolledKey] = useState<string>(
    () => initialKey ?? seriesList[0]?.key ?? "__single",
  )
  const prevInitialKeyRef = useRef<string | undefined>(initialKey)
  const prevControlledKeyRef = useRef<string | undefined>(controlledActiveKey)

  useEffect(() => {
    const initialChanged = prevInitialKeyRef.current !== initialKey
    const leftControlled =
      prevControlledKeyRef.current !== undefined && controlledActiveKey === undefined
    prevInitialKeyRef.current = initialKey
    prevControlledKeyRef.current = controlledActiveKey

    if (controlledActiveKey !== undefined) return

    const fallbackKey = initialKey ?? seriesList[0]?.key ?? "__single"
    setUncontrolledKey((prev) => {
      if (initialChanged || leftControlled) return fallbackKey
      if (seriesList.some((s) => s.key === prev)) return prev
      return fallbackKey
    })
  }, [controlledActiveKey, initialKey, seriesList])

  const effectiveActiveKey = controlledActiveKey ?? uncontrolledKey
  const selectSeriesKey = (nextKey: string) => {
    if (controlledActiveKey === undefined) {
      setUncontrolledKey(nextKey)
    }
    onActiveKeyChange?.(nextKey)
  }

  const active =
    seriesList.find((s) => s.key === effectiveActiveKey) ?? seriesList[0]

  const stats = useMemo(() => (active ? computeStats(active.values) : null), [active])

  // Frontier-plot data: parse release dates, sort by time, then walk the
  // sequence emitting an event whenever a model improves on the best
  // score seen so far. Honours lowerIsBetter so e.g. "Mean Response
  // Time · ms" shows the frontier descending instead of climbing. A metric
  // that reports no direction has no "best so far", so no frontier.
  const frontier = useMemo(() => {
    if (!active?.points || active.points.length === 0) return null
    const lowerIsBetter = active.lowerIsBetter
    if (lowerIsBetter == null) return null
    const parsed = active.points
      .map((p) => {
        const t = parseReleaseDate(p.releaseDate)
        if (t == null) return null
        if (!Number.isFinite(p.score)) return null
        return { time: t, score: p.score, name: p.modelName ?? "" }
      })
      .filter((p): p is { time: number; score: number; name: string } => p !== null)
      .sort((a, b) => a.time - b.time)

    if (parsed.length < 4) return null

    let best = lowerIsBetter ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
    const events: typeof parsed = []
    for (const p of parsed) {
      const better = lowerIsBetter ? p.score < best : p.score > best
      if (better) {
        best = p.score
        events.push(p)
      }
    }
    if (events.length < 2) return null
    return { events, samples: parsed, lowerIsBetter }
  }, [active])

  const canShowFrontier = frontier != null
  // A loader is a promise that the view is answerable, not that it has
  // anything to draw, so the chip is offered on it and stays offered once
  // the answer turns out to be "nothing comparable".
  const [loadedContext, setLoadedContext] = useState<ScaffoldContextPayload | null>(null)
  const [contextLoad, setContextLoad] = useState<"idle" | "loading" | "settled">("idle")
  const activeContext = context ?? loadedContext ?? undefined
  const canShowContext =
    contextApplies && ((activeContext?.models.length ?? 0) > 0 || contextLoader != null)
  // The chip's tooltip states the claim before the payload can, and a
  // loader only ever builds the per-source one.
  const contextSubject =
    activeContext?.subjectLabel ?? (contextLoader ? "This source" : "This study")
  const [view, setView] = useState<"distribution" | "frontier" | "context">(
    defaultView ?? "distribution",
  )
  // If the active series doesn't support the selected view (e.g. user
  // switched to a metric whose models don't carry release_date), fall
  // back to the distribution view rather than rendering an empty panel.
  const effectiveView =
    view === "frontier" && canShowFrontier
      ? "frontier"
      : view === "context" && canShowContext
        ? "context"
        : "distribution"
  // When the caller hides the toggle (embed locks to one view), force the
  // panel to whatever defaultView/view it was created with — the user
  // can't switch, so any "frontier" inference must come from props.
  const renderViewToggle = showViewToggle && (canShowFrontier || canShowContext)
  const availableViews = [
    "distribution" as const,
    ...(canShowFrontier ? ["frontier" as const] : []),
    ...(canShowContext ? ["context" as const] : []),
  ]

  // Opening the view is what pays for it, and it is paid once. The
  // request outlives a switch back to another chip — the reader who came
  // back would only start it again — so it is keyed on having been asked
  // for, not on the view still being open, and is aborted on unmount.
  const [contextRequested, setContextRequested] = useState(false)
  useEffect(() => {
    if (effectiveView === "context") setContextRequested(true)
  }, [effectiveView])
  useEffect(() => {
    if (!contextRequested || !contextLoader) return
    const controller = new AbortController()
    setContextLoad("loading")
    contextLoader(controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) return
        setLoadedContext(payload)
        setContextLoad("settled")
      })
      .catch(() => {
        // An empty answer and an unreachable one read the same here: the
        // panel says nothing comparable came back rather than raising.
        if (controller.signal.aborted) return
        setContextLoad("settled")
      })
    return () => controller.abort()
  }, [contextRequested, contextLoader])

  const density = useMemo(() => {
    if (!active || !stats) return null
    if (stats.max === stats.min) {
      return { points: [{ x: stats.min, y: 1 }], maxY: 1 }
    }
    const sorted = active.values
      .filter((v) => Number.isFinite(v))
      .slice()
      .sort((a, b) => a - b)
    const n = sorted.length
    if (n === 0) return null

    // Silverman's rule of thumb for bandwidth.
    const variance =
      sorted.reduce((acc, v) => acc + (v - stats.mean) ** 2, 0) / n
    const stdDev = Math.sqrt(variance)
    const iqr = stats.q3 - stats.q1
    const sigma = iqr > 0 ? Math.min(stdDev, iqr / 1.34) : stdDev || (stats.max - stats.min) / 6
    const bandwidth = Math.max(
      1.06 * sigma * Math.pow(n, -0.2),
      (stats.max - stats.min) / 80,
    )

    const sampleCount = compact ? 80 : 140
    const range = stats.max - stats.min
    const xs: number[] = []
    for (let i = 0; i < sampleCount; i++) {
      xs.push(stats.min + (range * i) / (sampleCount - 1))
    }

    const ys = xs.map((x) => {
      let sum = 0
      for (const v of sorted) {
        const u = (x - v) / bandwidth
        sum += Math.exp(-0.5 * u * u)
      }
      return sum / (n * bandwidth * Math.sqrt(2 * Math.PI))
    })

    const maxY = Math.max(...ys, 1e-9)
    const points = xs.map((x, i) => ({ x, y: ys[i] }))
    return { points, maxY }
  }, [active, stats, compact])

  // Beeswarm dot payload with derived competition ranks & provenance classification.
  const beeswarmPoints = useMemo(() => {
    if (!active || !stats) return []
    const rawItems: Array<{
      score: number
      modelName: string | null
      developer: string | null
      rank: number | null
      provenance: "first_party" | "third_party" | "collaborative" | "unspecified"
    }> =
      active.points && active.points.length > 0
        ? active.points
            .filter((p) => Number.isFinite(p.score))
            .map((p) => ({
              score: p.score,
              modelName: p.modelName ?? null,
              developer: p.developer ?? null,
              rank: p.rank ?? null,
              provenance: p.provenance ?? "unspecified",
            }))
        : active.values
            .filter((v) => Number.isFinite(v))
            .map((v) => ({
              score: v,
              modelName: null,
              developer: null,
              rank: null,
              provenance: "unspecified" as const,
            }))

    // Compute competition ranks when not explicitly supplied and direction is known.
    const rankByScore = new Map<number, number>()
    if (active.lowerIsBetter != null) {
      const rankedOrder = [...rawItems].sort((a, b) =>
        active.lowerIsBetter ? a.score - b.score : b.score - a.score,
      )
      rankedOrder.forEach((item, idx) => {
        if (!rankByScore.has(item.score)) rankByScore.set(item.score, idx + 1)
      })
    }

    const span = stats.max - stats.min || 1
    return rawItems.map((item) => ({
      ...item,
      rank:
        active.lowerIsBetter == null
          ? null
          : (item.rank ?? rankByScore.get(item.score) ?? null),
      normX: stats.max === stats.min ? 0.5 : (item.score - stats.min) / span,
    }))
  }, [active, stats])

  const beeswarmDotSize =
    beeswarmPoints.length > 220 ? 5.5 : beeswarmPoints.length > 100 ? 6.5 : 8

  const beeswarmOffsets = useMemo(() => {
    if (plotStyle !== "beeswarm" || beeswarmPoints.length === 0) return []
    return packBeeswarmOffsets(
      beeswarmPoints.map((p) => p.normX),
      swarmSize.w,
      Math.max(84, swarmSize.h - 14),
      beeswarmDotSize,
    )
  }, [plotStyle, beeswarmPoints, swarmSize.w, swarmSize.h, beeswarmDotSize])

  // Binned histogram bars for Histogram mode.
  const histogramBins = useMemo(() => {
    if (!active || !stats || stats.max === stats.min) return []
    const finite = active.values.filter((v) => Number.isFinite(v))
    if (finite.length === 0) return []
    const binCount = Math.min(22, Math.max(8, Math.round(Math.sqrt(finite.length))))
    const counts = new Array<number>(binCount).fill(0)
    const span = stats.max - stats.min
    for (const v of finite) {
      const ratio = Math.max(0, Math.min(0.999999, (v - stats.min) / span))
      counts[Math.floor(ratio * binCount)] += 1
    }
    const maxCount = Math.max(...counts, 1)
    const binW = 100 / binCount
    return counts.map((count, idx) => ({
      idx,
      count,
      x: idx * binW,
      w: binW,
      ratio: count / maxCount,
      lo: stats.min + (idx / binCount) * span,
      hi: stats.min + ((idx + 1) / binCount) * span,
    }))
  }, [active, stats])

  if (!active || !stats || !density) return null

  const width = 100
  const plotHeight = compact ? 28 : 56
  const fullRange = stats.max - stats.min || 1
  const markerX = (v: number) => ((v - stats.min) / fullRange) * width
  const markerY = (y: number) => plotHeight - (y / density.maxY) * (plotHeight - 4)

  const path = density.points
    .map((p, i) => {
      const x = markerX(p.x)
      const y = markerY(p.y)
      return `${i === 0 ? "M" : "L"}${x.toFixed(3)},${y.toFixed(3)}`
    })
    .join(" ")
  const fillPath = `${path} L${width.toFixed(3)},${plotHeight.toFixed(3)} L0,${plotHeight.toFixed(3)} Z`

  const captionItems: Array<{ label: string; value: string; key: string }> = [
    { key: "n", label: "n", value: stats.n.toString() },
    { key: "min", label: "min", value: formatValue(stats.min, active.unit, active.asPercent) },
    { key: "q1", label: "q1", value: formatValue(stats.q1, active.unit, active.asPercent) },
    { key: "median", label: "median", value: formatValue(stats.median, active.unit, active.asPercent) },
    { key: "mean", label: "mean", value: formatValue(stats.mean, active.unit, active.asPercent) },
    { key: "q3", label: "q3", value: formatValue(stats.q3, active.unit, active.asPercent) },
    { key: "max", label: "max", value: formatValue(stats.max, active.unit, active.asPercent) },
  ]

  const directionHint =
    active.lowerIsBetter == null
      ? "direction not reported"
      : active.lowerIsBetter
        ? "lower is better ←"
        : "higher is better →"
  const showPicker = seriesList.length > 1

  return (
    <div
      style={{
        padding: compact ? "10px 12px" : "16px 20px",
        border: "1px solid var(--border-soft)",
        background: "var(--bg)",
      }}
    >
      {!compact && (
        <div className="mb-3 space-y-2">
          {/* Row 1 — View toggle (left) + direction hint (right). The
              kicker label makes it clear that these chips switch the
              chart type, distinguishing them from the metric chips
              below. */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="font-mono uppercase shrink-0"
                style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
              >
                {renderViewToggle ? "View" : "Score distribution"}
              </span>
              {renderViewToggle && (
                <div
                  role="tablist"
                  aria-label="Chart view"
                  className="inline-flex items-center gap-1"
                >
                  {availableViews.map((view) => {
                    const on = effectiveView === view
                    const label =
                      view === "distribution"
                        ? "Distribution"
                        : view === "frontier"
                          ? "Frontier"
                          : "Context"
                    return (
                      <button
                        key={view}
                        type="button"
                        role="tab"
                        aria-selected={on}
                        onClick={() => setView(view)}
                        title={
                          view === "frontier"
                            ? "Frontier score over model release dates (cumulative best)."
                            : view === "context"
                              ? `${contextSubject}'s score for each model among other published measurements of the same model.`
                              : "Kernel-density distribution of model scores."
                        }
                        className={`ec-pill${on ? " on" : ""}`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {effectiveView === "distribution" && (
                <div
                  className="dist-style-toggle"
                  role="group"
                  aria-label="Distribution plot style"
                >
                  <button
                    type="button"
                    className={plotStyle === "beeswarm" ? "on" : ""}
                    aria-pressed={plotStyle === "beeswarm"}
                    onClick={() => {
                      setPlotStyle("beeswarm")
                      setHoveredBin(null)
                    }}
                  >
                    Beeswarm
                  </button>
                  <button
                    type="button"
                    className={plotStyle === "histogram" ? "on" : ""}
                    aria-pressed={plotStyle === "histogram"}
                    onClick={() => {
                      setPlotStyle("histogram")
                      setHoveredDot(null)
                    }}
                  >
                    Histogram
                  </button>
                </div>
              )}
              <div
                className="font-mono uppercase shrink-0"
                style={{ fontSize: 9.5, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
              >
                {directionHint}
              </div>
            </div>
          </div>

          {/* Row 2 — Metric chips (<= 4 series) or compact select (>= 5 series)
              so benchmarks with dozens of measures stay clean. */}
          {showPicker ? (
            <div className="flex items-center gap-2.5 flex-wrap">
              <span
                className="font-mono uppercase shrink-0"
                style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
              >
                Metric
              </span>
              {seriesList.length >= 5 ? (
                <select
                  aria-label="Metric"
                  className="ec-select max-w-full"
                  value={active.key}
                  onChange={(e) => selectSeriesKey(e.target.value)}
                >
                  {seriesList.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.caption ? `${s.label} (${s.caption})` : s.label}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  {seriesList.map((s) => {
                    const on = s.key === active.key
                    return (
                      <button
                        key={s.key}
                        type="button"
                        className={`ec-pill${on ? " on" : ""}`}
                        onClick={() => selectSeriesKey(s.key)}
                        title={s.caption ? `${s.label} · ${s.caption}` : s.label}
                      >
                        {s.label}
                        {s.caption ? (
                          <span
                            className="ml-1.5"
                            style={{ color: on ? undefined : "var(--fg-subtle)" }}
                          >
                            · {s.caption}
                          </span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
            <div
              className="font-mono uppercase truncate"
              style={{ fontSize: 11, letterSpacing: "0.08em", color: "var(--fg-muted)" }}
              title={active.label}
            >
              {active.label}
              {active.unit && !active.asPercent ? (
                <span style={{ color: "var(--fg-subtle)" }}>{" · " + active.unit}</span>
              ) : null}
            </div>
          )}
        </div>
      )}

      {compact && (
        <div
          className="font-mono uppercase mb-1.5 truncate"
          style={{ fontSize: 9.5, letterSpacing: "0.1em", color: "var(--fg-subtle)" }}
          title={active.label}
        >
          {active.label}
        </div>
      )}

      {effectiveView === "context" && activeContext && activeContext.models.length > 0 ? (
        <ContextPlot context={activeContext} />
      ) : effectiveView === "context" ? (
        <ContextNotice loading={contextLoad === "loading"} />
      ) : effectiveView === "frontier" && frontier ? (
        <FrontierPlot
          events={frontier.events}
          samples={frontier.samples}
          unit={active.unit}
          asPercent={active.asPercent}
          lowerIsBetter={frontier.lowerIsBetter}
          label={active.label}
        />
      ) : !compact && plotStyle === "beeswarm" ? (
        <div
          ref={setSwarmNode}
          className="beeswarm-plot"
          style={{ height: 112 }}
          role="img"
          aria-label={`${active.label} beeswarm distribution: ${stats.n} models`}
          onMouseLeave={() => setHoveredDot(null)}
          onMouseMove={(e) => {
            if (beeswarmPoints.length === 0) return
            const rect = e.currentTarget.getBoundingClientRect()
            const px = e.clientX - rect.left
            const py = e.clientY - rect.top - rect.height / 2
            let nearest = 0
            let best = Infinity
            beeswarmPoints.forEach((p, idx) => {
              const xPx = p.normX * rect.width
              const yPx = beeswarmOffsets[idx] ?? 0
              const d = (xPx - px) ** 2 + (yPx - py) ** 2
              if (d < best) {
                best = d
                nearest = idx
              }
            })
            setHoveredDot(nearest)
          }}
        >
          <span
            className="beeswarm-iqr"
            style={{
              left: `${markerX(stats.q1)}%`,
              width: `${Math.max(0.5, markerX(stats.q3) - markerX(stats.q1))}%`,
            }}
          />
          <span className="beeswarm-med" style={{ left: `${markerX(stats.median)}%` }} />
          <span className="beeswarm-mean" style={{ left: `${markerX(stats.mean)}%` }} />
          {beeswarmPoints.map((p, idx) => {
            const provClass =
              p.provenance === "first_party"
                ? "lab"
                : p.provenance === "third_party"
                  ? "third"
                  : "third"
            return (
              <span
                key={`${p.modelName ?? "pt"}-${idx}`}
                className={`beeswarm-dot ${provClass}${hoveredDot === idx ? " on" : ""}`}
                style={{
                  left: `${p.normX * 100}%`,
                  top: `calc(50% + ${beeswarmOffsets[idx] ?? 0}px)`,
                  width: beeswarmDotSize,
                  height: beeswarmDotSize,
                  marginLeft: -beeswarmDotSize / 2,
                  marginTop: -beeswarmDotSize / 2,
                }}
              />
            )
          })}
          {hoveredDot != null && beeswarmPoints[hoveredDot] && (() => {
            const pt = beeswarmPoints[hoveredDot]
            const provLabel =
              pt.provenance === "first_party"
                ? "Lab self-reported"
                : pt.provenance === "third_party"
                  ? "3rd-party"
                  : null
            return (
              <span
                className="beeswarm-tip"
                style={{
                  left: `${pt.normX * 100}%`,
                  transform: `translate(${pt.normX > 0.7 ? "-100%" : pt.normX < 0.3 ? "0" : "-50%"}, -100%)`,
                }}
              >
                <strong>{pt.modelName || formatValue(pt.score, active.unit, active.asPercent)}</strong>
                <span>
                  {formatValue(pt.score, active.unit, active.asPercent)}
                  {pt.rank != null ? ` · #${pt.rank} of ${stats.n}` : ""}
                  {pt.developer ? ` · ${pt.developer}` : ""}
                  {provLabel ? ` · ${provLabel}` : ""}
                </span>
              </span>
            )
          })()}
        </div>
      ) : (
      <div className="relative">
        <svg
          viewBox={`0 0 ${width} ${plotHeight + 8}`}
          preserveAspectRatio="none"
          style={{ width: "100%", height: compact ? 38 : 84, display: "block" }}
          role="img"
          aria-label={`${active.label} distribution: ${stats.n} models`}
          onMouseLeave={() => setHoveredBin(null)}
        >
          {/* Histogram bars */}
          {!compact &&
            histogramBins.map((bin) => {
              const barH = bin.ratio * (plotHeight - 4)
              return (
                <rect
                  key={bin.idx}
                  x={bin.x + 0.35}
                  y={plotHeight - barH}
                  width={Math.max(0.4, bin.w - 0.7)}
                  height={barH}
                  fill="var(--accent)"
                  opacity={hoveredBin === bin.idx ? 0.78 : 0.28}
                  className="hist-bar-rect"
                  onMouseEnter={() => setHoveredBin(bin.idx)}
                />
              )
            })}

          {/* Filled density area */}
          <path
            d={fillPath}
            fill="var(--bg-surface)"
            stroke="none"
            opacity={compact ? 0.85 : 0.35}
            style={{ pointerEvents: "none" }}
          />
          {/* Density curve */}
          <path
            d={path}
            fill="none"
            stroke="var(--fg-muted)"
            strokeWidth={0.75}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
            style={{ pointerEvents: "none" }}
          />

          {/* Baseline */}
          <line
            x1={0}
            x2={width}
            y1={plotHeight}
            y2={plotHeight}
            stroke="var(--border-strong)"
            strokeWidth={0.4}
            vectorEffect="non-scaling-stroke"
          />

          {/* IQR bracket along baseline */}
          <line
            x1={markerX(stats.q1)}
            x2={markerX(stats.q3)}
            y1={plotHeight + 3}
            y2={plotHeight + 3}
            stroke="var(--fg-muted)"
            strokeWidth={0.7}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={markerX(stats.q1)}
            x2={markerX(stats.q1)}
            y1={plotHeight + 1.5}
            y2={plotHeight + 4.5}
            stroke="var(--fg-muted)"
            strokeWidth={0.7}
            vectorEffect="non-scaling-stroke"
          />
          <line
            x1={markerX(stats.q3)}
            x2={markerX(stats.q3)}
            y1={plotHeight + 1.5}
            y2={plotHeight + 4.5}
            stroke="var(--fg-muted)"
            strokeWidth={0.7}
            vectorEffect="non-scaling-stroke"
          />

          {/* Median vertical rule (accent) */}
          <line
            x1={markerX(stats.median)}
            x2={markerX(stats.median)}
            y1={2}
            y2={plotHeight}
            stroke="var(--accent)"
            strokeWidth={0.9}
            vectorEffect="non-scaling-stroke"
          />

          {/* Mean tick (dashed) */}
          <line
            x1={markerX(stats.mean)}
            x2={markerX(stats.mean)}
            y1={2}
            y2={plotHeight}
            stroke="var(--fg)"
            strokeWidth={0.6}
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {!compact && hoveredBin != null && histogramBins[hoveredBin] && (
          <div
            className="beeswarm-tip"
            style={{
              left: `${histogramBins[hoveredBin].x + histogramBins[hoveredBin].w / 2}%`,
              transform: `translate(${histogramBins[hoveredBin].x > 70 ? "-100%" : histogramBins[hoveredBin].x < 30 ? "0" : "-50%"}, -100%)`,
            }}
          >
            <strong>
              {histogramBins[hoveredBin].count} {histogramBins[hoveredBin].count === 1 ? "model" : "models"}
            </strong>
            <span>
              {formatValue(histogramBins[hoveredBin].lo, active.unit, active.asPercent)} – {formatValue(histogramBins[hoveredBin].hi, active.unit, active.asPercent)}
            </span>
          </div>
        )}
      </div>
      )}

      {/* Caption row — distribution view only; the frontier and compute
          panels render their own captions. */}
      {effectiveView === "distribution" && (
      <div
        className="mt-2 flex flex-wrap items-baseline font-mono"
        style={{
          fontSize: compact ? 9.5 : 10.5,
          letterSpacing: "0.04em",
          color: "var(--fg-muted)",
          gap: compact ? "6px 10px" : "4px 14px",
        }}
      >
        {captionItems.map((item, i) => (
          <span key={item.key} className="inline-flex items-baseline gap-1">
            {i > 0 && <span style={{ color: "var(--fg-subtle)" }}>·</span>}
            <span
              className="uppercase"
              style={{
                color: item.key === "median"
                  ? "var(--accent)"
                  : item.key === "mean"
                  ? "var(--fg)"
                  : "var(--fg-subtle)",
                fontSize: compact ? 9 : 9.5,
                letterSpacing: "0.12em",
              }}
            >
              {item.label}
            </span>
            <span
              className="tabular-nums"
              style={{
                color: item.key === "median" ? "var(--accent)" : "var(--fg)",
                fontWeight: item.key === "median" ? 600 : 500,
              }}
            >
              {item.value}
            </span>
          </span>
        ))}
      </div>
      )}

      {!compact && effectiveView === "distribution" && (
        <div
          className="mt-1 flex items-center gap-3 font-mono"
          style={{ fontSize: 9, letterSpacing: "0.06em", color: "var(--fg-subtle)" }}
        >
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden
              style={{
                display: "inline-block",
                width: 10,
                height: 1,
                background: "var(--accent)",
              }}
            />
            median
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden
              style={{
                display: "inline-block",
                width: 10,
                height: 1,
                borderTop: "1px dashed var(--fg)",
              }}
            />
            mean
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              aria-hidden
              style={{
                display: "inline-block",
                width: 10,
                height: 1,
                background: "var(--fg-muted)",
              }}
            />
            IQR (q1–q3)
          </span>
          {plotStyle === "beeswarm" && beeswarmPoints.some((p) => p.provenance === "first_party") && (
            <>
              <span className="inline-flex items-center gap-1">
                <span
                  aria-hidden
                  style={{
                    display: "inline-block",
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    background: "var(--accent)",
                  }}
                />
                3rd-party
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  aria-hidden
                  style={{
                    display: "inline-block",
                    width: 7,
                    height: 7,
                    borderRadius: "50%",
                    border: "1.5px solid var(--fg)",
                    background: "var(--bg)",
                  }}
                />
                lab reported
              </span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface FrontierPlotProps {
  /** Strictly-improving subset of the input — each entry pushes the
   *  cumulative best score further. Already sorted ascending by time. */
  events: Array<{ time: number; score: number; name: string }>
  /** Every dated sample (improving or not), used as background dots. */
  samples: Array<{ time: number; score: number; name: string }>
  unit?: string
  asPercent?: boolean
  lowerIsBetter: boolean
  label: string
}

function FrontierPlot({ events, samples, unit, asPercent, lowerIsBetter, label }: FrontierPlotProps) {
  const PLOT_HEIGHT = 180
  const PAD_T = 8
  const PAD_B = 22 // room for year labels under the axis
  const PAD_L_PCT = 1
  const PAD_R_PCT = 1

  const tMin = Math.min(...samples.map((s) => s.time))
  const tMaxData = Math.max(...samples.map((s) => s.time))
  // Always extend the rightmost edge to "now" so the user sees how
  // long the current frontier holder has been on top.
  const tMax = Math.max(tMaxData, Date.now())
  const tRange = tMax - tMin || 1
  const sValues = samples.map((s) => s.score)
  const sMin = Math.min(...sValues)
  const sMax = Math.max(...sValues)
  const sRange = sMax - sMin || Math.abs(sMax) || 1
  // Pad y so dots don't kiss the borders.
  const yLo = sMin - sRange * 0.05
  const yHi = sMax + sRange * 0.05
  const yRange = yHi - yLo || 1

  // Percent helpers — used for both HTML overlay positioning and the
  // SVG path (which uses a 0-100 viewBox so the line scales with the
  // container without distorting other glyphs).
  const xPct = (t: number) =>
    PAD_L_PCT + ((t - tMin) / tRange) * (100 - PAD_L_PCT - PAD_R_PCT)
  const yPct = (s: number) =>
    100 - ((s - yLo) / yRange) * 100 // 0 at top, 100 at bottom

  // Pixel helpers for the step-line SVG. Keep its viewBox at 100x100
  // so it overlays the container 1:1, while strokeWidth uses
  // vectorEffect=non-scaling-stroke so the line stays crisp.
  let d = ""
  for (let i = 0; i < events.length; i++) {
    const e = events[i]
    const x = xPct(e.time)
    const y = yPct(e.score)
    if (i === 0) {
      d += `M${x.toFixed(3)},${y.toFixed(3)} `
    } else {
      const prev = events[i - 1]
      const yPrev = yPct(prev.score)
      d += `L${x.toFixed(3)},${yPrev.toFixed(3)} L${x.toFixed(3)},${y.toFixed(3)} `
    }
  }
  if (events.length > 0) {
    const last = events[events.length - 1]
    d += `L${xPct(tMax).toFixed(3)},${yPct(last.score).toFixed(3)}`
  }

  // Year tick marks along the x-axis. Keep at most 6 to avoid label
  // collisions on narrow viewports.
  const startYear = new Date(tMin).getUTCFullYear()
  const endYear = new Date(tMax).getUTCFullYear()
  const yearSpan = endYear - startYear
  const tickStep = yearSpan <= 6 ? 1 : Math.ceil(yearSpan / 6)
  const yearTicks: number[] = []
  for (let y = startYear; y <= endYear; y += tickStep) yearTicks.push(y)

  // Pre-bucket samples that *aren't* on the frontier so we don't
  // double-render them (the frontier dots are emphasised separately).
  const eventTimes = new Set(events.map((e) => `${e.time}|${e.score}`))
  const bgSamples = samples.filter((s) => !eventTimes.has(`${s.time}|${s.score}`))

  // Local hover state so we can render a richer label than the native
  // `title=` tooltip — keeps the dot and the popup nameplate in sync
  // even when the cursor sits right between two dots.
  const [hover, setHover] = useState<{
    x: number
    y: number
    name: string
    when: string
    score: string
    onFrontier: boolean
  } | null>(null)

  return (
    <div>
      <div
        style={{
          position: "relative",
          width: "100%",
          height: PLOT_HEIGHT,
          paddingTop: PAD_T,
          paddingBottom: PAD_B,
          boxSizing: "border-box",
        }}
        onMouseLeave={() => setHover(null)}
      >
        {/* Inner plot canvas (the area minus axis padding). */}
        <div
          style={{
            position: "absolute",
            top: PAD_T,
            bottom: PAD_B,
            left: 0,
            right: 0,
          }}
        >
          {/* Step line. The SVG uses a 0-100 viewBox so its path lines
              up with HTML overlays positioned via the same xPct/yPct
              helpers; non-scaling-stroke keeps the stroke crisp. */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              pointerEvents: "none",
            }}
            aria-hidden
          >
            <path
              d={d}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>

          {/* Background sample dots — every dated model that's NOT on
              the frontier. Rendered as HTML so they're crisp circles
              and individually clickable / focusable. */}
          {bgSamples.map((s, i) => (
            <button
              key={`s-${i}`}
              type="button"
              aria-label={`${s.name || "Model"} · ${formatMonthYear(s.time)} · ${formatValue(s.score, unit, asPercent)}`}
              onMouseEnter={(event) => {
                const rect = event.currentTarget.parentElement!.getBoundingClientRect()
                const dot = event.currentTarget.getBoundingClientRect()
                setHover({
                  x: dot.left + dot.width / 2 - rect.left,
                  y: dot.top + dot.height / 2 - rect.top,
                  name: s.name || "Model",
                  when: formatMonthYear(s.time),
                  score: formatValue(s.score, unit, asPercent),
                  onFrontier: false,
                })
              }}
              onFocus={(event) => {
                const rect = event.currentTarget.parentElement!.getBoundingClientRect()
                const dot = event.currentTarget.getBoundingClientRect()
                setHover({
                  x: dot.left + dot.width / 2 - rect.left,
                  y: dot.top + dot.height / 2 - rect.top,
                  name: s.name || "Model",
                  when: formatMonthYear(s.time),
                  score: formatValue(s.score, unit, asPercent),
                  onFrontier: false,
                })
              }}
              style={{
                position: "absolute",
                left: `${xPct(s.time)}%`,
                top: `${yPct(s.score)}%`,
                transform: "translate(-50%, -50%)",
                width: 7,
                height: 7,
                borderRadius: "50%",
                background: "var(--fg-subtle)",
                opacity: 0.4,
                border: "none",
                padding: 0,
                cursor: "pointer",
              }}
            />
          ))}

          {/* Frontier-crossing dots, foregrounded. */}
          {events.map((e, i) => (
            <button
              key={`e-${i}`}
              type="button"
              aria-label={`Frontier: ${e.name || "Model"} · ${formatMonthYear(e.time)} · ${formatValue(e.score, unit, asPercent)}`}
              onMouseEnter={(event) => {
                const rect = event.currentTarget.parentElement!.getBoundingClientRect()
                const dot = event.currentTarget.getBoundingClientRect()
                setHover({
                  x: dot.left + dot.width / 2 - rect.left,
                  y: dot.top + dot.height / 2 - rect.top,
                  name: e.name || "Model",
                  when: formatMonthYear(e.time),
                  score: formatValue(e.score, unit, asPercent),
                  onFrontier: true,
                })
              }}
              onFocus={(event) => {
                const rect = event.currentTarget.parentElement!.getBoundingClientRect()
                const dot = event.currentTarget.getBoundingClientRect()
                setHover({
                  x: dot.left + dot.width / 2 - rect.left,
                  y: dot.top + dot.height / 2 - rect.top,
                  name: e.name || "Model",
                  when: formatMonthYear(e.time),
                  score: formatValue(e.score, unit, asPercent),
                  onFrontier: true,
                })
              }}
              style={{
                position: "absolute",
                left: `${xPct(e.time)}%`,
                top: `${yPct(e.score)}%`,
                transform: "translate(-50%, -50%)",
                width: 11,
                height: 11,
                borderRadius: "50%",
                background: "var(--accent)",
                border: "1.5px solid var(--bg)",
                padding: 0,
                cursor: "pointer",
                boxShadow: "0 0 0 0.5px var(--accent)",
              }}
            />
          ))}

          {/* Hover nameplate */}
          {hover && (
            <div
              role="status"
              style={{
                position: "absolute",
                left: hover.x,
                top: hover.y - 14,
                transform: "translate(-50%, -100%)",
                pointerEvents: "none",
                background: "var(--fg)",
                color: "var(--bg)",
                padding: "5px 9px",
                fontSize: 11,
                lineHeight: 1.3,
                whiteSpace: "nowrap",
                fontFamily: "var(--font-sans, inherit)",
                boxShadow: "var(--shadow-card, 0 2px 6px rgba(0,0,0,0.18))",
                zIndex: 2,
              }}
            >
              <div style={{ fontWeight: 600 }}>{hover.name}</div>
              <div
                className="font-mono"
                style={{
                  fontSize: 10,
                  letterSpacing: "0.04em",
                  opacity: 0.8,
                  marginTop: 1,
                }}
              >
                {hover.when} · {hover.score}
                {hover.onFrontier ? " · frontier" : ""}
              </div>
            </div>
          )}

          {/* Baseline */}
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: 1,
              background: "var(--border-strong)",
            }}
          />
        </div>

        {/* Year ticks under the baseline */}
        {yearTicks.map((y) => {
          const t = Date.UTC(y, 0, 1)
          if (t < tMin || t > tMax) return null
          return (
            <div
              key={y}
              aria-hidden
              style={{
                position: "absolute",
                left: `${xPct(t)}%`,
                bottom: 4,
                transform: "translateX(-50%)",
                fontFamily: "var(--font-mono)",
                fontSize: 10,
                color: "var(--fg-subtle)",
                letterSpacing: "0.06em",
              }}
            >
              {y}
            </div>
          )
        })}
      </div>

      <div
        className="mt-1 flex flex-wrap items-baseline font-mono"
        style={{
          fontSize: 10.5,
          letterSpacing: "0.04em",
          color: "var(--fg-muted)",
          gap: "4px 14px",
        }}
      >
        <span className="inline-flex items-baseline gap-1">
          <span
            className="uppercase"
            style={{ fontSize: 9.5, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
          >
            frontier
          </span>
          <span className="tabular-nums" style={{ color: "var(--fg)", fontWeight: 600 }}>
            {events.length} step{events.length === 1 ? "" : "s"}
          </span>
        </span>
        <span className="inline-flex items-baseline gap-1">
          <span style={{ color: "var(--fg-subtle)" }}>·</span>
          <span
            className="uppercase"
            style={{ fontSize: 9.5, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
          >
            best
          </span>
          <span className="tabular-nums" style={{ color: "var(--fg)" }}>
            {formatValue(events[events.length - 1]?.score, unit, asPercent)}
          </span>
          <span style={{ color: "var(--fg-subtle)" }}>by</span>
          <span style={{ color: "var(--fg)" }}>{events[events.length - 1]?.name || "—"}</span>
        </span>
        <span className="inline-flex items-baseline gap-1">
          <span style={{ color: "var(--fg-subtle)" }}>·</span>
          <span
            className="uppercase"
            style={{ fontSize: 9.5, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
          >
            since
          </span>
          <span className="tabular-nums" style={{ color: "var(--fg)" }}>
            {formatMonthYear(events[0].time)}
          </span>
        </span>
        <span className="inline-flex items-baseline gap-1" style={{ color: "var(--fg-subtle)" }}>
          <span>·</span>
          <span style={{ fontSize: 9 }}>
            {lowerIsBetter ? "frontier descends: lower is better" : "frontier ascends: higher is better"}
          </span>
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Context view: the collection's canonical score for each model placed among
// other EEE measurements of the same model on the same benchmark. Scaffold
// names, where recorded, are hover metadata.
//
// Presentation rules that carry meaning:
//   - whiskers show the collection-reported standard error around each study
//     mark; they are not uncertainty bands for the external measurements.
//   - blue identifies the no-feedback study mark, orange its with-oracle
//     companion, and neutral tokens identify external EEE measurements.
//   - the x scale is shared across strips and clipped to a padded data
//     range; scores are comparable on the accuracy axis, while protocol and
//     task-coverage differences remain visible as provenance.
// ---------------------------------------------------------------------------

const PERCENT_TICK_STEPS = [0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.2, 0.25, 0.5]

/** The percent ladder shifted to whatever decade the span lives in. */
function decadeTickSteps(span: number): number[] {
  const decade = 10 ** Math.floor(Math.log10(span))
  return [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5].map((step) => step * decade)
}

/** Round ticks inside the padded range (3–6 of them). A fraction scale
 *  gets the percent ladder the study plot has always used; any other
 *  scale gets a decade ladder, because the percent one would put four
 *  hundred ticks on a 0–100 axis. */
function contextTicks(lo: number, hi: number, asPercent: boolean): number[] {
  const span = hi - lo
  if (!(span > 0)) return [lo]
  const steps = asPercent ? PERCENT_TICK_STEPS : decadeTickSteps(span)
  const step = steps.find((s) => span / s <= 6) ?? steps[steps.length - 1]
  const ticks: number[] = []
  for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) {
    ticks.push(Number(t.toFixed(6)))
  }
  return ticks
}

const STRIP_HEIGHT = 30

/** Which mark of a strip the tooltip describes. */
type ContextHoverTarget =
  | { modelKey: string; mark: "study" }
  | { modelKey: string; mark: "assisted" }
  | { modelKey: string; mark: "point"; index: number }

function ContextTooltip({
  leftPct,
  title,
  meta,
  modelName,
  source,
}: {
  leftPct: number
  title?: string | null
  meta: string
  modelName: string
  source?: string | null
}) {
  return (
    <div
      role="status"
      style={{
        position: "absolute",
        left: `${leftPct}%`,
        bottom: STRIP_HEIGHT / 2 + 8,
        transform: "translateX(-50%)",
        pointerEvents: "none",
        background: "var(--fg)",
        color: "var(--bg)",
        padding: "5px 9px",
        fontSize: 11,
        lineHeight: 1.3,
        whiteSpace: "nowrap",
        boxShadow: "var(--shadow-card, 0 2px 6px rgba(0,0,0,0.18))",
        zIndex: 2,
      }}
    >
      {title && <div style={{ fontWeight: 600 }}>{title}</div>}
      <div
        className="font-mono"
        style={{ fontSize: 10, letterSpacing: "0.04em", opacity: 0.8, marginTop: 1 }}
      >
        {meta}
      </div>
      {source && (
        <div style={{ fontSize: 10, opacity: 0.8, marginTop: 1 }}>
          Source: {source}
        </div>
      )}
      <div style={{ fontSize: 10, opacity: 0.8, marginTop: 1 }}>{modelName}</div>
    </div>
  )
}

/** Names before the caption turns into a wall. */
const MAX_NAMED_WITHOUT_CONTEXT = 6

/** The Context view before its payload arrives, and after it arrives with
 *  nothing to draw. Both are ordinary answers, so both read as one line in
 *  the panel's own caption voice rather than as an error. */
function ContextNotice({ loading }: { loading: boolean }) {
  return (
    <div
      className="font-mono"
      style={{ fontSize: 10, letterSpacing: "0.04em", color: "var(--fg-muted)", padding: "10px 0" }}
    >
      {loading
        ? "Loading other sources' scores…"
        : "No other source in Every Eval Ever reports a comparable score for these models."}
    </div>
  )
}

export function ContextPlot({ context }: { context: ScaffoldContextPayload }) {
  const { models } = context
  // A study page says "This study"; a page comparing sources says "This
  // source". Same picture, different claim — the label is what stops the
  // second being read as the first.
  const subject = context.subjectLabel ?? "This study"
  // The curated study's marks are fractions of tasks solved and read as
  // percentages. A derived payload says which scale its numbers are on,
  // because they are whatever the registry's canonical scale for the
  // metric is: a canonical 60.2 drawn as "6020.0%" is a different claim.
  const asPercent = context.scoreScale !== "raw"
  const formatScore = (value: number) =>
    asPercent ? `${(value * 100).toFixed(1)}%` : value.toFixed(2)
  /** How many tasks a mark stands for, when the payload counted them. A
   *  derived payload does not, and inventing "0 tasks" reads as a fact. */
  const tasksSuffix = (nTasks: number, separator: string) =>
    nTasks > 0 ? `${separator}${nTasks} tasks` : ""
  // "No feedback" distinguishes the trajectory study's two arms. A payload
  // from published scores has no arms, and the mark is simply the subject's.
  const noFeedbackTitle = context.subjectLabel
    ? context.subjectLabel
    : context.fromTrajectories === false
      ? subject
      : "Current study (no feedback)"

  // Hover is addressed by (strip, mark) so the tooltip can be positioned
  // on the same percentage scale as the mark it describes — no
  // measurement, no drift when the panel resizes.
  const [hover, setHover] = useState<ContextHoverTarget | null>(null)

  // One shared scale over every quantity actually drawn, padded so the
  // extreme marks are not clipped by the strip edge.
  const values: number[] = []
  for (const model of models) {
    values.push(model.score)
    if (model.scoreSe != null) {
      values.push(model.score - model.scoreSe, model.score + model.scoreSe)
    }
    if (model.assisted) {
      const se = model.assisted.scoreSe ?? 0
      values.push(model.assisted.score - se, model.assisted.score + se)
    }
    for (const point of model.points) values.push(point.score)
  }
  const finite = values.filter((v) => Number.isFinite(v))
  const dataLo = finite.length > 0 ? Math.min(...finite) : 0
  const dataHi = finite.length > 0 ? Math.max(...finite) : 1
  const spread = dataHi - dataLo || 0.05
  const xLo = dataLo - spread * 0.08
  const xHi = dataHi + spread * 0.08
  const xPct = (value: number) => ((value - xLo) / (xHi - xLo)) * 100
  const ticks = contextTicks(xLo, xHi, asPercent)

  const anyAssisted = models.some((model) => model.assisted != null)

  return (
    <div>
      <div style={{ position: "relative" }} onMouseLeave={() => setHover(null)}>
        {models.map((model) => (
          <div key={model.key} className="mb-2">
            <div className="flex items-center gap-3">
              <div
                className="font-mono truncate shrink-0"
                style={{ width: 132, fontSize: 10.5, letterSpacing: "0.04em", color: "var(--fg)" }}
                title={model.displayName}
              >
                {model.displayName}
              </div>
              <div
                role="img"
                aria-label={`${model.displayName}: ${subject.toLowerCase()}'s score ${formatScore(model.score)}${model.scoreSe != null ? ` ± ${formatScore(model.scoreSe)}` : ""}${tasksSuffix(model.nTasks, " over ")}${model.assisted ? `, with oracle feedback ${formatScore(model.assisted.score)}${tasksSuffix(model.assisted.nTasks, " over ")}` : ""}, ${model.points.length} external ${model.points.length === 1 ? "measurement" : "measurements"} from ${formatScore(Math.min(...model.points.map((p) => p.score), model.score))} to ${formatScore(Math.max(...model.points.map((p) => p.score), model.score))}`}
                style={{ position: "relative", flex: 1, height: STRIP_HEIGHT }}
              >
                {/* Strip baseline */}
                <div
                  aria-hidden
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    top: STRIP_HEIGHT / 2,
                    height: 1,
                    background: "var(--border-soft)",
                  }}
                />
                {/* The study's reported-SE whisker: score ± 1 SE. */}
                {model.scoreSe != null && (
                  <div
                    aria-hidden
                    style={{
                      position: "absolute",
                      left: `${xPct(model.score - model.scoreSe)}%`,
                      width: `${Math.max(xPct(model.score + model.scoreSe) - xPct(model.score - model.scoreSe), 0.4)}%`,
                      top: STRIP_HEIGHT / 2 - 1,
                      height: 2,
                      background: "var(--accent)",
                      opacity: 0.35,
                    }}
                  />
                )}
                {model.assisted?.scoreSe != null && (
                  <div
                    aria-hidden
                    style={{
                      position: "absolute",
                      left: `${xPct(model.assisted.score - model.assisted.scoreSe)}%`,
                      width: `${Math.max(xPct(model.assisted.score + model.assisted.scoreSe) - xPct(model.assisted.score - model.assisted.scoreSe), 0.4)}%`,
                      top: STRIP_HEIGHT / 2 - 1,
                      height: 2,
                      background: "var(--chart-4)",
                      opacity: 0.35,
                    }}
                  />
                )}
                {model.points.map((point, index) => (
                  <button
                    key={`${point.scaffold ?? point.source ?? "measurement"}-${index}`}
                    type="button"
                    aria-label={`${point.scaffold ? `${point.scaffold} · ` : ""}${formatScore(point.score)}${
                      point.source ? ` · Source: ${point.source}` : ""
                    }${point.runDate ? ` · ${point.runDate}` : ""}`}
                    onMouseEnter={() => setHover({ modelKey: model.key, mark: "point", index })}
                    onFocus={() => setHover({ modelKey: model.key, mark: "point", index })}
                    onBlur={() => setHover(null)}
                    style={{
                      position: "absolute",
                      left: `${xPct(point.score)}%`,
                      top: STRIP_HEIGHT / 2,
                      transform: "translate(-50%, -50%)",
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        display: "block",
                        width: 9,
                        height: 9,
                        borderRadius: "50%",
                        border: "1.5px solid var(--fg-muted)",
                        background: "transparent",
                        boxSizing: "border-box",
                      }}
                    />
                  </button>
                ))}
                {/* Assisted (oracle answer feedback) companion cell. Second
                    series hue (chart-4 orange): CVD-validated against the
                    accent, so color alone may carry the condition. */}
                {model.assisted && (
                  <button
                    type="button"
                    aria-label={`${subject} (oracle feedback) · ${formatScore(model.assisted.score)}${model.assisted.scoreSe != null ? ` ± ${formatScore(model.assisted.scoreSe)}` : ""}${tasksSuffix(model.assisted.nTasks, " · ")}`}
                    onMouseEnter={() => setHover({ modelKey: model.key, mark: "assisted" })}
                    onFocus={() => setHover({ modelKey: model.key, mark: "assisted" })}
                    onBlur={() => setHover(null)}
                    style={{
                      position: "absolute",
                      left: `${xPct(model.assisted.score)}%`,
                      top: STRIP_HEIGHT / 2,
                      transform: "translate(-50%, -50%)",
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      cursor: "pointer",
                    }}
                  >
                    <span
                      aria-hidden
                      style={{
                        display: "block",
                        width: 9,
                        height: 9,
                        transform: "rotate(45deg)",
                        background: "var(--chart-4)",
                        boxSizing: "border-box",
                      }}
                    />
                  </button>
                )}
                {/* Canonical study score. Always a served fact_results number. */}
                <button
                  type="button"
                  aria-label={`${noFeedbackTitle} · ${formatScore(model.score)}${model.scoreSe != null ? ` ± ${formatScore(model.scoreSe)}` : ""}${tasksSuffix(model.nTasks, " · ")}`}
                  onMouseEnter={() => setHover({ modelKey: model.key, mark: "study" })}
                  onFocus={() => setHover({ modelKey: model.key, mark: "study" })}
                  onBlur={() => setHover(null)}
                  style={{
                    position: "absolute",
                    left: `${xPct(model.score)}%`,
                    top: STRIP_HEIGHT / 2,
                    transform: "translate(-50%, -50%)",
                    padding: 0,
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                  }}
                >
                  <span
                    aria-hidden
                    style={{
                      display: "block",
                      width: 9,
                      height: 9,
                      transform: "rotate(45deg)",
                      background: "var(--accent)",
                      boxSizing: "border-box",
                    }}
                  />
                </button>
                {hover?.modelKey === model.key && hover.mark === "study" && (
                  <ContextTooltip
                    leftPct={xPct(model.score)}
                    title={noFeedbackTitle}
                    meta={`${formatScore(model.score)}${model.scoreSe != null ? ` ± ${formatScore(model.scoreSe)}` : ""}${tasksSuffix(model.nTasks, " · ")}`}
                    modelName={model.displayName}
                  />
                )}
                {hover?.modelKey === model.key && hover.mark === "assisted" && model.assisted && (
                  <ContextTooltip
                    leftPct={xPct(model.assisted.score)}
                    title={`${subject} (oracle feedback)`}
                    meta={`${formatScore(model.assisted.score)}${model.assisted.scoreSe != null ? ` ± ${formatScore(model.assisted.scoreSe)}` : ""}${tasksSuffix(model.assisted.nTasks, " · ")}`}
                    modelName={model.displayName}
                  />
                )}
                {hover?.modelKey === model.key &&
                  hover.mark === "point" &&
                  model.points[hover.index] && (
                    <ContextTooltip
                      leftPct={xPct(model.points[hover.index].score)}
                      title={model.points[hover.index].scaffold}
                      meta={[
                        formatScore(model.points[hover.index].score) +
                          (model.points[hover.index].scoreSe != null
                            ? ` ± ${formatScore(model.points[hover.index].scoreSe ?? 0)}`
                            : ""),
                        model.points[hover.index].runDate,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      modelName={model.displayName}
                      source={model.points[hover.index].source}
                    />
                  )}
              </div>
            </div>
          </div>
        ))}

      </div>

      {/* Shared x axis */}
      <div className="flex items-center gap-3">
        <div className="shrink-0" style={{ width: 132 }} />
        <div style={{ position: "relative", flex: 1, height: 16 }}>
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 0,
              height: 1,
              background: "var(--border-strong)",
            }}
          />
          {ticks.map((tick) => (
            <div
              key={tick}
              aria-hidden
              style={{
                position: "absolute",
                left: `${xPct(tick)}%`,
                top: 2,
                transform: "translateX(-50%)",
                fontFamily: "var(--font-mono)",
                fontSize: 9.5,
                color: "var(--fg-subtle)",
                letterSpacing: "0.06em",
              }}
            >
              {formatScore(tick)}
            </div>
          ))}
        </div>
      </div>

      <div
        className="mt-3 space-y-0.5 font-mono"
        style={{ fontSize: 10, letterSpacing: "0.04em", color: "var(--fg-muted)" }}
      >
        <div>
          {/* A trajectory study's numbers are its own run success rates and
              the axis can say so; a published-scores payload's are not runs.
              A derived payload is whatever the registry's canonical scale
              for the page's metric happens to be, which the axis must not
              name even when it reads as a percentage. */}
          {context.subjectLabel
            ? "X-axis: reported score, on this metric's canonical scale."
            : context.fromTrajectories === false
              ? "X-axis: reported score."
              : "X-axis: binary run success rates."}{" "}
          Runs may differ in setup (e.g. scaffolds, budgets, task coverage, and
          submission protocols).
        </div>
        {context.scaleNotes?.map((note) => <div key={note}>{note}</div>)}
        <div>
          Diamonds: {subject.toLowerCase()}&apos;s {anyAssisted ? "scores" : "score"}
          {anyAssisted
            ? " for the no-feedback (blue) and with-oracle (orange) setups"
            : " (blue)"}; whiskers show the standard error.
        </div>
        <div>Circles: reported scores from other sources in Every Eval Ever.</div>
        {context.modelsWithoutContext.length > 0 && (
          <div>
            {/* This list is short on a curated study page and very long on an
                ordinary one — most models are measured by a single source. A
                60-name paragraph buries the plot it is meant to annotate, so
                name a few and count the rest. */}
            No comparable entries elsewhere for{" "}
            {context.modelsWithoutContext.slice(0, MAX_NAMED_WITHOUT_CONTEXT).join(", ")}
            {context.modelsWithoutContext.length > MAX_NAMED_WITHOUT_CONTEXT &&
              ` and ${
                context.modelsWithoutContext.length - MAX_NAMED_WITHOUT_CONTEXT
              } other${
                context.modelsWithoutContext.length - MAX_NAMED_WITHOUT_CONTEXT === 1
                  ? ""
                  : "s"
              }`}
            .
          </div>
        )}
        {context.modelsWithoutAssisted.length > 0 && (
          <div>
            No eligible with-oracle mark for {context.modelsWithoutAssisted
              .map((model) => model.displayName)
              .join(", ")}.
          </div>
        )}
      </div>
    </div>
  )
}
