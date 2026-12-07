import { AREAS, areaOf, type AreaId } from "@/lib/benchmark-areas"
import { cachedGzipJson } from "@/lib/cached-json-response"
import { getBenchmarkIndex } from "@/lib/data-backend"
import { getConnection, serialized } from "@/lib/duckdb"
import { isOfficialDeveloper } from "@/lib/known-developers"
import { cleanModelDisplayName } from "@/lib/model-display-name"
import { resolveOpenModelParamsBillions } from "@/lib/model-params"
import { fetchHeadline } from "@/lib/sidecars"
import {
  buildReproducibilitySlice,
  sanitizeAaMetricsMap,
  type CostFrontierBenchmark,
  type CostFrontierObservation,
  type CoverageMatrixBenchmarkCol,
  type CoverageMatrixCell,
  type CoverageMatrixModelRow,
  type ModelMetadataLite,
  type ProvenanceClass,
  type RawAaModelMetrics,
  type ReproducibilitySlice,
  type TradeoffMetaPayload,
} from "@/lib/tradeoff-data"

const TTL_MS = 600_000

type Row = Record<string, unknown>

async function queryRows(sql: string): Promise<Row[]> {
  return serialized(async () => {
    const conn = await getConnection()
    const reader = await conn.runAndReadAll(sql)
    return reader.getRowObjectsJS() as Row[]
  })
}

function asStr(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v)
}

function asOptStr(v: unknown): string | null {
  if (typeof v !== "string") return null
  const t = v.trim()
  return t.length > 0 ? t : null
}

function asNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v
  if (typeof v === "bigint") return Number(v)
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function asOptBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v
  return null
}

function normalizeProvenance(rel: string | null): ProvenanceClass {
  if (rel === "third_party") return "third_party"
  if (rel === "first_party") return "first_party"
  if (rel === "collaborative") return "collaborative"
  return "unspecified"
}

function classifyAaMetricField(metricId: string): keyof RawAaModelMetrics | null {
  const m = metricId.toLowerCase()
  if (m.includes("blended") && m.includes("price")) return "blendedPrice"
  if (m.includes("input") && m.includes("price")) return "inputPrice"
  if (m.includes("output") && m.includes("price")) return "outputPrice"
  if (m.includes("tokens-per-second") || m.includes("tokens_per_second") || m.includes("tok/s")) {
    return "tokPerSec"
  }
  if (m.includes("time-to-first-answer") || m.includes("ttfa")) return "ttfa"
  if (m.includes("time-to-first-token") || m.includes("ttft")) return "ttft"
  return null
}

async function detectCapabilities(): Promise<{
  hasCanonicalScale: boolean
  hasIsHeadline: boolean
  hasMetricIdEffective: boolean
  hasMergedView: boolean
}> {
  const [cols, tables] = await Promise.all([
    queryRows("DESCRIBE eval_results_view"),
    queryRows(
      "SELECT table_name FROM information_schema.tables WHERE table_name = 'merged_evals_view'",
    ),
  ])
  const colSet = new Set(cols.map((r) => asStr(r.column_name)))
  return {
    hasCanonicalScale: colSet.has("score_canonical") && colSet.has("scale_conversion"),
    hasIsHeadline: colSet.has("is_headline"),
    hasMetricIdEffective: colSet.has("metric_id_effective"),
    hasMergedView: tables.length > 0,
  }
}

