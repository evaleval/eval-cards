// The flat benchmark index: one entry per benchmark, every source that
// reports it folded into that entry.
//
// This replaces the family > composite > benchmark browse tree. A source
// (a leaderboard, a suite, a paper) is no longer a level you click
// through; it is a fact about a benchmark, listed against it.
//
// Pure and isomorphic: the server assembles entries from snapshot rows
// (`buildBenchmarkIndex`), the browser sorts, filters and groups them.

import nameSpellings from "@/data/benchmarks/name-spellings.json"
import {
  assignGroups,
  buildLexicon,
  displayName,
  type GroupMembership,
} from "@/lib/benchmark-names"
import type { TagsBasis } from "@/lib/benchmark-tags"
import type { Saturation, SaturationCategory } from "@/lib/backend-artifacts"
import {
  isSaturatedRecord,
  SATURATION_CATEGORY_LABEL,
  SATURATION_NOT_PUBLISHED,
  saturationReasonText,
} from "@/lib/saturation-display"

// ---------------------------------------------------------------------------
// Policy thresholds. Each is one named constant on purpose: the coalition
// has not settled a retirement policy, so these are the knobs to turn when
// it does. Nothing is hidden by default (see DEFAULT_HIDE_* below).
// ---------------------------------------------------------------------------

/** A benchmark is "dormant" when the newest model reported on it was
 *  released more than this many months before the snapshot (or, where no
 *  model is dated, its latest evaluation run is that old). */
export const DORMANT_AFTER_MONTHS = 12

/** Whether the index hides dormant / saturated benchmarks before the
 *  reader asks. Off until the thresholds above are agreed. */
export const DEFAULT_HIDE_DORMANT = false
export const DEFAULT_HIDE_SATURATED = false

/** Minimum distinct models from major/known developers (`OFFICIAL_DEVELOPER_NAMES`)
 *  required for a benchmark to be considered high-signal by default. */
export const LOW_SIGNAL_MIN_KNOWN_DEV_MODELS = 5

/** Hide single-model and low-coverage benchmarks by default on /evals and
 *  model detail pages; readers can uncheck the visible toggle at any time. */
export const DEFAULT_HIDE_LOW_SIGNAL = true

export type BenchmarkActivity = "active" | "dormant" | "unknown"

export interface BenchmarkIndexSource {
  slug: string
  name: string
  models: number
  /** Per-source page id; null when the source has no page of its own. */
  evaluationId: string | null
}

export interface BenchmarkIndexSignals {
  /** R: share of results that disclose every setup item that applies. */
  reproducibility: number | null
  /** C: mean benchmark-card completeness across this benchmark's results. */
  completeness: number | null
  /** P: who reports it. */
  provenance: {
    sources: number
    /** Share of (model, metric) groups reported by more than one party. */
    multiSourceShare: number | null
    thirdPartyShare: number | null
  }
  /** X: where the same thing was measured twice, how often it disagreed. */
  comparability: { checks: number; divergent: number }
  /** S: the producer's record (`benchmark_index.json`) on the lead metric,
   *  or the evaluator's own on an evaluator index. Its `index` is null when
   *  `reason` says why; the whole record is null when the snapshot
   *  publishes none. */
  saturation: Saturation | null
}

