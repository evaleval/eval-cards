// The flat benchmark index: one entry per benchmark, every source that
// reports it folded into that entry.
//
// This replaces the family > composite > benchmark browse tree. A source
// (a leaderboard, a suite, a paper) is no longer a level you click
// through; it is a fact about a benchmark, listed against it.
//
// Pure and isomorphic: the server assembles entries from snapshot rows
// (`buildBenchmarkIndex`), the browser sorts, filters and groups them.

import categoriesJson from "@/data/benchmarks/categories.json"
import {
  assignGroups,
  buildLexicon,
  displayName,
  type GroupMembership,
} from "@/lib/benchmark-names"
import { getCuratedTags } from "@/lib/benchmark-tags"
import { inferCategoriesWithBasis, type CategoryBasis } from "@/lib/category-inference"
import { computeSaturationMetrics, type SaturationCategory } from "@/lib/saturation"

// ---------------------------------------------------------------------------
// Policy thresholds. Each is one named constant on purpose: the coalition
// has not settled a retirement policy, so these are the knobs to turn when
// it does. Nothing is hidden by default (see DEFAULT_HIDE_* below).
// ---------------------------------------------------------------------------

/** A benchmark is "dormant" when the newest model reported on it was
 *  released more than this many months before the snapshot (or, where no
 *  model is dated, its latest evaluation run is that old). */
export const DORMANT_AFTER_MONTHS = 12

/** A benchmark is "saturated" at or above this saturation index. 0.7 is
 *  the lower edge of the reference method's "high" band ("models largely
 *  indistinguishable"), evaleval/benchmark-saturation. */
export const SATURATED_AT = 0.7

/** Whether the index hides dormant / saturated benchmarks before the
 *  reader asks. Off until the thresholds above are agreed. */
export const DEFAULT_HIDE_DORMANT = false
export const DEFAULT_HIDE_SATURATED = false

const SATURATION_TOP_N = 5

export type BenchmarkActivity = "active" | "dormant" | "unknown"

export interface BenchmarkIndexSource {
  slug: string
  name: string
  models: number
  /** Per-source page id; null when the source has no page of its own. */
  evaluationId: string | null
}

export interface BenchmarkIndexSaturation {
  /** Saturation index in [0, 1]; higher = top models harder to tell apart. */
  index: number
  category: SaturationCategory
  testSetSize: number
  /** Where `testSetSize` came from. */
  sizeSource: "results" | "card"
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
  /** S: null when it cannot be computed (no test-set size, no declared
   *  scale, or fewer than five models). */
  saturation: BenchmarkIndexSaturation | null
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
  /** Category tags, most specific first; never empty. */
  tags: string[]
  /** True when `tags` were inferred here from the benchmark's name or
   *  source because the curated taxonomy has not reached it yet
   *  (lib/category-inference.ts). */
  tagsInferred: boolean
  /** What the inference rested on, when `tagsInferred`. */
  tagsBasis?: CategoryBasis | "group"
  /** The tag this benchmark is filed under in the grouped view. */
  category: string
  agentic: boolean
  /** Every source reporting this benchmark, most models first. */
  sources: BenchmarkIndexSource[]
  evaluators: string[]
  verified: boolean
  modelsCount: number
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
  has_cost_metric?: boolean
  has_latency_metric?: boolean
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
  results: number
  newest_model_date: string | null
  newest_model_name: string | null
  last_run_date: string | null
  completeness: number | null
  metrics_count?: number
  has_cost_metric?: boolean
  has_latency_metric?: boolean
  top_score?: number | null
}

