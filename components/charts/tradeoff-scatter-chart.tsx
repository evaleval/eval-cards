"use client"

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { EmbedButton, type EmbedVariant } from "@/components/embed-button"
import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import {
  SERIES_DARK,
  SERIES_LIGHT,
  buildTradeoffDataset,
  formatAxisValue,
  formatMetricScore,
  type ProvenanceClass,
  type TradeoffAxisSpec,
  type TradeoffMetaPayload,
  type TradeoffPoint,
  type TradeoffYMetricOption,
  type XAxisMode,
} from "@/lib/tradeoff-data"
import { routeIdToPath } from "@/lib/utils"

export type TradeoffViewMode = "pareto" | "spread" | "multiples"
export type TradeoffColorBy = "openness" | "developer" | "provenance"
export type TradeoffScaleMode = "log" | "linear"

export interface TradeoffScatterChartProps {
  summary: BenchmarkEvalSummary
  meta?: Partial<Pick<TradeoffMetaPayload, "aaByModel" | "modelMeta">> | null
  initialX?: XAxisMode
  initialMetric?: string | null
  initialMode?: TradeoffViewMode
  initialColorBy?: TradeoffColorBy
  initialScale?: TradeoffScaleMode | null
  /** Optional comma-separated or array list of metrics for small-multiples facets (max 4). */
  initialFacetMetrics?: string[] | null
  initialCols?: 2 | 3
  highlightModelId?: string | null
  /** Lock to a single mode (e.g. for `/embed/eval/multi-metric/[...id]`). */
  lockedMode?: TradeoffViewMode | null
  /** Hide EmbedButton when already rendered inside an embed route. */
  embedded?: boolean
  /** Optional EmbedButton variants when mounted on a main page. */
  embedVariants?: EmbedVariant[]
  height?: number
}

const MAIN_CHART_MARGIN = { top: 14, right: 20, bottom: 26, left: 10 }
const FACET_CHART_MARGIN = { top: 8, right: 12, bottom: 18, left: 4 }
const TOOLTIP_WRAPPER_STYLE: CSSProperties = { pointerEvents: "none", zIndex: 20 }
const TOOLTIP_CURSOR = { stroke: "var(--border-strong)", strokeDasharray: "3 3" }
const TOOLTIP_ALLOW_ESCAPE = { x: false, y: false }
const MAIN_AXIS_TICK = { fontSize: 11, fill: "var(--fg-muted)", fontFamily: "var(--font-mono)" }
const FACET_AXIS_TICK = { fontSize: 10, fill: "var(--fg-subtle)", fontFamily: "var(--font-mono)" }
const EMPTY_PARETO_IDS = new Set<string>()
const HOVER_CLEAR_DELAY_MS = 120

export function computeDotHitRadius(visibleRadius: number): number {
  return Math.max(visibleRadius + 8, 13)
}

function renderNoopShape() {
  return <g pointerEvents="none" />
}

function renderParetoLine(props: {
  points?: ReadonlyArray<{ x?: number | null; y?: number | null }>
}) {
  const pts = (props.points ?? []).filter(
    (p): p is { x: number; y: number } =>
      p.x != null && p.y != null && Number.isFinite(p.x) && Number.isFinite(p.y),
  )
  if (pts.length < 2) return <g pointerEvents="none" />
  const d = pts.map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ")
  return (
    <path
      d={d}
      fill="none"
      stroke="var(--accent, #5bacd1)"
      strokeWidth={2}
      strokeLinejoin="round"
      strokeLinecap="round"
      pointerEvents="none"
      style={{ pointerEvents: "none" }}
    />
  )
}

function SeriesPaletteStyle() {
  return (
    <style>{`
.tradeoff-palette {${SERIES_LIGHT.map((c, i) => ` --td-c${i}: ${c};`).join("")} }
.dark .tradeoff-palette {${SERIES_DARK.map((c, i) => ` --td-c${i}: ${c};`).join("")} }
.tradeoff-pareto-line, .tradeoff-pareto-line * { pointer-events: none !important; }
.tradeoff-readout-scroll::-webkit-scrollbar { display: none; }
`}</style>
  )
}

function colorForPoint(
  point: TradeoffPoint,
  colorBy: TradeoffColorBy,
  topDevelopers: string[],
): string {
  if (colorBy === "openness") {
    if (point.openWeights === true) return "var(--accent, #5bacd1)"
    if (point.openWeights === false) return "var(--fg, #1a1916)"
    return "var(--fg-subtle, #9c9a95)"
  }
  if (colorBy === "provenance") {
    if (point.provenance === "third_party") return "var(--accent, #5bacd1)"
    if (point.provenance === "first_party") return "#eb6834"
    if (point.provenance === "collaborative") return "#1baf7a"
    return "var(--fg-subtle, #9c9a95)"
  }
  // developer
  const idx = topDevelopers.indexOf(point.developer)
  if (idx >= 0 && idx < SERIES_LIGHT.length) {
    return `var(--td-c${idx})`
  }
  return "var(--fg-subtle, #9c9a95)"
}

function radiusForPoint(point: TradeoffPoint, sizeByParams: boolean, isHighlighted: boolean): number {
  const base = (() => {
    if (!sizeByParams || point.paramsBillions == null || point.paramsBillions <= 0) return 5
    // Sqrt scaling bounded neatly to [3.5, 11] px
    return Math.max(3.5, Math.min(11, 2.6 + Math.sqrt(point.paramsBillions) * 0.42))
  })()
  return isHighlighted ? base + 2.5 : base
}

function isHollowProvenance(prov: ProvenanceClass): boolean {
  return prov === "first_party"
}

