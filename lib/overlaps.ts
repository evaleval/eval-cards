// Cross-suite overlaps data layer for the model detail page.
//
// Builds one row per canonical benchmark from two populations:
//   (a) `benchmark_index[]` entries (already pre-filtered by `cleanHierarchy`
//       to canonicals appearing in ≥2 distinct families), resolving this
//       model's score in each appearance via `comparisonIndex`;
//   (b) the model's own summary benchmark groups for benchmarks that have no
//       benchmark_index entry (single family globally), merged in as
//       one-appearance rows when not already represented.
// A benchmark gets one row per measurement: sources are listed together only
// when their readings are one measurement (`averageable` in
// lib/headline-readings), and a source whose reading is not gets a row of
// its own. A source that reports a benchmark only through its parts stands
// in one row of its own, with no number.
// A row computes no number of its own. It leads with one published reading
// (`appearances[0]`) and lists the others: the model's cell on the
// benchmark's merged board when the row holds that reading, else the one the
// same rule picks among the row's readings (`compareLeadOrder`).

import type {
  BenchmarkIndexEntry,
  ComparisonIndex,
  ComparisonMetricEntry,
  ComparisonScoreEntry,
  RowAnnotations,
  ScaleConversion,
} from "./backend-artifacts"
import {
  formatBoundedScaleScore,
  resolveMetricScale,
  type MetricScaleDisplayStyle,
  type MetricScaleKind,
} from "./metric-scales"
import { isPercentUnit, isPhysicalQuantityUnit, isPlainQuantityUnit } from "./score-scale"
import {
  averageable,
  formatReading,
  onOneScale,
  type AverageableReading,
} from "./headline-readings"
import { getComparisonMetricKey } from "./metric-selection"

export type OverlapSourceKind = "comparison-index" | "summary"

/** One part of a benchmark a source reports only through its parts. */
export interface OverlapPart {
  evalSummaryId: string
  name: string
  metricName: string
  score: number
  displayScore: string
  unit: string | null
  statedUnitless?: boolean
  /** The model's rank on the part's own lead reading. */
  rank: { position: number; total: number } | null
}

export interface OverlapAppearance {
  familyKey: string
  familyName: string
  /** Empty on an appearance made of parts; see `parts`. */
  evalSummaryId: string
  metricSummaryId: string
  metricName: string
  /** The reading's metric id and direction; null on parts that are not one metric. */
  metricKey: string | null
  lowerIsBetter: boolean
  split: string | null
  /** NaN on an appearance made of parts. */
  score: number
  displayScore: string
  unit: string | null
  statedUnitless?: boolean
  /** The model's rank on this reading's own metric; null when the pipeline
   *  did not rank it or the appearance is made of parts. */
  rank?: { position: number; total: number } | null
  /** Set when the source reports the benchmark only through its parts,
   *  each listed with its own reading; the appearance has no number. */
  parts?: OverlapPart[]
  /** The benchmark's parts the source also reports beside its own eval:
   *  listed under the appearance, never in its number. */
  ownEvalParts?: OverlapPart[]
  temperature?: number | null
  maxTokens?: number | null
  /** The study this appearance was reported under, the run's own protocol
   *  settings, and the benchmark family the study's rows sit under.
   *  Distinct from `maxTokens`, which is the generic generation argument:
   *  a study's token budget is a different quantity and is read through
   *  the study's own declared axes. */
  collectionId?: string | null
  protocolCondition?: string | null
  studyFamilyKey?: string | null
  annotations?: RowAnnotations | null
  /** "comparison-index" appearances have a per-eval leaderboard to link to;
   *  "summary" appearances come from the model's own result rows and don't. */
  sourceKind: OverlapSourceKind
  /** Producer canonical-scale fields off the comparison-index score cell
   *  (spec F5); undefined on old snapshots and summary-sourced appearances. */
  scoreCanonical?: number | null
  scaleConversion?: ScaleConversion | null
  /** Registry bounds off the owning metric entry (the scale
   *  `scoreCanonical` sits on); undefined pre-stamp / summary-sourced. */
  canonicalMinScore?: number | null
  canonicalMaxScore?: number | null
  /** The reading's source and benchmark, off its comparison-index eval;
   *  undefined on summary-sourced appearances and on parts. */
  compositeSlug?: string | null
  benchmarkId?: string | null
}