export interface BenchmarkIndexSaturationRow {
  benchmark_id: string
  /** Top scores on a 0 to 1 scale, best first, one per model. */
  top: number[]
  test_set_size: number | null
  /** True when no result recorded a size and the benchmark card's was used. */
  size_from_card?: boolean
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

const GENERAL_TAG = "general"
const AGENTIC_TAG = "agentic"

/** The tag a benchmark is filed under: its first subject tag. "general"
 *  is the taxonomy's catch-all and "agentic" an interaction style, so
 *  either is a last resort. */
export function primaryCategory(tags: readonly string[]): string {
  const subject = tags.find((t) => t !== GENERAL_TAG && t !== AGENTIC_TAG)
  if (subject) return subject
  if (tags.includes(AGENTIC_TAG)) return AGENTIC_TAG
  return GENERAL_TAG
}

function isUncategorised(entry: Pick<BenchmarkIndexEntry, "tags">): boolean {
  return entry.tags.length === 1 && entry.tags[0] === GENERAL_TAG
}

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
  const s = entry.signals.saturation
  return s != null && s.index >= SATURATED_AT
}

function saturationFor(row: BenchmarkIndexSaturationRow | undefined): BenchmarkIndexSaturation | null {
  if (!row || row.test_set_size == null || !(row.test_set_size > 0)) return null
  const top = row.top.filter((v) => Number.isFinite(v))
  if (top.length < SATURATION_TOP_N) return null
  // A top score outside 0 to 1 means the declared bounds do not describe
  // the scores; the page-level signal refuses those too.
  if (top.some((v) => v < -1e-9 || v > 1 + 1e-9)) return null
  const clamped = top.map((v) => Math.min(1, Math.max(0, v)))
  const m = computeSaturationMetrics(clamped, row.test_set_size, SATURATION_TOP_N)
  if (m.seDelta === 0 && m.s1 !== m.sN) return null
  return {
    index: m.sIndex,
    category: m.category,
    testSetSize: row.test_set_size,
    sizeSource: row.size_from_card ? "card" : "results",
  }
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
  saturation: BenchmarkIndexSaturationRow[]
}): BenchmarkIndexPayload {
  const mergedById = new Map(input.merged.map((row) => [row.benchmark_id, row]))
  const resultsById = new Map(input.results.map((row) => [row.benchmark_id, row]))
  const saturationById = new Map(input.saturation.map((row) => [row.benchmark_id, row]))

  const slicesByParent = new Map<string, number>()
  const groups = new Map<string, BenchmarkIndexEvalRow[]>()
  for (const row of input.evals) {
    if (row.is_slice) {
      if (row.parent_benchmark_id) {
        slicesByParent.set(row.parent_benchmark_id, (slicesByParent.get(row.parent_benchmark_id) ?? 0) + 1)
      }
      continue
    }
    const list = groups.get(row.benchmark_id)
    if (list) list.push(row)
    else groups.set(row.benchmark_id, [row])
  }

  const entries: BenchmarkIndexEntry[] = []
  for (const [id, rows] of groups) {
    // The source with the most models speaks for the benchmark where
    // nothing more canonical does.
    const bySize = [...rows].sort(largestEvalFirst)
    const lead = bySize[0]
    const merged = mergedById.get(id)
    const agg = resultsById.get(id)

    const sources: BenchmarkIndexSource[] = merged
      ? merged.sources.map((s) => ({
          slug: s.composite_slug,
          name: s.composite_display_name || s.composite_slug,
          models: s.models_count,
          evaluationId: s.evaluation_id,
        }))
      : bySize.map((row) => ({
          slug: row.composite_slug,
          name: row.composite_display_name || row.composite_slug,
          models: row.models_count,
          evaluationId: row.evaluation_id,
        }))
    sources.sort((a, b) => b.models - a.models || a.name.localeCompare(b.name))

    // Curated categories.json takes precedence when it carries specific
    // (non-general) tags, so freshly curated fixes (e.g. Claw-Eval, Finance
    // Agent, OpenAI-MRCR, FLEURS) apply immediately without waiting on an
    // upstream warehouse rebuild.
    const curated = getCuratedTags(
      [id, merged?.display_name, lead.canonical_display_name, lead.evaluation_name],
      { allowGeneral: false },
    )
    const tagSet = new Set<string>()
    if (curated) {
      for (const tag of curated) if (tag) tagSet.add(tag)
    } else {
      for (const row of bySize) for (const tag of row.derived_tags) if (tag) tagSet.add(tag)
    }
    // Subject tags first, then the interaction style, then the catch-all,
    // which is dropped whenever anything more specific is known.
    let tags = [...tagSet].filter((t) => t !== GENERAL_TAG && t !== AGENTIC_TAG)
    if (tagSet.has(AGENTIC_TAG)) tags.push(AGENTIC_TAG)
    let tagsInferred = false
    let tagsBasis: CategoryBasis | undefined
    if (tags.length === 0) {
      const { tags: inferred, basis } = inferCategoriesWithBasis({
        names: [id, merged?.display_name, lead.canonical_display_name, lead.evaluation_name],
        sourceSlugs: bySize.map((row) => row.composite_slug),
        metric: merged?.metric_name || lead.metric_name,
        domains: bySize.flatMap((row) => row.domains),
        datasets: bySize.map((row) => row.dataset_name),
        prose: bySize.flatMap((row) => [row.overview, row.goal]),
      })
      tagsInferred = inferred.length > 0
      tagsBasis = basis ?? undefined
      tags =
        inferred.length > 0
          ? [...inferred.filter((t) => t !== AGENTIC_TAG), ...inferred.filter((t) => t === AGENTIC_TAG)]
          : [GENERAL_TAG]
    }
    const agentic = tagSet.has(AGENTIC_TAG) || tags.includes(AGENTIC_TAG)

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
    const saturationRow = saturationById.get(id)
    const saturation = saturationFor(saturationRow)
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
    const hasCostMetric =
      agg?.has_cost_metric === true || rows.some((r) => r.has_cost_metric === true)
        ? true
        : undefined
    const hasLatencyMetric =
      agg?.has_latency_metric === true || rows.some((r) => r.has_latency_metric === true)
        ? true
        : undefined
    const satTop = saturationRow?.top?.[0]
    const topScore =
      typeof agg?.top_score === "number" && Number.isFinite(agg.top_score)
        ? agg.top_score
        : typeof satTop === "number" && Number.isFinite(satTop) && satTop >= 0 && satTop <= 1
          ? satTop
          : undefined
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
      name: merged?.display_name || lead.canonical_display_name || lead.evaluation_name || id,
      href: merged
        ? `/evals/${encodeBenchmarkPath(merged.benchmark_id)}`
        : `/evals/${lead.evaluation_id.replace(/%2F/g, "/")}`,
      merged: Boolean(merged),
      description: truncate(
        bySize.find((row) => row.overview && !PLACEHOLDER.test(row.overview.trim()))?.overview,
        200,
      ),
      tags,
      tagsInferred,
      tagsBasis,
      category: primaryCategory(tags),
      agentic,
      sources,
      evaluators,
      verified: rows.some((row) => row.verified_evaluator_names.length > 0),
      modelsCount,
      resultsCount: mergedCounts?.results_count ?? agg?.results ?? sum((r) => r.prov_results),
      slicesCount: slicesByParent.get(id) ?? 0,
      metric: merged?.metric_name || lead.metric_name || null,
      ...(metricsCount !== undefined ? { metricsCount } : {}),
      ...(hasCostMetric ? { hasCostMetric } : {}),
      ...(hasLatencyMetric ? { hasLatencyMetric } : {}),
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
        saturated: saturation != null && saturation.index >= SATURATED_AT,
      }),
    })
  }

  // Names: spellings are learned from the corpus (every styled name any
  // source wrote, plus the curated category file) and applied to all of
  // it, so a slug takes the form a person already gave that benchmark.
  const lexicon = buildLexicon(
    [
      ...entries.map((e) => e.name),
      ...input.evals.flatMap((row) => [row.canonical_display_name ?? "", row.evaluation_name ?? ""]),
    ],
    Object.keys(categoriesJson as Record<string, string[]>),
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

  // A benchmark still uncategorised may inherit from its group ("Terminal
  // Bench 2 Autosaddler Test" is filed where Terminal-Bench is), guarded
  // against minority poisoning: a lone niche subtask (e.g. 1 multimodal or
  // law split out of 25) must not paint an otherwise uncategorised group.
  // Inheritance triggers when the group's base/overall anchor is categorised,
  // OR when categorised members cover at least 25% of the group (and >= 2
  // members, or >= 50% of a 2-3 member group).
  const groupMembers = new Map<string, BenchmarkIndexEntry[]>()
  for (const entry of entries) {
    if (!entry.group) continue
    const list = groupMembers.get(entry.group.key) ?? []
    list.push(entry)
    groupMembers.set(entry.group.key, list)
  }
  const isGroupAnchor = (entry: BenchmarkIndexEntry): boolean =>
    Boolean(
      entry.group &&
        (entry.group.memberLabel === entry.name || /^overall$/i.test(entry.group.memberLabel.trim())),
    )

  for (const [groupKey, members] of groupMembers) {
    const categorised = members.filter((m) => !isUncategorised(m))
    if (categorised.length === 0) continue
    const anchor = categorised.find(isGroupAnchor)
    const quorum =
      Boolean(anchor) ||
      (categorised.length >= 2 && categorised.length * 4 >= members.length) ||
      categorised.length * 2 >= members.length

    if (quorum) {
      let inheritedTags: string[]
      if (anchor) {
        inheritedTags = anchor.tags
      } else {
        const votes = new Map<string, number>()
        for (const m of categorised) {
          for (const tag of m.tags) votes.set(tag, (votes.get(tag) ?? 0) + 1)
        }
        const top = Math.max(...votes.values())
        inheritedTags = [...votes.entries()]
          .filter(([, n]) => n === top)
          .map(([tag]) => tag)
          .slice(0, 3)
      }
      for (const entry of members) {
        if (!isUncategorised(entry)) continue
        entry.tags = inheritedTags
        entry.tagsInferred = true
        entry.tagsBasis = "group"
        entry.category = primaryCategory(inheritedTags)
        entry.agentic = entry.agentic || inheritedTags.includes(AGENTIC_TAG)
      }
    }

    // A group is filed under one category, so "group by category" never
    // splits it across sections: prefer the categorised base/overall anchor,
    // else the category carried by the plurality of categorised members
    // (ties broken by highest model count). Each member keeps its own tags.
    const postCategorised = members.filter((m) => !isUncategorised(m))
    if (postCategorised.length === 0) continue
    const postAnchor = postCategorised.find(isGroupAnchor)
    let groupCategory: string
    if (postAnchor) {
      groupCategory = postAnchor.category
    } else {
      const catCounts = new Map<string, { count: number; maxModels: number }>()
      for (const m of postCategorised) {
        const cur = catCounts.get(m.category) ?? { count: 0, maxModels: -1 }
        cur.count += 1
        if (m.modelsCount > cur.maxModels) cur.maxModels = m.modelsCount
        catCounts.set(m.category, cur)
      }
      groupCategory = [...catCounts.entries()].sort(
        (a, b) => b[1].count - a[1].count || b[1].maxModels - a[1].maxModels || a[0].localeCompare(b[0]),
      )[0][0]
    }
    // Only unify category across the group when quorum holds (or all members
    // are categorised); otherwise leave uncategorised members general.
    if (quorum || postCategorised.length === members.length) {
      for (const entry of members) {
        if (entry.group?.key === groupKey) entry.category = groupCategory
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

/** What /evals opens on: benchmarks the newest models are being run on. */
export const DEFAULT_BENCHMARK_SORT: BenchmarkSort = "recent"

export const BENCHMARK_SORTS: Array<{ id: BenchmarkSort; label: string; hint: string }> = [
  { id: "recent", label: "Newest models", hint: "Release date of the newest model reported on it; ties by number of models" },
  { id: "relevance", label: "Most relevant", hint: "Breadth of models and sources, discounted for dormant or saturated benchmarks" },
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
      level: s == null ? "na" : s.index >= SATURATED_AT ? "flag" : s.index >= 0.3 ? "partial" : "full",
      detail:
        s == null
          ? "Not computable: needs five models, a declared score scale and a recorded test-set size."
          : `Index ${pct(s.index)} (${s.category.replace("_", " ")}) over the top 5 models, n = ${s.testSetSize.toLocaleString()}${s.sizeSource === "card" ? " (from the benchmark card)" : ""}. Higher means the top models are harder to tell apart.`,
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
