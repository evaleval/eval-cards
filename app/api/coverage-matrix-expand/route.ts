import { NextResponse } from "next/server"

import { areaOf } from "@/lib/benchmark-areas"
import { getBenchmarkIndex } from "@/lib/data-backend"
import { getConnection, serialized } from "@/lib/duckdb"
import { cleanModelDisplayName } from "@/lib/model-display-name"
import { resolveOpenModelParamsBillions } from "@/lib/model-params"
import type {
  CoverageMatrixBenchmarkCol,
  CoverageMatrixCell,
  CoverageMatrixModelRow,
  ProvenanceClass,
} from "@/lib/tradeoff-data"

type Row = Record<string, unknown>

const MAX_MODELS = 80
const MAX_BENCHMARKS = 80

async function queryRows(sql: string): Promise<Row[]> {
  return serialized(async () => {
    const conn = await getConnection()
    const reader = await conn.runAndReadAll(sql)
    return reader.getRowObjectsJS() as Row[]
  })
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

function asOptStr(v: unknown): string | null {
  if (typeof v !== "string") return null
  const s = v.trim()
  return s.length > 0 ? s : null
}

function asOptBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v
  return null
}

function normalizeProvenance(raw: string | null): ProvenanceClass {
  const s = (raw ?? "").trim().toLowerCase()
  if (s === "third_party" || s === "third-party" || s === "independent") return "third_party"
  if (s === "first_party" || s === "first-party" || s === "self_reported") return "first_party"
  if (s === "collaborative") return "collaborative"
  return "unspecified"
}

function sqlLit(s: string): string {
  return `'${s.replace(/'/g, "''")}'`
}

let capsPromise: Promise<{
  hasMergedView: boolean
  hasScoreCanonical: boolean
  hasIsHeadline: boolean
  hasMetricIdEffective: boolean
}> | null = null

async function getCaps() {
  if (!capsPromise) {
    capsPromise = (async () => {
      const [cols, tables] = await Promise.all([
        queryRows("DESCRIBE eval_results_view").catch(() => [] as Row[]),
        queryRows(
          "SELECT table_name FROM information_schema.tables WHERE table_name = 'merged_evals_view'",
        ).catch(() => [] as Row[]),
      ])
      const colNames = new Set(cols.map((r) => String(r.column_name ?? "")))
      return {
        hasMergedView: tables.length > 0,
        hasScoreCanonical: colNames.has("score_canonical"),
        hasIsHeadline: colNames.has("is_headline"),
        hasMetricIdEffective: colNames.has("metric_id_effective"),
      }
    })()
  }
  return capsPromise
}