export interface BenchmarkIndexEntry {
  /** Canonical benchmark id. */
  id: string
  name: string
  /** Set when other benchmarks share this one's name stem: versions
   *  (ARC-AGI 1/2/3), editions, sub-scores, subsets. The index lists a
   *  group as one row; members keep separate leaderboards. */
  group?: GroupMembership
  /** Where a click lands: the all-sources page when one exists, else the
   *  page of the source with the most models. */
  href: string
  /** True when `href` is the merged all-sources page. */
  merged: boolean
  description: string | null
  /** The benchmark's published tags (`derived_tags`), in the
   *  snapshot's order; never empty. */
  tags: string[]
  /** The published category it is filed under (`primary_category`);
   *  "general" when the snapshot does not publish one. */
  category: string
  /** What the published tags rest on (`tags_basis`); null when the
   *  snapshot does not say. */
  tagsBasis: TagsBasis | null
  agentic: boolean
  /** Every source reporting this benchmark, most models first. */
  sources: BenchmarkIndexSource[]
  evaluators: string[]
  verified: boolean
  modelsCount: number
  /** Distinct models from known major developers (`OFFICIAL_DEVELOPER_NAMES`). */
  knownDeveloperModelsCount?: number
  resultsCount: number
  slicesCount: number
  /** Display name of the metric the leaderboard leads with. */
  metric: string | null
  /** Number of distinct metrics reported on this benchmark (> 1 = multi-metric). */
  metricsCount?: number
  /** True when the benchmark natively reports a cost metric (e.g. USD/task). */
  hasCostMetric?: boolean
  /** True when the benchmark natively reports a latency or throughput metric. */
  hasLatencyMetric?: boolean
  /** Best normalized 0–1 score across models, when comparable bounds exist. */
  topScore?: number | null
  /** Release date (YYYY-MM-DD) of the newest model reported here. */
  newestModelDate: string | null
  /** Name of that model. */
  newestModelName: string | null
  /** Most recent evaluation run on it, when results record one. */
  lastRunDate: string | null
  /** What "recent" and dormant / active are judged on: the newest
   *  model's release date, or the latest run when no model is dated.
   *  Null when neither is recorded. */
  lastActiveDate: string | null
  activity: BenchmarkActivity
  signals: BenchmarkIndexSignals
  /** Default ordering weight; see `relevanceScore`. */
  relevance: number
}

export interface BenchmarkIndexPayload {
  /** Snapshot date (ISO) the activity cut-off is measured from. */
  asOf: string | null
  entries: BenchmarkIndexEntry[]
}

// ---------------------------------------------------------------------------
// Raw snapshot rows the builder consumes.
// ---------------------------------------------------------------------------

export interface BenchmarkIndexEvalRow {
  evaluation_id: string
  composite_slug: string
  composite_display_name: string | null
  benchmark_id: string
  is_slice: boolean
  parent_benchmark_id: string | null
  evaluation_name: string | null
  canonical_display_name: string | null
  derived_tags: string[]
  /** Absent or null on a snapshot that predates the column. */
  primary_category?: string | null
  tags_basis?: TagsBasis | null
  models_count: number
  evaluator_names: string[]
  verified_evaluator_names: string[]
  metric_name: string | null
  overview: string | null
  /** Card + EEE domain and task phrases. */
  domains: string[]
  dataset_name: string | null
  goal: string | null
  repro_total: number
  repro_gap: number
  prov_groups: number
  prov_multi: number
  prov_first_party: number
  prov_third_party: number
  prov_results: number
  cmp_variant_checks: number
  cmp_cross_checks: number
  cmp_variant_divergent: number
  cmp_cross_divergent: number
  metrics_count?: number
}

export interface BenchmarkIndexMergedRow {
  benchmark_id: string
  evaluation_id: string
  display_name: string | null
  metric_name: string | null
  models_count: number
  results_count: number
  /** True when the precomputed counts above include a source that has
   *  since been withheld; the builder then counts from the result rows. */
  counts_stale?: boolean
  sources: Array<{
    evaluation_id: string | null
    composite_slug: string
    composite_display_name: string | null
    models_count: number
  }>
}

