import type { AreaId } from "@/lib/benchmark-areas"
import type {
  BenchmarkEvalSummary,
  BenchmarkLeaderboardMetric,
  BenchmarkLeaderboardRow,
  ModelResultForBenchmark,
} from "@/lib/eval-processing"
import {
  isHeadlineResult,
  primaryMetricColumnKey,
} from "@/lib/eval-processing"
import { getMetricChipLabel } from "@/lib/metric-labels"
import { resolveMetricScale } from "@/lib/metric-scales"
import { SETUP_ITEMS, setupItemLabel } from "@/lib/setup-items"

// ---------------------------------------------------------------------------
// CVD-validated categorical palettes (matches collection-trajectories.tsx)
// ---------------------------------------------------------------------------

export const SERIES_LIGHT = [
  "#2a78d6",
  "#eb6834",
  "#1baf7a",
  "#eda100",
  "#e87ba4",
  "#008300",
] as const

export const SERIES_DARK = [
  "#3987e5",
  "#d95926",
  "#199e70",
  "#c98500",
  "#d55181",
  "#008300",
] as const

// ---------------------------------------------------------------------------
// Artificial Analysis pricing / speed metadata + zero-sentinel filtering
// ---------------------------------------------------------------------------

export interface RawAaModelMetrics {
  blendedPrice?: number | null
  inputPrice?: number | null
  outputPrice?: number | null
  tokPerSec?: number | null
  ttft?: number | null
  ttfa?: number | null
}

export interface AaModelMetrics {
  blendedPrice: number | null
  inputPrice: number | null
  outputPrice: number | null
  tokPerSec: number | null
  ttft: number | null
  ttfa: number | null
}

export interface AaZeroStats {
  totalModels: number
  blendedPriceZeroExcluded: number
  inputPriceZeroExcluded: number
  outputPriceZeroExcluded: number
  tokPerSecZeroExcluded: number
  ttftZeroExcluded: number
  ttfaZeroExcluded: number
}

/**
 * Filter a numeric Artificial Analysis metric strictly requiring `x > 0`.
 * AA encodes unpriced / missing speed entries as exact `0.000`, which would
 * poison log axes and distort Pareto frontiers if treated as real values.
 */
export function filterPositiveSentinel(value: unknown): {
  value: number | null
  wasZeroSentinel: boolean
} {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { value: null, wasZeroSentinel: false }
  }
  if (value <= 0) {
    return { value: null, wasZeroSentinel: value === 0 }
  }
  return { value, wasZeroSentinel: false }
}

/**
 * Sanitize a raw map of Artificial Analysis model metrics, stripping exact
 * `0.000` sentinels (`x > 0`) and recording per-field exclusion counts.
 */
export function sanitizeAaMetricsMap(
  rawByModel: Record<string, RawAaModelMetrics>,
): { aaByModel: Record<string, AaModelMetrics>; stats: AaZeroStats } {
  const aaByModel: Record<string, AaModelMetrics> = {}
  const stats: AaZeroStats = {
    totalModels: 0,
    blendedPriceZeroExcluded: 0,
    inputPriceZeroExcluded: 0,
    outputPriceZeroExcluded: 0,
    tokPerSecZeroExcluded: 0,
    ttftZeroExcluded: 0,
    ttfaZeroExcluded: 0,
  }

  for (const [modelKey, raw] of Object.entries(rawByModel)) {
    if (!modelKey) continue
    stats.totalModels += 1
    const blended = filterPositiveSentinel(raw.blendedPrice)
    const input = filterPositiveSentinel(raw.inputPrice)
    const output = filterPositiveSentinel(raw.outputPrice)
    const tps = filterPositiveSentinel(raw.tokPerSec)
    const ttft = filterPositiveSentinel(raw.ttft)
    const ttfa = filterPositiveSentinel(raw.ttfa)

    if (blended.wasZeroSentinel) stats.blendedPriceZeroExcluded += 1
    if (input.wasZeroSentinel) stats.inputPriceZeroExcluded += 1
    if (output.wasZeroSentinel) stats.outputPriceZeroExcluded += 1
    if (tps.wasZeroSentinel) stats.tokPerSecZeroExcluded += 1
    if (ttft.wasZeroSentinel) stats.ttftZeroExcluded += 1
    if (ttfa.wasZeroSentinel) stats.ttfaZeroExcluded += 1

    aaByModel[modelKey] = {
      blendedPrice: blended.value,
      inputPrice: input.value,
      outputPrice: output.value,
      tokPerSec: tps.value,
      ttft: ttft.value,
      ttfa: ttfa.value,
    }
  }

  return { aaByModel, stats }
}

// ---------------------------------------------------------------------------
// Metric classification & orientation (never assume group === "latency" is LIB)
// ---------------------------------------------------------------------------

export type OperationalKind = "cost" | "speed" | "latency" | "capability"

const THROUGHPUT_UNIT_RE =
  /tokens?_per_sec|tok(?:ens?)?\s*\/\s*s|rtfx|throughput|queries_per_sec|qps|fps/i
const THROUGHPUT_NAME_RE =
  /tokens[-_\s]+per[-_\s]+second|tok\/s|output[-_\s]+speed|throughput|\brtfx\b/i
const COST_UNIT_RE = /\busd\b|\bdollar|\bcost|price/i
const COST_NAME_RE = /\bcost\b|\bprice\b|usd_per|per_1m_tokens|spend/i
const LATENCY_UNIT_RE = /^(s|sec|secs|second|seconds|ms|msec|millisecond|milliseconds)$/i
const LATENCY_NAME_RE =
  /\blatency\b|time[-_\s]+to[-_\s]+first|response[-_\s]+time|yield[-_\s]+latency|\bttft\b|\bttfa\b|duration/i
const LOWER_IS_BETTER_CAPABILITY_RE =
  /\bwer\b|\bcer\b|error[-_\s]+rate|hallucination[-_\s]+rate|attack[-_\s]+success|\basr\b|\brank\b|perplexity|\bppl\b|brier|ece/i

export interface MetricDescriptorLike {
  metric_id?: string | null
  column_key?: string | null
  metric_name?: string | null
  display_name?: string | null
  unit?: string | null
  group?: string | null
  lower_is_better?: boolean | null
}

/**
 * Determine whether lower values are better for a metric.
 * Respects explicit `lower_is_better` first, and checks throughput units/names
 * so `median-output-tokens-per-second` (even if grouped under `"latency"`)
 * is ALWAYS higher-is-better (`false`).
 */