export interface OverlapRow {
  /** Unique per row; a benchmark with several measurements has several rows. */
  rowKey: string
  canonicalKey: string
  canonicalDisplayName: string
  /** The lead reading first: the row's number, metric, source and rank are
   *  that reading's. */
  appearances: OverlapAppearance[]
  /** True when the lead is the model's cell on the benchmark's merged board
   *  in the comparison index (the backend's one reading for the model). */
  leadIsMergedCell?: boolean
  /** The lowest and highest of the row's readings, on the row's scale. */
  min: number
  max: number
  /** Tagged 0-1 (proportion) vs 0-100 (percent) — drives display. */
  isPercentScale: boolean
  /** Set when every appearance shares a plain-quantity unit (Elo points,
   *  latency, cost…): scores are raw quantities in that unit and must never
   *  be %-formatted or ×100-harmonised. Null → percent-family display. */
  plainUnit: string | null
  /** True when every appearance is a stated-unitless secondary metric (e.g.
   *  signed bias score, word count): display raw numbers, never %. */
  statedUnitless?: boolean
  /** Authoritative resolved scale metadata when known (e.g. 0–100 AA Index,
   *  1–10 MT-Bench, -100–100 AA Omniscience, or explicitly unbounded Elo). */
  scaleMin?: number | null
  scaleMax?: number | null
  scaleKind?: MetricScaleKind
  scaleDisplayStyle?: MetricScaleDisplayStyle
}

/** One of the current model's own result rows, keyed by eval_summary_id.
 *  Used to backfill generation params / annotations onto comparison-index
 *  appearances whose score cells don't carry them (pre-regen snapshots). */
export interface OverlapSummaryJoinRow {
  evalSummaryId: string
  temperature: number | null
  maxTokens: number | null
  collectionId?: string | null
  protocolCondition?: string | null
  studyFamilyKey?: string | null
  annotations: RowAnnotations | null
}

/** A benchmark group from the model's own summary payload — the merge input
 *  for benchmarks without a benchmark_index entry. Carries the group's
 *  number (its own eval's lead reading, or its parts) plus every variant
 *  eval_summary_id so the merge can skip anything already represented. */
export interface OverlapSummaryCandidate {
  groupKey: string
  displayName: string
  /** Every eval of the group, to tell which are already shown. */
  evalSummaryIds: string[]
  /** The eval whose reading `score` is; absent on parts. */
  evalSummaryId?: string
  /** Row key when the candidate is one of several rows of its group. */
  rowKey?: string
  familyKey: string
  familyName: string
  /** NaN for parts. */
  score: number
  unit: string | null
  statedUnitless?: boolean
  metricSummaryId: string
  metricName: string
  metricKey: string | null
  lowerIsBetter: boolean
  split: string | null
  /** The own eval's lead reading's rank; absent on parts. */
  rank?: { position: number; total: number } | null
  /** Set when the group has no eval of its own; it has no number. */
  parts?: Array<Omit<OverlapPart, "displayScore">>
  /** The group's parts beside its own eval, listed under its reading. */
  ownEvalParts?: Array<Omit<OverlapPart, "displayScore">>
  temperature: number | null
  maxTokens: number | null
  collectionId?: string | null
  protocolCondition?: string | null
  studyFamilyKey?: string | null
  annotations: RowAnnotations | null
}

export interface BuildOverlapRowsInput {
  benchmarkIndex: BenchmarkIndexEntry[] | null | undefined
  comparisonIndex: ComparisonIndex | null | undefined
  currentModelRouteId: string
  currentModelIdentityKeys: Set<string>
  familyDisplayByKey: Map<string, string>
  /** eval_summary_id -> the reading the model's row for that eval leads
   *  with (`EvaluationResult.is_lead_metric`). An eval the model has no row
   *  on has no entry and contributes no appearance. */
  leadReadings: Map<string, OverlapLeadReading>
  summaryCandidates?: OverlapSummaryCandidate[]
  summaryJoinRows?: OverlapSummaryJoinRow[]
}

/** The model's lead reading on one eval, as the overlaps builder needs it. */
export interface OverlapLeadReading {
  metricSummaryId: string
  split: string | null
  rank: { position: number; total: number } | null
  statedUnitless?: boolean
}

export function formatPlainUnitScore(score: number, unit: string): string {
  const a = Math.abs(score)
  const v =
    a >= 100
      ? score.toFixed(0)
      : a >= 10
        ? score.toFixed(1)
        : a >= 0.1 || a === 0
          ? score.toFixed(2)
          : // Sub-0.1 physical quantities (per-task USD costs) must not
            // floor to "0.00" — keep two significant digits instead.
            score.toPrecision(2)
  return `${v} ${unit}`
}

/** The plain-display decision for one (score, unit) pair — see the trust
 *  classes on isPhysicalQuantityUnit/isPlainQuantityUnit: physical units
 *  are trusted at any magnitude, ambiguous score-like units only when the
 *  value sits outside fraction range. Null → percent-family display. */