export interface BenchmarkIndexResultRow {
  benchmark_id: string
  models: number
  known_developer_models?: number
  results: number
  newest_model_date: string | null
  newest_model_name: string | null
  last_run_date: string | null
  completeness: number | null
  metrics_count?: number
  top_score?: number | null
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

const GENERAL_TAG = "general"
const AGENTIC_TAG = "agentic"

function share(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null
}

/** Card fields the generator could not fill arrive as placeholder text. */
const PLACEHOLDER = /^(not specified|n\/?a|none|unknown|tbd|not available|not provided)\.?$/i

function truncate(text: string | null | undefined, max: number): string | null {
  const clean = text?.replace(/\s+/g, " ").trim()
  if (!clean || PLACEHOLDER.test(clean)) return null
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean
}

function monthsBetween(earlier: Date, later: Date): number {
  return (later.getTime() - earlier.getTime()) / (1000 * 60 * 60 * 24 * 30.4375)
}

export function activityFor(newestModelDate: string | null, asOf: string | null): BenchmarkActivity {
  if (!newestModelDate || !asOf) return "unknown"
  const newest = new Date(newestModelDate)
  const now = new Date(asOf)
  if (Number.isNaN(newest.getTime()) || Number.isNaN(now.getTime())) return "unknown"
  return monthsBetween(newest, now) > DORMANT_AFTER_MONTHS ? "dormant" : "active"
}

export function isSaturated(entry: Pick<BenchmarkIndexEntry, "signals">): boolean {
  return isSaturatedRecord(entry.signals.saturation)
}

/**
 * Low-signal benchmark filter: a benchmark is low-signal if
 * either it evaluates <= 1 model in total OR fewer than 5 distinct models from
 * known major developers (`OFFICIAL_DEVELOPER_NAMES`).
 */
export function isLowSignal(entry: {
  modelsCount?: number | null
  knownDeveloperModelsCount?: number | null
}): boolean {
  if (typeof entry.modelsCount === "number" && entry.modelsCount <= 1) return true
  if (
    typeof entry.knownDeveloperModelsCount === "number" &&
    entry.knownDeveloperModelsCount < LOW_SIGNAL_MIN_KNOWN_DEV_MODELS
  ) {
    return true
  }
  return false
}

/**
 * Default ordering weight. A heuristic, not a measurement: breadth of
 * models (log-scaled, so one 4,000-model leaderboard does not bury
 * everything), a bonus for independent sources, then discounted when the
 * benchmark has gone quiet or stopped separating the top models.
 */
export function relevanceScore(input: {
  modelsCount: number
  sourcesCount: number
  activity: BenchmarkActivity
  saturated: boolean
}): number {
  const breadth = Math.log10(1 + Math.max(0, input.modelsCount))
  const corroboration = 1 + 0.25 * Math.min(Math.max(input.sourcesCount - 1, 0), 4)
  const recency = input.activity === "active" ? 1 : input.activity === "unknown" ? 0.6 : 0.3
  const headroom = input.saturated ? 0.5 : 1
  return breadth * corroboration * recency * headroom
}

function encodeBenchmarkPath(id: string): string {
  // Matches lib/utils `routeIdFromSegments` for a single segment.
  return encodeURIComponent(id).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

/** The eval that speaks for a benchmark: most models, then eval id, so a
 *  tie is broken the same way here, in the scoped fallback and in SQL
 *  (`LARGEST_EVAL_METRIC` in lib/view-data.ts). */
export function largestEvalFirst(
  a: { models_count: number; evaluation_id: string },
  b: { models_count: number; evaluation_id: string },
): number {
  return b.models_count - a.models_count || (a.evaluation_id < b.evaluation_id ? -1 : a.evaluation_id > b.evaluation_id ? 1 : 0)
}

export function buildBenchmarkIndex(input: {
  asOf: string | null
  evals: BenchmarkIndexEvalRow[]
  merged: BenchmarkIndexMergedRow[]
  results: BenchmarkIndexResultRow[]
  /** The producer's saturation record per benchmark id (`benchmark_index.json`). */
  saturation: Readonly<Record<string, Saturation | null>>
}): BenchmarkIndexPayload {
  const mergedById = new Map(input.merged.map((row) => [row.benchmark_id, row]))
  const resultsById = new Map(input.results.map((row) => [row.benchmark_id, row]))

  const slicesByParent = new Map<string, number>()
  const sliceRowsByParent = new Map<string, BenchmarkIndexEvalRow[]>()
  const groups = new Map<string, BenchmarkIndexEvalRow[]>()
  for (const row of input.evals) {
    if (row.is_slice) {
      if (row.parent_benchmark_id) {
        slicesByParent.set(row.parent_benchmark_id, (slicesByParent.get(row.parent_benchmark_id) ?? 0) + 1)
        const list = sliceRowsByParent.get(row.parent_benchmark_id)
        if (list) list.push(row)
        else sliceRowsByParent.set(row.parent_benchmark_id, [row])
      }
      continue
    }
    const list = groups.get(row.benchmark_id)
    if (list) list.push(row)
    else groups.set(row.benchmark_id, [row])
  }

  // Slice-only benchmarks (no standalone non-slice row in evals_view, e.g.
  // RealGuardrails, CORE-Bench, WeatherBench 2) still have a parent benchmark
  // id and a slice-grain row in merged_evals_view. Promote them once under
  // their parent id so they surface on /evals and /evaluators/<slug>.
  const sliceOnlyParents = new Set<string>()
  for (const [parentId, sliceRows] of sliceRowsByParent) {
    if (!groups.has(parentId)) {
      groups.set(parentId, sliceRows)
      sliceOnlyParents.add(parentId)
    }
  }

  const entries: BenchmarkIndexEntry[] = []
  for (const [id, rows] of groups) {
    // The source with the most models speaks for the benchmark where
    // nothing more canonical does.
    const bySize = [...rows].sort(largestEvalFirst)
    const lead = bySize[0]
    const merged = mergedById.get(id)
    const agg = resultsById.get(id)
    const isSliceOnly = sliceOnlyParents.has(id)

    const sourceRows = isSliceOnly
      ? (() => {
          const seen = new Set<string>()
          return bySize.filter((row) => {
            if (seen.has(row.composite_slug)) return false
            seen.add(row.composite_slug)
            return true
          })
        })()
      : bySize

    const sources: BenchmarkIndexSource[] = merged
      ? merged.sources.map((s) => ({
          slug: s.composite_slug,
          name: s.composite_display_name || s.composite_slug,
          models: s.models_count,
          evaluationId: s.evaluation_id,
        }))
      : sourceRows.map((row) => ({
          slug: row.composite_slug,
          name: row.composite_display_name || row.composite_slug,
          models: row.models_count,
          evaluationId: row.evaluation_id,
        }))
    sources.sort((a, b) => b.models - a.models || a.name.localeCompare(b.name))

    // The backend publishes the same tags, category and basis on every
    // row of a benchmark, so the lead row's are the benchmark's.
    const tags = lead.derived_tags.length > 0 ? lead.derived_tags : [GENERAL_TAG]
    const agentic = tags.includes(AGENTIC_TAG)

    const sum = (pick: (row: BenchmarkIndexEvalRow) => number) =>
      rows.reduce((total, row) => total + (pick(row) || 0), 0)

    const reproTotal = sum((r) => r.repro_total)
    const provGroups = sum((r) => r.prov_groups)
    const provResults = sum((r) => r.prov_results)
    const checks = sum((r) => r.cmp_variant_checks) + sum((r) => r.cmp_cross_checks)
    const divergent = sum((r) => r.cmp_variant_divergent) + sum((r) => r.cmp_cross_divergent)

    const evaluators = [...new Set(rows.flatMap((row) => row.evaluator_names))].sort((a, b) =>
      a.localeCompare(b),
    )
    const newestModelDate = agg?.newest_model_date?.slice(0, 10) ?? null
    const lastRunDate = agg?.last_run_date?.slice(0, 10) ?? null
    // The newest model's release date decides whenever there is one. An
    // evaluation date only stands in when no model is dated: results can
    // be scraped or re-run long after the models came out, so a recent
    // run is not evidence that a benchmark is still in use.
    const lastActiveDate = newestModelDate ?? lastRunDate
    const activity = activityFor(lastActiveDate, input.asOf)
    const saturation = input.saturation[id] ?? null
    const mergedCounts = merged && !merged.counts_stale ? merged : undefined
    const modelsCount = mergedCounts?.models_count ?? agg?.models ?? lead.models_count
    const rowMaxMetrics = rows.reduce(
      (max, r) => (typeof r.metrics_count === "number" && r.metrics_count > max ? r.metrics_count : max),
      0,
    )
    const metricsCount =
      typeof agg?.metrics_count === "number" && agg.metrics_count > 0
        ? agg.metrics_count
        : rowMaxMetrics > 0
          ? rowMaxMetrics
          : undefined
    // The best reported score on the label's metric, on a declared 0 to 1
    // scale. Saturation fractions are not scores: they sit on guessed bounds
    // and invert lower-is-better metrics.
    const topScore =
      typeof agg?.top_score === "number" && Number.isFinite(agg.top_score) ? agg.top_score : undefined
    const signals: BenchmarkIndexSignals = {
      reproducibility: reproTotal > 0 ? 1 - sum((r) => r.repro_gap) / reproTotal : null,
      completeness: agg?.completeness ?? null,
      provenance: {
        sources: sources.length,
        multiSourceShare: share(sum((r) => r.prov_multi), provGroups),
        thirdPartyShare: share(sum((r) => r.prov_third_party), provResults),
      },
      comparability: { checks, divergent },
      saturation,
    }

    entries.push({
      id,
      name: merged?.display_name || (isSliceOnly ? id : lead.canonical_display_name || lead.evaluation_name || id),
      href: merged
        ? `/evals/${encodeBenchmarkPath(merged.benchmark_id)}`
        : isSliceOnly
          ? `/evals/${encodeBenchmarkPath(id)}`
          : `/evals/${lead.evaluation_id.replace(/%2F/g, "/")}`,
      merged: Boolean(merged),
      description: truncate(
        bySize.find((row) => row.overview && !PLACEHOLDER.test(row.overview.trim()))?.overview,
        200,
      ),
      tags,
      category: lead.primary_category ?? GENERAL_TAG,
      tagsBasis: lead.tags_basis ?? null,
      agentic,
      sources,
      evaluators,
      verified: rows.some((row) => row.verified_evaluator_names.length > 0),
      modelsCount,
      ...(typeof agg?.known_developer_models === "number"
        ? { knownDeveloperModelsCount: agg.known_developer_models }
        : {}),
      resultsCount: mergedCounts?.results_count ?? agg?.results ?? sum((r) => r.prov_results),
      slicesCount: slicesByParent.get(id) ?? 0,
      metric: merged?.metric_name || lead.metric_name || null,
      ...(metricsCount !== undefined ? { metricsCount } : {}),
      ...(topScore !== undefined ? { topScore } : {}),
      newestModelDate,
      newestModelName: agg?.newest_model_name ?? null,
      lastRunDate,
      lastActiveDate,
      activity,
      signals,
      relevance: relevanceScore({
        modelsCount,
        sourcesCount: sources.length,
        activity,
        saturated: isSaturatedRecord(saturation),
      }),
    })
  }

  // Names: spellings are learned from the corpus (every styled name any
  // source wrote, plus the curated spellings) and applied to all of it, so
  // a slug takes the form a person already gave that benchmark.
  const lexicon = buildLexicon(
    [
      ...entries.map((e) => e.name),
      ...input.evals.flatMap((row) => [row.canonical_display_name ?? "", row.evaluation_name ?? ""]),
    ],
    nameSpellings as string[],
  )
  // Groups are found on the names as the snapshot wrote them; the labels
  // come back styled.
  const groups_ = assignGroups(
    entries.map((e) => ({ id: e.id, name: e.name })),
    lexicon,
  )
  for (const entry of entries) {
    const membership = groups_.get(entry.id)
    if (membership) entry.group = membership
    entry.name = displayName(entry.name, lexicon)
  }

  // Strip redundant trailing " Overall" on standalone benchmarks that have no
  // subtask siblings sharing the same prefix (e.g. "Vibe Code v1.1.1 Overall" ->
  // "Vibe Code v1.1.1", "VCB-1-100 v1.1 Overall" -> "VCB-1-100 v1.1"), while
  // preserving "Overall" on multi-subtask suite heads ("Legal Index Overall",
  // "FAB v2.1 Overall").
  const nonOverallPrefixes = new Set<string>()
  for (const entry of entries) {
    const lower = entry.name.toLowerCase()
    if (!/\boverall$/i.test(lower)) {
      const words = lower.split(/\s+/).filter(Boolean)
      for (let k = 1; k < words.length; k++) {
        nonOverallPrefixes.add(words.slice(0, k).join(" "))
      }
    }
  }
  for (const entry of entries) {
    if (/\s+overall$/i.test(entry.name)) {
      const stem = entry.name.replace(/\s+overall$/i, "").trim()
      if (stem && !nonOverallPrefixes.has(stem.toLowerCase())) {
        entry.name = stem
        if (entry.group?.memberLabel && /\s+overall$/i.test(entry.group.memberLabel)) {
          entry.group = {
            ...entry.group,
            memberLabel: entry.group.memberLabel.replace(/\s+overall$/i, "").trim() || stem,
          }
        }
      }
    }
  }

  entries.sort((a, b) => b.relevance - a.relevance || a.name.localeCompare(b.name))
  return { asOf: input.asOf, entries }
}

// ---------------------------------------------------------------------------
// Browser-side ordering and grouping
// ---------------------------------------------------------------------------

export type BenchmarkSort = "relevance" | "models" | "sources" | "recent" | "name"

/** What /evals opens on: broadest coverage & recency (`Most relevant`). */
export const DEFAULT_BENCHMARK_SORT: BenchmarkSort = "relevance"

export const BENCHMARK_SORTS: Array<{ id: BenchmarkSort; label: string; hint: string }> = [
  { id: "relevance", label: "Most relevant", hint: "Breadth of models and sources, discounted for dormant or saturated benchmarks" },
  { id: "recent", label: "Newest models", hint: "Release date of the newest model reported on it; ties by number of models" },
  { id: "models", label: "Most models", hint: "Popularity: how many models have a result on it" },
  { id: "sources", label: "Most sources", hint: "How many independent sources report it" },
  { id: "name", label: "A–Z", hint: "Alphabetical" },
]

export function compareBenchmarks(sort: BenchmarkSort) {
  return (a: BenchmarkIndexEntry, b: BenchmarkIndexEntry): number => {
    let cmp = 0
    switch (sort) {
      case "models":
        cmp = b.modelsCount - a.modelsCount
        break
      case "sources":
        cmp = b.sources.length - a.sources.length || b.modelsCount - a.modelsCount
        break
      case "recent":
        // Undated benchmarks sort last: unknown is neither old nor new.
        if (a.lastActiveDate && b.lastActiveDate) cmp = b.lastActiveDate.localeCompare(a.lastActiveDate)
        else if (a.lastActiveDate) cmp = -1
        else if (b.lastActiveDate) cmp = 1
        // Many benchmarks share a newest-model date; the widely
        // reported ones lead within it.
        cmp = cmp || b.modelsCount - a.modelsCount
        break
      case "name":
        cmp = 0
        break
      default:
        cmp = b.relevance - a.relevance
    }
    return cmp || a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
  }
}

export interface BenchmarkGroup {
  key: string
  entries: BenchmarkIndexEntry[]
  modelsCount: number
}

/** Entries filed under their primary category, biggest category first,
 *  with the catch-all last however large it is. */
export function groupByCategory(entries: readonly BenchmarkIndexEntry[]): BenchmarkGroup[] {
  const byKey = new Map<string, BenchmarkIndexEntry[]>()
  for (const entry of entries) {
    const list = byKey.get(entry.category)
    if (list) list.push(entry)
    else byKey.set(entry.category, [entry])
  }
  return [...byKey.entries()]
    .map(([key, list]) => ({
      key,
      entries: list,
      modelsCount: list.reduce((total, e) => total + e.modelsCount, 0),
    }))
    .sort((a, b) => {
      if (a.key === GENERAL_TAG) return 1
      if (b.key === GENERAL_TAG) return -1
      return b.entries.length - a.entries.length || a.key.localeCompare(b.key)
    })
}

/** Entries under their first letter; anything not A–Z files under "#". */
export function groupByInitial(entries: readonly BenchmarkIndexEntry[]): BenchmarkGroup[] {
  const byKey = new Map<string, BenchmarkIndexEntry[]>()
  for (const entry of entries) {
    const first = entry.name.trim().charAt(0).toUpperCase()
    const key = first >= "A" && first <= "Z" ? first : "#"
    const list = byKey.get(key)
    if (list) list.push(entry)
    else byKey.set(key, [entry])
  }
  return [...byKey.entries()]
    .map(([key, list]) => ({ key, entries: list, modelsCount: 0 }))
    .sort((a, b) => (a.key === "#" ? 1 : b.key === "#" ? -1 : a.key.localeCompare(b.key)))
}

export function matchesBenchmarkQuery(entry: BenchmarkIndexEntry, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (entry.name.toLowerCase().includes(q)) return true
  if (entry.id.toLowerCase().includes(q)) return true
  if (entry.tags.some((t) => t.toLowerCase().replace(/_/g, " ").includes(q))) return true
  if (entry.sources.some((s) => s.name.toLowerCase().includes(q) || s.slug.toLowerCase().includes(q))) return true
  return entry.evaluators.some((e) => e.toLowerCase().includes(q))
}

// ---------------------------------------------------------------------------
// Signal squares: a three-step fill plus "cannot say".
// ---------------------------------------------------------------------------

export type SignalLevel = "none" | "partial" | "full" | "flag" | "na"

export interface SignalReading {
  glyph: "R" | "S" | "P" | "C" | "X"
  name: string
  level: SignalLevel
  detail: string
}

const pct = (v: number) => `${Math.round(v * 100)}%`

const SATURATION_LEVEL: Record<SaturationCategory, SignalLevel> = {
  very_low: "full",
  low: "full",
  moderate: "partial",
  high: "flag",
  very_high: "flag",
}

export function signalReadings(entry: BenchmarkIndexEntry): SignalReading[] {
  const { reproducibility: r, completeness: c, provenance: p, comparability: x, saturation: s } = entry.signals
  const sourceNames = entry.sources.map((src) => src.name)
  const sourceList =
    sourceNames.length <= 4
      ? sourceNames.join(", ")
      : `${sourceNames.slice(0, 4).join(", ")} and ${sourceNames.length - 4} more`

  return [
    {
      glyph: "R",
      name: "Reproducibility",
      level: r == null ? "na" : r >= 0.8 ? "full" : r >= 0.05 ? "partial" : "none",
      detail:
        r == null
          ? "No results to assess."
          : `${pct(r)} of results disclose every setup item that applies.`,
    },
    {
      glyph: "S",
      name: "Saturation",
      level: s?.category == null ? "na" : SATURATION_LEVEL[s.category],
      detail:
        s == null
          ? SATURATION_NOT_PUBLISHED
          : s.index == null || s.category == null
            ? saturationReasonText(s)
            : `Index ${pct(s.index)} (${SATURATION_CATEGORY_LABEL[s.category].toLowerCase()}) over the top ${s.top_n} models` +
              (s.test_set_size != null
                ? `, n = ${s.test_set_size.toLocaleString()}${s.test_set_size_source === "card" ? " (from the benchmark card)" : ""}`
                : "") +
              ". Higher means the top models are harder to tell apart.",
    },
    {
      glyph: "P",
      name: "Provenance",
      level: p.sources >= 2 ? "full" : (p.thirdPartyShare ?? 0) > 0 ? "partial" : "none",
      detail:
        `${p.sources} ${p.sources === 1 ? "source" : "sources"}: ${sourceList}.` +
        (p.multiSourceShare != null && p.multiSourceShare > 0
          ? ` ${pct(p.multiSourceShare)} of model results are reported by more than one party.`
          : p.sources === 1 && (p.thirdPartyShare ?? 0) === 0
            ? " First-party reports only."
            : ""),
    },
    {
      glyph: "C",
      name: "Completeness",
      level: c == null ? "na" : c >= 0.7 ? "full" : c >= 0.35 ? "partial" : "none",
      detail: c == null ? "No benchmark card to assess." : `Benchmark card is ${pct(c)} filled in.`,
    },
    {
      glyph: "X",
      name: "Comparability",
      level:
        x.checks === 0
          ? "na"
          : x.divergent / x.checks > 0.25
            ? "flag"
            : x.divergent > 0
              ? "partial"
              : "full",
      detail:
        x.checks === 0
          ? "Nothing was measured twice, so there is nothing to compare."
          : `${x.divergent.toLocaleString()} of ${x.checks.toLocaleString()} repeated measurements disagree beyond the threshold.`,
    },
  ]
}

// ---------------------------------------------------------------------------
// Related benchmarks: a group shares one row.
// ---------------------------------------------------------------------------

export interface BenchmarkRow {
  /** The member the row leads with: the first in the caller's order, so
   *  it follows whatever the reader sorted by. */
  entry: BenchmarkIndexEntry
  /** Every member present, lead first; empty for an ungrouped benchmark. */
  members: BenchmarkIndexEntry[]
}

/**
 * Fold related benchmarks into single rows, keeping the caller's order (a
 * row sits where its first member came).
 *
 * Operates on the entries it is given: a group reduced to one member by a
 * filter is an ordinary row.
 */
export function collapseRelated(entries: readonly BenchmarkIndexEntry[]): BenchmarkRow[] {
  const byGroup = new Map<string, BenchmarkIndexEntry[]>()
  for (const entry of entries) {
    if (!entry.group) continue
    const list = byGroup.get(entry.group.key)
    if (list) list.push(entry)
    else byGroup.set(entry.group.key, [entry])
  }
  const emitted = new Set<string>()
  const rows: BenchmarkRow[] = []
  for (const entry of entries) {
    const members = entry.group ? byGroup.get(entry.group.key) : undefined
    if (!entry.group || !members || members.length < 2) {
      rows.push({ entry, members: [] })
      continue
    }
    if (emitted.has(entry.group.key)) continue
    emitted.add(entry.group.key)
    rows.push({ entry: members[0], members })
  }
  return rows
}