/**
 * On-demand expansion endpoint for the Coverage & Blind-Spot Matrix.
 * Given arbitrary model route IDs and benchmark IDs, returns their exact
 * normalized cells, benchmark column metadata, and model row metadata.
 *
 * GET /api/coverage-matrix-expand?models=id1,id2&benchmarks=b1,b2
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const rawModels = (searchParams.get("models") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    const rawBenchmarks = (searchParams.get("benchmarks") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)

    const modelIds = [...new Set(rawModels)].slice(0, MAX_MODELS)
    const benchmarkIds = [...new Set(rawBenchmarks)].slice(0, MAX_BENCHMARKS)

    if (modelIds.length === 0 || benchmarkIds.length === 0) {
      return NextResponse.json({ models: [], benchmarks: [], cellsByModel: {} })
    }

    const [caps, index] = await Promise.all([getCaps(), getBenchmarkIndex()])
    const indexById = new Map(index.entries.map((e) => [e.id, e]))

    const scoreExpr = caps.hasScoreCanonical ? "COALESCE(r.score_canonical, r.score)" : "r.score"
    const headlineClause = caps.hasIsHeadline ? "AND r.is_headline" : ""
    const metricMatchCol = caps.hasMetricIdEffective ? "r.metric_id_effective" : "r.metric_id"

    const leadMetricExpr = caps.hasMergedView
      ? "COALESCE(any_value(m.preferred_metric_id), first(e.primary_metric_id ORDER BY e.models_count DESC NULLS LAST, e.primary_metric_id))"
      : "first(e.primary_metric_id ORDER BY e.models_count DESC NULLS LAST, e.primary_metric_id)"

    const comparableScoreExpr = `CASE
      WHEN r.min_score = 0 AND r.max_score = 1 AND NOT COALESCE(r.lower_is_better, FALSE)
           AND ${scoreExpr} BETWEEN 0 AND 1
      THEN ${scoreExpr}
      WHEN r.min_score = 0 AND r.max_score = 100 AND NOT COALESCE(r.lower_is_better, FALSE)
           AND ${scoreExpr} BETWEEN 0 AND 100
      THEN ${scoreExpr} / 100.0
      ELSE NULL
    END`
    const relationshipRankExpr = `CASE r.source_metadata.evaluator_relationship
      WHEN 'third_party' THEN 3 WHEN 'collaborative' THEN 2 WHEN 'first_party' THEN 1 ELSE 0
    END`
    const leadScoreExpr = `CASE WHEN ${metricMatchCol} = lm.metric OR r.metric_id = lm.metric
      THEN ${comparableScoreExpr} END`

    // Accept both encoded (`openai%2Fgpt-5`) and decoded (`openai/gpt-5`) model route IDs
    const expandedModelIds = new Set<string>()
    for (const id of modelIds) {
      expandedModelIds.add(id)
      try {
        const decoded = decodeURIComponent(id)
        expandedModelIds.add(decoded)
        expandedModelIds.add(encodeURIComponent(decoded))
      } catch {
        // keep as-is
      }
    }

    const benchSql = benchmarkIds.map(sqlLit).join(", ")
    const modelSql = [...expandedModelIds].map(sqlLit).join(", ")

    const [obsRows, modelMetaRows, aaRows, benchIndepRows] = await Promise.all([
      queryRows(`
        WITH lead_metrics AS (
          SELECT e.benchmark_id, ${leadMetricExpr} AS metric
          FROM evals_view e
          ${caps.hasMergedView ? "LEFT JOIN merged_evals_view m ON m.benchmark_id = e.benchmark_id" : ""}
          WHERE NOT COALESCE(e.is_slice, FALSE)
            AND e.benchmark_id IN (${benchSql})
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
        JOIN lead_metrics lm ON lm.benchmark_id = r.benchmark_id
        WHERE NOT COALESCE(r.is_slice, FALSE)
          AND r.score IS NOT NULL
          ${headlineClause}
          AND (
            COALESCE(r.model_route_id, r.model_key) IN (${modelSql})
            OR r.model_key IN (${modelSql})
          )
        GROUP BY 1, 2
      `),
      queryRows(`
        SELECT
          COALESCE(route_id, model_key) AS route_id,
          model_key,
          model_id,
          COALESCE(canonical_model_name, model_name, model_id) AS name,
          developer,
          open_weights,
          params_billions,
          CAST(release_date AS VARCHAR) AS release_date
        FROM models_view
        WHERE COALESCE(route_id, model_key) IN (${modelSql}) OR model_key IN (${modelSql})
      `),
      queryRows(`
        SELECT
          COALESCE(r.model_route_id, r.model_key) AS model_id,
          MAX(${scoreExpr}) AS aa_score
        FROM eval_results_view r
        WHERE r.benchmark_id = 'artificial-analysis-intelligence-index'
          AND r.score IS NOT NULL
          ${headlineClause}
          AND (
            COALESCE(r.model_route_id, r.model_key) IN (${modelSql})
            OR r.model_key IN (${modelSql})
          )
        GROUP BY 1
      `).catch(() => [] as Row[]),
      queryRows(`
        SELECT
          r.benchmark_id,
          COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key)) AS total,
          COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key))
            FILTER (WHERE r.source_metadata.evaluator_relationship = 'third_party') AS independent
        FROM eval_results_view r
        WHERE NOT COALESCE(r.is_slice, FALSE)
          AND r.score IS NOT NULL
          ${headlineClause}
          AND r.benchmark_id IN (${benchSql})
        GROUP BY 1
      `).catch(() => [] as Row[]),
    ])

    const cellsByModel: Record<string, Record<string, CoverageMatrixCell>> = {}
    for (const row of obsRows) {
      const bId = asOptStr(row.benchmark_id)
      const mId = asOptStr(row.model_id)
      if (!bId || !mId) continue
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
      if (!cellsByModel[mId]) cellsByModel[mId] = {}
      cellsByModel[mId][bId] = { score, provenance, sourceCount }
    }

    const aaByModel = new Map<string, number>()
    for (const row of aaRows) {
      const mId = asOptStr(row.model_id)
      const s = asNum(row.aa_score)
      if (mId && s != null) aaByModel.set(mId, Number(s.toFixed(1)))
    }

    const indepByBench = new Map<string, number>()
    for (const row of benchIndepRows) {
      const bId = asOptStr(row.benchmark_id)
      const total = asNum(row.total) ?? 0
      const indep = asNum(row.independent) ?? 0
      if (bId && total > 0) indepByBench.set(bId, Math.round((indep / total) * 100))
    }

    const benchmarks: CoverageMatrixBenchmarkCol[] = []
    for (const bId of benchmarkIds) {
      const entry = indexById.get(bId)
      if (!entry) continue
      benchmarks.push({
        id: entry.id,
        name: entry.name,
        href: entry.href,
        area: areaOf(entry.category),
        category: entry.category,
        modelsCount: entry.modelsCount,
        independentPct: indepByBench.get(entry.id) ?? 0,
      })
    }

    const metaById = new Map<string, Row>()
    for (const row of modelMetaRows) {
      const routeId = asOptStr(row.route_id)
      const modelKey = asOptStr(row.model_key)
      if (routeId) metaById.set(routeId, row)
      if (modelKey) metaById.set(modelKey, row)
    }

    const models: CoverageMatrixModelRow[] = []
    const seenCanonicalIds = new Set<string>()
    for (const reqId of modelIds) {
      let decoded = reqId
      try {
        decoded = decodeURIComponent(reqId)
      } catch {
        // keep raw
      }
      const metaRow = metaById.get(reqId) ?? metaById.get(decoded) ?? metaById.get(encodeURIComponent(decoded))
      const canonicalId = asOptStr(metaRow?.route_id) ?? reqId
      if (seenCanonicalIds.has(canonicalId)) continue
      seenCanonicalIds.add(canonicalId)

      const rawName = asOptStr(metaRow?.name) ?? canonicalId
      const developer = asOptStr(metaRow?.developer) ?? "Unknown"
      const openWeights = asOptBool(metaRow?.open_weights)
      const paramsBillions = resolveOpenModelParamsBillions({
        paramsBillions: asNum(metaRow?.params_billions),
        openWeights,
        modelId: asOptStr(metaRow?.model_id),
        modelKey: asOptStr(metaRow?.model_key) ?? canonicalId,
        modelName: rawName,
      })
      const cells =
        cellsByModel[canonicalId] ??
        cellsByModel[reqId] ??
        cellsByModel[decoded] ??
        {}
      if (reqId !== canonicalId && Object.keys(cells).length > 0 && !cellsByModel[reqId]) {
        cellsByModel[reqId] = cells
      }
      const evaluatedCount = Object.keys(cells).length
      const independentCount = Object.values(cells).filter((c) => c.provenance === "third_party").length

      models.push({
        modelId: canonicalId,
        name: cleanModelDisplayName(rawName, developer),
        developer,
        openWeights,
        releaseDate: asOptStr(metaRow?.release_date),
        paramsBillions: paramsBillions !== null && paramsBillions > 0 ? paramsBillions : null,
        coveragePct:
          benchmarks.length > 0 ? Math.round((evaluatedCount / benchmarks.length) * 100) : 0,
        evaluatedCount,
        independentPct: evaluatedCount > 0 ? Math.round((independentCount / evaluatedCount) * 100) : 0,
        aaIntelligenceIndex:
          aaByModel.get(canonicalId) ?? aaByModel.get(reqId) ?? aaByModel.get(decoded) ?? null,
        cells,
      })
    }

    return NextResponse.json(
      { models, benchmarks, cellsByModel },
      { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=600" } },
    )
  } catch (err) {
    console.error("[api/coverage-matrix-expand] error:", err)
    return NextResponse.json(
      { error: "Failed to expand coverage matrix" },
      { status: 500 },
    )
  }
}