export function resolveMetricLowerIsBetter(metric: MetricDescriptorLike): boolean {
  const idText = [metric.metric_id, metric.column_key, metric.metric_name, metric.display_name]
    .filter(Boolean)
    .join(" ")
  const unitText = (metric.unit ?? "").trim()

  // Throughput metrics are strictly higher-is-better regardless of group.
  if (THROUGHPUT_UNIT_RE.test(unitText) || THROUGHPUT_NAME_RE.test(idText)) {
    return false
  }
  if (typeof metric.lower_is_better === "boolean") {
    return metric.lower_is_better
  }
  if (COST_UNIT_RE.test(unitText) || COST_NAME_RE.test(idText)) {
    return true
  }
  if (LATENCY_UNIT_RE.test(unitText) || LATENCY_NAME_RE.test(idText)) {
    return true
  }
  if (LOWER_IS_BETTER_CAPABILITY_RE.test(idText)) {
    return true
  }
  return false
}

/**
 * Classify whether a metric represents native cost, speed (throughput),
 * latency, or capability.
 */
export function classifyOperationalMetric(metric: MetricDescriptorLike): OperationalKind {
  const kind = operationalKindFromText(metric)
  // A cost or a latency is lower-is-better. A metric published as
  // higher-is-better is the benchmark's score even in dollars or seconds
  // (smb-bench net worth in USD).
  if ((kind === "cost" || kind === "latency") && metric.lower_is_better === false) return "capability"
  return kind
}

function operationalKindFromText(metric: MetricDescriptorLike): OperationalKind {
  const idText = [metric.metric_id, metric.column_key, metric.metric_name, metric.display_name]
    .filter(Boolean)
    .join(" ")
  const unitText = (metric.unit ?? "").trim()

  if (COST_UNIT_RE.test(unitText) || COST_NAME_RE.test(idText)) {
    return "cost"
  }
  if (THROUGHPUT_UNIT_RE.test(unitText) || THROUGHPUT_NAME_RE.test(idText)) {
    return "speed"
  }
  if (LATENCY_UNIT_RE.test(unitText) || LATENCY_NAME_RE.test(idText)) {
    return "latency"
  }
  // If group says "latency", still verify orientation before calling it latency vs speed.
  if (metric.group === "latency") {
    return resolveMetricLowerIsBetter(metric) ? "latency" : "speed"
  }
  if (metric.group === "cost") {
    return "cost"
  }
  return "capability"
}

// ---------------------------------------------------------------------------
// Scale canonicalization (always prefer score_canonical when bounds exist)
// ---------------------------------------------------------------------------

export interface CanonicalScoreInput {
  score: number | null | undefined
  scoreCanonical?: number | null
  scaleConversion?: string | null
  minScore?: number | null
  maxScore?: number | null
  unit?: string | null
}

/**
 * Resolve the canonical score to plot on a tradeoff axis.
 * - Never coerces null/undefined/NaN to `0`.
 * - Always prefers `score_canonical` when finite and bounds exist (or when
 *   explicitly provided by the backend).
 * - Normalizes 0–100 raw scores onto 0–1 when `scaleConversion === "div100"`
 *   or when bounds are `[0, 1]` and raw score sits in `(1, 100]` with a
 *   percent/proportion indicator.
 */
export function canonicalizeScore(input: CanonicalScoreInput): {
  value: number | null
  isNormalized01: boolean
  wasCanonicalized: boolean
} {
  const hasCanonical =
    typeof input.scoreCanonical === "number" && Number.isFinite(input.scoreCanonical)
  const hasRaw = typeof input.score === "number" && Number.isFinite(input.score)

  const has01Bounds =
    input.minScore === 0 && input.maxScore === 1
  const has0100Bounds =
    input.minScore === 0 && input.maxScore === 100
  const hasBounds =
    typeof input.minScore === "number" &&
    typeof input.maxScore === "number" &&
    Number.isFinite(input.minScore) &&
    Number.isFinite(input.maxScore) &&
    input.maxScore > input.minScore

  if (hasCanonical && (hasBounds || input.scaleConversion !== "flagged")) {
    const val = input.scoreCanonical as number
    return {
      value: val,
      isNormalized01: has01Bounds || (val >= 0 && val <= 1 && !has0100Bounds),
      wasCanonicalized: hasRaw ? Math.abs(val - (input.score as number)) > 1e-9 : false,
    }
  }

  if (!hasRaw) {
    return { value: null, isNormalized01: has01Bounds, wasCanonicalized: false }
  }

  const raw = input.score as number
  if (input.scaleConversion === "div100") {
    return { value: raw / 100, isNormalized01: true, wasCanonicalized: true }
  }
  if (input.scaleConversion === "mul100") {
    return { value: raw * 100, isNormalized01: false, wasCanonicalized: true }
  }
  if (has01Bounds && raw > 1 && raw <= 100) {
    return { value: raw / 100, isNormalized01: true, wasCanonicalized: true }
  }
  if (has0100Bounds) {
    return { value: raw / 100, isNormalized01: true, wasCanonicalized: true }
  }
  const unitLower = (input.unit ?? "").toLowerCase()
  if ((unitLower === "percent" || unitLower === "%") && raw > 1 && raw <= 100 && has01Bounds) {
    return { value: raw / 100, isNormalized01: true, wasCanonicalized: true }
  }

  return {
    value: raw,
    isNormalized01: has01Bounds,
    wasCanonicalized: false,
  }
}

// ---------------------------------------------------------------------------
// Pareto frontier computation (exact across all 4 axis orientations)
// ---------------------------------------------------------------------------

export interface ParetoInputPoint {
  id: string
  x: number
  y: number
}

export interface ParetoStepPoint {
  x: number
  y: number
  modelId?: string
}

/**
 * Compute the exact non-dominated Pareto frontier points.
 * - Cost/Latency on X (`xLowerIsBetter = true`) + Score on Y (`yLowerIsBetter = false`):
 *   upper-left frontier — sort X ascending, sweep keeping strictly improving Y.
 * - Speed (`tok/s`) on X (`xLowerIsBetter = false`) + Score on Y (`yLowerIsBetter = false`):
 *   upper-right frontier — sort X descending, sweep keeping strictly improving Y.
 * - Supports `yLowerIsBetter = true` symmetrically (e.g. WER / ASR / Hallucination Rate).
 */