async function buildTradeoffMeta(): Promise<TradeoffMetaPayload> {
  const generatedAt = new Date().toISOString()
  const [caps, index, headline] = await Promise.all([
    detectCapabilities(),
    getBenchmarkIndex(),
    fetchHeadline(),
  ])

  const headlineClause = caps.hasIsHeadline ? "AND r.is_headline" : ""
  const scoreExpr = caps.hasCanonicalScale ? "COALESCE(r.score_canonical, r.score)" : "r.score"
  const metricMatchCol = caps.hasMetricIdEffective
    ? "COALESCE(r.metric_id_effective, r.metric_id)"
    : "r.metric_id"

  // 1. Artificial Analysis pricing & speed extraction (filtering 0.000 sentinels via sanitizeAaMetricsMap)
  const aaRows = await queryRows(`
    SELECT
      COALESCE(r.model_route_id, r.model_key) AS model_key,
      r.model_info.name AS model_name,
      ${metricMatchCol} AS metric_id,
      r.score AS score
    FROM eval_results_view r
    WHERE (r.benchmark_id = 'artificial-analysis-llms' OR starts_with(r.evaluation_id, 'artificial-analysis-llms'))
      AND r.score IS NOT NULL
      ${headlineClause}
    ORDER BY 1, 3, 4
  `)

  const rawAaByModel: Record<string, RawAaModelMetrics> = {}
  for (const row of aaRows) {
    const modelKey = asOptStr(row.model_key)
    const metricId = asOptStr(row.metric_id)
    const score = asNum(row.score)
    if (!modelKey || !metricId || score === null) continue
    const field = classifyAaMetricField(metricId)
    if (!field) continue
    const entry = rawAaByModel[modelKey] ?? {}
    // If multiple readings exist, prefer a positive value over a 0.000 sentinel.
    const prev = entry[field]
    if (prev == null || (prev <= 0 && score > 0)) {
      entry[field] = score
    }
    rawAaByModel[modelKey] = entry
  }

  const { aaByModel, stats: aaStats } = sanitizeAaMetricsMap(rawAaByModel)

  // 2. Compact model metadata lookup (params_billions, release_date, open_weights)
  const modelRows = await queryRows(`
    SELECT
      COALESCE(route_id, model_key) AS route_id,
      model_id,
      model_key,
      COALESCE(canonical_model_name, model_name, model_id) AS name,
      developer,
      params_billions,
      CAST(release_date AS VARCHAR) AS release_date,
      open_weights,
      COALESCE(benchmarks_count, 0) AS benchmarks_count,
      COALESCE(evaluations_count, 0) AS evaluations_count
    FROM models_view
    ORDER BY 1, model_key
  `)

  const modelMeta: Record<string, ModelMetadataLite> = {}
  const modelOrderMeta = new Map<
    string,
    {
      name: string
      developer: string
      paramsBillions: number | null
      releaseDate: string | null
      openWeights: boolean | null
      benchmarksCount: number
    }
  >()

  for (const row of modelRows) {
    const id = asOptStr(row.route_id)
    if (!id) continue
    const name = asOptStr(row.name) ?? id
    const developer = asOptStr(row.developer) ?? "Unknown"
    const openWeights = asOptBool(row.open_weights)
    const paramsBillions = resolveOpenModelParamsBillions({
      paramsBillions: asNum(row.params_billions),
      openWeights,
      modelId: asOptStr(row.model_id),
      modelKey: asOptStr(row.model_key) ?? id,
      modelName: name,
    })
    const releaseDate = asOptStr(row.release_date)
    const benchmarksCount = asNum(row.benchmarks_count) ?? 0

    if (paramsBillions !== null || releaseDate !== null || openWeights !== null || aaByModel[id]) {
      modelMeta[id] = {
        name,
        developer,
        paramsBillions: paramsBillions !== null && paramsBillions > 0 ? paramsBillions : null,
        releaseDate,
        openWeights,
      }
    }
    modelOrderMeta.set(id, {
      name,
      developer,
      paramsBillions: paramsBillions !== null && paramsBillions > 0 ? paramsBillions : null,
      releaseDate,
      openWeights,
      benchmarksCount,
    })
  }

  // 3. Global density counts
  const densityRows = await queryRows(`
    SELECT
      (SELECT COUNT(*) FROM models_view) AS total_models,
      (SELECT COUNT(DISTINCT benchmark_id) FROM evals_view WHERE NOT COALESCE(is_slice, FALSE)) AS total_benchmarks,
      (SELECT COUNT(DISTINCT COALESCE(model_route_id, model_key) || '|' || benchmark_id)
       FROM eval_results_view WHERE NOT COALESCE(is_slice, FALSE)) AS observed_pairs
  `)

  const totalCorpusModels = asNum(densityRows[0]?.total_models) ?? modelRows.length
  const totalCorpusBenchmarks = asNum(densityRows[0]?.total_benchmarks) ?? index.entries.length
  const observedPairs = asNum(densityRows[0]?.observed_pairs) ?? 0
  const globalDensityPct =
    totalCorpusModels > 0 && totalCorpusBenchmarks > 0
      ? Number(((observedPairs / (totalCorpusModels * totalCorpusBenchmarks)) * 100).toFixed(2))
      : 0

  // 4. Coverage & Blind-Spot Matrix
  // 4a. Pick the best model per official lab ranked by Artificial Analysis Intelligence Index
  //     (deduplicating identical cross-org model aliases such as k2-horizon-375b-a23b).
  const aaIndexRows = await queryRows(`
    SELECT
      COALESCE(r.model_route_id, r.model_key) AS model_id,
      any_value(r.model_info.name) AS model_name,
      any_value(r.model_info.developer) AS developer,
      any_value(r.model_info.release_date) AS release_date,
      MAX(${scoreExpr}) AS aa_score
    FROM eval_results_view r
    WHERE r.benchmark_id = 'artificial-analysis-intelligence-index'
      AND r.score IS NOT NULL
      ${headlineClause}
    GROUP BY 1
  `).catch(() => [] as Row[])

  interface SelectedLabCandidate {
    modelId: string
    name: string
    developer: string
    releaseDate: string | null
    aaIntelligenceIndex: number
    benchmarksCount: number
  }

  const selectedLabModels: SelectedLabCandidate[] = []
  if (aaIndexRows.length > 0) {
    const candidates: SelectedLabCandidate[] = aaIndexRows
      .map((row) => {
        const modelId = asOptStr(row.model_id)
        const aaScore = asNum(row.aa_score)
        if (!modelId || aaScore == null) return null
        const meta = modelOrderMeta.get(modelId)
        const developer = meta?.developer ?? asOptStr(row.developer) ?? "Unknown"
        if (!isOfficialDeveloper(developer)) return null
        const rawName = meta?.name ?? asOptStr(row.model_name) ?? modelId
        return {
          modelId,
          name: cleanModelDisplayName(rawName, developer),
          developer,
          releaseDate: meta?.releaseDate ?? asOptStr(row.release_date) ?? null,
          aaIntelligenceIndex: Number(aaScore.toFixed(1)),
          benchmarksCount: meta?.benchmarksCount ?? 0,
        }
      })
      .filter((row): row is SelectedLabCandidate => row !== null)
      .sort((a, b) => {
        const scoreDiff = b.aaIntelligenceIndex - a.aaIntelligenceIndex
        if (scoreDiff !== 0) return scoreDiff
        return (
          b.benchmarksCount - a.benchmarksCount ||
          (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "") ||
          a.name.localeCompare(b.name)
        )
      })

    const seenLabs = new Set<string>()
    const seenModelNames = new Set<string>()
    for (const candidate of candidates) {
      const labKey = candidate.developer.trim().toLowerCase()
      const nameKey = candidate.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "")
      if (seenLabs.has(labKey) || seenModelNames.has(nameKey)) continue
      seenLabs.add(labKey)
      seenModelNames.add(nameKey)
      selectedLabModels.push(candidate)
      if (selectedLabModels.length >= 45) break
    }
  }

  // 4b. Measure coverage of every non-slice benchmark across the selected lab models
  //     so we pick the densest, genuinely frontier-relevant benchmarks per area.
  const labCovByBenchmark = new Map<string, { cov10: number; cov20: number; cov45: number }>()
  if (selectedLabModels.length > 0) {
    const id45Sql = selectedLabModels
      .map((m) => `'${m.modelId.replace(/'/g, "''")}'`)
      .join(", ")
    const id20Sql = selectedLabModels
      .slice(0, 20)
      .map((m) => `'${m.modelId.replace(/'/g, "''")}'`)
      .join(", ")
    const id10Sql = selectedLabModels
      .slice(0, 10)
      .map((m) => `'${m.modelId.replace(/'/g, "''")}'`)
      .join(", ")
    const covRows = await queryRows(`
      SELECT
        r.benchmark_id,
        COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key)) AS cov45,
        COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key))
          FILTER (WHERE COALESCE(r.model_route_id, r.model_key) IN (${id20Sql})) AS cov20,
        COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key))
          FILTER (WHERE COALESCE(r.model_route_id, r.model_key) IN (${id10Sql})) AS cov10
      FROM eval_results_view r
      WHERE NOT COALESCE(r.is_slice, FALSE)
        AND r.score IS NOT NULL
        ${headlineClause}
        AND COALESCE(r.model_route_id, r.model_key) IN (${id45Sql})
      GROUP BY 1
    `).catch(() => [] as Row[])
    for (const row of covRows) {
      const bId = asOptStr(row.benchmark_id)
      if (!bId) continue
      labCovByBenchmark.set(bId, {
        cov10: asNum(row.cov10) ?? 0,
        cov20: asNum(row.cov20) ?? 0,
        cov45: asNum(row.cov45) ?? 0,
      })
    }
  }

  // 4c. Preload up to 8 distinct non-subtask benchmarks per capability area, ordered by
  //     density across the top 10 / 20 / 45 lab models (falling back to relevance / modelsCount).
  //     The UI defaults to 3 per area (21 columns) and lets readers expand up to 8/area
  //     instantly or add any benchmark from the full corpus via /api/coverage-matrix-expand.
  const areaOrder = new Map<AreaId, number>(AREAS.map((a, idx) => [a.id, idx]))
  const MATRIX_EXCLUDED_IDS = new Set([
    "artificial-analysis-llms",
    "artificial-analysis-intelligence-index",
  ])
  const COMPOSITE_SUBCOMPONENT_RE =
    /^(?:vals[\s-]+(?:multimodal[\s-]+|router[\s-]+)?index[\s-]+v?\d|inference[\s-]+provider[\s-]+)/i

  const overallStems = new Set<string>()
  for (const e of index.entries) {
    if (/\s+overall$/i.test(e.id)) {
      overallStems.add(e.id.replace(/\s+overall$/i, "").toLowerCase())
    }
  }
  const isFlatSubtaskOrSubcomponent = (id: string): boolean => {
    const lower = id.toLowerCase()
    if (COMPOSITE_SUBCOMPONENT_RE.test(lower)) return true
    if (/\s+overall$/i.test(lower)) return false
    for (const stem of overallStems) {
      if (lower.startsWith(`${stem} `)) return true
    }
    return false
  }

  const candidateEntries = index.entries
    .filter(
      (e) =>
        e.activity === "active" &&
        e.modelsCount >= 10 &&
        !MATRIX_EXCLUDED_IDS.has(e.id) &&
        !isFlatSubtaskOrSubcomponent(e.id),
    )
    .sort((a, b) => {
      const ca = labCovByBenchmark.get(a.id)
      const cb = labCovByBenchmark.get(b.id)
      const diff10 = (cb?.cov10 ?? 0) - (ca?.cov10 ?? 0)
      if (diff10 !== 0) return diff10
      const diff20 = (cb?.cov20 ?? 0) - (ca?.cov20 ?? 0)
      if (diff20 !== 0) return diff20
      const diff45 = (cb?.cov45 ?? 0) - (ca?.cov45 ?? 0)
      if (diff45 !== 0) return diff45
      return (b.relevance ?? 0) - (a.relevance ?? 0) || b.modelsCount - a.modelsCount
    })

  const pickedBenchmarks: typeof candidateEntries = []
  const pickedIds = new Set<string>()
  for (const area of AREAS) {
    const inArea = candidateEntries.filter((e) => areaOf(e.category) === area.id)
    const seenGroupsInArea = new Set<string>()
    let countInArea = 0
    for (const entry of inArea) {
      if (pickedIds.has(entry.id)) continue
      const groupKey = entry.group?.key?.toLowerCase() ?? null
      if (groupKey && seenGroupsInArea.has(groupKey)) continue
      pickedIds.add(entry.id)
      if (groupKey) seenGroupsInArea.add(groupKey)
      pickedBenchmarks.push(entry)
      countInArea += 1
      if (countInArea >= 8) break
    }
  }

  pickedBenchmarks.sort((a, b) => {
    const ao = areaOrder.get(areaOf(a.category)) ?? 99
    const bo = areaOrder.get(areaOf(b.category)) ?? 99
    if (ao !== bo) return ao - bo
    const ca = labCovByBenchmark.get(a.id)
    const cb = labCovByBenchmark.get(b.id)
    return (
      (cb?.cov10 ?? 0) - (ca?.cov10 ?? 0) ||
      (cb?.cov20 ?? 0) - (ca?.cov20 ?? 0) ||
      (cb?.cov45 ?? 0) - (ca?.cov45 ?? 0) ||
      b.modelsCount - a.modelsCount
    )
  })

  const matrixBenchIds = pickedBenchmarks.map((b) => b.id)

  // Query 0-1 comparable observations for the flagship matrix + cost-frontier candidates
  const leadMetricExpr = caps.hasMergedView
    ? "COALESCE(any_value(m.preferred_metric_id), first(e.primary_metric_id ORDER BY e.models_count DESC NULLS LAST, e.primary_metric_id))"
    : "first(e.primary_metric_id ORDER BY e.models_count DESC NULLS LAST, e.primary_metric_id)"

  const matrixSqlIds = matrixBenchIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(", ")

  const comparableScoreExpr = `CASE
              WHEN r.min_score = 0 AND r.max_score = 1 AND NOT COALESCE(r.lower_is_better, FALSE)
                   AND ${scoreExpr} BETWEEN 0 AND 1
              THEN ${scoreExpr}
              WHEN r.min_score = 0 AND r.max_score = 100 AND NOT COALESCE(r.lower_is_better, FALSE)
                   AND ${scoreExpr} BETWEEN 0 AND 100
              THEN ${scoreExpr} / 100.0
              ELSE NULL
            END`
  // The cell's party is the one whose score it shows; equal scores prefer
  // the same order as the fallback below.
  const relationshipRankExpr = `CASE r.source_metadata.evaluator_relationship
              WHEN 'third_party' THEN 3 WHEN 'collaborative' THEN 2 WHEN 'first_party' THEN 1 ELSE 0
            END`

  // A cell exists wherever the model has a headline reading on the
  // benchmark; its score comes only from the lead metric, so a model tested
  // on another metric shows as tested without a comparable score.
  const leadScoreExpr = `CASE WHEN ${metricMatchCol} = lm.metric OR r.metric_id = lm.metric
              THEN ${comparableScoreExpr} END`
  const matrixObsRows =
    matrixBenchIds.length > 0
      ? await queryRows(`
          WITH lead_metrics AS (
            SELECT e.benchmark_id, ${leadMetricExpr} AS metric
            FROM evals_view e
            ${caps.hasMergedView ? "LEFT JOIN merged_evals_view m ON m.benchmark_id = e.benchmark_id" : ""}
            WHERE NOT COALESCE(e.is_slice, FALSE)
              AND e.benchmark_id IN (${matrixSqlIds})
            GROUP BY 1
          )
          SELECT
            r.benchmark_id,
            COALESCE(r.model_route_id, r.model_key) AS model_id,
            MAX(${leadScoreExpr}) AS score,
            arg_max(
              COALESCE(r.source_metadata.evaluator_relationship, ''),
              [${leadScoreExpr}, ${relationshipRankExpr}]
            ) FILTER (WHERE ${leadScoreExpr} IS NOT NULL) AS score_relationship,
            BOOL_OR(r.source_metadata.evaluator_relationship = 'third_party') AS has_third_party,
            BOOL_OR(r.source_metadata.evaluator_relationship = 'first_party') AS has_first_party,
            BOOL_OR(r.source_metadata.evaluator_relationship = 'collaborative') AS has_collab,
            COUNT(DISTINCT COALESCE(r.composite_slug, r.evaluation_id)) AS source_count
          FROM eval_results_view r
          JOIN lead_metrics lm
            ON lm.benchmark_id = r.benchmark_id
          WHERE NOT COALESCE(r.is_slice, FALSE)
            AND r.score IS NOT NULL
            ${headlineClause}
          GROUP BY 1, 2
          ORDER BY 1, 2
        `)
      : []

  const cellsByModel = new Map<string, Record<string, CoverageMatrixCell>>()
  const benchCounts = new Map<string, { total: number; independent: number }>()

  for (const row of matrixObsRows) {
    const benchmarkId = asOptStr(row.benchmark_id)
    const modelId = asOptStr(row.model_id)
    if (!benchmarkId || !modelId) continue
    const score = asNum(row.score)
    const hasThird = Boolean(row.has_third_party)
    const hasFirst = Boolean(row.has_first_party)
    const hasCollab = Boolean(row.has_collab)
    const provenance: ProvenanceClass =
      score !== null
        ? normalizeProvenance(asOptStr(row.score_relationship))
        : hasThird
          ? "third_party"
          : hasCollab
            ? "collaborative"
            : hasFirst
              ? "first_party"
              : "unspecified"
    const sourceCount = asNum(row.source_count) ?? 1

    const map = cellsByModel.get(modelId) ?? {}
    map[benchmarkId] = { score, provenance, sourceCount }
    cellsByModel.set(modelId, map)

    const bc = benchCounts.get(benchmarkId) ?? { total: 0, independent: 0 }
    bc.total += 1
    if (provenance === "third_party") bc.independent += 1
    benchCounts.set(benchmarkId, bc)
  }

  // Filter benchmarks that actually have observations
  const matrixBenchmarks: CoverageMatrixBenchmarkCol[] = pickedBenchmarks
    .filter((b) => (benchCounts.get(b.id)?.total ?? 0) > 0)
    .map((b) => {
      const bc = benchCounts.get(b.id) ?? { total: 0, independent: 0 }
      return {
        id: b.id,
        name: b.name,
        href: b.href,
        area: areaOf(b.category),
        category: b.category,
        modelsCount: b.modelsCount,
        independentPct: bc.total > 0 ? Math.round((bc.independent / bc.total) * 100) : 0,
      }
    })

  const finalBenchIdSet = new Set(matrixBenchmarks.map((b) => b.id))

  const buildMatrixModelRow = (
    modelId: string,
    aaScore: number | null,
    fallback?: { name?: string | null; developer?: string | null; releaseDate?: string | null },
  ): CoverageMatrixModelRow => {
    const meta = modelOrderMeta.get(modelId)
    const cells = cellsByModel.get(modelId) ?? {}
    let evaluatedCount = 0
    let independentCount = 0
    const filteredCells: Record<string, CoverageMatrixCell> = {}
    for (const [bId, cell] of Object.entries(cells)) {
      if (!finalBenchIdSet.has(bId)) continue
      filteredCells[bId] = cell
      evaluatedCount += 1
      if (cell.provenance === "third_party") independentCount += 1
    }
    const coveragePct =
      matrixBenchmarks.length > 0
        ? Math.round((evaluatedCount / matrixBenchmarks.length) * 100)
        : 0
    const independentPct =
      evaluatedCount > 0 ? Math.round((independentCount / evaluatedCount) * 100) : 0
    const rawName = meta?.name ?? fallback?.name ?? modelId
    const developer = meta?.developer ?? fallback?.developer ?? "Unknown"
    return {
      modelId,
      name: cleanModelDisplayName(rawName, developer),
      developer,
      openWeights: meta?.openWeights ?? null,
      releaseDate: meta?.releaseDate ?? fallback?.releaseDate ?? null,
      paramsBillions: meta?.paramsBillions ?? null,
      coveragePct,
      evaluatedCount,
      independentPct,
      aaIntelligenceIndex: aaScore,
      cells: filteredCells,
    }
  }

  let matrixModelRows: CoverageMatrixModelRow[] = selectedLabModels.map((candidate) =>
    buildMatrixModelRow(candidate.modelId, candidate.aaIntelligenceIndex, {
      name: candidate.name,
      developer: candidate.developer,
      releaseDate: candidate.releaseDate,
    }),
  )

  if (matrixModelRows.length === 0) {
    matrixModelRows = [...cellsByModel.keys()]
      .map((modelId) => buildMatrixModelRow(modelId, null))
      .filter((m) => m.evaluatedCount >= 3)
      .sort((a, b) => {
        const aRecent = a.releaseDate && a.releaseDate >= "2024-06" ? 1 : 0
        const bRecent = b.releaseDate && b.releaseDate >= "2024-06" ? 1 : 0
        return (
          bRecent - aRecent ||
          b.evaluatedCount - a.evaluatedCount ||
          (b.releaseDate ?? "").localeCompare(a.releaseDate ?? "") ||
          a.name.localeCompare(b.name) ||
          a.modelId.localeCompare(b.modelId)
        )
      })
      .slice(0, 35)
  }

  // 5. Cost-Adjusted Frontier data (top high-coverage frontier benchmarks with AA blended pricing)
  const frontierCandidates = index.entries
    .filter(
      (e) =>
        e.activity === "active" &&
        e.modelsCount >= 40 &&
        e.id !== "artificial-analysis-llms",
    )
    .sort((a, b) => b.modelsCount - a.modelsCount)
    .slice(0, 40)

  const frontierSqlIds = frontierCandidates
    .map((e) => `'${e.id.replace(/'/g, "''")}'`)
    .join(", ")

  const frontierRows =
    frontierCandidates.length > 0
      ? await queryRows(`
          WITH lead_metrics AS (
            SELECT e.benchmark_id, ${leadMetricExpr} AS metric
            FROM evals_view e
            ${caps.hasMergedView ? "LEFT JOIN merged_evals_view m ON m.benchmark_id = e.benchmark_id" : ""}
            WHERE NOT COALESCE(e.is_slice, FALSE)
              AND e.benchmark_id IN (${frontierSqlIds})
            GROUP BY 1
          )
          SELECT
            r.benchmark_id,
            COALESCE(r.model_route_id, r.model_key) AS model_id,
            any_value(r.model_info.name) AS model_name,
            any_value(r.model_info.developer) AS developer,
            any_value(CAST(r.model_info.release_date AS VARCHAR)) AS release_date,
            any_value(r.model_info.open_weights) AS open_weights,
            arg_max(
              COALESCE(r.source_metadata.evaluator_relationship, ''),
              [${scoreExpr}, ${relationshipRankExpr}]
            ) AS relationship,
            MAX(${scoreExpr}) AS score
          FROM eval_results_view r
          JOIN lead_metrics lm
            ON lm.benchmark_id = r.benchmark_id
           AND (${metricMatchCol} = lm.metric OR r.metric_id = lm.metric)
          WHERE NOT COALESCE(r.is_slice, FALSE)
            AND r.score IS NOT NULL
            AND r.min_score = 0 AND r.max_score = 1
            AND NOT COALESCE(r.lower_is_better, FALSE)
            AND ${scoreExpr} BETWEEN 0 AND 1
            AND r.model_info.release_date IS NOT NULL
            ${headlineClause}
          GROUP BY 1, 2
          ORDER BY 1, 2
        `)
      : []

  const obsByBench = new Map<string, CostFrontierObservation[]>()
  for (const row of frontierRows) {
    const benchmarkId = asOptStr(row.benchmark_id)
    const modelId = asOptStr(row.model_id)
    const score = asNum(row.score)
    const releaseDate = asOptStr(row.release_date)
    if (!benchmarkId || !modelId || score === null || !releaseDate) continue
    const meta = modelOrderMeta.get(modelId)
    const aa = aaByModel[modelId]
    const list = obsByBench.get(benchmarkId) ?? []
    list.push({
      modelId,
      modelName: asOptStr(row.model_name) ?? meta?.name ?? modelId,
      developer: asOptStr(row.developer) ?? meta?.developer ?? "Unknown",
      releaseDate,
      score,
      blendedPrice: aa?.blendedPrice ?? null,
      openWeights: asOptBool(row.open_weights) ?? meta?.openWeights ?? null,
      provenance: normalizeProvenance(asOptStr(row.relationship)),
    })
    obsByBench.set(benchmarkId, list)
  }

  const indexById = new Map(index.entries.map((e) => [e.id, e]))
  const costFrontierBenchmarks: CostFrontierBenchmark[] = [...obsByBench.entries()]
    .map(([id, observations]) => {
      const entry = indexById.get(id)
      const pricedModels = observations.filter(
        (o) => o.blendedPrice !== null && o.blendedPrice > 0,
      ).length
      return {
        id,
        name: entry?.name ?? id,
        href: entry?.href ?? `/evals/${encodeURIComponent(id)}`,
        area: entry ? areaOf(entry.category) : ("other" as AreaId),
        totalModels: observations.length,
        pricedModels,
        observations: observations.sort((a, b) => a.releaseDate.localeCompare(b.releaseDate)),
      }
    })
    .filter((b) => b.pricedModels >= 8)
    .sort((a, b) => b.pricedModels - a.pricedModels)
    .slice(0, 14)

  // 6. Reproducibility gap strip payload from headline.json
  const overallRepro = buildReproducibilitySlice(headline.reproducibility?.overall)
  const byCategoryRepro: Record<string, ReproducibilitySlice> = {}
  for (const [cat, block] of Object.entries(headline.reproducibility?.by_tag ?? {})) {
    byCategoryRepro[cat] = buildReproducibilitySlice(block)
  }

  return {
    generatedAt,
    aaByModel,
    aaStats,
    modelMeta,
    coverageMatrix: {
      generatedAt,
      globalDensityPct,
      totalCorpusModels,
      totalCorpusBenchmarks,
      benchmarks: matrixBenchmarks,
      models: matrixModelRows,
    },
    costFrontier: {
      generatedAt,
      defaultBenchmarkId: costFrontierBenchmarks[0]?.id ?? "",
      benchmarks: costFrontierBenchmarks,
    },
    reproducibility: {
      generatedAt,
      overall: overallRepro,
      byCategory: byCategoryRepro,
    },
  }
}

export async function GET(request: Request) {
  return cachedGzipJson(request, "tradeoff-meta", TTL_MS, buildTradeoffMeta)
}