function plainUnitFor(score: number, unit: string | null): string | null {
  if (!unit) return null
  if (isPhysicalQuantityUnit(unit)) return unit
  if (isPlainQuantityUnit(unit) && Math.abs(score) > 1.5) return unit
  return null
}

function formatHeuristicPercent(score: number, unit: string | null): string {
  const plain = plainUnitFor(score, unit)
  if (plain) return formatPlainUnitScore(score, plain)
  return isPercentUnit(unit) || score > 1.5
    ? `${score.toFixed(1)}%`
    : `${(score * 100).toFixed(1)}%`
}

function formatScalePercent(score: number, isPercentScale: boolean): string {
  return isPercentScale ? `${score.toFixed(1)}%` : `${(score * 100).toFixed(1)}%`
}

function readingOf(c: OverlapAppearance): AverageableReading {
  return {
    metricKey: c.metricKey,
    lowerIsBetter: c.lowerIsBetter,
    split: c.split,
    unit: c.unit,
    score: c.score,
    scoreCanonical: c.scoreCanonical,
    scaleConversion: c.scaleConversion,
    canonicalMinScore: c.canonicalMinScore,
    canonicalMaxScore: c.canonicalMaxScore,
  }
}

/** The names of the metrics a set of parts is reported on, in order. */
function partsMetricName(parts: Array<{ metricName: string }>): string {
  return Array.from(new Set(parts.map((part) => part.metricName).filter(Boolean))).join(", ")
}

export type LeadOrderReading = Pick<
  OverlapAppearance,
  | "score"
  | "scoreCanonical"
  | "scaleConversion"
  | "lowerIsBetter"
  | "compositeSlug"
  | "protocolCondition"
  | "evalSummaryId"
  | "parts"
  | "metricSummaryId"
>

/**
 * The order of a row's readings, lead first. It is the rule the backend uses
 * to pick a model's one reading on a merged benchmark board
 * (`comparison_scores.source_composite_slug`): flagged readings last, then
 * readings it could not put on the metric's scale (`no_bounds`), then the best
 * canonical score in the metric's direction (`lower_is_better`), ties by
 * composite slug and protocol condition. A row's readings are one metric with
 * one direction, so the order applies within a row; when not every reading
 * has a canonical score it compares them on the row's one scale. A reading
 * with no number (parts) comes last; remaining ties go by evaluation id.
 * The compare dialog orders a cell's readings with it too.
 */
export function compareLeadOrder<T extends LeadOrderReading>(readings: T[]) {
  const canonical = readings.every((a) => a.scoreCanonical != null && Number.isFinite(a.scoreCanonical))
  const valueOf = (a: T) => (canonical ? (a.scoreCanonical as number) : a.score)
  const tierOf = (a: T) =>
    a.scaleConversion === "flagged" ? 2 : a.scaleConversion === "no_bounds" ? 1 : 0
  const idOf = (a: T) => a.evalSummaryId || (a.parts ?? []).map((p) => p.evalSummaryId).join(",")
  const byText = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
  return (a: T, b: T) => {
    const va = valueOf(a)
    const vb = valueOf(b)
    if (Number.isFinite(va) !== Number.isFinite(vb)) return Number.isFinite(va) ? -1 : 1
    if (tierOf(a) !== tierOf(b)) return tierOf(a) - tierOf(b)
    if (Number.isFinite(va) && va !== vb) return a.lowerIsBetter ? va - vb : vb - va
    return (
      byText(a.compositeSlug ?? "", b.compositeSlug ?? "") ||
      byText(a.protocolCondition ?? "", b.protocolCondition ?? "") ||
      byText(idOf(a), idOf(b)) ||
      byText(a.metricSummaryId, b.metricSummaryId)
    )
  }
}

/** The model's cells on merged boards, by benchmark id: the backend's one
 *  reading for the model on that benchmark and metric, and its source. */
export interface MergedCell {
  metricSummaryId: string
  score: number
  sourceCompositeSlug: string
}

export function mergedCellsOf(
  comparisonIndex: ComparisonIndex,
  identityKeys: Set<string>,
): Map<string, MergedCell> {
  const cells = new Map<string, MergedCell>()
  for (const entry of Object.values(comparisonIndex.evals)) {
    if (!entry.is_merged || !entry.benchmark_id) continue
    for (const metric of entry.metrics) {
      const own = metric.scores.find(
        (row) => identityKeys.has(row.model_route_id) && Number.isFinite(row.score) && row.source_composite_slug,
      )
      if (own) {
        cells.set(entry.benchmark_id, {
          metricSummaryId: metric.metric_summary_id,
          score: own.score,
          sourceCompositeSlug: own.source_composite_slug as string,
        })
      }
    }
  }
  return cells
}