export function computeParetoFrontier<T extends ParetoInputPoint>(
  points: readonly T[],
  options: { xLowerIsBetter: boolean; yLowerIsBetter: boolean },
): T[] {
  const valid = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  if (valid.length === 0) return []

  const { xLowerIsBetter, yLowerIsBetter } = options

  // Sort from best X to worst X; break X ties by best Y first.
  const sorted = [...valid].sort((a, b) => {
    const dx = xLowerIsBetter ? a.x - b.x : b.x - a.x
    if (Math.abs(dx) > 1e-12) return dx
    return yLowerIsBetter ? a.y - b.y : b.y - a.y
  })

  const frontier: T[] = []
  let bestY = yLowerIsBetter ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY

  for (const pt of sorted) {
    const improvesY = yLowerIsBetter ? pt.y < bestY - 1e-12 : pt.y > bestY + 1e-12
    if (improvesY) {
      frontier.push(pt)
      bestY = pt.y
    }
  }

  // Return sorted in visual left-to-right (ascending X) order for rendering.
  return frontier.sort((a, b) => a.x - b.x)
}

/**
 * Convert ordered Pareto points (ascending X) into a staircase step polyline
 * that visually dominates the suboptimal region.
 */
export function computeParetoStepPath(
  frontier: readonly ParetoInputPoint[],
  options: { xLowerIsBetter: boolean; yLowerIsBetter: boolean },
): ParetoStepPoint[] {
  if (frontier.length === 0) return []
  const ordered = [...frontier].sort((a, b) => a.x - b.x)
  if (ordered.length === 1) {
    return [{ x: ordered[0].x, y: ordered[0].y, modelId: ordered[0].id }]
  }

  const steps: ParetoStepPoint[] = []
  for (let i = 0; i < ordered.length; i++) {
    const curr = ordered[i]
    steps.push({ x: curr.x, y: curr.y, modelId: curr.id })
    if (i < ordered.length - 1) {
      const next = ordered[i + 1]
      if (options.xLowerIsBetter) {
        // Upper-left (or lower-left): hold current Y horizontally to next X, then step to next Y.
        steps.push({ x: next.x, y: curr.y })
      } else {
        // Upper-right (or lower-right): step vertically from current Y to next Y at current X, then run horizontally to next X.
        steps.push({ x: curr.x, y: next.y })
      }
    }
  }
  return steps
}

// ---------------------------------------------------------------------------
// X-axis resolution cascade + Tradeoff dataset builder
// ---------------------------------------------------------------------------

export type XAxisMode = "auto" | "cost" | "speed" | "latency" | "params" | "date"
export type XAxisSourceKind = "native" | "artificial_analysis" | "model_metadata"
export type ProvenanceClass = "third_party" | "first_party" | "collaborative" | "unspecified"

export interface ModelMetadataLite {
  name: string
  developer: string | null
  paramsBillions: number | null
  releaseDate: string | null
  openWeights: boolean | null
}

export interface TradeoffAxisSpec {
  id: Exclude<XAxisMode, "auto">
  label: string
  unit: string
  lowerIsBetter: boolean
  defaultScale: "log" | "linear"
  sourceKind: XAxisSourceKind
  sourceBadge: string
  nativeColumnKey?: string
  matchedCount: number
  totalModels: number
  excludedZeroCount: number
  excludedMissingCount: number
}

export interface TradeoffYMetricOption {
  key: string
  metricId: string
  label: string
  unit: string
  lowerIsBetter: boolean
  /** The snapshot publishes this metric with a null direction. Neither end of
   *  the axis is better, so the chart draws no frontier and names no optimal
   *  corner; `lowerIsBetter` is not meaningful. */
  directionless: boolean
  isPrimary: boolean
  isNormalized01: boolean
  scaleMin?: number | null
  scaleMax?: number | null
  scaleKind?: "bounded" | "unbounded"
  modelCount: number
  scope: "root" | "subtask"
}

export interface TradeoffPoint {
  modelId: string
  modelName: string
  developer: string
  openWeights: boolean | null
  provenance: ProvenanceClass
  x: number
  xDisplay: string
  y: number
  yRaw: number
  ySe: number | null
  paramsBillions: number | null
  releaseDate: string | null
  sourceName: string
  /** Secondary metrics at this exact X coordinate (for Spread Overlay mode). */
  secondaryValues: Array<{ key: string; label: string; value: number }>
  /** All canonical Y values keyed by metric key (for Small-Multiples mode). */
  valuesByMetric: Record<string, number>
}

export interface TradeoffDataset {
  evalId: string
  evalName: string
  activeXAxis: TradeoffAxisSpec | null
  availableXAxes: TradeoffAxisSpec[]
  yMetrics: TradeoffYMetricOption[]
  activeYMetric: TradeoffYMetricOption | null
  points: TradeoffPoint[]
  paretoFrontier: TradeoffPoint[]
  paretoStepPath: ParetoStepPoint[]
  /** True when ≥2 Y metrics share a compatible scale (e.g. Pass@1..Pass^4, strict/loose). */
  supportsSpreadOverlay: boolean
  /** True when ≥2 Y metrics exist for synchronized small-multiples facets. */
  supportsSmallMultiples: boolean
  recommendedMode: "pareto" | "spread" | "multiples"
  topDevelopers: string[]
}

// ---------------------------------------------------------------------------
// /api/tradeoff-meta shared payload types
// ---------------------------------------------------------------------------

export interface CoverageMatrixCell {
  score: number | null
  provenance: ProvenanceClass
  sourceCount: number
}

export interface CoverageMatrixModelRow {
  modelId: string
  name: string
  developer: string
  openWeights: boolean | null
  releaseDate: string | null
  paramsBillions: number | null
  coveragePct: number
  evaluatedCount: number
  independentPct: number
  /** Artificial Analysis Intelligence Index headline score used to rank lab flagships, when available. */
  aaIntelligenceIndex?: number | null
  cells: Record<string, CoverageMatrixCell>
}

export interface CoverageMatrixBenchmarkCol {
  id: string
  name: string
  href: string
  area: AreaId
  category: string
  modelsCount: number
  independentPct: number
}

export interface CoverageMatrixPayload {
  generatedAt: string
  globalDensityPct: number
  totalCorpusModels: number
  totalCorpusBenchmarks: number
  benchmarks: CoverageMatrixBenchmarkCol[]
  models: CoverageMatrixModelRow[]
}

export interface CostFrontierObservation {
  modelId: string
  modelName: string
  developer: string
  releaseDate: string
  score: number
  blendedPrice: number | null
  openWeights: boolean | null
  provenance: ProvenanceClass
}

export interface CostFrontierBenchmark {
  id: string
  name: string
  href: string
  area: AreaId
  totalModels: number
  pricedModels: number
  observations: CostFrontierObservation[]
}

export interface CostFrontierPayload {
  generatedAt: string
  defaultBenchmarkId: string
  benchmarks: CostFrontierBenchmark[]
}

export interface ReproducibilityItemRow {
  id: string
  label: string
  hint: string
  missingCount: number
  missingRate: number
  disclosedRate: number
  denominator: "all_triples" | "agentic_only"
  denominatorCount: number
}

