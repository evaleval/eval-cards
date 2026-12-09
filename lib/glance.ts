import "server-only"

// "At a glance" payloads for a single benchmark page and a single model
// page: the findings the record supports, assembled from the benchmark
// index, the insights readings and the per-model standings (all cached
// per process). Scores here are on a 0–1, higher-is-better scale only;
// a benchmark with no such readings gets a glance without scores.

import { areaOf, type AreaId } from "@/lib/benchmark-areas"
import {
  normalizeGlanceFieldPoints,
  normalizeGlanceModelEntries,
  normalizeGlanceModelName,
} from "@/lib/benchmark-glance"
import {
  compareBenchmarks,
  DEFAULT_BENCHMARK_SORT,
  isSaturated,
  type BenchmarkIndexEntry,
} from "@/lib/benchmark-index"
import {
  findSupersedingPatch,
  getPatchRevisionInfo,
  type SupersededPatchNotice,
} from "@/lib/benchmark-versions"
import {
  getBenchmarkFields,
  getBenchmarkIndex,
  getBenchmarkMetricField,
  getBenchmarkSpreads,
  getInsights,
  getModelStandings,
  getNativeBenchmarkField,
} from "@/lib/data-backend"
import { scoreDensity, type ScoreDensity } from "@/lib/score-density"
import type { BenchmarkFieldScale, FieldPoint } from "@/lib/view-data"

export type { BenchmarkFieldScale }

const SAME = 0.0005