/** Whether a reading is the given merged-board cell: same metric and source,
 *  and the cell's score is the reading's canonical score. */
export function isMergedCellReading(
  reading: Pick<OverlapAppearance, "metricSummaryId" | "compositeSlug" | "scoreCanonical">,
  cell: MergedCell | undefined,
): boolean {
  return (
    cell != null &&
    reading.metricSummaryId === cell.metricSummaryId &&
    reading.compositeSlug === cell.sourceCompositeSlug &&
    reading.scoreCanonical != null &&
    Math.abs(reading.scoreCanonical - cell.score) <= 1e-9 * Math.max(1, Math.abs(cell.score))
  )
}

/** The row's reading that is the model's cell on the row's merged board: same
 *  benchmark, metric and source, and the cell's score is its canonical score.
 *  The row's board is its own benchmark's (`canonicalKey`). A row can also
 *  list readings of a related benchmark, each the cell of that benchmark's
 *  board (GPQA beside GPQA Diamond); such a cell leads only when the row's
 *  readings hold cells of that one board and none of the row's own. Among
 *  several readings of one cell, the first in `compareLeadOrder`. */
function mergedCellReading(row: OverlapRow, cells: Map<string, MergedCell>): OverlapAppearance | undefined {
  const held = row.appearances.filter((a) => isMergedCellReading(a, a.benchmarkId ? cells.get(a.benchmarkId) : undefined))
  const own = held.find((a) => a.benchmarkId === row.canonicalKey)
  if (own) return own
  return new Set(held.map((a) => a.benchmarkId)).size === 1 ? held[0] : undefined
}

/** The row led by `lead`, one of its readings; the others keep their order. */
function withLeadReading(row: OverlapRow, lead: OverlapAppearance): OverlapRow {
  if (row.appearances[0] === lead || !row.appearances.includes(lead)) return row
  return { ...row, appearances: [lead, ...row.appearances.filter((a) => a !== lead)] }
}

/** The row's number: its lead reading's, on the row's scale. NaN when the
 *  lead is made of parts. */
export function leadScore(row: OverlapRow): number {
  return row.appearances[0]?.score ?? Number.NaN
}

/**
 * One row from appearances that are one measurement, on one scale, lead
 * first (`compareLeadOrder`), with the range of their readings. A lone
 * appearance made of parts has no number.
 */
