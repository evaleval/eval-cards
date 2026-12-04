import type { BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import type {
  BenchmarkEvaluation,
  EvaluationResult,
  ModelEvaluationSummary,
} from "@/lib/benchmark-schema"
import { displayName } from "@/lib/benchmark-names"
import { isAssistedResult } from "@/lib/eval-processing"
import {
  averageReadings,
  formatReading,
  type AverageableReading,
} from "@/lib/headline-readings"
import { normalizeDeveloperName } from "@/lib/known-developers"
import {
  formatBoundedScaleScore,
  normalizeMetricKey,
  normalizeScaleKey,
  resolveMetricScale,
  type CanonicalMetricScale,
} from "@/lib/metric-scales"
import {
  getReadingMetricLabel,
  isDefaultLeadReading,
  isStatedUnitlessReading,
  isStderrMetricSummaryId,
} from "@/lib/metric-selection"
import { formatPlainUnitScore } from "@/lib/overlaps"
import { isPercentUnit, isPhysicalQuantityUnit, isPlainQuantityUnit } from "@/lib/score-scale"
import { humanizeEvaluationId } from "@/lib/utils"

export const COMPARE_SECTION_ORDER = [
  "General",
  "Reasoning",
  "Code",
  "Agentic",
  "Multimodal",
  "Safety",
  "Other",
] as const

export type CompareSection = (typeof COMPARE_SECTION_ORDER)[number]

export interface CompareCellValue {
  /** Raw numeric score (or averaged mean across sources on one scale). */
  score: number
  /** Formatted text obeying canonical metric scale rules (`%`, `0–100`, `1–10`, `-100–100`, unbounded Elo). */
  formatted: string
  /** Resolved canonical scale when known. */
  scale: CanonicalMetricScale | null
  /** Value projected onto a shared comparison scale for best-value detection when comparable. */
  comparableScore: number | null
  /** Key identifying the comparable scale family (must match across cells on a row). */
  comparableScaleKey: string | null
  /** Direction when explicitly known. */
  lowerIsBetter: boolean | null
  /** Number of source readings combined for this model cell. */
  sourceCount: number
  /** Source organization / evaluator label for tooltips. */
  sourceLabel?: string
}

export interface CompareBenchmarkRow {
  key: string
  benchmarkKey: string
  benchmark: string
  metricKey: string
  metric: string
  scaleLabel: string | null
  lowerIsBetter: boolean | null
  section: CompareSection
  values: Record<string, CompareCellValue>
  coverageCount: number
  bestModelIds: string[]
}

export interface CompareBenchmarkSectionGroup {
  section: CompareSection
  rows: CompareBenchmarkRow[]
}

export interface ModelCompareContext {
  modelId: string
  developer: string
  paramsLabel: string
  benchmarksCount: number
  evaluationsCount: number
  coveredBenchmarkNames: string[]
  variantCount: number
  variantLabels: string[]
  scoreSummaryLabel: string
  reproducibilityGapCount: number
  reproducibilityTotal: number
  reproducibilityDisclosurePct: number | null
  latestSourceName: string
  sourceUrl: string | null
  latestTimestamp: string | null
}

export interface ModelComparisonData {
  rows: CompareBenchmarkRow[]
  sections: CompareBenchmarkSectionGroup[]
  sharedCount: number
  contextByModelId: Record<string, ModelCompareContext>
}

/**
 * Resolve the canonical identifier to pass to `/api/model-summary?id=...`.
 *
 * `models_view` (and `/api/model-cards-lite`) emits `route_id` (percent-encoded
 * canonical group id), `model_key` (plain canonical id), `model_id`, and `id`.
 * Preferring `route_id` matches the `/models/[...id]` detail route verbatim and
 * ensures grouped primary & child rows always resolve their exact backend record.
 */
export function resolveModelSummaryLookupId(
  model: Pick<BenchmarkEvaluationCardData, "id" | "route_id" | "model_id"> & {
    model_key?: string | null
  },
): string {
  const candidates = [model.route_id, model.model_key, model.model_id, model.id]
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim()
    }
  }
  return ""
}