export interface BenchmarkGlance {
  id: string
  /** Path form of the page id, for the existing embed routes. */
  embedId: string
  name: string
  area: AreaId
  category: string
  activity: BenchmarkIndexEntry["activity"]
  saturated: boolean
  saturationIndex: number | null
  modelsCount: number
  sourcesCount: number
  newestModelName: string | null
  newestModelDate: string | null
  /** Related benchmarks (versions, sub-scores), this one included. */
  related: Array<{ id: string; label: string; href: string; models: number; current: boolean }>
  relatedLabel: string | null
  /** Present when this benchmark is an older Type 1 patch revision or Type 3 rolling edition. */
  supersededBy?: SupersededPatchNotice | null
  /** Best first, one per model; `key` is the model's route id. */
  top: Array<{ key: string; model: string; baseKey?: string; developer: string | null; score: number; source: string }>
  /** Best score so far by month of model release, with who held it. */
  frontier: Array<{ month: string; best: number; model: string | null; record: boolean }>
  recordHolders: number
  claims: { pairs: number; same: number; differ: number; labHigher: number; medianGap: number } | null
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

export async function getBenchmarkGlance(benchmarkId: string): Promise<BenchmarkGlance | null> {
  const [index, insights] = await Promise.all([getBenchmarkIndex(), getInsights()])
  const entry = index.entries.find((e) => e.id === benchmarkId)
  if (!entry) return null

  const related = entry.group
    ? index.entries
        .filter((e) => e.group?.key === entry.group!.key)
        .sort((a, b) => {
          const ra = getPatchRevisionInfo(a.id, a.name)?.rank ?? -1
          const rb = getPatchRevisionInfo(b.id, b.name)?.rank ?? -1
          if (ra !== rb) return rb - ra
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
        })
        .map((e) => ({
          id: e.id,
          label: e.group?.memberLabel ?? e.name,
          href: e.href,
          models: e.modelsCount,
          current: e.id === entry.id,
        }))
    : []
  const supersededBy = findSupersedingPatch(entry, index.entries)

  const cells = insights.lifecycle
    .filter((l) => l.benchmark_id === benchmarkId)
    .sort((a, b) => a.month.localeCompare(b.month))
  const frontier: BenchmarkGlance["frontier"] = []
  let running = -1
  let leader: string | null = null
  let recordHolders = 0
  for (const cell of cells) {
    const record = cell.best > running
    if (record) {
      running = cell.best
      const model = cell.best_model ? normalizeGlanceModelName(cell.best_model, cell.best_developer) : null
      if (model !== leader) recordHolders += 1
      leader = model
    }
    frontier.push({ month: cell.month, best: running, model: leader, record })
  }

  const pairs = insights.claims.filter((c) => c.benchmark_id === benchmarkId)
  const differ = pairs.filter((c) => Math.abs(c.lab - c.others) >= SAME)

  return {
    id: entry.id,
    embedId: entry.href.replace(/^\/evals\//, ""),
    name: entry.name,
    area: areaOf(entry.category),
    category: entry.category,
    activity: entry.activity,
    saturated: isSaturated(entry),
    saturationIndex: entry.signals.saturation?.index ?? null,
    modelsCount: entry.modelsCount,
    sourcesCount: entry.sources.length,
    newestModelName: entry.newestModelName ? normalizeGlanceModelName(entry.newestModelName) : null,
    newestModelDate: entry.newestModelDate,
    related: related.length > 1 ? related : [],
    relatedLabel: related.length > 1 ? (entry.group?.label ?? null) : null,
    supersededBy,
    top: normalizeGlanceModelEntries(
      insights.topModels
        .filter((t) => t.benchmark_id === benchmarkId)
        .sort((a, b) => b.score - a.score)
        .map((t) => ({ key: t.model_key, model: t.model, developer: t.developer, score: t.score, source: t.source })),
    ),
    frontier,
    recordHolders,
    claims:
      pairs.length >= 3
        ? {
            pairs: pairs.length,
            same: pairs.length - differ.length,
            differ: differ.length,
            labHigher: differ.filter((c) => c.lab > c.others).length,
            medianGap: median(differ.map((c) => c.lab - c.others)),
          }
        : null,
  }
}

export interface ModelGlance {
  /** Benchmarks with a comparable (0–1) score for this model. */
  scored: number
  /** Of those, the ones where five or more models are scored. */
  ranked: number
  first: number
  topThree: number
  /** Median standing among ranked benchmarks: 0 = best, 1 = last. */
  medianStanding: number | null
  byArea: Array<{
    area: AreaId
    benchmarks: Array<{ id: string; name: string; href: string; rank: number; total: number; score: number }>
  }>
  leads: Array<{ id: string; name: string; href: string; score: number; total: number }>
  /** Every benchmark with a comparable score, in the benchmark index's
   *  order (most recently used, then most models), each with the spread
   *  of all models' scores so one chart can place this model in it. */
  benchmarks: Array<{
    id: string
    name: string
    href: string
    area: AreaId
    category: string
    score: number
    rank: number
    total: number
    spread: { min: number; q1: number; median: number; q3: number; max: number } | null
    /** Related benchmarks (versions, sub-scores) share a key; the list
     *  keeps them together in name order. */
    groupKey: string | null
    /** The metric the score, rank and field are all read on. */
    metric: string | null
    /** About the benchmark itself, for the row's hover card. */
    description: string | null
    sources: string[]
    modelsCount: number
    knownDeveloperModelsCount?: number
    newestModelName: string | null
    newestModelDate: string | null
    activity: BenchmarkIndexEntry["activity"]
    saturationIndex: number | null
  }>
  /** This model's key in the per-benchmark fields. */
  modelKey: string
  measuredBy: { labOnly: number; thirdPartyOnly: number; both: number }
  claims: { pairs: number; same: number; labHigher: number; differ: number } | null
}

/** Standings only mean something with a field to stand in. */
const MIN_FIELD = 5

export async function getModelGlance(routeId: string): Promise<ModelGlance | null> {
  const [index, standings, insights, spreads] = await Promise.all([
    getBenchmarkIndex(),
    getModelStandings(),
    getInsights(),
    getBenchmarkSpreads(),
  ])
  let decoded = routeId
  try {
    decoded = decodeURIComponent(routeId)
  } catch {
    // keep the raw id
  }
  const modelKey =
    [routeId, decoded, encodeURIComponent(decoded)].find((key) => standings.has(key)) ?? routeId
  const rows = standings.get(modelKey)
  if (!rows || rows.length === 0) return null
  const byId = new Map(index.entries.map((e) => [e.id, e]))
  const known = rows.filter((r) => byId.has(r.benchmark_id))
  const ranked = known.filter((r) => r.total >= MIN_FIELD)

  const areaMap = new Map<AreaId, ModelGlance["byArea"][number]["benchmarks"]>()
  for (const r of ranked) {
    const entry = byId.get(r.benchmark_id)!
    const area = areaOf(entry.category)
    const list = areaMap.get(area) ?? []
    list.push({ id: entry.id, name: entry.name, href: entry.href, rank: r.rank, total: r.total, score: r.score })
    areaMap.set(area, list)
  }

  const modelKeys = new Set([routeId, decoded, encodeURIComponent(decoded)])
  const pairs = insights.claims.filter((c) => modelKeys.has(c.model_key))
  const differ = pairs.filter((c) => Math.abs(c.lab - c.others) >= SAME)

  return {
    scored: known.length,
    ranked: ranked.length,
    first: ranked.filter((r) => r.rank === 1).length,
    topThree: ranked.filter((r) => r.rank <= 3).length,
    medianStanding: ranked.length ? median(ranked.map((r) => (r.rank - 1) / Math.max(1, r.total - 1))) : null,
    byArea: [...areaMap.entries()]
      .map(([area, benchmarks]) => ({ area, benchmarks: benchmarks.sort((a, b) => a.rank / a.total - b.rank / b.total) }))
      .sort((a, b) => b.benchmarks.length - a.benchmarks.length),
    leads: ranked
      .filter((r) => r.rank === 1)
      .map((r) => {
        const entry = byId.get(r.benchmark_id)!
        return { id: entry.id, name: entry.name, href: entry.href, score: r.score, total: r.total }
      })
      .sort((a, b) => b.total - a.total),
    benchmarks: known
      .map((r) => ({ r, entry: byId.get(r.benchmark_id)! }))
      .sort((a, b) => compareBenchmarks(DEFAULT_BENCHMARK_SORT)(a.entry, b.entry))
      .map(({ r, entry }) => ({
        id: entry.id,
        name: entry.name,
        href: entry.href,
        area: areaOf(entry.category),
        category: entry.category,
        score: r.score,
        rank: r.rank,
        total: r.total,
        spread: spreads.get(entry.id) ?? null,
        groupKey: entry.group?.key ?? null,
        metric: entry.metric,
        description: entry.description,
        sources: entry.sources.map((src) => src.name),
        modelsCount: entry.modelsCount,
        ...(entry.knownDeveloperModelsCount != null
          ? { knownDeveloperModelsCount: entry.knownDeveloperModelsCount }
          : {}),
        newestModelName: entry.newestModelName ? normalizeGlanceModelName(entry.newestModelName) : null,
        newestModelDate: entry.newestModelDate,
        activity: entry.activity,
        saturationIndex: entry.signals.saturation?.index ?? null,
      })),
    modelKey,
    measuredBy: {
      labOnly: known.filter((r) => r.first_party && !r.third_party).length,
      thirdPartyOnly: known.filter((r) => r.third_party && !r.first_party).length,
      both: known.filter((r) => r.first_party && r.third_party).length,
    },
    claims: pairs.length
      ? {
          pairs: pairs.length,
          same: pairs.length - differ.length,
          differ: differ.length,
          labHigher: differ.filter((c) => c.lab > c.others).length,
        }
      : null,
  }
}

export interface BenchmarkField {
  total: number
  /** True when `points` is a sample of a larger field. */
  sampled: boolean
  points: FieldPoint[]
  /** The spread of every model's score, not only the sampled ones. */
  density: ScoreDensity | null
  /** Absent for standard 0–1 higher-is-better percent fields; present for native scales (e.g. 0–4 points, Elo, lower-is-better). */
  scale?: BenchmarkFieldScale
}

/** A chart cannot usefully draw thousands of dots: beyond this, the top of
 *  the field is kept whole and the rest thinned evenly by rank. */
const FIELD_MAX = 240
const FIELD_TOP = 60

/**
 * The models scored on one benchmark, best first, for a chart to draw.
 * `keep` (a model's route id) is always included, so the model whose page
 * asked is never thinned out of its own chart. `metric` replaces the
 * benchmark's lead metric with the one the page has selected.
 */
export async function getBenchmarkField(
  benchmarkId: string,
  keep?: string | null,
  metric?: string | null,
  slice?: string | null,
): Promise<BenchmarkField | null> {
  const comparable = slice
    ? undefined
    : metric
      ? await getBenchmarkMetricField(benchmarkId, metric)
      : (await getBenchmarkFields()).get(benchmarkId)

  let all: FieldPoint[] | undefined = comparable
  let scale: BenchmarkFieldScale | undefined
  if (!all || all.length === 0) {
    const native = typeof getNativeBenchmarkField === "function"
      ? await getNativeBenchmarkField(benchmarkId, metric, slice)
      : null
    if (!native || native.points.length === 0) return null
    all = native.points
    scale = native.scale
  }

  const density = scoreDensity(
    all.map((p) => p.score),
    96,
    scale ? { min: scale.min, max: scale.max } : { min: 0, max: 1 },
  )
  const lowerIsBetter = Boolean(scale?.lowerIsBetter)
  if (all.length <= FIELD_MAX) {
    return {
      total: all.length,
      sampled: false,
      points: normalizeGlanceFieldPoints(all),
      density,
      ...(scale ? { scale } : {}),
    }
  }
  const kept = new Set<FieldPoint>(all.slice(0, FIELD_TOP))
  const rest = all.slice(FIELD_TOP)
  const step = rest.length / (FIELD_MAX - FIELD_TOP)
  for (let i = 0; i < FIELD_MAX - FIELD_TOP; i++) kept.add(rest[Math.floor(i * step)])
  // Every model that held the best score in its day stays, so the
  // record line a chart draws from the sample is the true one.
  let best = lowerIsBetter ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
  const byDate = all
    .filter((q) => q.date)
    .sort((a, b) => a.date!.localeCompare(b.date!) || (lowerIsBetter ? a.score - b.score : b.score - a.score))
  for (const p of byDate) {
    if (lowerIsBetter ? p.score < best : p.score > best) {
      best = p.score
      kept.add(p)
    }
  }
  const own = keep ? all.find((p) => p.key === keep) : null
  if (own) kept.add(own)
  return {
    total: all.length,
    sampled: true,
    points: normalizeGlanceFieldPoints(all.filter((p) => kept.has(p))),
    density,
    ...(scale ? { scale } : {}),
  }
}