function overlapRowFrom(
  rowKey: string,
  canonicalKey: string,
  canonicalDisplayName: string,
  collected: OverlapAppearance[],
): OverlapRow {
  // One scale for the row's values (`onOneScale`): the producer's canonical scale, else the
  // shared unit as reported, else percent scaled from each unit. No value
  // is rescaled by its magnitude. Null for an appearance of parts with no
  // number, which keeps its NaN.
  const scale = onOneScale(collected.map(readingOf))
  const sameUnit = new Set(collected.map((c) => (c.unit ?? "").trim().toLowerCase())).size === 1
  const allStatedUnitless =
    collected.length > 0 && collected.every((c) => Boolean(c.statedUnitless) && !c.unit)
  let scaled: OverlapAppearance[]
  let useHigh: boolean
  let plainUnit: string | null = null
  let statedUnitless = false
  const finiteInputScores = collected.map((c) => c.score).filter(Number.isFinite)
  const resolvedScale = resolveMetricScale({
    benchmarkId: canonicalKey,
    evaluationId: collected[0]?.evalSummaryId,
    metricId: collected[0]?.metricKey,
    metricName: collected[0]?.metricName,
    unit: collected[0]?.unit,
    declaredMin: collected[0]?.canonicalMinScore,
    declaredMax: collected[0]?.canonicalMaxScore,
    observedMin: finiteInputScores.length > 0 ? Math.min(...finiteInputScores) : undefined,
    observedMax: finiteInputScores.length > 0 ? Math.max(...finiteInputScores) : undefined,
  })
  const isBoundedNonPercent =
    resolvedScale?.kind === "bounded" &&
    (resolvedScale.displayStyle === "index" ||
      (resolvedScale.displayStyle === "points" &&
        !(resolvedScale.min === 0 && resolvedScale.max === 1)))

  if (allStatedUnitless) {
    // Stated-unitless secondary metrics (signed bias scores, word counts, RTFx)
    // must keep their raw reported numbers even when the producer stamped
    // score_canonical / scale_conversion ("none" or bounded [-1, 1]).
    useHigh = false
    statedUnitless = true
    scaled = collected.map((c) => ({
      ...c,
      displayScore: Number.isFinite(c.score) ? formatReading(c.score, null) : "",
    }))
  } else if (isBoundedNonPercent && resolvedScale) {
    // Bounded composite indices (e.g. Artificial Analysis Intelligence Index 0–100,
    // AA Omniscience -100–100) and bounded rubric scores (MT-Bench 1–10, MoralBench 0–5):
    // display cleanly on their native scale and allow normalized 0–1 score bars.
    useHigh = resolvedScale.min === 0 && resolvedScale.max === 100
    scaled = collected.map((c) => ({
      ...c,
      displayScore: Number.isFinite(c.score)
        ? formatBoundedScaleScore(c.score, resolvedScale)
        : "",
    }))
  } else if (scale && (scale.canonical || !sameUnit)) {
    useHigh = scale.unit === "percent"
    scaled = collected.map((c, i) => ({
      ...c,
      score: scale.values[i],
      displayScore: formatScalePercent(scale.values[i], useHigh),
    }))
  } else {
    // One unit, values as reported. Plain quantities (Elo, latency, cost…)
    // display in their unit; anything else is a percent or a proportion,
    // which only the display decides (a stated percent unit, else most
    // values above 1.5).
    const unit = collected[0]?.unit ?? null
    plainUnit =
      unit != null && collected.every((c) => plainUnitFor(c.score, unit) !== null) ? unit : null
    if (plainUnit) {
      const shownUnit = plainUnit
      useHigh = false
      scaled = collected.map((c) => ({ ...c, displayScore: formatPlainUnitScore(c.score, shownUnit) }))
    } else {
      const highCount = collected.filter((c) => Math.abs(c.score) > 1.5).length
      useHigh = isPercentUnit(unit) || highCount >= collected.length - highCount
      scaled = [...collected]
    }
  }
  const scores = scaled.map((s) => s.score)
  return {
    rowKey,
    canonicalKey,
    canonicalDisplayName,
    appearances: scaled.sort(compareLeadOrder(scaled)),
    min: Math.min(...scores),
    max: Math.max(...scores),
    isPercentScale: useHigh,
    plainUnit,
    ...(statedUnitless ? { statedUnitless: true } : {}),
    ...(resolvedScale
      ? {
          scaleMin: resolvedScale.min,
          scaleMax: resolvedScale.max,
          scaleKind: resolvedScale.kind,
          ...(resolvedScale.displayStyle ? { scaleDisplayStyle: resolvedScale.displayStyle } : {}),
        }
      : {}),
  }
}

/** The fields an appearance made of parts takes from them: their metric
 *  names and the parts themselves. It has no number of its own. */
function partsAppearanceFields(
  parts: Array<Omit<OverlapPart, "displayScore">>,
): Pick<
  OverlapAppearance,
  "metricKey" | "lowerIsBetter" | "split" | "score" | "unit" | "displayScore" | "parts" | "metricName"
> {
  return {
    metricKey: null,
    lowerIsBetter: false,
    split: null,
    score: Number.NaN,
    unit: null,
    displayScore: "",
    metricName: partsMetricName(parts),
    parts: withDisplay(parts),
  }
}

function withDisplay(parts: Array<Omit<OverlapPart, "displayScore">>): OverlapPart[] {
  return parts.map((part) => ({
    ...part,
    displayScore:
      part.statedUnitless && !part.unit
        ? formatReading(part.score, null)
        : formatHeuristicPercent(part.score, part.unit),
  }))
}