function provenanceLabel(prov: ProvenanceClass): string {
  if (prov === "third_party") return "3rd-party independent"
  if (prov === "first_party") return "Lab self-reported"
  if (prov === "collaborative") return "Collaborative"
  return "Unspecified provenance"
}

function optimalCornerLabel(axis: TradeoffAxisSpec, metric: TradeoffYMetricOption): string {
  const xDir = axis.lowerIsBetter
    ? axis.id === "cost"
      ? "cheaper"
      : axis.id === "params"
        ? "smaller"
        : "lower latency"
    : axis.id === "speed"
      ? "faster"
      : "newer"
  const yDir = metric.lowerIsBetter ? "lower" : "higher"
  const corner = axis.lowerIsBetter
    ? metric.lowerIsBetter
      ? "Bottom-left"
      : "Top-left"
    : metric.lowerIsBetter
      ? "Bottom-right"
      : "Top-right"
  return `${corner} optimal (${xDir} · ${yDir} ${metric.label})`
}

function formatTickX(value: number, axis: TradeoffAxisSpec): string {
  if (!Number.isFinite(value)) return ""
  if (axis.id === "date") {
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return ""
    return d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })
  }
  if (axis.id === "cost") {
    if (value < 0.1) return `$${value.toFixed(2)}`
    if (value < 10) return `$${value.toFixed(1).replace(/\.0$/, "")}`
    return `$${Math.round(value)}`
  }
  if (axis.id === "params") {
    return value >= 1000 ? `${(value / 1000).toFixed(0)}T` : `${Math.round(value)}B`
  }
  if (axis.id === "speed") return `${Math.round(value)}`
  return value >= 10 ? `${Math.round(value)}s` : `${value.toFixed(1)}s`
}

function formatTickY(value: number, metric: TradeoffYMetricOption): string {
  if (!Number.isFinite(value)) return ""
  if (metric.isNormalized01) return `${Math.round(value * 100)}%`
  if (Math.abs(value) >= 100) return String(Math.round(value))
  return value.toFixed(1)
}

export interface CustomDotProps {
  cx?: number
  cy?: number
  payload?: TradeoffPoint
  colorBy: TradeoffColorBy
  topDevelopers: string[]
  sizeByParams: boolean
  activeModelId: string | null
  pinnedModelId?: string | null
  highlightModelId: string | null
  paretoIds: Set<string>
  showSpreadWhiskers: boolean
  yDomain: [number, number]
  yAxisMap?: Record<string, { scale?: (v: number) => number }>
}

export function renderTradeoffDot(props: CustomDotProps) {
  const {
    cx,
    cy,
    payload,
    colorBy,
    topDevelopers,
    sizeByParams,
    activeModelId,
    pinnedModelId = null,
    highlightModelId,
    paretoIds,
    showSpreadWhiskers,
    yAxisMap,
  } = props

  if (cx == null || cy == null || !payload || !Number.isFinite(cx) || !Number.isFinite(cy)) {
    return <g pointerEvents="none" />
  }

  const isPinned = payload.modelId === pinnedModelId
  const isHighlighted =
    payload.modelId === activeModelId || payload.modelId === highlightModelId || isPinned
  const hasFocus = activeModelId != null
  const dimmed = hasFocus && !isHighlighted
  const isPareto = paretoIds.has(payload.modelId)
  const color = colorForPoint(payload, colorBy, topDevelopers)
  const hollow = isHollowProvenance(payload.provenance)
  const r = radiusForPoint(payload, sizeByParams, isHighlighted)
  const hitRadius = computeDotHitRadius(r)

  // Resolve pixel converter from Recharts yAxisMap when available (for ±1 SE & spread whiskers)
  const yScale = yAxisMap ? Object.values(yAxisMap)[0]?.scale : undefined

  const seTop =
    !showSpreadWhiskers && payload.ySe != null && yScale
      ? yScale(payload.y + payload.ySe)
      : null
  const seBot =
    !showSpreadWhiskers && payload.ySe != null && yScale
      ? yScale(payload.y - payload.ySe)
      : null

  const spreadYs =
    showSpreadWhiskers && payload.secondaryValues.length > 0 && yScale
      ? payload.secondaryValues
          .map((s) => ({ ...s, py: yScale(s.value) }))
          .filter((s) => Number.isFinite(s.py))
      : []

  const minSpreadY = spreadYs.length > 0 ? Math.min(cy, ...spreadYs.map((s) => s.py)) : cy
  const maxSpreadY = spreadYs.length > 0 ? Math.max(cy, ...spreadYs.map((s) => s.py)) : cy

  return (
    <g
      data-model-id={payload.modelId}
      style={{ cursor: "pointer", opacity: dimmed ? 0.22 : 1, transition: "opacity 100ms ease" }}
    >
      {/* Generous transparent hit target behind visible dot so hovering locks cleanly */}
      <circle
        cx={cx}
        cy={cy}
        r={hitRadius}
        fill="transparent"
        stroke="none"
        pointerEvents="all"
        style={{ pointerEvents: "all" }}
      />

      {/* ±1 SE vertical whisker */}
      {seTop != null && seBot != null && Number.isFinite(seTop) && Number.isFinite(seBot) && (
        <g opacity={0.55} pointerEvents="none">
          <line x1={cx} y1={seTop} x2={cx} y2={seBot} stroke={color} strokeWidth={1.2} />
          <line x1={cx - 3} y1={seTop} x2={cx + 3} y2={seTop} stroke={color} strokeWidth={1.2} />
          <line x1={cx - 3} y1={seBot} x2={cx + 3} y2={seBot} stroke={color} strokeWidth={1.2} />
        </g>
      )}

      {/* Multi-metric Spread Overlay vertical dumbbell hairline + secondary ticks */}
      {spreadYs.length > 0 && (
        <g pointerEvents="none">
          <line
            x1={cx}
            y1={minSpreadY}
            x2={cx}
            y2={maxSpreadY}
            stroke={color}
            strokeWidth={isHighlighted ? 2 : 1.25}
            strokeOpacity={0.75}
          />
          {spreadYs.map((s) => (
            <circle
              key={s.key}
              cx={cx}
              cy={s.py}
              r={2.5}
              fill="var(--bg, #ffffff)"
              stroke={color}
              strokeWidth={1.3}
            />
          ))}
        </g>
      )}

      {/* Outer halo for highlighted or Pareto-optimal points */}
      {(isHighlighted || isPareto) && (
        <circle
          cx={cx}
          cy={cy}
          r={r + 3}
          fill="none"
          stroke={isHighlighted ? "var(--fg, #1a1916)" : "var(--accent, #5bacd1)"}
          strokeWidth={isHighlighted ? 1.6 : 1}
          strokeDasharray={isHighlighted ? undefined : "2 2"}
          opacity={isHighlighted ? 0.9 : 0.6}
          pointerEvents="none"
        />
      )}

      {/* Primary model marker: solid = 3rd-party independent, hollow ring = lab self-reported */}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill={hollow ? "var(--bg, #ffffff)" : color}
        fillOpacity={hollow ? 1 : 0.88}
        stroke={color}
        strokeWidth={hollow ? 2 : isHighlighted ? 1.8 : 1}
        pointerEvents="none"
      />
    </g>
  )
}