function cleanString(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function humanizePlainUnit(unit: string): string {
  const trimmed = unit.trim()
  const lower = trimmed.toLowerCase()
  if (lower === "elo" || lower === "elo_rating" || lower === "elo-rating") return "Elo"
  if (lower === "usd" || lower === "dollars") return "USD"
  if (lower === "tokens_per_second" || lower === "tokens per second") return "tok/s"
  if (lower === "usd_per_1m_tokens") return "USD/1M tok"
  if (lower === "usd_per_trajectory") return "USD/task"
  if (lower === "seconds" || lower === "second") return "s"
  if (lower === "milliseconds" || lower === "millisecond" || lower === "ms") return "ms"
  return trimmed.replace(/_/g, " ")
}

function canonicalCompareMetricKey(rawKey: string | null | undefined, fallbackLabel: string): string {
  const norm = normalizeMetricKey(rawKey) || normalizeMetricKey(fallbackLabel) || "score"
  if (norm === "acc") return "accuracy"
  if (norm === "em") return "exact-match"
  if (norm === "pass-1" || norm === "pass1" || norm === "pass-at-1") return "pass-at-1"
  if (norm === "elo-rating" || norm === "arena-elo") return "elo"
  return norm
}

function extractBenchmarkSlug(ev: BenchmarkEvaluation): string {
  const rawEvalId = cleanString(ev.evaluation_id) ?? cleanString(ev.eval_summary_id) ?? ""
  const decoded = humanizeEvaluationId(rawEvalId)
  const leaf = decoded.includes("/") ? decoded.slice(decoded.lastIndexOf("/") + 1) : decoded
  const preferred =
    cleanString(ev.canonical_display_name) ??
    (decoded.includes("/") ? cleanString(leaf) : null) ??
    cleanString(ev.display_name) ??
    cleanString(ev.benchmark) ??
    leaf
  return normalizeScaleKey(preferred) || normalizeScaleKey(leaf) || "benchmark"
}

function extractBenchmarkDisplayName(ev: BenchmarkEvaluation): string {
  const sourceDatasetName =
    ev.source_data && !Array.isArray(ev.source_data)
      ? cleanString(ev.source_data.dataset_name)
      : null
  const raw =
    cleanString(ev.canonical_display_name) ??
    cleanString(ev.display_name) ??
    cleanString(ev.benchmark) ??
    cleanString(ev.benchmark_leaf_name) ??
    sourceDatasetName ??
    humanizeEvaluationId(ev.evaluation_id)
  if (!raw) return "Benchmark"
  const leaf = raw.includes("/") && !raw.includes(" ") ? raw.slice(raw.lastIndexOf("/") + 1) : raw
  return displayName(leaf)
}

function classifyCompareSection(benchmarkName: string, tags: readonly string[]): CompareSection {
  const tagSet = new Set(tags.map((t) => t.toLowerCase().trim()))
  const lower = benchmarkName.toLowerCase()

  if (
    tagSet.has("agentic") ||
    lower.includes("tau") ||
    lower.includes("swe-bench") ||
    lower.includes("swebench") ||
    lower.includes("browsecomp") ||
    lower.includes("terminal-bench") ||
    lower.includes("terminalbench") ||
    lower.includes("osworld") ||
    lower.includes("agent")
  ) {
    return "Agentic"
  }

  if (
    tagSet.has("software_engineering") ||
    lower.includes("livecodebench") ||
    lower.includes("live code") ||
    lower.includes("humaneval") ||
    lower.includes("mbpp") ||
    lower.includes("codeforces") ||
    lower.includes("frontiercode") ||
    lower.includes("bigcodebench") ||
    lower.includes("coding") ||
    lower.includes("code")
  ) {
    return "Code"
  }

  if (
    tagSet.has("mathematics") ||
    tagSet.has("logical_reasoning") ||
    tagSet.has("applied_reasoning") ||
    tagSet.has("commonsense_reasoning") ||
    lower.includes("aime") ||
    lower.includes("gpqa") ||
    lower.includes("hmmt") ||
    lower.includes("hle") ||
    lower.includes("humanity's last exam") ||
    lower.includes("arc-agi") ||
    lower.includes("math") ||
    lower.includes("reason")
  ) {
    return "Reasoning"
  }

  if (tagSet.has("multimodal") || lower.includes("mmmu") || lower.includes("vision") || lower.includes("vqa")) {
    return "Multimodal"
  }

  if (
    tagSet.has("safety") ||
    tagSet.has("hallucination") ||
    tagSet.has("robustness") ||
    lower.includes("safety") ||
    lower.includes("omniscience") ||
    lower.includes("truthful") ||
    lower.includes("hallucin")
  ) {
    return "Safety"
  }

  if (
    tagSet.has("general") ||
    tagSet.has("knowledge") ||
    tagSet.has("linguistic_core") ||
    tagSet.has("natural_sciences") ||
    tagSet.has("humanities_and_social_sciences") ||
    lower.includes("mmlu") ||
    lower.includes("ifeval") ||
    lower.includes("arena") ||
    lower.includes("mt-bench") ||
    lower.includes("intelligence index")
  ) {
    return "General"
  }

  return "Other"
}

export interface ScoreFormatInput {
  score: number
  benchmarkId?: string | null
  evaluationId?: string | null
  metricId?: string | null
  metricName?: string | null
  unit?: string | null
  declaredMin?: number | null
  declaredMax?: number | null
  lowerIsBetter?: boolean | null
  statedUnitless?: boolean
}

/**
 * Format one numeric score using the authoritative canonical metric scale rules
 * (`lib/metric-scales.ts`).
 *
 * Handles:
 *  - Percentage scales (`[0, 1]` proportion -> `88.4%`, `[0, 100]` percent -> `84.5%`)
 *  - `0–100` composite indices (Artificial Analysis Intelligence/Coding/Math/Agentic Index -> `68.4`, no `%`)
 *  - `1–10` / `0–5` rubric scales (MT-Bench -> `8.72`, MoralBench -> `4.2`, no `%`)
 *  - `-100–100` signed indices (AA-Omniscience, CapArena -> `-12.3`, no `%`)
 *  - Unbounded ratings & physical quantities (Elo -> `1428 Elo`, USD -> `1.25 USD`, no `%`)
 */
export function formatCompareScore(input: ScoreFormatInput): {
  formatted: string
  scale: CanonicalMetricScale | null
  comparableScore: number | null
  comparableScaleKey: string | null
} {
  const { score } = input
  if (!Number.isFinite(score)) {
    return { formatted: "—", scale: null, comparableScore: null, comparableScaleKey: null }
  }

  if (input.statedUnitless && !input.unit) {
    return {
      formatted: formatReading(score, null),
      scale: null,
      comparableScore: score,
      comparableScaleKey: "unitless",
    }
  }

  const resolvedScale = resolveMetricScale({
    benchmarkId: input.benchmarkId,
    evaluationId: input.evaluationId,
    metricId: input.metricId,
    metricName: input.metricName,
    unit: input.unit,
    declaredMin: input.declaredMin,
    declaredMax: input.declaredMax,
    lowerIsBetter: input.lowerIsBetter,
    observedScore: score,
  })

  if (resolvedScale?.kind === "bounded") {
    const formatted = formatBoundedScaleScore(score, resolvedScale)
    if (resolvedScale.displayStyle === "percent") {
      const pctValue = resolvedScale.min === 0 && resolvedScale.max === 1 ? score * 100 : score
      return {
        formatted,
        scale: resolvedScale,
        comparableScore: pctValue,
        comparableScaleKey: "percent",
      }
    }
    const lo = resolvedScale.min ?? "null"
    const hi = resolvedScale.max ?? "null"
    return {
      formatted,
      scale: resolvedScale,
      comparableScore: score,
      comparableScaleKey: `bounded:${lo}:${hi}:${resolvedScale.displayStyle ?? "plain"}`,
    }
  }

  if (resolvedScale?.kind === "unbounded") {
    const rawUnit = resolvedScale.unit ?? input.unit ?? null
    const displayUnit = rawUnit ? humanizePlainUnit(rawUnit) : null
    const formatted = displayUnit
      ? formatPlainUnitScore(score, displayUnit)
      : Math.abs(score) >= 100
        ? score.toFixed(0)
        : Number(score.toFixed(2)).toString()
    return {
      formatted,
      scale: resolvedScale,
      comparableScore: score,
      comparableScaleKey: `unbounded:${(rawUnit ?? "plain").toLowerCase()}`,
    }
  }

  const unitNorm = (input.unit ?? "").trim().toLowerCase()
  if (unitNorm === "proportion") {
    const pct = score > 1.0001 && score <= 100.0001 ? score : score * 100
    return {
      formatted: `${pct.toFixed(1)}%`,
      scale: null,
      comparableScore: pct,
      comparableScaleKey: "percent",
    }
  }
  if (isPercentUnit(unitNorm)) {
    return {
      formatted: `${score.toFixed(1)}%`,
      scale: null,
      comparableScore: score,
      comparableScaleKey: "percent",
    }
  }
  if (
    input.unit &&
    (isPhysicalQuantityUnit(unitNorm) || (isPlainQuantityUnit(unitNorm) && Math.abs(score) > 1.5))
  ) {
    const displayUnit = humanizePlainUnit(input.unit)
    return {
      formatted: formatPlainUnitScore(score, displayUnit),
      scale: null,
      comparableScore: score,
      comparableScaleKey: `plain:${unitNorm}`,
    }
  }

  return {
    formatted: formatReading(score, input.unit),
    scale: null,
    comparableScore: score,
    comparableScaleKey: `raw:${unitNorm || "none"}`,
  }
}

function deriveScaleLabel(
  scale: CanonicalMetricScale | null,
  lowerIsBetter: boolean | null,
): string | null {
  const parts: string[] = []
  if (scale) {
    if (scale.kind === "unbounded") {
      parts.push(scale.label)
    } else if (scale.displayStyle !== "percent") {
      parts.push(scale.label)
    }
  }
  if (lowerIsBetter === true) {
    parts.push("lower is better")
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

function deduplicateEvaluations(summary: ModelEvaluationSummary): BenchmarkEvaluation[] {
  const unique: BenchmarkEvaluation[] = []
  const seenRefs = new Set<BenchmarkEvaluation>()
  const seenKeys = new Set<string>()

  const pushEval = (ev: BenchmarkEvaluation) => {
    if (!ev || seenRefs.has(ev)) return
    seenRefs.add(ev)
    const first = ev.evaluation_results?.[0]
    const sig = [
      ev.evaluation_id ?? "",
      ev.eval_summary_id ?? "",
      ev.retrieved_timestamp ?? "",
      first?.metric_summary_id ?? first?.metric_key ?? first?.evaluation_name ?? "",
      first?.split ?? "",
      first?.score_details?.score ?? "",
    ].join("|")
    if (seenKeys.has(sig)) return
    seenKeys.add(sig)
    unique.push(ev)
  }

  for (const list of Object.values(summary.evaluations_by_tag ?? {})) {
    if (!Array.isArray(list)) continue
    for (const ev of list) pushEval(ev)
  }

  if (unique.length === 0 && Array.isArray(summary.variants)) {
    for (const variant of summary.variants) {
      for (const list of Object.values(variant.evaluations_by_tag ?? {})) {
        if (!Array.isArray(list)) continue
        for (const ev of list) pushEval(ev)
      }
    }
  }

  return unique
}

interface RawCandidateReading {
  evaluation: BenchmarkEvaluation
  result: EvaluationResult
  benchmarkKey: string
  benchmarkName: string
  metricKey: string
  metricLabel: string
  tags: string[]
  assisted: boolean
  isLead: boolean
}

function timestampMs(ts: string | null | undefined): number {
  if (!ts) return 0
  const numeric = Number(ts)
  if (!Number.isNaN(numeric) && !ts.includes("-")) {
    return numeric > 1_000_000_000_000 ? numeric : numeric * 1000
  }
  const parsed = new Date(ts).getTime()
  return Number.isNaN(parsed) ? 0 : parsed
}

function readingPriority(candidate: RawCandidateReading): number {
  let score = 0
  if (!candidate.assisted) score += 1000
  if (candidate.isLead) score += 500
  if (candidate.result.is_verified_evaluator) score += 200
  if (candidate.evaluation.source_metadata?.evaluator_relationship === "third_party") score += 100
  return score
}

function collapseModelReadings(candidates: RawCandidateReading[]): CompareCellValue {
  // Prefer non-assisted readings whenever any exist for this (benchmark, metric).
  const nonAssisted = candidates.filter((c) => !c.assisted)
  const pool = nonAssisted.length > 0 ? nonAssisted : candidates

  const sorted = [...pool].sort((a, b) => {
    const priDiff = readingPriority(b) - readingPriority(a)
    if (priDiff !== 0) return priDiff
    return timestampMs(b.result.evaluation_timestamp || b.evaluation.retrieved_timestamp) -
      timestampMs(a.result.evaluation_timestamp || a.evaluation.retrieved_timestamp)
  })

  const rep = sorted[0]
  const repConfig = rep.result.metric_config
  const lowerIsBetter =
    typeof repConfig?.lower_is_better === "boolean" ? repConfig.lower_is_better : null
  const statedUnitless = isStatedUnitlessReading(rep.result, rep.evaluation)
  const sourceNames = Array.from(
    new Set(
      sorted
        .map(
          (c) =>
            cleanString(c.evaluation.source_metadata?.source_organization_name) ??
            cleanString(c.evaluation.source_metadata?.source_name) ??
            cleanString(c.evaluation.composite_slug),
        )
        .filter((s): s is string => Boolean(s)),
    ),
  )
  const sourceLabel =
    sourceNames.length > 0
      ? sourceNames.slice(0, 3).join(", ") + (sourceNames.length > 3 ? ` +${sourceNames.length - 3}` : "")
      : undefined

  // If multiple sources report the exact same (benchmark, metric), average them
  // only when `averageReadings` confirms they sit on one commensurable scale.
  if (sorted.length > 1) {
    const averageableInputs: AverageableReading[] = sorted.map((c) => ({
      metricKey: c.result.metric_key || c.metricKey,
      lowerIsBetter: c.result.metric_config?.lower_is_better,
      split: c.result.split,
      unit: c.result.metric_config?.unit,
      score: c.result.score_details.score,
      scoreCanonical: c.result.score_canonical,
      scaleConversion: c.result.scale_conversion,
      canonicalMinScore: c.result.metric_config?.min_score,
      canonicalMaxScore: c.result.metric_config?.max_score,
    }))
    const averaged = averageReadings(averageableInputs)
    if (averaged && Number.isFinite(averaged.mean)) {
      const sameUnit =
        new Set(sorted.map((c) => (c.result.metric_config?.unit ?? "").trim().toLowerCase())).size === 1
      const avgUnit = averaged.unit ?? repConfig?.unit
      const declaredMin =
        !sameUnit && avgUnit === "percent"
          ? 0
          : !sameUnit && avgUnit === "proportion"
            ? 0
            : repConfig?.min_score
      const declaredMax =
        !sameUnit && avgUnit === "percent"
          ? 100
          : !sameUnit && avgUnit === "proportion"
            ? 1
            : repConfig?.max_score

      const formattedResult = formatCompareScore({
        score: averaged.mean,
        benchmarkId: rep.benchmarkKey,
        evaluationId: rep.evaluation.evaluation_id,
        metricId: rep.result.metric_key ?? rep.metricKey,
        metricName: rep.metricLabel,
        unit: avgUnit,
        declaredMin,
        declaredMax,
        lowerIsBetter,
        statedUnitless,
      })

      return {
        score: averaged.mean,
        formatted: formattedResult.formatted,
        scale: formattedResult.scale,
        comparableScore: formattedResult.comparableScore,
        comparableScaleKey: formattedResult.comparableScaleKey,
        lowerIsBetter: formattedResult.scale?.lowerIsBetter ?? lowerIsBetter,
        sourceCount: sorted.length,
        sourceLabel,
      }
    }
  }

  const formattedResult = formatCompareScore({
    score: rep.result.score_details.score,
    benchmarkId: rep.benchmarkKey,
    evaluationId: rep.evaluation.evaluation_id,
    metricId: rep.result.metric_key ?? rep.metricKey,
    metricName: rep.metricLabel,
    unit: repConfig?.unit,
    declaredMin: repConfig?.min_score,
    declaredMax: repConfig?.max_score,
    lowerIsBetter,
    statedUnitless,
  })

  return {
    score: rep.result.score_details.score,
    formatted: formattedResult.formatted,
    scale: formattedResult.scale,
    comparableScore: formattedResult.comparableScore,
    comparableScaleKey: formattedResult.comparableScaleKey,
    lowerIsBetter: formattedResult.scale?.lowerIsBetter ?? lowerIsBetter,
    sourceCount: 1,
    sourceLabel,
  }
}

export function formatCompareParams(
  model: BenchmarkEvaluationCardData,
  summary?: ModelEvaluationSummary | null,
): string {
  const fromCard = model.params_billions
  const fromSummaryRaw = summary?.model_info?.additional_details?.params_billions
  const fromSummary =
    typeof fromSummaryRaw === "number" && Number.isFinite(fromSummaryRaw) ? fromSummaryRaw : null
  const numericParams =
    fromCard != null && Number.isFinite(fromCard) ? fromCard : fromSummary

  if (numericParams != null && numericParams > 0) {
    if (numericParams >= 1000) return `${(numericParams / 1000).toFixed(1)}T`
    if (numericParams >= 100) return `${Math.round(numericParams)}B`
    if (numericParams >= 10) return `${numericParams.toFixed(0)}B`
    if (numericParams >= 1) return `${numericParams.toFixed(1)}B`
    return `${Math.round(numericParams * 1000)}M`
  }

  const textParams =
    cleanString(model.params) ?? cleanString(summary?.model_info?.parameter_count)
  if (textParams && textParams.toLowerCase() !== "not specified") {
    return textParams
  }

  const sizeTokens = Array.from((model.model_name ?? "").matchAll(/\b(\d+(?:\.\d+)?)\s*([bm])\b/gi))
  if (sizeTokens.length > 0) {
    const last = sizeTokens[sizeTokens.length - 1]
    const val = Number(last[1])
    if (Number.isFinite(val)) {
      const unit = last[2].toLowerCase()
      const billions = unit === "b" ? val : val / 1000
      if (billions >= 100) return `${Math.round(billions)}B`
      if (billions >= 1) return `${billions.toFixed(1)}B`
      return `${Math.round(billions * 1000)}M`
    }
  }

  return "Not reported"
}

function buildScoreSummaryLabel(
  cells: readonly CompareCellValue[],
  fallbackSummary?: BenchmarkEvaluationCardData["score_summary"],
): string {
  if (cells.length === 0) {
    if (fallbackSummary && fallbackSummary.count > 0) {
      const formatFallback = (v: number) =>
        v >= 0 && v <= 1 ? `${(v * 100).toFixed(1)}%` : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)
      return `${formatFallback(fallbackSummary.min)} – ${formatFallback(fallbackSummary.max)} across ${fallbackSummary.count} surfaced score${fallbackSummary.count === 1 ? "" : "s"}`
    }
    return "No surfaced scores"
  }

  const percentScores: number[] = []
  let otherCount = 0
  for (const cell of cells) {
    if (cell.comparableScaleKey === "percent" && cell.comparableScore != null && Number.isFinite(cell.comparableScore)) {
      percentScores.push(cell.comparableScore)
    } else {
      otherCount += 1
    }
  }

  if (percentScores.length > 0) {
    const min = Math.min(...percentScores)
    const max = Math.max(...percentScores)
    const base = `${min.toFixed(1)}% – ${max.toFixed(1)}% across ${percentScores.length} %-scale benchmark${percentScores.length === 1 ? "" : "s"}`
    return otherCount > 0
      ? `${base} · +${otherCount} index/unbounded`
      : base
  }

  // Model only has non-percentage metrics (e.g. Elo or 0–100 indices).
  const byScale = new Map<string, CompareCellValue[]>()
  for (const cell of cells) {
    const k = cell.comparableScaleKey ?? "other"
    const arr = byScale.get(k) ?? []
    arr.push(cell)
    byScale.set(k, arr)
  }
  const primaryGroup = [...byScale.values()].sort((a, b) => b.length - a.length)[0]
  if (primaryGroup && primaryGroup.length > 0) {
    const sortedByVal = [...primaryGroup].sort((a, b) => a.score - b.score)
    const lo = sortedByVal[0].formatted
    const hi = sortedByVal[sortedByVal.length - 1].formatted
    if (primaryGroup.length === 1) {
      return `${lo} (${cells.length} surfaced benchmark${cells.length === 1 ? "" : "s"})`
    }
    return `${lo} – ${hi} across ${cells.length} surfaced benchmark${cells.length === 1 ? "" : "s"}`
  }

  return `${cells.length} surfaced score${cells.length === 1 ? "" : "s"}`
}

/**
 * Build structured side-by-side comparison rows, section groups, shared count,
 * and `Dive deeper` context rows for the selected models from their on-demand
 * `/api/model-summary` payloads (with graceful fallback to `model.top_scores`).
 */
export function buildModelComparisonData(
  models: readonly BenchmarkEvaluationCardData[],
  summariesByModelId: Readonly<Record<string, ModelEvaluationSummary | undefined>>,
): ModelComparisonData {
  interface MutableRow {
    key: string
    benchmarkKey: string
    benchmark: string
    metricKey: string
    metric: string
    tags: Set<string>
    values: Record<string, CompareCellValue>
    firstSeenOrder: number
  }

  const rowMap = new Map<string, MutableRow>()
  const contextByModelId: Record<string, ModelCompareContext> = {}
  let seenCounter = 0

  for (const model of models) {
    const summary = summariesByModelId[model.id]
    const perModelCells: CompareCellValue[] = []
    const coveredBenchmarkNames = new Set<string>()
    let firstSourceUrl: string | null = null

    if (summary) {
      const allUnique = deduplicateEvaluations(summary)
      const nonSlice = allUnique.filter((ev) => !ev.is_slice)
      const activeEvals = nonSlice.length > 0 ? nonSlice : allUnique

      // Group all candidate readings for this model by (benchmarkKey, metricKey)
      // so multiple sources reporting the same benchmark collapse cleanly into one cell.
      const modelBuckets = new Map<string, RawCandidateReading[]>()

      for (const ev of activeEvals) {
        if (!firstSourceUrl) {
          firstSourceUrl =
            cleanString(ev.source_record_url) ??
            cleanString(ev.eee_record_url) ??
            cleanString(summary.model_info?.model_url) ??
            null
        }

        const finiteResults = (ev.evaluation_results ?? []).filter(
          (r) =>
            !isStderrMetricSummaryId(r.metric_summary_id) &&
            Number.isFinite(r.score_details?.score),
        )
        if (finiteResults.length === 0) continue

        const leadResults = finiteResults.filter((r) =>
          isDefaultLeadReading(r, ev.primary_metric_id),
        )
        const selectedResults = leadResults.length > 0 ? leadResults : finiteResults

        const benchmarkKey = extractBenchmarkSlug(ev)
        const benchmarkName = extractBenchmarkDisplayName(ev)
        const tags = Array.isArray(ev.derived_tags) ? ev.derived_tags : []
        const assisted = isAssistedResult(ev.protocol_condition)

        coveredBenchmarkNames.add(benchmarkName)

        for (const result of selectedResults) {
          const metricLabel = getReadingMetricLabel(result)
          const metricKey = canonicalCompareMetricKey(result.metric_key, metricLabel)
          const bucketKey = `${benchmarkKey}::${metricKey}`
          let bucket = modelBuckets.get(bucketKey)
          if (!bucket) {
            bucket = []
            modelBuckets.set(bucketKey, bucket)
          }
          bucket.push({
            evaluation: ev,
            result,
            benchmarkKey,
            benchmarkName,
            metricKey,
            metricLabel,
            tags,
            assisted,
            isLead: isDefaultLeadReading(result, ev.primary_metric_id),
          })
        }
      }

      // If an evaluation had both lead-metric rows and non-lead-metric rows across
      // separate BenchmarkEvaluation records (one row per metric in eval_results_view),
      // drop non-lead rows for any benchmark that already has at least one lead row.
      const benchmarksWithLead = new Set<string>()
      for (const bucket of modelBuckets.values()) {
        if (bucket.some((c) => c.isLead)) {
          benchmarksWithLead.add(bucket[0].benchmarkKey)
        }
      }

      for (const [bucketKey, bucket] of modelBuckets.entries()) {
        const hasLeadForBenchmark = benchmarksWithLead.has(bucket[0].benchmarkKey)
        const filteredBucket = hasLeadForBenchmark
          ? bucket.filter((c) => c.isLead)
          : bucket
        if (filteredBucket.length === 0) continue

        const cell = collapseModelReadings(filteredBucket)
        perModelCells.push(cell)

        const rep = filteredBucket[0]
        let row = rowMap.get(bucketKey)
        if (!row) {
          row = {
            key: bucketKey,
            benchmarkKey: rep.benchmarkKey,
            benchmark: rep.benchmarkName,
            metricKey: rep.metricKey,
            metric: rep.metricLabel,
            tags: new Set(rep.tags),
            values: {},
            firstSeenOrder: seenCounter++,
          }
          rowMap.set(bucketKey, row)
        } else {
          for (const tag of rep.tags) row.tags.add(tag)
        }
        row.values[model.id] = cell
      }
    } else if (Array.isArray(model.top_scores) && model.top_scores.length > 0) {
      // Backwards-compatible fallback when a caller supplies full card data without fetching summaries.
      for (const entry of model.top_scores) {
        if (!Number.isFinite(entry.score)) continue
        const benchmarkKey = normalizeScaleKey(entry.benchmark) || "benchmark"
        const benchmarkName = displayName(entry.benchmark)
        const metricLabel = entry.metric || "Score"
        const metricKey = canonicalCompareMetricKey(entry.metric, metricLabel)
        const bucketKey = `${benchmarkKey}::${metricKey}`

        coveredBenchmarkNames.add(benchmarkName)

        const formattedResult = formatCompareScore({
          score: entry.score,
          benchmarkId: benchmarkKey,
          metricId: metricKey,
          metricName: metricLabel,
          unit: entry.unit,
        })
        const cell: CompareCellValue = {
          score: entry.score,
          formatted: formattedResult.formatted,
          scale: formattedResult.scale,
          comparableScore: formattedResult.comparableScore,
          comparableScaleKey: formattedResult.comparableScaleKey,
          lowerIsBetter: formattedResult.scale?.lowerIsBetter ?? null,
          sourceCount: 1,
        }
        perModelCells.push(cell)

        let row = rowMap.get(bucketKey)
        if (!row) {
          row = {
            key: bucketKey,
            benchmarkKey,
            benchmark: benchmarkName,
            metricKey,
            metric: metricLabel,
            tags: new Set<string>(),
            values: {},
            firstSeenOrder: seenCounter++,
          }
          rowMap.set(bucketKey, row)
        }
        row.values[model.id] = cell
      }
    }

    for (const fallbackName of model.benchmark_names ?? []) {
      if (fallbackName) coveredBenchmarkNames.add(displayName(fallbackName))
    }

    const repro = summary?.reproducibility_summary ?? model.reproducibility_summary
    const populatedAvg = repro?.populated_ratio_avg
    const reproDisclosurePct =
      typeof populatedAvg === "number" && Number.isFinite(populatedAvg)
        ? Math.round(Math.max(0, Math.min(1, populatedAvg)) * 100)
        : null

    const variantLabels = Array.from(
      new Set(
        (summary?.variants ?? [])
          .map((v) => cleanString(v.variant_label) ?? cleanString(v.variant_display_name))
          .filter((v): v is string => Boolean(v)),
      ),
    )

    const resolvedBenchmarksCount = Math.max(
      model.benchmarks_count ?? 0,
      coveredBenchmarkNames.size,
    )
    const resolvedEvaluationsCount = Math.max(
      model.evaluations_count ?? 0,
      summary?.total_evaluations ?? 0,
    )

    contextByModelId[model.id] = {
      modelId: model.id,
      developer: normalizeDeveloperName(model.developer) || model.developer?.trim() || "Unknown developer",
      paramsLabel: formatCompareParams(model, summary),
      benchmarksCount: resolvedBenchmarksCount,
      evaluationsCount: resolvedEvaluationsCount,
      coveredBenchmarkNames: Array.from(coveredBenchmarkNames),
      variantCount: Math.max(model.variant_count || 0, summary?.variants?.length || 0, 1),
      variantLabels,
      scoreSummaryLabel: buildScoreSummaryLabel(perModelCells, model.score_summary),
      reproducibilityGapCount: repro?.has_reproducibility_gap_count ?? 0,
      reproducibilityTotal: repro?.results_total ?? resolvedEvaluationsCount,
      reproducibilityDisclosurePct: reproDisclosurePct,
      latestSourceName:
        cleanString(model.latest_source_name) ??
        `${resolvedBenchmarksCount} benchmark${resolvedBenchmarksCount === 1 ? "" : "s"} summarized`,
      sourceUrl: firstSourceUrl ?? model.source_urls?.[0] ?? cleanString(model.model_url) ?? null,
      latestTimestamp: cleanString(summary?.last_updated) ?? cleanString(model.latest_timestamp) ?? null,
    }
  }

  const rows: CompareBenchmarkRow[] = Array.from(rowMap.values()).map((row) => {
    const entries = Object.entries(row.values)
    const repCell = entries[0]?.[1]
    const resolvedScale = entries.map(([, c]) => c.scale).find(Boolean) ?? null

    // Direction only when every populated cell agrees on lowerIsBetter.
    const directions = new Set(
      entries
        .map(([, c]) => c.lowerIsBetter)
        .filter((d): d is boolean => typeof d === "boolean"),
    )
    const lowerIsBetter = directions.size === 1 ? [...directions][0] : null

    // Best-model highlight only when direction is known, >=2 models have values,
    // and all populated cells sit on the exact same comparable scale.
    let bestModelIds: string[] = []
    if (lowerIsBetter !== null && entries.length >= 2) {
      const scaleKeys = new Set(entries.map(([, c]) => c.comparableScaleKey))
      const allFinite = entries.every(([, c]) => c.comparableScore != null && Number.isFinite(c.comparableScore))
      if (scaleKeys.size === 1 && !scaleKeys.has(null) && allFinite) {
        const scored = entries.map(([id, c]) => ({ id, val: c.comparableScore! }))
        const bestVal = lowerIsBetter
          ? Math.min(...scored.map((s) => s.val))
          : Math.max(...scored.map((s) => s.val))
        const worstVal = lowerIsBetter
          ? Math.max(...scored.map((s) => s.val))
          : Math.min(...scored.map((s) => s.val))
        if (Math.abs(bestVal - worstVal) > 1e-6) {
          bestModelIds = scored
            .filter((s) => Math.abs(s.val - bestVal) <= 1e-6)
            .map((s) => s.id)
        }
      }
    }

    return {
      key: row.key,
      benchmarkKey: row.benchmarkKey,
      benchmark: row.benchmark,
      metricKey: row.metricKey,
      metric: row.metric,
      scaleLabel: deriveScaleLabel(resolvedScale ?? repCell?.scale ?? null, lowerIsBetter),
      lowerIsBetter,
      section: classifyCompareSection(row.benchmark, Array.from(row.tags)),
      values: row.values,
      coverageCount: entries.length,
      bestModelIds,
    }
  })

  // Sort within each section: most-shared benchmarks first, then alphabetically.
  rows.sort((a, b) => {
    const sectionDiff =
      COMPARE_SECTION_ORDER.indexOf(a.section) - COMPARE_SECTION_ORDER.indexOf(b.section)
    if (sectionDiff !== 0) return sectionDiff
    const coverageDiff = b.coverageCount - a.coverageCount
    if (coverageDiff !== 0) return coverageDiff
    const nameDiff = a.benchmark.localeCompare(b.benchmark)
    if (nameDiff !== 0) return nameDiff
    return a.metric.localeCompare(b.metric)
  })

  const sections: CompareBenchmarkSectionGroup[] = COMPARE_SECTION_ORDER.map((section) => ({
    section,
    rows: rows.filter((row) => row.section === section),
  })).filter((group) => group.rows.length > 0)

  const sharedCount =
    models.length > 0
      ? rows.filter((row) => row.coverageCount === models.length).length
      : 0

  return {
    rows,
    sections,
    sharedCount,
    contextByModelId,
  }
}