export function buildOverlapRows(input: BuildOverlapRowsInput): OverlapRow[] {
  const {
    benchmarkIndex,
    comparisonIndex,
    currentModelRouteId,
    currentModelIdentityKeys,
    familyDisplayByKey,
    leadReadings,
    summaryCandidates = [],
    summaryJoinRows = [],
  } = input

  const joinRowsByEvalId = new Map<string, OverlapSummaryJoinRow[]>()
  for (const row of summaryJoinRows) {
    if (!row.evalSummaryId) continue
    const list = joinRowsByEvalId.get(row.evalSummaryId)
    if (list) list.push(row)
    else joinRowsByEvalId.set(row.evalSummaryId, [row])
  }
  // The backfill join is only safe when the eval id maps to exactly one of
  // the model's own result rows — pooled metrics make fuzzier joins
  // mis-attribute, and wrong attribution is worse than "not reported".
  const uniqueJoinRow = (evalSummaryId: string): OverlapSummaryJoinRow | null => {
    const rows = joinRowsByEvalId.get(evalSummaryId)
    return rows && rows.length === 1 ? rows[0] : null
  }

  const out: OverlapRow[] = []

  if (benchmarkIndex && comparisonIndex) {
    // `by_model` is an optional acceleration: lookups must keep working off
    // the per-metric `scores[]` identity scan when the field is absent.
    const byModel = comparisonIndex.by_model?.[currentModelRouteId] ?? {}
    const findOwnScoreRow = (
      metric: ComparisonMetricEntry,
    ): ComparisonScoreEntry | null => {
      for (const row of metric.scores) {
        if (
          (currentModelIdentityKeys.has(row.model_route_id) ||
            currentModelIdentityKeys.has(row.model_group_id)) &&
          Number.isFinite(row.score)
        ) {
          return row
        }
      }
      return null
    }
    // Returns the score plus the producer canonical-scale fields off
    // whichever cell supplied it (by_model preferred, then scores[]).
    const lookupModelScore = (
      evalId: string,
      ownScoreRow: ComparisonScoreEntry | null,
      metric: ComparisonMetricEntry,
    ): { score: number; scoreCanonical?: number | null; scaleConversion?: ScaleConversion | null } | null => {
      const cell = byModel[evalId]?.[metric.metric_summary_id]
      if (cell != null && Number.isFinite(cell.score)) {
        return {
          score: cell.score,
          scoreCanonical: cell.score_canonical,
          scaleConversion: cell.scale_conversion,
        }
      }
      return ownScoreRow
        ? {
            score: ownScoreRow.score,
            scoreCanonical: ownScoreRow.score_canonical,
            scaleConversion: ownScoreRow.scale_conversion,
          }
        : null
    }

    for (const entry of benchmarkIndex) {
      const sourceReadings: OverlapAppearance[] = []
      for (const appearance of entry.appearances ?? []) {
        const familyKey = appearance.family_key
        const familyName = familyDisplayByKey.get(familyKey) ?? familyKey
        // The model's lead reading on each of the appearance's evals.
        const found: Array<{ evalId: string; appearance: OverlapAppearance; benchmarkId: string | null; parentId: string | null; displayName: string; rank: OverlapLeadReading["rank"] }> = []
        for (const evalId of appearance.constituent_evaluation_ids ?? []) {
          const evalEntry = comparisonIndex.evals[evalId]
          if (!evalEntry) continue
          const lead = leadReadings.get(evalId)
          if (!lead) continue
          const targetMetric = evalEntry.metrics.find(
            (m) => m.metric_summary_id === lead.metricSummaryId,
          )
          if (!targetMetric) continue
          const ownScoreRow = findOwnScoreRow(targetMetric)
          const cellInfo = lookupModelScore(evalId, ownScoreRow, targetMetric)
          if (cellInfo == null || !Number.isFinite(cellInfo.score)) continue
          const score = cellInfo.score
          const unit = targetMetric.unit ?? null
          const statedUnitless = Boolean(lead.statedUnitless && !unit)
          // Generation params prefer the score cell; absent fields (old
          // snapshots) fall back to the unique-row summary join. A null on
          // the cell is authoritative ("not reported"), not absence.
          const fallback = uniqueJoinRow(evalId)
          const temperature =
            ownScoreRow && ownScoreRow.temperature !== undefined
              ? ownScoreRow.temperature
              : fallback
                ? fallback.temperature
                : null
          const maxTokens =
            ownScoreRow && ownScoreRow.max_tokens !== undefined
              ? ownScoreRow.max_tokens
              : fallback
                ? fallback.maxTokens
                : null
          found.push({
            evalId,
            benchmarkId: evalEntry.benchmark_id,
            parentId: evalEntry.parent_benchmark_id,
            displayName: evalEntry.display_name ?? evalId,
            rank: lead.rank,
            appearance: {
              familyKey,
              familyName,
              evalSummaryId: evalId,
              metricSummaryId: targetMetric.metric_summary_id,
              metricName: targetMetric.metric_name ?? "",
              metricKey: getComparisonMetricKey(targetMetric),
              lowerIsBetter: Boolean(targetMetric.lower_is_better),
              split: lead.split,
              score,
              rank: lead.rank,
              displayScore: statedUnitless ? formatReading(score, null) : formatHeuristicPercent(score, unit),
              unit,
              ...(statedUnitless ? { statedUnitless: true } : {}),
              temperature,
              maxTokens,
              collectionId: fallback?.collectionId ?? null,
              protocolCondition: fallback?.protocolCondition ?? null,
              studyFamilyKey: fallback?.studyFamilyKey ?? null,
              annotations: fallback ? fallback.annotations : null,
              sourceKind: "comparison-index",
              scoreCanonical: cellInfo.scoreCanonical,
              scaleConversion: cellInfo.scaleConversion,
              canonicalMinScore: targetMetric.canonical_min_score,
              canonicalMaxScore: targetMetric.canonical_max_score,
              compositeSlug: evalEntry.composite_slug,
              benchmarkId: evalEntry.benchmark_id,
            },
          })
        }
        if (found.length === 0) continue
        // The benchmark's own eval when the source reports it; else the
        // parts of the benchmark it reports; else the one eval it lists.
        const own = found.find((f) => f.benchmarkId === entry.key)
        const parts = found.filter((f) => f.parentId === entry.key)
        const partOf = (m: (typeof found)[number]) => ({
          evalSummaryId: m.evalId,
          name: m.displayName,
          metricName: m.appearance.metricName,
          score: m.appearance.score,
          unit: m.appearance.unit,
          ...(m.appearance.statedUnitless ? { statedUnitless: true } : {}),
          rank: m.rank,
        })
        // Another eval of the benchmark itself is a source reading of its own; an eval of
        // another benchmark has its row there.
        const members = own ? [] : parts.length > 0 ? parts : found.length > 1 ? found : []
        if (own) {
          sourceReadings.push(
            parts.length > 0 ? { ...own.appearance, ownEvalParts: withDisplay(parts.map(partOf)) } : own.appearance,
          )
        } else if (members.length === 0) {
          sourceReadings.push(found[0].appearance)
        } else {
          const first = members[0].appearance
          const shared = <K extends "temperature" | "maxTokens">(key: K) =>
            members.every((m) => m.appearance[key] === first[key]) ? first[key] : null
          sourceReadings.push({
            ...first,
            temperature: shared("temperature"),
            maxTokens: shared("maxTokens"),
            annotations: null,
            evalSummaryId: "",
            metricSummaryId: "",
            rank: null,
            scoreCanonical: undefined,
            scaleConversion: undefined,
            canonicalMinScore: undefined,
            canonicalMaxScore: undefined,
            compositeSlug: undefined,
            benchmarkId: undefined,
            ...partsAppearanceFields(members.map(partOf)),
          })
        }
        for (const f of found) {
          if (f !== own && f.benchmarkId === entry.key && !members.includes(f)) sourceReadings.push(f.appearance)
        }
      }
      // benchmark_index can list the same eval under several family_keys (e.g.
      // `artificial-analysis-llms/mmlu-pro` under both `artificial-analysis` and
      // `mmlu`): that is one observation, kept once.
      const seenEvalIds = new Set<string>()
      const collected: OverlapAppearance[] = []
      for (const c of sourceReadings) {
        const id = c.parts ? `parts:${c.parts.map((p) => p.evalSummaryId).join(",")}` : c.evalSummaryId
        if (seenEvalIds.has(id)) continue
        seenEvalIds.add(id)
        collected.push(c)
      }
      if (collected.length < 1) continue

      // One row per measurement: a source joins the first row its reading
      // is averageable with; parts always stand alone.
      const measurements: OverlapAppearance[][] = []
      for (const c of collected) {
        const home = c.parts
          ? undefined
          : measurements.find(
              (m) => !m[0].parts && averageable([...m, c].map(readingOf)),
            )
        if (home) home.push(c)
        else measurements.push([c])
      }
      const rowKeys = new Set<string>()
      for (const m of measurements) {
        const named = measurements.length > 1
        let rowKey = named ? `${entry.key}::${m[0].familyKey}` : entry.key
        if (rowKeys.has(rowKey)) rowKey = `${rowKey}::${m[0].evalSummaryId || m[0].parts?.[0]?.evalSummaryId}`
        rowKeys.add(rowKey)
        out.push(
          overlapRowFrom(
            rowKey,
            entry.key,
            named ? `${entry.display_name} · ${m[0].metricName}` : entry.display_name,
            m,
          ),
        )
      }
    }
  }

  // Merge population (b): source readings no benchmark_index row carries. The
  // key is eval_summary_id: a candidate is skipped when the reading it shows
  // (its eval, or any of its parts) is already represented. Group keys can be
  // synthesized parent ids for slice-folded groups, so they aren't reliable here.
  const representedEvalIds = new Set<string>()
  for (const row of out) {
    for (const a of row.appearances) {
      if (a.evalSummaryId) representedEvalIds.add(a.evalSummaryId)
      for (const part of [...(a.parts ?? []), ...(a.ownEvalParts ?? [])]) representedEvalIds.add(part.evalSummaryId)
    }
  }
  for (const c of summaryCandidates) {
    if (!c.parts && !Number.isFinite(c.score)) continue
    const ids = [c.evalSummaryId, ...(c.parts ?? []).map((p) => p.evalSummaryId)].filter((id): id is string => Boolean(id))
    if (ids.length === 0 || ids.some((id) => representedEvalIds.has(id))) continue
    for (const id of [...ids, ...(c.ownEvalParts ?? []).map((p) => p.evalSummaryId)]) representedEvalIds.add(id)
    const partsFields = c.parts
      ? { evalSummaryId: "", parts: withDisplay(c.parts) }
      : {
          evalSummaryId: c.evalSummaryId ?? "",
          ...(c.ownEvalParts?.length ? { ownEvalParts: withDisplay(c.ownEvalParts) } : {}),
        }
    const statedUnitless = Boolean(c.statedUnitless && !c.unit)
    out.push(
      overlapRowFrom(c.rowKey ?? c.groupKey, c.groupKey, c.displayName, [
        {
          familyKey: c.familyKey,
          familyName: c.familyName,
          metricSummaryId: c.metricSummaryId,
          metricName: c.metricName,
          metricKey: c.metricKey,
          lowerIsBetter: c.lowerIsBetter,
          split: c.split,
          score: c.score,
          rank: c.parts ? null : c.rank ?? null,
          displayScore: Number.isFinite(c.score)
            ? statedUnitless
              ? formatReading(c.score, null)
              : formatHeuristicPercent(c.score, c.unit)
            : "",
          unit: c.unit,
          ...(statedUnitless ? { statedUnitless: true } : {}),
          temperature: c.temperature,
          maxTokens: c.maxTokens,
          collectionId: c.collectionId ?? null,
          protocolCondition: c.protocolCondition ?? null,
          studyFamilyKey: c.studyFamilyKey ?? null,
          annotations: c.annotations,
          sourceKind: "summary",
          ...partsFields,
        },
      ]),
    )
  }

  // A single-appearance row whose eval already backs a multi-source row is
  // the same observation resurfacing through a subset-shaped benchmark_index
  // entry (e.g. aime-2024 listing one of aime's constituent evals) — keep
  // only the multi-source row.
  const multiRowEvalIds = new Set<string>()
  for (const row of out) {
    if (row.appearances.length < 2) continue
    for (const a of row.appearances) {
      if (a.evalSummaryId) multiRowEvalIds.add(a.evalSummaryId)
    }
  }
  const rows = out.filter(
    (row) =>
      row.appearances.length >= 2 ||
      !multiRowEvalIds.has(row.appearances[0]?.evalSummaryId ?? ""),
  )

  // Row-level dedup: two benchmark_index entries that resolve to the very
  // same readings (the same evals and metrics, or the same parts) are
  // aliases of one row (e.g. AIME and aime-2025 listing the same evals).
  // Tie-break on the shorter / cleaner canonical key: the longer alias is
  // usually the year-suffixed or otherwise-disambiguated variant.
  const dedupSig = (row: OverlapRow) => {
    if (row.appearances.length >= 2) {
      return row.appearances
        .map((a) => `${a.evalSummaryId || a.parts?.map((p) => p.evalSummaryId).join(",")}::${a.metricSummaryId}`)
        .sort()
        .join("|")
    }
    const only = row.appearances[0]
    if (only?.parts) return `parts::${only.parts.map((p) => p.evalSummaryId).join(",")}`
    return `single::${only?.evalSummaryId || row.rowKey}`
  }
  const bestBySig = new Map<string, OverlapRow>()
  for (const row of rows) {
    const sig = dedupSig(row)
    const prev = bestBySig.get(sig)
    if (
      !prev ||
      row.canonicalKey.length < prev.canonicalKey.length ||
      (row.canonicalKey.length === prev.canonicalKey.length &&
        row.canonicalDisplayName.localeCompare(prev.canonicalDisplayName) < 0)
    ) {
      bestBySig.set(sig, row)
    }
  }
  // The lead: the model's merged-board cell when the row holds it, else the
  // first reading in `compareLeadOrder` (set by overlapRowFrom).
  const cells = comparisonIndex ? mergedCellsOf(comparisonIndex, currentModelIdentityKeys) : new Map<string, MergedCell>()
  const deduped = Array.from(bestBySig.values()).map((row) => {
    const published = mergedCellReading(row, cells)
    return published ? { ...withLeadReading(row, published), leadIsMergedCell: true } : row
  })
  deduped.sort(
    (a, b) =>
      b.appearances.length - a.appearances.length ||
      a.canonicalDisplayName.localeCompare(b.canonicalDisplayName),
  )
  return deduped
}

/** Rows where the model has ≥2 independent appearances — the population the
 *  view used to be limited to, and what the tab default keys on. */
export function countMultiSourceRows(rows: OverlapRow[]): number {
  let n = 0
  for (const row of rows) if (row.appearances.length >= 2) n += 1
  return n
}