export interface ReproducibilitySlice {
  totalTriples: number
  triplesWithGap: number
  gapRate: number
  items: ReproducibilityItemRow[]
}

export interface ReproducibilityPayload {
  generatedAt: string
  overall: ReproducibilitySlice
  byCategory: Record<string, ReproducibilitySlice>
}

export interface TradeoffMetaPayload {
  generatedAt: string
  aaByModel: Record<string, AaModelMetrics>
  aaStats: AaZeroStats
  modelMeta: Record<string, ModelMetadataLite>
  coverageMatrix: CoverageMatrixPayload
  costFrontier: CostFrontierPayload
  reproducibility: ReproducibilityPayload
}

// ---------------------------------------------------------------------------
// Iso-cost frontier calculation (for CostAdjustedFrontierChart)
// ---------------------------------------------------------------------------

export interface IsoCostTierPoint {
  date: string
  timestamp: number
  /** Best score achieved up to `date` within each tier key (`tier_1`, `tier_5`, `tier_20`, `any`). */
  scores: Record<string, number | null>
  /** Model holding each tier's frontier at `date`. */
  leaders: Record<string, { modelId: string; modelName: string; developer: string; price: number | null } | null>
}

/**
 * Compute cumulative best-score-to-date iso-cost frontier series across release dates.
 * Models without a positive AA blended price contribute ONLY to the `"any"` tier.
 */
export function computeIsoCostFrontier(
  observations: readonly CostFrontierObservation[],
  tiersUsd: readonly number[] = [1, 5, 20],
  sinceMonth?: string | null,
): {
  tiers: Array<{ key: string; label: string; maxPrice: number | null }>
  series: IsoCostTierPoint[]
} {
  const sortedTiers = [...new Set(tiersUsd.filter((t) => Number.isFinite(t) && t > 0))].sort(
    (a, b) => a - b,
  )
  const tiers: Array<{ key: string; label: string; maxPrice: number | null }> = [
    ...sortedTiers.map((t) => ({
      key: `tier_${t}`,
      label: `<$${t}/1M`,
      maxPrice: t,
    })),
    { key: "any", label: "Any Cost", maxPrice: null },
  ]

  const valid = observations
    .filter((o) => Boolean(o.releaseDate) && Number.isFinite(o.score))
    .sort((a, b) => a.releaseDate.localeCompare(b.releaseDate))

  if (valid.length === 0) {
    return { tiers, series: [] }
  }

  // Group by YYYY-MM month so curves remain clean and readable.
  const byMonth = new Map<string, CostFrontierObservation[]>()
  for (const obs of valid) {
    const month = obs.releaseDate.slice(0, 7)
    if (!/^\d{4}-\d{2}$/.test(month)) continue
    const list = byMonth.get(month) ?? []
    list.push(obs)
    byMonth.set(month, list)
  }

  const months = [...byMonth.keys()].sort()
  const runningBest: Record<string, number | null> = {}
  const runningLeader: Record<
    string,
    { modelId: string; modelName: string; developer: string; price: number | null } | null
  > = {}
  for (const tier of tiers) {
    runningBest[tier.key] = null
    runningLeader[tier.key] = null
  }

  const series: IsoCostTierPoint[] = []
  for (const month of months) {
    const monthObs = byMonth.get(month) ?? []
    for (const obs of monthObs) {
      for (const tier of tiers) {
        const eligible =
          tier.maxPrice === null ||
          (obs.blendedPrice !== null && obs.blendedPrice > 0 && obs.blendedPrice <= tier.maxPrice)
        if (!eligible) continue
        const prev = runningBest[tier.key]
        if (prev === null || obs.score > prev) {
          runningBest[tier.key] = obs.score
          runningLeader[tier.key] = {
            modelId: obs.modelId,
            modelName: obs.modelName,
            developer: obs.developer,
            price: obs.blendedPrice,
          }
        }
      }
    }

    if (sinceMonth && month < sinceMonth) continue
    const ts = Date.parse(`${month}-01T00:00:00Z`)
    if (!Number.isFinite(ts)) continue
    series.push({
      date: month,
      timestamp: ts,
      scores: { ...runningBest },
      leaders: { ...runningLeader },
    })
  }

  return { tiers, series }
}

// ---------------------------------------------------------------------------
// Internal helpers for buildTradeoffDataset
// ---------------------------------------------------------------------------

function normalizeProvenance(rel: string | null | undefined): ProvenanceClass {
  if (rel === "third_party") return "third_party"
  if (rel === "first_party") return "first_party"
  if (rel === "collaborative") return "collaborative"
  return "unspecified"
}