export function TradeoffScatterChart({
  summary,
  meta,
  initialX = "auto",
  initialMetric = null,
  initialMode = "pareto",
  initialColorBy = "openness",
  initialScale = null,
  initialFacetMetrics = null,
  initialCols = 2,
  highlightModelId = null,
  lockedMode = null,
  embedded = false,
  embedVariants,
  height = 360,
}: TradeoffScatterChartProps) {
  const [selectedX, setSelectedX] = useState<XAxisMode>(initialX)
  const [selectedMetric, setSelectedMetric] = useState<string | null>(initialMetric)
  const [mode, setMode] = useState<TradeoffViewMode>(lockedMode ?? initialMode)
  const [colorBy, setColorBy] = useState<TradeoffColorBy>(initialColorBy)
  const [scaleOverride, setScaleOverride] = useState<TradeoffScaleMode | null>(initialScale)
  const [sizeByParams, setSizeByParams] = useState(false)
  const [hoveredModelId, setHoveredModelId] = useState<string | null>(null)
  const [pinnedModelId, setPinnedModelId] = useState<string | null>(highlightModelId)
  const hoverClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelHoverClear = useCallback(() => {
    if (hoverClearTimerRef.current != null) {
      clearTimeout(hoverClearTimerRef.current)
      hoverClearTimerRef.current = null
    }
  }, [])

  const handleHoverEnter = useCallback(
    (modelId: string) => {
      cancelHoverClear()
      setHoveredModelId((prev) => (prev === modelId ? prev : modelId))
    },
    [cancelHoverClear],
  )

  const handleHoverLeave = useCallback(() => {
    cancelHoverClear()
    hoverClearTimerRef.current = setTimeout(() => {
      hoverClearTimerRef.current = null
      setHoveredModelId(null)
    }, HOVER_CLEAR_DELAY_MS)
  }, [cancelHoverClear])

  const handleChartLeave = useCallback(() => {
    cancelHoverClear()
    setHoveredModelId(null)
  }, [cancelHoverClear])

  useEffect(() => {
    return () => {
      cancelHoverClear()
    }
  }, [cancelHoverClear])

  useEffect(() => {
    if (!pinnedModelId || typeof window === "undefined") return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinnedModelId(null)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [pinnedModelId])

  const effectiveMode: TradeoffViewMode = lockedMode ?? mode

  const dataset = useMemo(
    () =>
      buildTradeoffDataset(summary, {
        meta,
        requestedX: selectedX,
        requestedMetric: selectedMetric,
      }),
    [summary, meta, selectedX, selectedMetric],
  )

  const activeAxis = dataset.activeXAxis
  const activeYMetric = dataset.activeYMetric
  const activeModelId = hoveredModelId ?? pinnedModelId ?? highlightModelId ?? null

  const activeScale: TradeoffScaleMode = useMemo(() => {
    if (!activeAxis) return "linear"
    if (activeAxis.id === "date") return "linear"
    const canLog = dataset.points.every((p) => p.x > 0)
    if (!canLog) return "linear"
    return scaleOverride ?? activeAxis.defaultScale
  }, [activeAxis, dataset.points, scaleOverride])

  const paretoIds = useMemo(
    () => new Set(dataset.paretoFrontier.map((p) => p.modelId)),
    [dataset.paretoFrontier],
  )

  const hasParamsForSizing = useMemo(
    () => dataset.points.some((p) => p.paramsBillions != null && p.paramsBillions > 0),
    [dataset.points],
  )

  const hasSeWhiskers = useMemo(
    () => dataset.points.some((p) => p.ySe != null && p.ySe > 0),
    [dataset.points],
  )

  const activePoint = useMemo(
    () => (activeModelId ? dataset.points.find((p) => p.modelId === activeModelId) ?? null : null),
    [activeModelId, dataset.points],
  )

  // Facets for Synchronized Small-Multiples mode (up to 4 metrics)
  const facetMetrics = useMemo(() => {
    if (dataset.yMetrics.length === 0) return []
    if (initialFacetMetrics && initialFacetMetrics.length > 0) {
      const requested = initialFacetMetrics
        .map((k) =>
          dataset.yMetrics.find((m) => m.key === k || m.metricId === k),
        )
        .filter((m): m is TradeoffYMetricOption => Boolean(m))
      if (requested.length > 0) return requested.slice(0, 4)
    }
    return dataset.yMetrics.slice(0, 4)
  }, [dataset.yMetrics, initialFacetMetrics])

  const xDomain = useMemo<[number, number]>(() => {
    if (dataset.points.length === 0) return [0, 1]
    const xs = dataset.points.map((p) => p.x)
    const min = Math.min(...xs)
    const max = Math.max(...xs)
    if (min === max) return activeScale === "log" ? [min * 0.5, max * 2] : [min - 1, max + 1]
    if (activeScale === "log") {
      return [Math.max(1e-6, min * 0.85), max * 1.15]
    }
    const pad = (max - min) * 0.06
    return [min - pad, max + pad]
  }, [dataset.points, activeScale])

  const yDomain = useMemo<[number, number]>(() => {
    if (!activeYMetric || dataset.points.length === 0) return [0, 1]
    const ys: number[] = []
    for (const p of dataset.points) {
      ys.push(p.y)
      if (p.ySe) {
        ys.push(p.y + p.ySe, p.y - p.ySe)
      }
      if (effectiveMode === "spread") {
        for (const s of p.secondaryValues) ys.push(s.value)
      }
    }
    const min = Math.min(...ys)
    const max = Math.max(...ys)
    if (activeYMetric.isNormalized01) {
      return [Math.max(0, Math.floor(min * 20) / 20 - 0.02), Math.min(1, Math.ceil(max * 20) / 20 + 0.02)]
    }
    const pad = Math.max(0.05, (max - min) * 0.08)
    return [min - pad, max + pad]
  }, [activeYMetric, dataset.points, effectiveMode])

  const togglePin = useCallback((id: string) => {
    setPinnedModelId((prev) => (prev === id ? null : id))
  }, [])

  const extractModelId = useCallback((entry: unknown): string | null => {
    if (!entry || typeof entry !== "object") return null
    const rec = entry as { payload?: Partial<TradeoffPoint>; modelId?: string }
    return rec.payload?.modelId ?? rec.modelId ?? null
  }, [])

  const handleScatterMouseEnter = useCallback(
    (entry: unknown) => {
      const id = extractModelId(entry)
      if (id) handleHoverEnter(id)
    },
    [extractModelId, handleHoverEnter],
  )

  const handleScatterMouseLeave = useCallback(() => {
    handleHoverLeave()
  }, [handleHoverLeave])

  const handleScatterClick = useCallback(
    (entry: unknown) => {
      const id = extractModelId(entry)
      if (id) togglePin(id)
    },
    [extractModelId, togglePin],
  )

  // Memoize Small-Multiples facet datasets, domains, tick formatters, and tooltip renderers
  // so hover state changes never rebuild data references or re-layout Recharts axes.
  const facetsData = useMemo(() => {
    return facetMetrics.map((fm) => {
      const facetPoints: TradeoffPoint[] = dataset.points
        .filter((p) => p.valuesByMetric[fm.key] !== undefined)
        .map((p) => ({
          ...p,
          y: p.valuesByMetric[fm.key],
        }))
      const ys = facetPoints.map((p) => p.y)
      const fMin = ys.length ? Math.min(...ys) : 0
      const fMax = ys.length ? Math.max(...ys) : 1
      const span = fMax - fMin
      const fDomain: [number, number] = fm.isNormalized01
        ? [Math.max(0, Math.floor(fMin * 20) / 20), Math.min(1, Math.ceil(fMax * 20) / 20)]
        : span === 0
          ? [fMin - 0.5, fMax + 0.5]
          : [fMin - span * 0.08, fMax + span * 0.08]
      const facetYTickFormatter = (v: unknown) => formatTickY(Number(v), fm)
      const renderFacetTooltip = ({
        active,
        payload,
      }: {
        active?: boolean
        payload?: ReadonlyArray<{ payload?: unknown }>
      }) => {
        if (!active || !payload || payload.length === 0 || !activeAxis) return null
        const pt = payload.find((p) =>
          Boolean((p?.payload as TradeoffPoint | undefined)?.modelId),
        )?.payload as TradeoffPoint | undefined
        if (!pt) return null
        return (
          <div
            className="rounded-sm border px-2.5 py-1.5 font-mono shadow-sm"
            style={{
              background: "var(--fg)",
              color: "var(--bg)",
              borderColor: "var(--fg)",
              fontSize: 10,
              maxWidth: 220,
              pointerEvents: "none",
            }}
          >
            <div
              className="truncate font-semibold"
              style={{ fontFamily: "var(--font-sans)", fontSize: 11 }}
            >
              {pt.modelName}
            </div>
            <div className="mt-0.5">
              {fm.label}: <strong>{formatMetricScore(pt.y, fm.isNormalized01, fm.unit)}</strong>
            </div>
            <div style={{ opacity: 0.85 }}>
              {activeAxis.label}: {pt.xDisplay}
            </div>
          </div>
        )
      }
      return {
        metric: fm,
        points: facetPoints,
        domain: fDomain,
        yTickFormatter: facetYTickFormatter,
        renderTooltip: renderFacetTooltip,
      }
    })
  }, [facetMetrics, dataset.points, activeAxis])

  const xTickFormatter = useCallback(
    (v: unknown) => (activeAxis ? formatTickX(Number(v), activeAxis) : ""),
    [activeAxis],
  )

  const yTickFormatter = useCallback(
    (v: unknown) => (activeYMetric ? formatTickY(Number(v), activeYMetric) : ""),
    [activeYMetric],
  )

  const xAxisLabel = useMemo(() => {
    if (!activeAxis) return undefined
    return {
      value: `${activeAxis.label}${activeScale === "log" ? " (log)" : ""}`,
      position: "insideBottom" as const,
      offset: -16,
      style: {
        fontSize: 11,
        fill: "var(--fg-muted)",
        fontFamily: "var(--font-mono)",
      },
    }
  }, [activeAxis, activeScale])

  const mainDotShape = useCallback(
    (shapeProps: unknown) => {
      const sp = shapeProps as CustomDotProps
      return renderTradeoffDot({
        ...sp,
        colorBy,
        topDevelopers: dataset.topDevelopers,
        sizeByParams,
        activeModelId,
        pinnedModelId,
        highlightModelId,
        paretoIds,
        showSpreadWhiskers: effectiveMode === "spread",
        yDomain,
      })
    },
    [
      colorBy,
      dataset.topDevelopers,
      sizeByParams,
      activeModelId,
      pinnedModelId,
      highlightModelId,
      paretoIds,
      effectiveMode,
      yDomain,
    ],
  )

  const renderMainTooltip = useCallback(
    ({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: unknown }> }) => {
      if (!active || !payload || payload.length === 0 || !activeAxis || !activeYMetric) return null
      const pt = payload.find((p) => Boolean((p?.payload as TradeoffPoint | undefined)?.modelId))
        ?.payload as TradeoffPoint | undefined
      if (!pt) return null
      return (
        <div
          className="rounded-sm border px-3 py-2 font-mono shadow-sm"
          style={{
            background: "var(--fg)",
            color: "var(--bg)",
            borderColor: "var(--fg)",
            fontSize: 11,
            maxWidth: 300,
            pointerEvents: "none",
          }}
        >
          <div className="font-semibold" style={{ fontFamily: "var(--font-sans)" }}>
            {pt.modelName}
          </div>
          <div style={{ opacity: 0.8, fontSize: 10 }}>
            {pt.developer} · {provenanceLabel(pt.provenance)}
          </div>
          <div className="mt-1.5 space-y-0.5">
            <div>
              {activeYMetric.label}:{" "}
              <strong>
                {formatMetricScore(pt.y, activeYMetric.isNormalized01, activeYMetric.unit)}
              </strong>
              {pt.ySe != null && (
                <span style={{ opacity: 0.75 }}>
                  {" "}
                  ± {formatMetricScore(pt.ySe, activeYMetric.isNormalized01, activeYMetric.unit)}
                </span>
              )}
            </div>
            <div>
              {activeAxis.label}: <strong>{pt.xDisplay}</strong>
            </div>
            {pt.paramsBillions != null && (
              <div>
                Params: <strong>{pt.paramsBillions}B</strong>
              </div>
            )}
            {effectiveMode === "spread" && pt.secondaryValues.length > 0 && (
              <div className="mt-1 border-t pt-1" style={{ borderColor: "rgba(255,255,255,0.2)" }}>
                {pt.secondaryValues.map((sv) => (
                  <div key={sv.key} style={{ fontSize: 10 }}>
                    {sv.label}:{" "}
                    {formatMetricScore(sv.value, activeYMetric.isNormalized01, activeYMetric.unit)}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )
    },
    [activeAxis, activeYMetric, effectiveMode],
  )

  // Declared-absence fallback (never blank!)
  if (!activeAxis || !activeYMetric || dataset.points.length < 2) {
    return (
      <div
        className="tradeoff-palette rounded-sm border p-5"
        style={{
          background: "var(--bg-warm)",
          borderColor: "var(--border-soft)",
          color: "var(--fg)",
        }}
      >
        <SeriesPaletteStyle />
        <div className="flex items-start justify-between gap-3">
          <div>
            <div
              className="font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
            >
              Tradeoff analysis · {dataset.evalName}
            </div>
            <p className="mt-2 mb-0 text-sm" style={{ color: "var(--fg-muted)" }}>
              Insufficient paired observations to plot a tradeoff curve (need at least 2 models
              with both a capability score and a valid positive cost, speed, parameter count, or
              release date).
            </p>
            {activeAxis && activeAxis.excludedZeroCount > 0 && (
              <p
                className="mt-1.5 mb-0 font-mono"
                style={{ fontSize: 11, color: "var(--fg-subtle)" }}
              >
                {activeAxis.excludedZeroCount} model{activeAxis.excludedZeroCount === 1 ? "" : "s"}{" "}
                excluded due to $0 / zero-sentinel entries.
              </p>
            )}
          </div>
          {!embedded && embedVariants && embedVariants.length > 0 && (
            <EmbedButton
              variants={embedVariants}
              label={`${dataset.evalName} tradeoff`}
              defaultHeight={460}
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className="tradeoff-palette rounded-sm border"
      style={{
        background: "var(--bg)",
        borderColor: "var(--border-soft)",
        color: "var(--fg)",
      }}
    >
      <SeriesPaletteStyle />

      {/* Header bar: Mode pills + Axis source badge + EmbedButton */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{ borderColor: "var(--border-soft)", background: "var(--bg-warm)" }}
      >
        <div className="flex flex-wrap items-center gap-2">
          {!lockedMode && (
            <div
              className="inline-flex items-center rounded-sm border p-0.5"
              style={{ borderColor: "var(--border-soft)", background: "var(--bg)" }}
              role="group"
              aria-label="Tradeoff visualization mode"
            >
              {(
                [
                  { id: "pareto", label: "Pareto Frontier" },
                  {
                    id: "spread",
                    label: "Metric Spread",
                    disabled: !dataset.supportsSpreadOverlay,
                  },
                  {
                    id: "multiples",
                    label: "Small Multiples",
                    disabled: !dataset.supportsSmallMultiples,
                  },
                ] as const
              ).map((tab) => {
                const isActive = effectiveMode === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    disabled={"disabled" in tab && tab.disabled}
                    onClick={() => setMode(tab.id)}
                    className="font-mono uppercase transition-colors"
                    style={{
                      fontSize: 10,
                      letterSpacing: "0.08em",
                      padding: "4px 9px",
                      borderRadius: 2,
                      background: isActive ? "var(--fg)" : "transparent",
                      color: isActive
                        ? "var(--bg)"
                        : "disabled" in tab && tab.disabled
                          ? "var(--fg-subtle)"
                          : "var(--fg-muted)",
                      opacity: "disabled" in tab && tab.disabled ? 0.45 : 1,
                      cursor: "disabled" in tab && tab.disabled ? "not-allowed" : "pointer",
                    }}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          )}

          {/* Explicit axis source provenance badge */}
          <span
            className="inline-flex items-center rounded-sm border px-2 py-0.5 font-mono"
            style={{
              fontSize: 10,
              borderColor: "var(--border-soft)",
              background: "var(--bg)",
              color: "var(--fg-muted)",
            }}
          >
            {activeAxis.sourceBadge}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="font-mono"
            style={{ fontSize: 10, color: "var(--fg-subtle)", letterSpacing: "0.04em" }}
          >
            {optimalCornerLabel(activeAxis, activeYMetric)}
          </span>
          {!embedded && embedVariants && embedVariants.length > 0 && (
            <EmbedButton
              variants={embedVariants}
              label={`${dataset.evalName} tradeoff`}
              defaultHeight={effectiveMode === "multiples" ? 560 : 460}
              size="sm"
            />
          )}
        </div>
      </div>

      {/* Controls strip: Y metric pills, X-axis selector, scale toggle, color-by, params sizing */}
      <div
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-2"
        style={{ borderColor: "var(--border-soft)" }}
      >
        <div className="flex flex-wrap items-center gap-3">
          {/* Y-axis metric selector (Pareto & Spread modes) */}
          {effectiveMode !== "multiples" && dataset.yMetrics.length > 1 && (
            <div className="flex flex-wrap items-center gap-1">
              <span
                className="font-mono uppercase mr-1"
                style={{ fontSize: 9, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
              >
                Y
              </span>
              {dataset.yMetrics.slice(0, 6).map((m) => {
                const isActive = m.key === activeYMetric.key
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setSelectedMetric(m.key)}
                    className="rounded-sm border px-2 py-0.5 font-mono transition-colors"
                    style={{
                      fontSize: 10,
                      background: isActive ? "var(--fg)" : "var(--bg)",
                      color: isActive ? "var(--bg)" : "var(--fg-muted)",
                      borderColor: isActive ? "var(--fg)" : "var(--border-soft)",
                    }}
                  >
                    {m.label}
                  </button>
                )
              })}
            </div>
          )}

          {/* X-axis switcher */}
          {dataset.availableXAxes.length > 1 && (
            <label className="inline-flex items-center gap-1.5">
              <span
                className="font-mono uppercase"
                style={{ fontSize: 9, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
              >
                X
              </span>
              <select
                value={activeAxis.id}
                onChange={(e) => {
                  setSelectedX(e.target.value as XAxisMode)
                  setScaleOverride(null)
                }}
                className="rounded-sm border px-1.5 py-0.5 font-mono"
                style={{
                  fontSize: 11,
                  background: "var(--bg)",
                  color: "var(--fg)",
                  borderColor: "var(--border-soft)",
                }}
              >
                {dataset.availableXAxes.map((ax) => (
                  <option key={ax.id} value={ax.id}>
                    {ax.label} ({ax.matchedCount})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Log / Linear scale toggle */}
          {activeAxis.id !== "date" && (
            <div
              className="inline-flex items-center rounded-sm border p-0.5"
              style={{ borderColor: "var(--border-soft)" }}
              role="group"
              aria-label="X-axis scale"
            >
              {(["log", "linear"] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setScaleOverride(sc)}
                  className="font-mono uppercase px-1.5 py-0.5"
                  style={{
                    fontSize: 9,
                    letterSpacing: "0.08em",
                    background: activeScale === sc ? "var(--fg)" : "transparent",
                    color: activeScale === sc ? "var(--bg)" : "var(--fg-muted)",
                    borderRadius: 2,
                  }}
                >
                  {sc}
                </button>
              ))}
            </div>
          )}

          {/* Color-by toggle */}
          <label className="inline-flex items-center gap-1.5">
            <span
              className="font-mono uppercase"
              style={{ fontSize: 9, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
            >
              Color
            </span>
            <select
              value={colorBy}
              onChange={(e) => setColorBy(e.target.value as TradeoffColorBy)}
              className="rounded-sm border px-1.5 py-0.5 font-mono"
              style={{
                fontSize: 11,
                background: "var(--bg)",
                color: "var(--fg)",
                borderColor: "var(--border-soft)",
              }}
            >
              <option value="openness">Open vs Closed</option>
              <option value="developer">Top Developers</option>
              <option value="provenance">Provenance</option>
            </select>
          </label>

          {/* Optional sqrt bubble size = params_billions */}
          {hasParamsForSizing && (
            <label
              className="inline-flex items-center gap-1 font-mono cursor-pointer"
              style={{ fontSize: 10, color: "var(--fg-muted)" }}
            >
              <input
                type="checkbox"
                checked={sizeByParams}
                onChange={(e) => setSizeByParams(e.target.checked)}
              />
              Size by params
            </label>
          )}
        </div>
      </div>

      {/* Always-mounted fixed-height top readout strip (zero layout shift on hover/pin!) */}
      <div
        className="flex items-center justify-between gap-2 border-b px-4 font-mono"
        style={{
          height: 36,
          boxSizing: "border-box",
          borderColor: "var(--border-soft)",
          background: activePoint ? "var(--bg-subtle)" : "var(--bg)",
          fontSize: 11,
          overflow: "hidden",
        }}
      >
        {activePoint ? (
          <>
            <div
              className="tradeoff-readout-scroll flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap"
              style={{ scrollbarWidth: "none" }}
            >
              {pinnedModelId === activePoint.modelId && (
                <span
                  className="shrink-0 rounded-sm px-1.5 py-0.5 uppercase"
                  style={{
                    fontSize: 9,
                    letterSpacing: "0.08em",
                    background: "var(--fg)",
                    color: "var(--bg)",
                  }}
                >
                  Pinned
                </span>
              )}
              <a
                href={`/models/${routeIdToPath(activePoint.modelId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 font-semibold hover:underline"
                style={{ color: "var(--fg)" }}
              >
                {activePoint.modelName}
              </a>
              <span className="shrink-0" style={{ color: "var(--fg-muted)" }}>
                {activePoint.developer}
              </span>
              <span className="shrink-0" style={{ color: "var(--fg-subtle)" }}>
                ·
              </span>
              <span className="shrink-0">
                {activeAxis.label}: <strong>{activePoint.xDisplay}</strong>
              </span>
              {effectiveMode === "multiples" ? (
                facetMetrics.map((fm) => {
                  const v = activePoint.valuesByMetric[fm.key]
                  return (
                    <span key={fm.key} className="shrink-0" style={{ color: "var(--fg-muted)" }}>
                      · {fm.label}:{" "}
                      <strong style={{ color: "var(--fg)" }}>
                        {v != null ? formatMetricScore(v, fm.isNormalized01, fm.unit) : "—"}
                      </strong>
                    </span>
                  )
                })
              ) : (
                <span className="shrink-0">
                  · {activeYMetric.label}:{" "}
                  <strong>
                    {formatMetricScore(
                      activePoint.y,
                      activeYMetric.isNormalized01,
                      activeYMetric.unit,
                    )}
                  </strong>
                  {activePoint.ySe != null && (
                    <span style={{ color: "var(--fg-subtle)" }}>
                      {" "}
                      ±{" "}
                      {formatMetricScore(
                        activePoint.ySe,
                        activeYMetric.isNormalized01,
                        activeYMetric.unit,
                      )}
                    </span>
                  )}
                </span>
              )}
              <span className="shrink-0" style={{ color: "var(--fg-subtle)" }}>
                · {provenanceLabel(activePoint.provenance)}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {pinnedModelId ? (
                <button
                  type="button"
                  onClick={() => setPinnedModelId(null)}
                  className="cursor-pointer underline"
                  style={{ fontSize: 10, color: "var(--fg-muted)" }}
                >
                  Clear pin
                </button>
              ) : (
                <span style={{ fontSize: 10, color: "var(--fg-subtle)" }}>Click to pin</span>
              )}
            </div>
          </>
        ) : (
          <>
            <span className="truncate" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
              Hover a model to inspect · Click any point to pin
            </span>
            <span className="shrink-0" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
              {effectiveMode === "pareto" && dataset.paretoFrontier.length >= 2
                ? `${dataset.paretoFrontier.length} on frontier`
                : `${dataset.points.length} models`}
            </span>
          </>
        )}
      </div>

      {/* Main Chart Body */}
      {effectiveMode === "multiples" ? (
        <div
          className="grid gap-px"
          style={{
            gridTemplateColumns: `repeat(${Math.min(initialCols, Math.max(1, facetMetrics.length))}, minmax(0, 1fr))`,
            background: "var(--border-soft)",
          }}
          onMouseLeave={handleChartLeave}
        >
          {facetsData.map(
            ({
              metric: fm,
              points: facetPoints,
              domain: fDomain,
              yTickFormatter: facetYTickFormatter,
              renderTooltip: renderFacetTooltip,
            }) => {
              return (
                <div key={fm.key} className="p-3" style={{ background: "var(--bg)" }}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <span
                      className="font-mono font-medium"
                      style={{ fontSize: 11, color: "var(--fg)" }}
                    >
                      {fm.label}
                    </span>
                    <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
                      n={facetPoints.length} · {fm.lowerIsBetter ? "lower better" : "higher better"}
                    </span>
                  </div>
                  <div style={{ width: "100%", height: Math.max(180, Math.round(height * 0.56)) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart margin={FACET_CHART_MARGIN}>
                        <CartesianGrid strokeDasharray="2 3" stroke="var(--border-soft)" />
                        <XAxis
                          type="number"
                          dataKey="x"
                          scale={activeScale}
                          domain={xDomain}
                          allowDataOverflow
                          tickFormatter={xTickFormatter}
                          tick={FACET_AXIS_TICK}
                          stroke="var(--border-soft)"
                        />
                        <YAxis
                          type="number"
                          dataKey="y"
                          domain={fDomain}
                          tickFormatter={facetYTickFormatter}
                          tick={FACET_AXIS_TICK}
                          stroke="var(--border-soft)"
                          width={42}
                        />
                        <Tooltip
                          cursor={TOOLTIP_CURSOR}
                          isAnimationActive={false}
                          allowEscapeViewBox={TOOLTIP_ALLOW_ESCAPE}
                          wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                          content={renderFacetTooltip}
                        />
                        <Scatter
                          data={facetPoints}
                          isAnimationActive={false}
                          onMouseEnter={handleScatterMouseEnter}
                          onMouseLeave={handleScatterMouseLeave}
                          onClick={handleScatterClick}
                          shape={(shapeProps: unknown) => {
                            const sp = shapeProps as CustomDotProps
                            return renderTradeoffDot({
                              ...sp,
                              colorBy,
                              topDevelopers: dataset.topDevelopers,
                              sizeByParams,
                              activeModelId,
                              pinnedModelId,
                              highlightModelId,
                              paretoIds: EMPTY_PARETO_IDS,
                              showSpreadWhiskers: false,
                              yDomain: fDomain,
                            })
                          }}
                        />
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )
            },
          )}
        </div>
      ) : (
        <div
          className="px-3 pt-3 pb-1"
          style={{ width: "100%", height }}
          onMouseLeave={handleChartLeave}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={MAIN_CHART_MARGIN}>
              <CartesianGrid strokeDasharray="2 3" stroke="var(--border-soft)" />
              <XAxis
                type="number"
                dataKey="x"
                name={activeAxis.label}
                scale={activeScale}
                domain={xDomain}
                allowDataOverflow
                tickFormatter={xTickFormatter}
                tick={MAIN_AXIS_TICK}
                stroke="var(--border-soft)"
                label={xAxisLabel}
              />
              <YAxis
                type="number"
                dataKey="y"
                name={activeYMetric.label}
                domain={yDomain}
                tickFormatter={yTickFormatter}
                tick={MAIN_AXIS_TICK}
                stroke="var(--border-soft)"
                width={52}
              />
              <Tooltip
                cursor={TOOLTIP_CURSOR}
                isAnimationActive={false}
                allowEscapeViewBox={TOOLTIP_ALLOW_ESCAPE}
                wrapperStyle={TOOLTIP_WRAPPER_STYLE}
                content={renderMainTooltip}
              />

              {/* Step Pareto Frontier hull in --accent (#5bacd1), strictly non-interactive */}
              {effectiveMode === "pareto" && dataset.paretoStepPath.length >= 2 && (
                <Scatter
                  name="Pareto Frontier"
                  data={dataset.paretoStepPath}
                  line={renderParetoLine}
                  lineType="joint"
                  lineJointType="linear"
                  shape={renderNoopShape}
                  tooltipType="none"
                  legendType="none"
                  isAnimationActive={false}
                  zIndex={500}
                  className="tradeoff-pareto-line"
                />
              )}

              {/* Model points */}
              <Scatter
                name="Models"
                data={dataset.points}
                isAnimationActive={false}
                zIndex={600}
                onMouseEnter={handleScatterMouseEnter}
                onMouseLeave={handleScatterMouseLeave}
                onClick={handleScatterClick}
                shape={mainDotShape}
              />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Legend & data-hygiene transparency footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 font-mono"
        style={{
          borderColor: "var(--border-soft)",
          background: "var(--bg-warm)",
          fontSize: 10,
          color: "var(--fg-muted)",
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          {/* Provenance encoding legend (solid vs hollow) */}
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" aria-hidden>
              <circle cx="5" cy="5" r="4" fill="var(--accent, #5bacd1)" />
            </svg>
            3rd-party
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="10" height="10" aria-hidden>
              <circle
                cx="5"
                cy="5"
                r="3.5"
                fill="var(--bg)"
                stroke="var(--accent, #5bacd1)"
                strokeWidth="1.8"
              />
            </svg>
            Lab self-reported
          </span>
          {effectiveMode === "pareto" && dataset.paretoFrontier.length >= 2 && (
            <span className="inline-flex items-center gap-1.5">
              <span
                style={{
                  display: "inline-block",
                  width: 14,
                  height: 2,
                  background: "var(--accent, #5bacd1)",
                }}
              />
              Pareto frontier ({dataset.paretoFrontier.length})
            </span>
          )}
          {hasSeWhiskers && effectiveMode === "pareto" && <span>│ ±1 SE whiskers</span>}
          {colorBy === "openness" && (
            <>
              <span style={{ color: "var(--fg-subtle)" }}>·</span>
              <span style={{ color: "var(--accent, #5bacd1)" }}>● Open weights</span>
              <span style={{ color: "var(--fg)" }}>● Closed</span>
            </>
          )}
          {colorBy === "developer" &&
            dataset.topDevelopers.map((dev, idx) => (
              <span key={dev} className="inline-flex items-center gap-1">
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: `var(--td-c${idx})`,
                    display: "inline-block",
                  }}
                />
                {dev}
              </span>
            ))}
        </div>

        {/* Explicit excluded $0 / unpriced count */}
        <div>
          {dataset.points.length} model{dataset.points.length === 1 ? "" : "s"} plotted
          {(activeAxis.excludedZeroCount > 0 || activeAxis.excludedMissingCount > 0) && (
            <>
              {" · "}
              {activeAxis.excludedZeroCount + activeAxis.excludedMissingCount} excluded (
              {activeAxis.excludedZeroCount > 0
                ? `${activeAxis.excludedZeroCount} $0/zero sentinel`
                : ""}
              {activeAxis.excludedZeroCount > 0 && activeAxis.excludedMissingCount > 0 ? ", " : ""}
              {activeAxis.excludedMissingCount > 0
                ? `${activeAxis.excludedMissingCount} unpriced/missing`
                : ""}
              )
            </>
          )}
        </div>
      </div>
    </div>
  )
}