function parseReleaseTimestamp(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null
  const trimmed = dateStr.trim()
  if (!trimmed) return null
  const iso = /^\d{4}-\d{2}$/.test(trimmed)
    ? `${trimmed}-01T00:00:00Z`
    : /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T00:00:00Z`
      : trimmed
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

function parseParamsBillions(
  rowParams: unknown,
  metaParams: number | null | undefined,
): number | null {
  if (typeof metaParams === "number" && Number.isFinite(metaParams) && metaParams > 0) {
    return metaParams
  }
  if (typeof rowParams === "number" && Number.isFinite(rowParams) && rowParams > 0) {
    return rowParams
  }
  if (typeof rowParams === "string") {
    const n = Number.parseFloat(rowParams)
    if (Number.isFinite(n) && n > 0) return n
  }
  return null
}

export function formatAxisValue(value: number, axis: Pick<TradeoffAxisSpec, "id" | "unit">): string {
  if (!Number.isFinite(value)) return "—"
  if (axis.id === "date") {
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return "—"
    return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
  }
  if (axis.id === "cost") {
    if (value < 0.01) return `$${value.toFixed(4)}`
    if (value < 1) return `$${value.toFixed(2)}`
    if (value < 100) return `$${value.toFixed(2).replace(/\.00$/, "")}`
    return `$${Math.round(value)}`
  }
  if (axis.id === "speed") {
    return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${axis.unit || "tok/s"}`
  }
  if (axis.id === "latency") {
    return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${axis.unit || "s"}`
  }
  if (axis.id === "params") {
    if (value >= 1000) return `${(value / 1000).toFixed(1)}T`
    return `${value >= 10 ? Math.round(value) : value.toFixed(1)}B`
  }
  return value.toFixed(2)
}

export function formatMetricScore(value: number, isNormalized01: boolean, unit?: string): string {
  if (!Number.isFinite(value)) return "—"
  if (isNormalized01) {
    return `${(value * 100).toFixed(1)}%`
  }
  if (unit && /percent|%/i.test(unit)) {
    return `${value.toFixed(1)}%`
  }
  if (Math.abs(value) >= 100) return value.toFixed(1)
  return value.toFixed(2)
}

interface UnifiedModelRow {
  modelId: string
  modelName: string
  developer: string
  openWeights: boolean | null
  provenance: ProvenanceClass
  paramsBillions: number | null
  releaseDate: string | null
  sourceName: string
  values: Record<string, number | null>
  seByMetric: Record<string, number | null>
}

function lookupAaForModel(
  modelId: string,
  modelName: string,
  aaByModel: Record<string, AaModelMetrics> | undefined,
): AaModelMetrics | null {
  if (!aaByModel) return null
  if (aaByModel[modelId]) return aaByModel[modelId]
  const decoded = decodeSafe(modelId)
  if (aaByModel[decoded]) return aaByModel[decoded]
  const encoded = encodeURIComponent(decoded)
  if (aaByModel[encoded]) return aaByModel[encoded]
  const lower = decoded.toLowerCase()
  if (aaByModel[lower]) return aaByModel[lower]
  const byName = modelName.toLowerCase()
  if (aaByModel[byName]) return aaByModel[byName]
  return null
}

function lookupMetaForModel(
  modelId: string,
  modelMeta: Record<string, ModelMetadataLite> | undefined,
): ModelMetadataLite | null {
  if (!modelMeta) return null
  if (modelMeta[modelId]) return modelMeta[modelId]
  const decoded = decodeSafe(modelId)
  if (modelMeta[decoded]) return modelMeta[decoded]
  const encoded = encodeURIComponent(decoded)
  if (modelMeta[encoded]) return modelMeta[encoded]
  return null
}

function decodeSafe(id: string): string {
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}

function extractUnifiedRows(
  summary: BenchmarkEvalSummary,
  meta?: Partial<Pick<TradeoffMetaPayload, "modelMeta">>,
): {
  metrics: BenchmarkLeaderboardMetric[]
  rows: UnifiedModelRow[]
} {
  const lbMetrics = summary.leaderboard_metrics ?? []
  const lbRows = summary.leaderboard_rows ?? []

  // Build SE lookup from model_results, keyed by observation so a row only
  // gets the SE of its own source's run. The SE is in the unit of that
  // result's score, kept beside it so it can follow the row's value.
  const seByObservation = new Map<string, { se: number; score: number | null }>()
  const headlineModelResults = (summary.model_results ?? []).filter(isHeadlineResult)
  for (const r of headlineModelResults) {
    const modelKey = r.model_route_id ?? r.model_info?.id ?? r.model_info?.name ?? ""
    if (!modelKey) continue
    const key = observationKey(modelKey, r)
    const se = extractStandardError(r)
    if (se !== null && !seByObservation.has(key)) {
      const score = r.score_details?.score ?? r.score
      seByObservation.set(key, { se, score: typeof score === "number" && Number.isFinite(score) ? score : null })
    }
  }

  if (lbMetrics.length > 0 && lbRows.length > 0) {
    const primaryKey =
      primaryMetricColumnKey(lbMetrics, summary.primary_metric_id) ?? lbMetrics[0]?.column_key
    const rows: UnifiedModelRow[] = lbRows.map((r: BenchmarkLeaderboardRow) => {
      const modelId = r.model_route_id ?? r.model_info?.id ?? r.model_info?.name ?? ""
      const extraMeta = lookupMetaForModel(modelId, meta?.modelMeta)
      const seMap: Record<string, number | null> = {}
      const own =
        seByObservation.get(observationKey(modelId, r)) ??
        seByObservation.get(observationKey(decodeSafe(modelId), r)) ??
        null
      // The leaderboard row may carry the score converted to the metric's
      // scale (a 0-100 source shown as 0-1); the SE converts with it.
      const shown = primaryKey ? r.values?.[primaryKey] : undefined
      const primarySe =
        own === null
          ? null
          : own.score && typeof shown === "number" && Number.isFinite(shown)
            ? own.se * Math.abs(shown / own.score)
            : own.se
      if (primaryKey && primarySe !== null) seMap[primaryKey] = primarySe
      return {
        modelId,
        modelName: r.model_info?.name || extraMeta?.name || modelId,
        developer: r.model_info?.developer || extraMeta?.developer || "Unknown",
        openWeights:
          r.model_info?.open_weights !== undefined
            ? r.model_info.open_weights
            : (extraMeta?.openWeights ?? null),
        provenance: normalizeProvenance(r.source_metadata?.evaluator_relationship),
        paramsBillions: parseParamsBillions(
          r.model_info?.additional_details?.params_billions,
          extraMeta?.paramsBillions,
        ),
        releaseDate: r.model_info?.release_date ?? extraMeta?.releaseDate ?? null,
        sourceName: r.source_metadata?.source_name ?? r.source_metadata?.source_organization_name ?? "",
        values: r.values ?? {},
        seByMetric: seMap,
      }
    })
    return { metrics: lbMetrics, rows }
  }

  // Fallback to single-metric `model_results` when leaderboard_rows is absent.
  const primaryId = summary.primary_metric_id || "primary"
  const syntheticMetric: BenchmarkLeaderboardMetric = {
    column_key: primaryId,
    metric_id: primaryId,
    metric_summary_id: primaryId,
    metric_name: summary.metric_config?.evaluation_description || "Score",
    display_name: summary.metric_config?.evaluation_description || "Score",
    lower_is_better:
      summary.metric_config?.lower_is_better === null
        ? null
        : (summary.metric_config?.lower_is_better ?? false),
    unit: summary.metric_config?.unit,
    scope: "root",
  }

  const deduped = new Map<string, UnifiedModelRow>()
  for (const r of headlineModelResults) {
    const modelId = r.model_route_id ?? r.model_info?.id ?? r.model_info?.name ?? ""
    if (!modelId || deduped.has(modelId)) continue
    const extraMeta = lookupMetaForModel(modelId, meta?.modelMeta)
    const se = extractStandardError(r)
    const canonical = canonicalizeScore({
      score: r.score,
      scoreCanonical: r.result?.score_canonical,
      scaleConversion: r.result?.scale_conversion ?? r.scale_harmonized,
      minScore: summary.metric_config?.min_score,
      maxScore: summary.metric_config?.max_score,
      unit: summary.metric_config?.unit,
    })
    deduped.set(modelId, {
      modelId,
      modelName: r.model_info?.name || extraMeta?.name || modelId,
      developer: r.model_info?.developer || extraMeta?.developer || "Unknown",
      openWeights:
        r.model_info?.open_weights !== undefined
          ? r.model_info.open_weights
          : (extraMeta?.openWeights ?? null),
      provenance: normalizeProvenance(r.source_metadata?.evaluator_relationship),
      paramsBillions: parseParamsBillions(
        r.model_info?.additional_details?.params_billions,
        extraMeta?.paramsBillions,
      ),
      releaseDate: r.model_info?.release_date ?? extraMeta?.releaseDate ?? null,
      sourceName: r.evaluator_display_name ?? r.source_metadata?.source_name ?? "",
      values: { [primaryId]: canonical.value },
      seByMetric: { [primaryId]: se },
    })
  }

  return { metrics: [syntheticMetric], rows: [...deduped.values()] }
}

function observationKey(
  modelKey: string,
  r: Pick<BenchmarkLeaderboardRow, "source_metadata" | "evaluation_timestamp">,
): string {
  const source = r.source_metadata
  return JSON.stringify([
    modelKey,
    source?.source_name ?? null,
    source?.source_organization_name ?? null,
    source?.evaluator_relationship ?? null,
    source?.source_url ?? null,
    r.evaluation_timestamp ?? null,
  ])
}

function extractStandardError(r: ModelResultForBenchmark): number | null {
  const details = r.score_details ?? r.result?.score_details
  if (!details) return null
  if (typeof details.standard_error === "number" && Number.isFinite(details.standard_error) && details.standard_error > 0) {
    return details.standard_error
  }
  if (
    details.confidence_interval &&
    typeof details.confidence_interval.lower === "number" &&
    typeof details.confidence_interval.upper === "number"
  ) {
    const halfWidth = (details.confidence_interval.upper - details.confidence_interval.lower) / 2
    if (halfWidth > 0 && Number.isFinite(halfWidth)) {
      return halfWidth / 1.96
    }
  }
  if (
    typeof details.sample_size === "number" &&
    details.sample_size > 1 &&
    Number.isFinite(r.score) &&
    r.score > 0 &&
    r.score < 1
  ) {
    return Math.sqrt((r.score * (1 - r.score)) / details.sample_size)
  }
  return null
}

/**
 * Resolve available X axes and select the active X axis using the automatic cascade:
 * 1. Native benchmark cost / speed / latency column
 * 2. Cross-joined Artificial Analysis pricing / tok/s / TTFT (when coverage >= 15%)
 * 3. Model `params_billions` (log scale)
 * 4. Model `release_date`
 */
export function resolveXAxisCascade(
  metrics: readonly BenchmarkLeaderboardMetric[],
  rows: readonly UnifiedModelRow[],
  aaByModel: Record<string, AaModelMetrics> | undefined,
  requestedX: XAxisMode = "auto",
): {
  activeAxis: TradeoffAxisSpec | null
  availableAxes: TradeoffAxisSpec[]
  valueForRow: (row: UnifiedModelRow, axis: TradeoffAxisSpec) => number | null
} {
  const totalModels = rows.length
  const available: TradeoffAxisSpec[] = []

  // Helper to evaluate a native metric column
  const nativeMetrics = metrics.filter((m) => m.scope !== "subtask")
  const nativeByKind: Partial<Record<"cost" | "speed" | "latency", BenchmarkLeaderboardMetric>> = {}
  for (const m of nativeMetrics) {
    const kind = classifyOperationalMetric(m)
    if (kind === "capability") continue
    if (!nativeByKind[kind]) nativeByKind[kind] = m
  }

  const addCandidate = (spec: TradeoffAxisSpec) => {
    if (spec.matchedCount > 0) {
      available.push(spec)
    }
  }

  // 1. Native cost / speed / latency
  for (const kind of ["cost", "speed", "latency"] as const) {
    const m = nativeByKind[kind]
    if (!m) continue
    let matched = 0
    let zeroExcluded = 0
    for (const row of rows) {
      const raw = row.values[m.column_key]
      const filtered = filterPositiveSentinel(raw)
      if (filtered.value !== null) matched += 1
      else if (filtered.wasZeroSentinel) zeroExcluded += 1
    }
    const lowerIsBetter = resolveMetricLowerIsBetter(m)
    addCandidate({
      id: kind,
      label: getMetricChipLabel(m),
      unit: m.unit ?? (kind === "cost" ? "USD" : kind === "speed" ? "tok/s" : "s"),
      lowerIsBetter,
      defaultScale: kind === "cost" || kind === "latency" ? "log" : "linear",
      sourceKind: "native",
      sourceBadge: `Native ${kind} metric (${matched}/${totalModels} models)`,
      nativeColumnKey: m.column_key,
      matchedCount: matched,
      totalModels,
      excludedZeroCount: zeroExcluded,
      excludedMissingCount: Math.max(0, totalModels - matched - zeroExcluded),
    })
  }

  // 2. Artificial Analysis cross-join (when native axis for that kind isn't already stronger)
  if (aaByModel && Object.keys(aaByModel).length > 0) {
    const aaDefs: Array<{
      id: "cost" | "speed" | "latency"
      field: keyof AaModelMetrics
      label: string
      unit: string
      lowerIsBetter: boolean
      defaultScale: "log" | "linear"
    }> = [
      {
        id: "cost",
        field: "blendedPrice",
        label: "Blended Price (USD / 1M tok)",
        unit: "USD/1M",
        lowerIsBetter: true,
        defaultScale: "log",
      },
      {
        id: "speed",
        field: "tokPerSec",
        label: "Output Speed (tok/s)",
        unit: "tok/s",
        lowerIsBetter: false,
        defaultScale: "linear",
      },
      {
        id: "latency",
        field: "ttft",
        label: "Time to First Token (s)",
        unit: "s",
        lowerIsBetter: true,
        defaultScale: "log",
      },
    ]

    for (const def of aaDefs) {
      if (available.some((a) => a.id === def.id && a.sourceKind === "native")) continue
      let matched = 0
      let zeroExcluded = 0
      for (const row of rows) {
        const aa = lookupAaForModel(row.modelId, row.modelName, aaByModel)
        const v = aa ? aa[def.field] : null
        if (typeof v === "number" && Number.isFinite(v) && v > 0) {
          matched += 1
        } else if (aa && v === null) {
          // Model exists in AA but this field was filtered out as 0 / missing.
          zeroExcluded += 1
        }
      }
      addCandidate({
        id: def.id,
        label: def.label,
        unit: def.unit,
        lowerIsBetter: def.lowerIsBetter,
        defaultScale: def.defaultScale,
        sourceKind: "artificial_analysis",
        sourceBadge: `Pricing/Speed via Artificial Analysis (matched ${matched}/${totalModels} models)`,
        matchedCount: matched,
        totalModels,
        excludedZeroCount: zeroExcluded,
        excludedMissingCount: Math.max(0, totalModels - matched - zeroExcluded),
      })
    }
  }

  // 3. Model parameter count fallback
  {
    let matched = 0
    for (const row of rows) {
      if (row.paramsBillions !== null && row.paramsBillions > 0) matched += 1
    }
    addCandidate({
      id: "params",
      label: "Parameters (B)",
      unit: "B",
      lowerIsBetter: true,
      defaultScale: "log",
      sourceKind: "model_metadata",
      sourceBadge: `Model metadata · Parameters (${matched}/${totalModels} models)`,
      matchedCount: matched,
      totalModels,
      excludedZeroCount: 0,
      excludedMissingCount: Math.max(0, totalModels - matched),
    })
  }

  // 4. Release date fallback
  {
    let matched = 0
    for (const row of rows) {
      if (parseReleaseTimestamp(row.releaseDate) !== null) matched += 1
    }
    addCandidate({
      id: "date",
      label: "Release Date",
      unit: "date",
      lowerIsBetter: false,
      defaultScale: "linear",
      sourceKind: "model_metadata",
      sourceBadge: `Model metadata · Release Date (${matched}/${totalModels} models)`,
      matchedCount: matched,
      totalModels,
      excludedZeroCount: 0,
      excludedMissingCount: Math.max(0, totalModels - matched),
    })
  }

  // Pick active axis
  let activeAxis: TradeoffAxisSpec | null = null
  if (requestedX !== "auto") {
    activeAxis = available.find((a) => a.id === requestedX) ?? null
  }
  if (!activeAxis) {
    const minCoverage = Math.max(2, Math.ceil(totalModels * 0.15))
    // Cascade priority: native cost/speed/latency -> AA cost/speed/latency (>=15%) -> params -> date -> any
    activeAxis =
      available.find((a) => a.sourceKind === "native" && a.matchedCount >= 2) ??
      available.find(
        (a) => a.sourceKind === "artificial_analysis" && a.id === "cost" && a.matchedCount >= minCoverage,
      ) ??
      available.find(
        (a) => a.sourceKind === "artificial_analysis" && a.matchedCount >= minCoverage,
      ) ??
      available.find((a) => a.id === "params" && a.matchedCount >= 2) ??
      available.find((a) => a.id === "date" && a.matchedCount >= 2) ??
      available[0] ??
      null
  }

  const valueForRow = (row: UnifiedModelRow, axis: TradeoffAxisSpec): number | null => {
    if (axis.sourceKind === "native" && axis.nativeColumnKey) {
      return filterPositiveSentinel(row.values[axis.nativeColumnKey]).value
    }
    if (axis.sourceKind === "artificial_analysis") {
      const aa = lookupAaForModel(row.modelId, row.modelName, aaByModel)
      if (!aa) return null
      if (axis.id === "cost") return aa.blendedPrice
      if (axis.id === "speed") return aa.tokPerSec
      if (axis.id === "latency") return aa.ttft
      return null
    }
    if (axis.id === "params") {
      return row.paramsBillions !== null && row.paramsBillions > 0 ? row.paramsBillions : null
    }
    if (axis.id === "date") {
      return parseReleaseTimestamp(row.releaseDate)
    }
    return null
  }

  return { activeAxis, availableAxes: available, valueForRow }
}

/**
 * Build the complete dataset for `TradeoffScatterChart` from an eval summary
 * and optional cross-joined `/api/tradeoff-meta` data.
 */
export function buildTradeoffDataset(
  summary: BenchmarkEvalSummary,
  options: {
    meta?: Partial<Pick<TradeoffMetaPayload, "aaByModel" | "modelMeta">> | null
    requestedX?: XAxisMode
    requestedMetric?: string | null
  } = {},
): TradeoffDataset {
  const { metrics, rows } = extractUnifiedRows(summary, options.meta ?? undefined)
  const primaryKey =
    primaryMetricColumnKey(metrics, summary.primary_metric_id) ?? metrics[0]?.column_key ?? ""

  const { activeAxis, availableAxes, valueForRow } = resolveXAxisCascade(
    metrics,
    rows,
    options.meta?.aaByModel,
    options.requestedX ?? "auto",
  )

  // Candidate Y metrics: root capability metrics first; if none (e.g. AA itself), allow all root metrics.
  const rootMetrics = metrics.filter((m) => m.scope !== "subtask")
  const capabilityMetrics = rootMetrics.filter(
    (m) => classifyOperationalMetric(m) === "capability",
  )
  const candidateMetrics = capabilityMetrics.length > 0 ? capabilityMetrics : rootMetrics

  const yMetrics: TradeoffYMetricOption[] = candidateMetrics
    .map((m) => {
      let count = 0
      let maxAbs = 0
      let minVal = Number.POSITIVE_INFINITY
      let maxVal = Number.NEGATIVE_INFINITY
      for (const r of rows) {
        const v = r.values[m.column_key]
        if (typeof v === "number" && Number.isFinite(v)) {
          count += 1
          if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v)
          if (v < minVal) minVal = v
          if (v > maxVal) maxVal = v
        }
      }
      const isPrimary = m.column_key === primaryKey || m.metric_id === summary.primary_metric_id
      const resolvedScale = resolveMetricScale({
        benchmarkId: summary.benchmark_id,
        evaluationId: summary.evaluation_id,
        metricId: m.metric_id ?? m.column_key,
        metricName: m.display_name ?? m.metric_name,
        unit: m.unit ?? (isPrimary ? summary.metric_config?.unit : undefined),
        declaredMin: isPrimary ? summary.metric_config?.min_score : undefined,
        declaredMax: isPrimary ? summary.metric_config?.max_score : undefined,
        observedMin: count > 0 ? minVal : undefined,
        observedMax: count > 0 ? maxVal : undefined,
      })
      const isUnbounded = resolvedScale?.kind === "unbounded"
      const isBoundedIndex =
        resolvedScale?.kind === "bounded" &&
        resolvedScale.displayStyle === "index" &&
        resolvedScale.max === 100
      const is01 =
        !isUnbounded &&
        !isBoundedIndex &&
        ((summary.metric_config?.min_score === 0 &&
          summary.metric_config?.max_score === 1 &&
          m.column_key === primaryKey) ||
          (resolvedScale?.kind === "bounded" &&
            resolvedScale.min === 0 &&
            resolvedScale.max === 1) ||
          (count > 0 &&
            minVal >= 0 &&
            maxAbs <= 1 &&
            resolvedScale?.kind !== "bounded") ||
          (count > 0 &&
            minVal >= 0 &&
            maxAbs <= 100 &&
            /percent|%|pass|acc|rate|consistency|f1/i.test(`${m.unit ?? ""} ${m.metric_name}`)))

      return {
        key: m.column_key,
        metricId: m.metric_id ?? m.column_key,
        label: getMetricChipLabel(m),
        unit: m.unit ?? resolvedScale?.unit ?? "",
        lowerIsBetter: resolveMetricLowerIsBetter(m),
        directionless: m.lower_is_better === null,
        isPrimary,
        isNormalized01: is01,
        scaleMin: resolvedScale?.min ?? (isPrimary ? summary.metric_config?.min_score ?? null : null),
        scaleMax: resolvedScale?.max ?? (isPrimary ? summary.metric_config?.max_score ?? null : null),
        scaleKind: resolvedScale?.kind ?? (isPrimary ? summary.metric_config?.scale_kind : undefined),
        modelCount: count,
        scope: m.scope,
      }
    })
    .filter((m) => m.modelCount > 0)

  const requestedMetricTrim = options.requestedMetric?.trim() || null
  const activeYMetric =
    (requestedMetricTrim
      ? yMetrics.find(
          (m) => m.key === requestedMetricTrim || m.metricId === requestedMetricTrim,
        )
      : null) ??
    yMetrics.find((m) => m.isPrimary) ??
    yMetrics[0] ??
    null

  const normalizeMetricVal = (raw: number, opt: TradeoffYMetricOption): number => {
    if (opt.isNormalized01 && raw > 1 && raw <= 100) {
      return raw / 100
    }
    return raw
  }

  // Determine compatible secondary metrics for Spread Overlay (same direction + same 0-1 scale).
  const spreadSiblings = activeYMetric
    ? yMetrics.filter(
        (m) =>
          m.key !== activeYMetric.key &&
          m.lowerIsBetter === activeYMetric.lowerIsBetter &&
          m.isNormalized01 === activeYMetric.isNormalized01,
      )
    : []

  const points: TradeoffPoint[] = []
  const devCounts = new Map<string, number>()

  if (activeAxis && activeYMetric) {
    for (const row of rows) {
      const xVal = valueForRow(row, activeAxis)
      if (xVal === null || !Number.isFinite(xVal)) continue
      const yRaw = row.values[activeYMetric.key]
      if (typeof yRaw !== "number" || !Number.isFinite(yRaw)) continue

      const yCanon = normalizeMetricVal(yRaw, activeYMetric)
      const valuesByMetric: Record<string, number> = {}
      for (const ym of yMetrics) {
        const v = row.values[ym.key]
        if (typeof v === "number" && Number.isFinite(v)) {
          valuesByMetric[ym.key] = normalizeMetricVal(v, ym)
        }
      }

      const secondaryValues = spreadSiblings
        .filter((s) => valuesByMetric[s.key] !== undefined)
        .map((s) => ({
          key: s.key,
          label: s.label,
          value: valuesByMetric[s.key],
        }))

      const rawSe = row.seByMetric[activeYMetric.key] ?? null
      const ySe =
        rawSe !== null && activeYMetric.isNormalized01 && yRaw > 1 && yRaw <= 100
          ? rawSe / 100
          : rawSe

      devCounts.set(row.developer, (devCounts.get(row.developer) ?? 0) + 1)

      points.push({
        modelId: row.modelId,
        modelName: row.modelName,
        developer: row.developer,
        openWeights: row.openWeights,
        provenance: row.provenance,
        x: xVal,
        xDisplay: formatAxisValue(xVal, activeAxis),
        y: yCanon,
        yRaw,
        ySe,
        paramsBillions: row.paramsBillions,
        releaseDate: row.releaseDate,
        sourceName: row.sourceName,
        secondaryValues,
        valuesByMetric,
      })
    }
  }

  const paretoFrontier =
    activeAxis && activeYMetric && !activeYMetric.directionless
      ? computeParetoFrontier(
          points.map((p) => ({ ...p, id: p.modelId })),
          {
            xLowerIsBetter: activeAxis.lowerIsBetter,
            yLowerIsBetter: activeYMetric.lowerIsBetter,
          },
        )
      : []

  const paretoStepPath =
    activeAxis && activeYMetric
      ? computeParetoStepPath(
          paretoFrontier.map((p) => ({ id: p.modelId, x: p.x, y: p.y })),
          {
            xLowerIsBetter: activeAxis.lowerIsBetter,
            yLowerIsBetter: activeYMetric.lowerIsBetter,
          },
        )
      : []

  const topDevelopers = [...devCounts.entries()]
    .filter(([dev]) => dev && dev !== "Unknown")
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([dev]) => dev)

  const supportsSpreadOverlay =
    spreadSiblings.length > 0 && points.some((p) => p.secondaryValues.length > 0)
  const supportsSmallMultiples = yMetrics.length >= 2

  return {
    evalId: summary.evaluation_id,
    evalName: summary.canonical_display_name || summary.evaluation_name || summary.evaluation_id,
    activeXAxis: activeAxis,
    availableXAxes: availableAxes,
    yMetrics,
    activeYMetric,
    points,
    paretoFrontier,
    paretoStepPath,
    supportsSpreadOverlay,
    supportsSmallMultiples,
    recommendedMode: "pareto",
    topDevelopers,
  }
}

// ---------------------------------------------------------------------------
// Reproducibility setup-item disclosure builder (from CorpusAggregates)
// ---------------------------------------------------------------------------

export function buildReproducibilitySlice(
  block:
    | {
        total_triples: number
        triples_with_reproducibility_gap: number
        reproducibility_gap_rate: number | null
        per_field_missingness: Record<
          string,
          {
            missing_count: number
            missing_rate: number | null
            denominator: "all_triples" | "agentic_only"
            denominator_count: number
          }
        >
      }
    | null
    | undefined,
): ReproducibilitySlice {
  if (!block) {
    return {
      totalTriples: 0,
      triplesWithGap: 0,
      gapRate: 0,
      items: [],
    }
  }

  const items: ReproducibilityItemRow[] = SETUP_ITEMS.map((item) => {
    const entry = block.per_field_missingness?.[item.id]
    const missingRate =
      typeof entry?.missing_rate === "number" && Number.isFinite(entry.missing_rate)
        ? Math.max(0, Math.min(1, entry.missing_rate))
        : 0
    return {
      id: item.id,
      label: setupItemLabel(item.id),
      hint: item.hint,
      missingCount: entry?.missing_count ?? 0,
      missingRate,
      disclosedRate: Math.max(0, 1 - missingRate),
      denominator: entry?.denominator ?? "all_triples",
      denominatorCount: entry?.denominator_count ?? block.total_triples,
    }
  }).sort((a, b) => b.missingRate - a.missingRate)

  return {
    totalTriples: block.total_triples ?? 0,
    triplesWithGap: block.triples_with_reproducibility_gap ?? 0,
    gapRate: block.reproducibility_gap_rate ?? 0,
    items,
  }
}
