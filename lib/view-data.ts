import "server-only"

import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { listValue } from "@duckdb/node-api"
import { getConnection, serialized } from "@/lib/duckdb"
import {
  fetchBenchmarkIndexSaturation,
  fetchCollectionContext,
  fetchCollectionPanels,
  fetchCollections,
  fetchHeadline,
  fetchOrganizations,
} from "@/lib/sidecars"
import { groupEvalsByEvaluator, evaluatorSlugFor, type EvaluatorGroup } from "@/lib/evaluators"
import { normalizeOrgKey } from "@/lib/evaluator-logo"
import { cleanModelDisplayName } from "@/lib/model-display-name"
import { resolveOpenModelParamsBillions } from "@/lib/model-params"
import { isMergedEvalId } from "@/lib/utils"
import { harmonizeUnboundedScales, PUBLISHED_TOTAL_MAX } from "@/lib/merged-adapter"
import {
  applyMetricScaleToConfig,
  WAREHOUSE_BOUNDED_SCALE_OVERRIDES,
  WAREHOUSE_UNBOUNDED_METRIC_IDS,
  WAREHOUSE_UNBOUNDED_UNITS,
} from "@/lib/metric-scales"
import { readingUnit } from "@/lib/headline-readings"
import { sourceDisplayNames } from "@/lib/merged-source-names"
import { buildBenchmarkIndex, largestEvalFirst, type BenchmarkIndexPayload } from "@/lib/benchmark-index"
import type { TagsBasis } from "@/lib/benchmark-tags"
import { OFFICIAL_DEVELOPER_NAMES } from "@/lib/known-developers"
import { isExcludedSource } from "@/lib/excluded-sources"
import {
  buildCollectionAttachment,
  buildPopulationContext,
  collectionIndexEntry,
  drawablePartitionModels,
  type CollectionIndexEntry,
  buildScaffoldContext,
  normalizeCollectionOrganizations,
  resolveCollectionCautionBanner,
  resolveCollectionOverviewGroups,
  type CollectionOverviewCell,
  type CollectionOverviewGroupData,
  type CollectionOverviewModelColumn,
  type CollectionOverviewOrgResolved,
  type CollectionOverviewPayload,
  type CollectionOverviewRowData,
  type CollectionsSidecarEntry,
  type FeedbackCondition,
} from "@/lib/collections"
import {
  factModelKeySql,
  normalizeSnapshotId,
  pooledFactScoreSql,
  winsJudgePick,
} from "@/lib/eval-matrix-sql.mjs"
import { sortModelsConsistently } from "@/lib/entity-palette"
import { formatSubtaskSliceLabel } from "@/lib/split-names"
import {
  extractCellScoreMetadata,
  isProportionUnit,
  type CellScoreMetadata,
} from "@/lib/score-format"
import {
  CONDITION_ORDER,
  buildReliabilityBins,
  buildReliabilityHeatmap,
  buildTerminationSummaries,
  buildTokensToSuccess,
  type EvalTrajectoriesPayload,
  type TrajectoryModelEntry,
  type TrajectoryStopAgg,
  type TrajectoryTaskAgg,
} from "@/lib/collection-trajectories"
import {
  type BenchmarkCard,
  type BenchmarkEvaluation,
  type EvaluationCardData,
  type EvaluationResult,
  type GenerationConfig,
  type MetricConfig,
  type ModelInfo,
  type ModelEvaluationSummary,
  type ModelVariantSummary,
  type ScoreDetails,
  type SourceData,
  type SourceMetadata,
} from "@/lib/benchmark-schema"
import type {
  ComparabilityStatus,
  CrossPartyDivergence,
  DeveloperListEntry,
  EvalRowReproducibility,
  ReproducibilityEvidence,
  RowAnnotations,
  Saturation,
  ScaleConversion,
  VariantDivergence,
} from "@/lib/backend-artifacts"
import type {
  BenchmarkEvalListItem,
  BenchmarkEvalSummary,
  JudgeReading,
  MergedBenchmarkSummary,
  MergedBestResult,
  MergedMetricOption,
  MergedObservationRow,
  MergedScaleConversion,
  MergedSliceOption,
  ModelResultForBenchmark,
} from "@/lib/eval-processing"
import {
  dedupeLeaderboardRowsByModelIdentity,
  isAssistedResult,
  isHeadlineResult,
  parseJudgeCondition,
  primaryMetricColumnKey,
} from "@/lib/eval-processing"

type Row = Record<string, any>

let readRowsSequence = 0

const MODEL_CARD_COLUMNS = `
  id, model_key, route_id, model_name, model_id, canonical_model_name, developer,
  evaluations_count, benchmarks_count, variant_count,
  derived_tags AS tags, tag_stats, latest_timestamp,
  evaluator_count, evaluator_names, source_type_count, source_types,
  evidence_count, missing_generation_config_count,
  third_party_eval_count, independent_verification_ratio,
  reproducibility_status, eval_libraries, latest_source_name,
  params_billions, benchmark_names, score_summary,
  reproducibility_summary, provenance_summary, comparability_summary,
  top_scores, source_urls, detail_urls,
  model_url, release_date,
  architecture, params, inference_engine, inference_platform,
  open_weights
`

// Lightweight projection for `/api/model-cards-lite` (/models index & model
// detail pickers): drops bloated per-model arrays (`top_scores`,
// `source_urls`, `detail_urls`, `evaluator_names`, `eval_libraries`) and
// unused detail metadata while keeping every column read by the directory
// table, filters (incl. `benchmark_names` for search), and coverage/signal
// visualizers.
const MODEL_CARD_LITE_COLUMNS = `
  id, model_key, route_id, model_name, model_id, canonical_model_name, developer,
  evaluations_count, benchmarks_count, variant_count,
  derived_tags AS tags, tag_stats, latest_timestamp,
  evaluator_count, source_types,
  evidence_count, third_party_eval_count, independent_verification_ratio,
  reproducibility_status, latest_source_name,
  params_billions, params, release_date, open_weights, benchmark_names,
  reproducibility_summary, comparability_summary
`

// The composite/family/slice taxonomy replaced the legacy
// `composite_benchmark_key` /
// `composite_benchmark_name` columns with `composite_slug` /
// `composite_display_name`. The `family_id` / `family_display_name` /
// `is_slice` columns are the canonical identity surface; we still
// alias the composite_* legacy names for backward compat with
// consumers that haven't migrated yet. Mapping:
//   composite_benchmark_key/name → composite_slug/display_name
//     (the leaderboard, e.g. "wasp"/"WASP" — what the eval-detail
//     "Composite" label shows)
const EVAL_LIST_COLUMNS = `
  evaluation_id, evaluation_name, canonical_display_name,
  benchmark_id,
  composite_slug, composite_display_name,
  family_id, family_display_name, is_slice,
  parent_benchmark_id,
  composite_slug AS composite_benchmark_key,
  composite_display_name AS composite_benchmark_name,
  family_display_name AS benchmark_family_name,
  derived_tags,
  CAST(to_json(metric_config) AS VARCHAR) AS metric_config,
  models_count, evaluator_names, verified_evaluator_names, source_types,
  latest_source_name, third_party_ratio,
  missing_generation_config_count, best_model, worst_model,
  avg_score, avg_score_norm, has_card, CAST(to_json(benchmark_card) AS VARCHAR) AS benchmark_card,
  CAST(to_json(tags) AS VARCHAR) AS tags,
  metrics_count, metric_names, CAST(to_json(instance_data) AS VARCHAR) AS instance_data, top_score,
  subtasks_count, is_summary_score,
  CAST(to_json(root_metrics) AS VARCHAR) AS root_metrics,
  CAST(to_json(subtasks) AS VARCHAR) AS subtasks,
  CAST(to_json(leaderboard_metrics) AS VARCHAR) AS leaderboard_metrics,
  CAST(to_json(reproducibility_summary) AS VARCHAR) AS reproducibility_summary,
  CAST(to_json(provenance_summary) AS VARCHAR) AS provenance_summary,
  CAST(to_json(comparability_summary) AS VARCHAR) AS comparability_summary,
  CAST(to_json(source_data) AS VARCHAR) AS source_data
`

// The deployed Space returns 500s ("Invalid Error: don't know what
// type:") on every eval-results / model-summary query because the
// DuckDB Node binding on linux-x64 can't materialise certain complex
// column types in the upstream parquet (nested JSON inside
// structs, MAP, and STRUCT[]). Wrap every non-primitive column with
// `to_json(...)` so the binding only ever sees VARCHAR per row;
// `parseMaybeJson` undoes the wrap in JS before downstream code
// reads the shapes.
const MODEL_CELL_JOIN_COLUMNS = `
  r.evaluation_id,
  r.metric_summary_id,
  r.benchmark_id,
  r.metric_id,
  r.model_key,
  CAST(to_json(r.model_info) AS VARCHAR) AS model_info,
  r.metric_display_name,
  r.metric_unit,
  r.lower_is_better,
  CAST(to_json(r.derived_tags) AS VARCHAR) AS derived_tags,
  r.score,
  CAST(to_json(r.score_details) AS VARCHAR) AS score_details,
  CAST(r.evaluation_timestamp AS VARCHAR) AS evaluation_timestamp,
  CAST(to_json(r.generation_config) AS VARCHAR) AS generation_config,
  CAST(to_json(r.source_metadata) AS VARCHAR) AS source_metadata,
  CAST(to_json(r.source_data) AS VARCHAR) AS source_data,
  r.source_record_url,
  r.eee_record_url,
  CAST(to_json(r.eval_library) AS VARCHAR) AS eval_library,
  CAST(to_json(r.evalcards_annotations) AS VARCHAR) AS evalcards_annotations,
  r.is_multi_source,
  r.first_party_only,
  r.coverage_cell,
  r.completeness_score,
  r.instance_file_path,
  r.is_verified_evaluator,
  e.evaluation_name AS eval_evaluation_name,
  e.canonical_display_name AS eval_canonical_display_name,
  e.family_id AS eval_family_id,
  e.family_display_name AS eval_family_display_name,
  e.is_slice AS eval_is_slice,
  e.parent_benchmark_id AS eval_parent_benchmark_id,
  e.composite_slug AS eval_composite_slug,
  e.composite_display_name AS eval_composite_benchmark_name,
  CAST(to_json(e.derived_tags) AS VARCHAR) AS eval_derived_tags,
  CAST(to_json(e.metric_config) AS VARCHAR) AS eval_metric_config,
  CAST(to_json(e.source_data) AS VARCHAR) AS eval_source_data,
  e.is_summary_score AS eval_is_summary_score,
  e.primary_metric_id AS eval_primary_metric_id
`

function benchmarkCardSourcePathColumn(columns: Set<string>) {
  return columns.has("benchmark_card_source_path")
    ? "benchmark_card_source_path"
    : "CAST(NULL AS VARCHAR) AS benchmark_card_source_path"
}

// Additive metadata columns use NULL aliases when absent from the snapshot.
// The parent display name labels a slice's benchmark, distinct from its suite.
function evalListColumns(columns: Set<string>) {
  return `${EVAL_LIST_COLUMNS},
  ${benchmarkCardSourcePathColumn(columns)},
  ${columns.has("parent_benchmark_display_name")
    ? "parent_benchmark_display_name"
    : "CAST(NULL AS VARCHAR) AS parent_benchmark_display_name"}`
}

function modelCellJoinColumns(evalCols: Set<string>) {
  return `${MODEL_CELL_JOIN_COLUMNS},
  ${evalCols.has("parent_benchmark_display_name")
    ? "e.parent_benchmark_display_name"
    : "CAST(NULL AS VARCHAR)"} AS eval_parent_benchmark_display_name,
  ${evalCols.has("primary_category")
    ? "e.primary_category"
    : "CAST(NULL AS VARCHAR)"} AS eval_primary_category`
}

const EVAL_CELL_JOIN_COLUMNS = `
  r.evaluation_id,
  r.metric_summary_id,
  r.benchmark_id,
  r.metric_id,
  r.model_key,
  r.model_route_id,
  CAST(to_json(r.model_info) AS VARCHAR) AS model_info,
  r.metric_display_name,
  r.metric_unit,
  r.lower_is_better,
  CAST(to_json(r.derived_tags) AS VARCHAR) AS derived_tags,
  r.score,
  CAST(to_json(r.score_details) AS VARCHAR) AS score_details,
  CAST(r.evaluation_timestamp AS VARCHAR) AS evaluation_timestamp,
  CAST(to_json(r.generation_config) AS VARCHAR) AS generation_config,
  CAST(to_json(r.source_metadata) AS VARCHAR) AS source_metadata,
  CAST(to_json(r.source_data) AS VARCHAR) AS source_data,
  r.source_record_url,
  r.eee_record_url,
  CAST(to_json(r.eval_library) AS VARCHAR) AS eval_library,
  CAST(to_json(r.aggregate_components) AS VARCHAR) AS aggregate_components,
  CAST(to_json(r.evalcards_annotations) AS VARCHAR) AS evalcards_annotations,
  r.is_multi_source,
  r.first_party_only,
  r.coverage_cell,
  r.completeness_score,
  r.instance_file_path,
  r.is_verified_evaluator,
  e.evaluation_name AS eval_evaluation_name,
  e.canonical_display_name AS eval_canonical_display_name,
  e.family_id AS eval_family_id,
  e.family_display_name AS eval_family_display_name,
  e.is_slice AS eval_is_slice,
  e.parent_benchmark_id AS eval_parent_benchmark_id,
  e.composite_slug AS eval_composite_slug,
  e.composite_display_name AS eval_composite_benchmark_name,
  CAST(to_json(e.derived_tags) AS VARCHAR) AS eval_derived_tags,
  CAST(to_json(e.metric_config) AS VARCHAR) AS eval_metric_config,
  CAST(to_json(e.source_data) AS VARCHAR) AS eval_source_data,
  e.primary_metric_id AS eval_primary_metric_id,
  e.is_summary_score AS eval_is_summary_score
`

// Matches an ASCII signed integer (no decimals, no leading zeros aside from
// "0" itself). Used to detect BIGINT columns that `getRowObjectsJson()`
// serialises as strings — the JSON form does this inconsistently per
// value (numbers within int32 range stay numeric, larger ones become
// strings), so consumers see a mixed-type field and `sum + value`
// silently concatenates instead of adding.
const BIGINT_STRING = /^-?(?:0|[1-9]\d*)$/

function queryLogSnippet(sql: string) {
  return sql.replace(/\s+/g, " ").slice(0, 1200)
}

function shouldLogQuery(sql: string) {
  return process.env.DEBUG_DUCKDB_SQL === "1" && sql.includes("eval_results_view")
}

function normalizeDuckDBValue(value: unknown): unknown {
  if (typeof value === "bigint") {
    return Number(value)
  }

  // Recover BIGINT-encoded numeric strings back to numbers, but only
  // when the value round-trips safely (so 64-bit ints that exceed
  // Number.MAX_SAFE_INTEGER stay as strings instead of silently losing
  // precision).
  if (typeof value === "string" && BIGINT_STRING.test(value)) {
    const numeric = Number(value)
    if (Number.isSafeInteger(numeric)) return numeric
  }

  if (value instanceof Date) {
    return value.toISOString()
  }

  if (value instanceof Map) {
    return Object.fromEntries(
      Array.from(value.entries()).map(([key, mapValue]) => [String(key), normalizeDuckDBValue(mapValue)])
    )
  }

  if (Array.isArray(value)) {
    return value.map(normalizeDuckDBValue)
  }

  if (value && typeof value === "object") {
    const duckValue = value as {
      constructor?: { name?: string }
      entries?: unknown
      items?: unknown
      scale?: unknown
      value?: unknown
      toString?: () => string
    }
    const constructorName = duckValue.constructor?.name ?? ""

    if (constructorName === "DuckDBStructValue" && duckValue.entries && typeof duckValue.entries === "object") {
      return normalizeDuckDBValue(duckValue.entries)
    }

    if (
      (constructorName === "DuckDBListValue" || constructorName === "DuckDBArrayValue") &&
      Array.isArray(duckValue.items)
    ) {
      return duckValue.items.map(normalizeDuckDBValue)
    }

    if (constructorName === "DuckDBMapValue" && Array.isArray(duckValue.entries)) {
      return Object.fromEntries(
        duckValue.entries.map((entry) => {
          const pair = entry as { key: unknown; value: unknown }
          return [String(pair.key), normalizeDuckDBValue(pair.value)]
        })
      )
    }

    if (constructorName === "DuckDBDecimalValue" && typeof duckValue.toString === "function") {
      return Number(duckValue.toString())
    }

    if (constructorName.startsWith("DuckDB") && typeof duckValue.toString === "function") {
      return duckValue.toString()
    }

    return Object.fromEntries(
      Object.entries(value).map(([key, objectValue]) => [key, normalizeDuckDBValue(objectValue)])
    )
  }

  return value
}

interface ReadRowsOptions {
  contextLabel?: string
}

async function readRows<T = Row>(
  sql: string,
  params: unknown[] = [],
  options: ReadRowsOptions = {},
): Promise<T[]> {
  const runQuery = async () => {
    const connection = await getConnection()
    const queryId = ++readRowsSequence
    const logThisQuery = shouldLogQuery(sql)
    const sqlSnippet = queryLogSnippet(sql)
    const contextSuffix = options.contextLabel ? ` [${options.contextLabel}]` : ""

    if (logThisQuery) {
      console.warn(
        `[view-data] query#${queryId}${contextSuffix} start params=${params.length} — SQL: ${sqlSnippet}`
      )
    }

    // HF Spaces runs a single shared DuckDB connection. Serialising
    // runAndRead/readAll prevents overlapping readers on that connection,
    // which can otherwise trip linux-only binding failures during model/eval
    // detail loads.
    let reader
    try {
      reader = params.length > 0
        ? await connection.runAndRead(sql, params as any[])
        : await connection.runAndRead(sql)

      if (logThisQuery) {
        let columnSchema = "<unavailable>"
        try {
          columnSchema = JSON.stringify(reader.columnNameAndTypeObjectsJson())
        } catch (introspectErr) {
          columnSchema = `<introspect-failed: ${
            introspectErr instanceof Error ? introspectErr.message : String(introspectErr)
          }>`
        }

        console.warn(
          `[view-data] query#${queryId}${contextSuffix} runAndRead ok columnCount=${reader.columnCount} ` +
            `columns=${columnSchema}`
        )
      }
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      console.error(`[view-data] query#${queryId}${contextSuffix} runAndRead failed (${msg}) — SQL: ${sqlSnippet}`)
      throw err
    }

    try {
      await reader.readAll()
      const rows = reader.getRowObjectsJson().map((row) => normalizeDuckDBValue(row) as T)

      if (logThisQuery) {
        console.warn(`[view-data] query#${queryId}${contextSuffix} readAll ok rows=${rows.length}`)
      }

      return rows
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      let columnSchema: string = "<unavailable>"
      try {
        columnSchema = JSON.stringify(reader.columnNameAndTypeObjectsJson())
      } catch (introspectErr) {
        columnSchema = `<introspect-failed: ${
          introspectErr instanceof Error ? introspectErr.message : String(introspectErr)
        }>`
      }
      console.error(
        `[view-data] query#${queryId}${contextSuffix} readAll/getRows failed (${msg}) — columnCount=${reader.columnCount} ` +
          `columns=${columnSchema} — SQL: ${sqlSnippet}`
      )
      throw err
    }
  }

  return serialized(runQuery)
}

function asNumber(value: unknown, fallback = 0) {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "bigint") return Number(value)
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function optionalNumber(value: unknown) {
  if (value == null) return undefined
  const parsed = asNumber(value, Number.NaN)
  return Number.isFinite(parsed) ? parsed : undefined
}

function asString(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback
}

function optionalString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

// Some parquet columns ship JSON-typed fields nested inside structs
// that the DuckDB Node binding can't materialise (crashes the entire
// query with "don't know what type:"). For those columns the SELECT
// wraps the value in `to_json(...)` so the binding sees a single
// VARCHAR; this helper undoes the wrap. If the value is already an
// object (legacy snapshots without the to_json wrap, or local dev
// where the binding handled the type), pass it through unchanged.
function parseMaybeJson(value: unknown): unknown {
  if (typeof value !== "string") return value
  if (value === "" || value === "null") return null
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : []
}

// derived_tags arrives as a native list (models_view: VARCHAR[]) or a
// JSON-encoded string (evals_view / eval_results_view: VARCHAR). Coerce
// either into a string[].
function coerceTags(value: unknown): string[] {
  let current: unknown = value

  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.isArray(current)) {
      return current.filter((t): t is string => typeof t === "string")
    }

    if (typeof current !== "string" || current.length === 0) {
      return []
    }

    try {
      current = JSON.parse(current)
    } catch {
      return []
    }
  }

  return []
}

// tag_stats is a JSON column ({tag: count}); coerce string-or-object into
// a plain Record<string, number>.
function coerceTagStats(value: unknown): Record<string, number> {
  let obj: unknown = value
  if (typeof value === "string" && value.length > 0) {
    try { obj = JSON.parse(value) } catch { return {} }
  }
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = Number(v) || 0
    }
    return out
  }
  return {}
}

// Model-card rows carry `tags` (derived_tags AS tags) and `tag_stats`
// straight off the parquet; normalise their runtime shapes and polish
// catalog-feed display artifacts.
function finalizeModelCard(row: Row): EvaluationCardData {
  const modelKeyOrId = optionalString(row.model_key ?? row.model_id ?? row.id)
  const developer = optionalString(row.developer)
  const rawName = optionalString(row.model_name)
  const cleanedName = rawName ? cleanModelDisplayName(rawName, developer) : row.model_name
  const rawCanonical = optionalString(row.canonical_model_name)
  const cleanedCanonical = rawCanonical ? cleanModelDisplayName(rawCanonical, developer) : row.canonical_model_name
  const resolvedParams = resolveOpenModelParamsBillions({
    paramsBillions: row.params_billions,
    openWeights: row.open_weights,
    modelId: optionalString(row.model_id),
    modelKey: modelKeyOrId,
    modelName: rawName,
    canonicalModelName: rawCanonical,
  })
  return {
    ...row,
    ...(cleanedName !== undefined ? { model_name: cleanedName } : {}),
    ...(cleanedCanonical !== undefined ? { canonical_model_name: cleanedCanonical } : {}),
    ...(resolvedParams !== null && row.params_billions == null ? { params_billions: resolvedParams } : {}),
    tags: coerceTags(row.tags),
    tag_stats: coerceTagStats(row.tag_stats),
  } as EvaluationCardData
}

function finalizeModelCardLite(row: Row): EvaluationCardData {
  const modelKeyOrId = optionalString(row.model_key ?? row.model_id ?? row.id)
  const developer = optionalString(row.developer)
  const rawName = optionalString(row.model_name)
  const cleanedName = rawName ? cleanModelDisplayName(rawName, developer) : row.model_name
  const rawCanonical = optionalString(row.canonical_model_name)
  const cleanedCanonical = rawCanonical ? cleanModelDisplayName(rawCanonical, developer) : row.canonical_model_name
  const resolvedParams = resolveOpenModelParamsBillions({
    paramsBillions: row.params_billions,
    openWeights: row.open_weights,
    modelId: optionalString(row.model_id),
    modelKey: modelKeyOrId,
    modelName: rawName,
    canonicalModelName: rawCanonical,
  })
  return {
    ...row,
    ...(cleanedName !== undefined ? { model_name: cleanedName } : {}),
    ...(cleanedCanonical !== undefined ? { canonical_model_name: cleanedCanonical } : {}),
    ...(resolvedParams !== null && row.params_billions == null ? { params_billions: resolvedParams } : {}),
    tags: coerceTags(row.tags),
    tag_stats: coerceTagStats(row.tag_stats),
    // Keep required array slots present as empty arrays so legacy consumers
    // (e.g. ModelCompareDialog iterating `model.top_scores`) never throw.
    top_scores: [],
    source_urls: [],
    detail_urls: [],
  } as unknown as EvaluationCardData
}

function sourceMetadataFromRow(row: Row): SourceMetadata {
  const sm = parseMaybeJson(row.source_metadata)
  if (sm && typeof sm === "object") {
    return sm as SourceMetadata
  }

  return {
    source_type: "documentation",
    source_organization_name: asString(row.latest_source_name, "Unknown"),
    evaluator_relationship: "other",
  }
}

function sourceDataFromRow(row: Row): BenchmarkEvaluation["source_data"] {
  const sourceData = parseMaybeJson(row.source_data) ?? parseMaybeJson(row.eval_source_data)
  if (sourceData) {
    return sourceData as BenchmarkEvaluation["source_data"]
  }

  return {
    dataset_name: asString(row.eval_evaluation_name ?? row.evaluation_name ?? row.benchmark_id, "Unknown dataset"),
  } satisfies SourceData
}

function scoreDetailsFromRow(row: Row): ScoreDetails {
  const parsed = parseMaybeJson(row.score_details)
  const details = parsed && typeof parsed === "object"
    ? parsed as Partial<ScoreDetails>
    : {}
  const score = asNumber(details.score ?? row.score)

  return {
    ...details,
    score,
  } as ScoreDetails
}

function metricConfigFromRow(row: Row): MetricConfig {
  const rawRowConfig = parseMaybeJson(row.metric_config)
  const rawEvalConfig = parseMaybeJson(row.eval_metric_config)
  const metricKey = optionalString(row.metric_id)
  const primaryMetricId = optionalString(row.eval_primary_metric_id)
  const isLeadRow = row.is_lead_metric == null ? null : Boolean(row.is_lead_metric)
  // evals_view.metric_config describes eval_primary_metric_id, so its fields
  // stand in for missing row fields only when this reading sits on that metric
  // (or is not explicitly marked non-lead when primaryMetricId is absent).
  const inheritsPrimaryConfig = primaryMetricId
    ? metricKey === primaryMetricId
    : isLeadRow !== false
  const config = (
    rawRowConfig ??
    (inheritsPrimaryConfig ? rawEvalConfig : undefined) ??
    {}
  ) as Partial<MetricConfig>
  const unitFallback = ((rawRowConfig ?? (inheritsPrimaryConfig ? rawEvalConfig : undefined) ?? {}) as Partial<MetricConfig>).unit
  const scoreType = config.score_type === "binary" || config.score_type === "discrete"
    ? config.score_type
    : "continuous"

  const rawLower =
    row.lower_is_better !== undefined && row.lower_is_better !== null
      ? row.lower_is_better
      : config.lower_is_better !== undefined
        ? config.lower_is_better
        : row.lower_is_better

  const rawConfig: MetricConfig = {
    evaluation_description: asString(
      config.evaluation_description ??
        row.metric_description ??
        row.metric_display_name ??
        row.eval_evaluation_name ??
        row.evaluation_name,
      ""
    ),
    lower_is_better: rawLower === null ? null : Boolean(rawLower ?? false),
    score_type: scoreType,
    min_score: optionalNumber(row.min_score ?? config.min_score),
    max_score: optionalNumber(row.max_score ?? config.max_score),
    unit: readingUnit(optionalString(row.metric_unit), optionalString(unitFallback), {
      metricKey,
      primaryMetricId: primaryMetricId ?? (isLeadRow === false ? "__non_lead__" : undefined),
    }),
  }

  return applyMetricScaleToConfig(rawConfig, {
    benchmarkId: optionalString(row.benchmark_id),
    evaluationId: optionalString(row.evaluation_id),
    metricId: optionalString(row.metric_id_effective ?? row.metric_id),
    metricName: optionalString(row.metric_display_name),
    observedScore: optionalNumber(row.score_canonical ?? row.score),
  })
}

function modelInfoFromModelRow(row: Row): ModelInfo {
  const id = asString(row.model_key ?? row.model_id ?? row.id ?? row.route_id, "unknown-model")
  const developer = optionalString(row.developer)
  const rawName = asString(row.model_name ?? row.model_family_name ?? row.model_id ?? row.model_key, "Unknown model")
  const resolvedParams = resolveOpenModelParamsBillions({
    paramsBillions: row.params_billions,
    openWeights: row.open_weights,
    modelId: optionalString(row.model_id),
    modelKey: id,
    modelName: optionalString(row.model_name),
    canonicalModelName: optionalString(row.canonical_model_name),
  })
  return {
    name: cleanModelDisplayName(rawName, developer) || rawName,
    id,
    developer,
    inference_platform: optionalString(row.inference_platform),
    inference_engine: optionalString(row.inference_engine),
    architecture: optionalString(row.architecture),
    parameter_count: optionalString(row.params),
    release_date: optionalString(row.release_date),
    model_url: optionalString(row.model_url),
    additional_details: {
      params_billions: resolvedParams ?? row.params_billions,
    },
    modalities: {
      input: asArray<string>(row.input_modalities),
      output: asArray<string>(row.output_modalities),
    },
  }
}

// The view emits the group-level signal verdicts as flat columns
// (is_multi_source / first_party_only / completeness_score — uniform across
// the (model, benchmark, metric) group, see stage J), not inside the
// evalcards_annotations struct. Fold them into the annotation blocks the
// spec'd types declare so every annotations consumer sees one shape.
function comparabilityStatusFromRow(row: Row): ComparabilityStatus | undefined {
  const raw = optionalString(row.comparability_status)
  return raw === "ok" || raw === "mixed_scale" || raw === "no_bounds" ? raw : undefined
}

function booleanOrNull(value: unknown): boolean | null {
  return value == null ? null : Boolean(value)
}

/**
 * One divergence block out of the producer's several spellings.
 *
 * The warehouse struct names the verdict `has_divergence` and its numbers
 * `magnitude` / `threshold` / `basis` / `differing_fields`; snapshots from
 * before the verdict existed omit it from the struct entirely and carry it
 * only in the view's flat column. The HF v1 artifacts use the long names
 * this codebase's types declare. Normalise all three into the long names,
 * with the flat column winning — it is the same number the producer wrote
 * into the struct, and it is the only one an older snapshot has.
 *
 * `verdictKey` stays ABSENT when no source declared a verdict, which is
 * what lets `isNotAssessable` tell "looked at, not assessable" from
 * "this snapshot never said".
 */
function normalizedDivergence<T>(
  block: unknown,
  flat: boolean | null,
  verdictKey: "has_variant_divergence" | "has_cross_party_divergence",
): T | null {
  if (block == null && flat == null) return null
  const raw = (block ?? {}) as Record<string, unknown>
  const {
    magnitude,
    threshold,
    basis,
    differing_fields: differingFields,
    has_divergence: hasDivergence,
    ...rest
  } = raw
  const declared = flat != null || verdictKey in raw || "has_divergence" in raw
  return {
    ...rest,
    ...(declared ? { [verdictKey]: flat ?? booleanOrNull(raw[verdictKey] ?? hasDivergence) } : {}),
    divergence_magnitude: rest.divergence_magnitude ?? magnitude ?? null,
    threshold_used: rest.threshold_used ?? threshold ?? null,
    threshold_basis: rest.threshold_basis ?? basis ?? null,
    differing_setup_fields: asArray(rest.differing_setup_fields ?? differingFields),
  } as T
}

function withGroupSignals(
  annotations: RowAnnotations | undefined,
  row: Row
): RowAnnotations | undefined {
  if (!annotations) return annotations
  const variantFlag = booleanOrNull(row.has_variant_divergence)
  const crossPartyFlag = booleanOrNull(row.has_cross_party_divergence)
  return {
    ...annotations,
    variant_divergence: normalizedDivergence<VariantDivergence>(
      annotations.variant_divergence,
      variantFlag,
      "has_variant_divergence",
    ),
    cross_party_divergence: normalizedDivergence<CrossPartyDivergence>(
      annotations.cross_party_divergence,
      crossPartyFlag,
      "has_cross_party_divergence",
    ),
    // The group's comparability verdict. Only `ok` groups were
    // assessed, so the badges can tell "not assessable" from "no divergence"
    // instead of reading a NULL boolean as FALSE.
    comparability_status: comparabilityStatusFromRow(row) ?? annotations.comparability_status,
    provenance: annotations.provenance
      ? {
          ...annotations.provenance,
          is_multi_source:
            row.is_multi_source == null
              ? annotations.provenance.is_multi_source
              : Boolean(row.is_multi_source),
          first_party_only:
            row.first_party_only == null
              ? annotations.provenance.first_party_only
              : Boolean(row.first_party_only),
          coverage_cell:
            row.coverage_cell == null
              ? annotations.provenance.coverage_cell
              : (String(row.coverage_cell) as "both" | "self" | "third"),
        }
      : annotations.provenance,
    reporting_completeness:
      row.completeness_score == null
        ? annotations.reporting_completeness
        : { completeness_score: Number(row.completeness_score) },
  }
}

function resultFromCell(row: Row): EvaluationResult {
  const scoreDetails = scoreDetailsFromRow(row)
  // model_info / generation_config / source_metadata / ... all arrive
  // JSON-encoded — CELL_JOIN_COLUMNS wraps every non-primitive column
  // in to_json() + CAST AS VARCHAR to dodge the binding's
  // "don't know what type:" crash. parseMaybeJson reverses the wrap;
  // it passes through unchanged when the value is already an object
  // (legacy snapshots / future binding fixes).
  const generationConfig = parseMaybeJson(row.generation_config) as GenerationConfig | undefined
  const annotations = withGroupSignals(
    parseMaybeJson(row.evalcards_annotations) as RowAnnotations | undefined,
    row
  )

  return {
    evaluation_name: asString(row.metric_display_name ?? row.eval_evaluation_name ?? row.metric_id, "Score"),
    display_name: optionalString(row.metric_display_name),
    canonical_display_name: optionalString(row.metric_display_name),
    metric_summary_id: optionalString(row.metric_summary_id),
    metric_key: optionalString(row.metric_id),
    evaluation_timestamp: asString(row.evaluation_timestamp, ""),
    source_data: sourceDataFromRow(row),
    metric_config: metricConfigFromRow(row),
    score_details: scoreDetails,
    generation_config: generationConfig,
    detailed_evaluation_results_url:
      optionalString(row.instance_file_url) ?? optionalString(row.instance_file_path),
    evalcards: annotations ? { annotations } : undefined,
    // Per-result verification flag (eval_results_view.is_verified_evaluator).
    // Coerced to a strict boolean; absent on pre-rollout snapshots →
    // undefined → treated as unverified by the UI.
    is_verified_evaluator:
      row.is_verified_evaluator == null ? undefined : Boolean(row.is_verified_evaluator),
    // Model-page rows only; the eval-page projections carry none of these.
    is_lead_metric: row.is_lead_metric == null ? undefined : Boolean(row.is_lead_metric),
    position: optionalNumber(row.position),
    total: optionalNumber(row.total),
    split: optionalString(row.split),
    score_canonical: optionalNumber(row.score_canonical),
    scale_conversion: optionalString(row.scale_conversion) as ScaleConversion | undefined,
  }
}

function reshapeCellToModelResult(row: Row): ModelResultForBenchmark {
  const scoreDetails = scoreDetailsFromRow(row)
  // Every wrapped column needs parseMaybeJson to come back to its
  // object shape — see CELL_JOIN_COLUMNS for the wrapping sites.
  const modelInfo = parseMaybeJson(row.model_info)
  const aggregateComponents = parseMaybeJson(row.aggregate_components)

  return {
    model_info: (modelInfo ?? modelInfoFromModelRow(row)) as ModelInfo,
    model_route_id: optionalString(row.model_route_id),
    // model-resolution-rework: server-provided group id for routing fallback.
    model_group_id: optionalString(row.model_group_id),
    score: scoreDetails.score,
    score_details: scoreDetails,
    evaluation_timestamp: asString(row.evaluation_timestamp, ""),
    source_metadata: sourceMetadataFromRow(row),
    source_data: sourceDataFromRow(row),
    source_record_url: optionalString(row.source_record_url),
    eee_record_url: optionalString(row.eee_record_url),
    evaluator_display_name: optionalString(row.evaluator_display_name),
    collection_id: optionalString(row.collection_id),
    protocol_condition: optionalString(row.protocol_condition) ?? undefined,
    judge_condition: optionalString(row.judge_condition) ?? undefined,
    result_row: optionalNumber(row.result_row),
    // Always projected: the producer's column, or the rule derived from
    // the ranking on a snapshot that predates it.
    is_headline: row.is_headline == null ? undefined : Boolean(row.is_headline),
    metric_source_label: optionalString(row.metric_source_label),
    comparability_status: comparabilityStatusFromRow(row),
    score_published: optionalNumber(row.score_published),
    value_aggregation: optionalString(row.value_aggregation),
    aggregate_components: asArray<Record<string, unknown>>(aggregateComponents).map((item) => ({
      ...(item as NonNullable<ModelResultForBenchmark["aggregate_components"]>[number]),
      composite_benchmark_key:
        optionalString(item.composite_benchmark_key) ?? optionalString(item.composite_slug),
      composite_benchmark_name:
        optionalString(item.composite_benchmark_name) ?? optionalString(item.composite_display_name),
      composite_slug: optionalString(item.composite_slug),
      composite_display_name: optionalString(item.composite_display_name),
      source_name: optionalString(item.source_name),
      source_organization_name: optionalString(item.source_organization_name),
    })),
    result: resultFromCell(row),
  }
}

function reshapeCellToBenchmarkEvaluation(row: Row): BenchmarkEvaluation {
  const result = resultFromCell(row)
  const modelInfo = parseMaybeJson(row.model_info)
  const evalLibrary = parseMaybeJson(row.eval_library)
  const generationConfig = parseMaybeJson(row.generation_config)

  return {
    schema_version: "1.0",
    eval_summary_id: optionalString(row.evaluation_id),
    evaluation_id: asString(row.evaluation_id ?? row.benchmark_id, "unknown-evaluation"),
    retrieved_timestamp: asString(row.evaluation_timestamp, ""),
    benchmark: optionalString(row.eval_evaluation_name ?? row.benchmark_id),
    display_name: optionalString(row.eval_evaluation_name),
    canonical_display_name: optionalString(row.eval_canonical_display_name),
    derived_tags: coerceTags(row.eval_derived_tags ?? row.derived_tags),
    primary_category: optionalString(row.eval_primary_category),
    benchmark_id: optionalString(row.benchmark_id),
    family_id: optionalString(row.eval_family_id),
    composite_slug: optionalString(row.eval_composite_slug),
    benchmark_family_name: optionalString(row.eval_family_display_name),
    parent_benchmark_id: optionalString(row.eval_parent_benchmark_id),
    parent_benchmark_display_name: optionalString(row.eval_parent_benchmark_display_name),
    // Prefer the real parent display name; older snapshots only ship the
    // composite/suite label, which mislabels cross-benchmark suites.
    benchmark_parent_name:
      optionalString(row.eval_parent_benchmark_display_name) ??
      optionalString(row.eval_composite_benchmark_name),
    benchmark_leaf_name: optionalString(row.eval_evaluation_name),
    primary_metric_id: optionalString(row.eval_primary_metric_id),
    is_slice: Boolean(row.eval_is_slice),
    is_summary_score: Boolean(row.eval_is_summary_score ?? row.is_summary_score),
    source_data: sourceDataFromRow(row),
    source_metadata: sourceMetadataFromRow(row),
    source_record_url: optionalString(row.source_record_url),
    eee_record_url: optionalString(row.eee_record_url),
    eval_library: evalLibrary as BenchmarkEvaluation["eval_library"],
    model_info: (modelInfo ?? modelInfoFromModelRow(row)) as ModelInfo,
    generation_config: generationConfig as BenchmarkEvaluation["generation_config"],
    collection_id: optionalString(row.collection_id),
    protocol_condition: optionalString(row.protocol_condition),
    evaluation_results: [result],
  }
}

function modelSummaryFromRows(
  modelRow: Row,
  cellRows: Row[],
  collections?: Record<string, CollectionsSidecarEntry>,
): ModelEvaluationSummary {
  // An evaluation can carry several tags, so it appears under each of its
  // tags (multi-membership), unlike the old single-category grouping.
  const evaluationsByTag: Record<string, BenchmarkEvaluation[]> = {}
  for (const cellRow of cellRows) {
    const evaluation = reshapeCellToBenchmarkEvaluation(cellRow)
    const tags = evaluation.derived_tags && evaluation.derived_tags.length > 0
      ? evaluation.derived_tags
      : ["general"]
    for (const tag of tags) {
      (evaluationsByTag[tag] ??= []).push(evaluation)
    }
  }

  const tagsCovered = coerceTags(modelRow.tags ?? modelRow.derived_tags)
  const modelInfo = (modelRow.model_info ?? modelInfoFromModelRow(modelRow)) as ModelInfo
  const totalEvaluations = asNumber(modelRow.total_evaluations ?? modelRow.evaluations_count)
  const lastUpdated = asString(modelRow.last_updated ?? modelRow.latest_timestamp, "")
  const rawModelIds = asArray<string>(modelRow.raw_model_ids)

  const core = {
    model_info: modelInfo,
    evaluations_by_tag: evaluationsByTag,
    total_evaluations: totalEvaluations,
    independent_verification_ratio: optionalNumber(modelRow.independent_verification_ratio) ?? null,
    last_updated: lastUpdated,
    tags_covered: tagsCovered.length > 0 ? tagsCovered : Object.keys(evaluationsByTag),
    reproducibility_summary: modelRow.reproducibility_summary,
    provenance_summary: modelRow.provenance_summary,
    comparability_summary: modelRow.comparability_summary,
    collections,
  }

  const variants = asArray<Row>(modelRow.variants).map((variant, index) => ({
    ...core,
    ...variant,
    variant_id: asString(variant.variant_id ?? variant.variant_key, `variant-${index}`),
    variant_key: asString(variant.variant_key, `variant-${index}`),
    // Carry the GROUP's encoded route onto every variant. comparison-index /
    // peer-ranks are keyed by the group route_id, and the model detail page
    // renders the selected VARIANT as its summary — without this the variant
    // has no model_route_id and the page falls back to a non-matching id, so
    // peer-comparison charts find no scores.
    model_route_id: asString(modelRow.model_route_id ?? modelRow.route_id, modelRow.route_id),
    variant_label: asString(variant.variant_label ?? variant.variant_display_name, "Default"),
    variant_display_name: asString(variant.variant_display_name ?? variant.variant_label ?? modelRow.model_name, modelRow.model_name),
    raw_model_ids: asArray<string>(variant.raw_model_ids),
    family_id: asString(variant.family_id ?? modelRow.model_group_id, modelRow.model_group_id),
    family_name: asString(variant.family_name ?? modelRow.model_family_name, modelRow.model_family_name),
    total_evaluations: asNumber(variant.total_evaluations ?? totalEvaluations),
    last_updated: asString(variant.last_updated ?? lastUpdated, lastUpdated),
    tags_covered: coerceTags(variant.tags_covered ?? variant.derived_tags).length > 0
      ? coerceTags(variant.tags_covered ?? variant.derived_tags)
      : core.tags_covered,
    model_info: {
      ...modelInfo,
      name: asString(variant.variant_display_name ?? variant.variant_label ?? modelInfo.name, modelInfo.name),
    },
  })) as ModelVariantSummary[]

  return {
    ...core,
    model_group_id: asString(modelRow.model_group_id ?? modelRow.model_key ?? modelRow.model_id, modelRow.model_key ?? modelRow.model_id),
    model_route_id: asString(modelRow.model_route_id ?? modelRow.route_id, modelRow.route_id),
    model_family_name: asString(modelRow.model_family_name ?? modelRow.model_name, modelRow.model_name),
    raw_model_ids: rawModelIds.length > 0 ? rawModelIds : [asString(modelRow.model_key ?? modelRow.model_id, "")].filter(Boolean),
    // model-resolution-rework (additive, nullable). The summary builder
    // reads `SELECT *` from models_view, so these columns flow through
    // once the producer view layer emits them (post-M9). Until then
    // optionalString yields undefined and the UI conditionally omits them.
    lineage_origin_model_id: optionalString(modelRow.lineage_origin_model_id),
    resolution_source: optionalString(modelRow.resolution_source),
    resolution_granularity: optionalString(modelRow.resolution_granularity),
    variants,
  }
}

// Probe additive evals_view columns once per process, using NULL aliases
// for columns absent from older snapshots.
let evalsViewColumnsCache: Set<string> | undefined
async function evalsViewColumns(): Promise<Set<string>> {
  if (evalsViewColumnsCache === undefined) {
    try {
      const columns = await readRows<{ column_name: string }>("DESCRIBE evals_view")
      evalsViewColumnsCache = new Set(columns.map((column) => column.column_name))
    } catch {
      // Probe failed (e.g. connection init blip) — don't cache, so the next
      // request re-probes; the data query that follows surfaces the real
      // error if the connection is genuinely broken.
      return new Set()
    }
  }
  return evalsViewColumnsCache
}

// The producer's saturation fields; NULL on snapshots baked before them.
function saturationColumns(columns: Set<string>) {
  return ["saturation", "saturation_by_metric"]
    .map((name) =>
      columns.has(name) ? `CAST(to_json(${name}) AS VARCHAR) AS ${name}` : `CAST(NULL AS VARCHAR) AS ${name}`,
    )
    .join(",\n            ")
}

let mergedEvalsViewColumnsCache: Set<string> | undefined
async function mergedEvalsViewColumns(): Promise<Set<string>> {
  if (mergedEvalsViewColumnsCache === undefined) {
    try {
      const columns = await readRows<{ column_name: string }>("DESCRIBE merged_evals_view")
      mergedEvalsViewColumnsCache = new Set(columns.map((column) => column.column_name))
    } catch {
      return new Set()
    }
  }
  return mergedEvalsViewColumnsCache
}

// Probe (once per process) whether the loaded snapshot's eval_results_view
// carries the additive collections columns (collection_id /
// protocol_condition), so projections degrade to NULL aliases on older
// snapshots instead of binder-erroring the query. Same lifecycle as the
// parent_display_name probe above.
let ervColumnsCache: Set<string> | undefined
let ervSnapshotIdCache: string | null | undefined

/** The snapshot this server's eval_results_view holds. */
async function evalResultsSnapshotId(): Promise<string | null> {
  if (ervSnapshotIdCache === undefined) {
    const rows = await readRows<Row>(
      "SELECT CAST(any_value(snapshot_id) AS VARCHAR) AS snapshot_id FROM eval_results_view"
    )
    ervSnapshotIdCache = optionalString(rows[0]?.snapshot_id) ?? null
  }
  return ervSnapshotIdCache
}
async function evalResultsViewColumns(): Promise<Set<string>> {
  if (ervColumnsCache === undefined) {
    let columns: Array<{ column_name: string }>
    try {
      columns = await readRows<{ column_name: string }>("DESCRIBE eval_results_view")
    } catch (error) {
      // Fail CLOSED. Swallowing this would make a connection blip
      // indistinguishable from a successfully identified legacy snapshot,
      // and the model / merged queries would then silently drop their
      // headline predicate and serve every judge arm as a result.
      throw new Error(
        `eval_results_view capability probe failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { cause: error },
      )
    }
    ervColumnsCache = new Set(columns.map((column) => column.column_name))
  }
  return ervColumnsCache
}

/**
 * One capability object per process, derived from the single
 * `DESCRIBE eval_results_view` probe above. Every eval / model / merged
 * query splices the SAME object into its projection AND its predicates:
 * projecting a fallback alias is not enough on its own, because a
 * `WHERE r.is_headline` against an older snapshot binder-errors the whole
 * query before the alias is ever read.
 */
interface EvalResultsViewCapabilities {
  collections: boolean
  evaluatorDisplayName: boolean
  judgeCondition: boolean
  isHeadline: boolean
  /** SQL that stands in for `is_headline` on a snapshot without it, or
   *  null when the snapshot cannot even be ranked — see
   *  legacyHeadlineExpression. */
  legacyHeadline: string | null
  metricSourceLabel: boolean
  comparabilityStatus: boolean
  scorePublished: boolean
  divergenceFlags: boolean
  /** `position` and `total`: a row's rank on its own metric. */
  rank: boolean
  leadMetric: boolean
  split: boolean
  /** `score_canonical` and `scale_conversion`: the producer's scale fields. */
  canonicalScale: boolean
  /** `value_aggregation`: whether `score` is a single fact, median, mean, or weighted_mean. */
  valueAggregation: boolean
  /** `instance_file_url`: full HF HTTPS URL for instance-level sample files (newer snapshots). */
  instanceFileUrl: boolean
  /** `min_score` and `max_score`: the metric bounds a row publishes. */
  metricBounds: boolean
}

/**
 * The headline rule for a snapshot predating the `is_headline` column.
 *
 * Aliasing every row TRUE serves a model's protocol arms as extra
 * standings — the exact double-counting the column exists to stop. Reading
 * "headline = ranked" alone would empty every page the producer never
 * ranked. The rule that holds both: inside a
 * (composite, benchmark, metric, model) group, if ANY row carries a
 * `position` then only the ranked rows are headline; a group with no
 * ranking at all keeps all of its rows.
 *
 * Returns null when the snapshot has no `position` column to rank by, so
 * callers fall back to the old TRUE alias and emit no predicate.
 */
function legacyHeadlineExpression(names: Set<string>): string | null {
  if (!names.has("position")) return null
  const modelColumn = ["model_key", "model_route_id", "model_id"].find((name) =>
    names.has(name),
  )
  if (!modelColumn) return null
  const partition = ["composite_slug", "benchmark_id", "metric_id", modelColumn]
    .filter((name) => names.has(name))
    .map((name) => `r.${name}`)
  return `(r.position IS NOT NULL OR NOT COALESCE(bool_or(r.position IS NOT NULL) OVER (PARTITION BY ${partition.join(", ")}), FALSE))`
}

async function evalResultsViewCapabilities(): Promise<EvalResultsViewCapabilities> {
  const names = await evalResultsViewColumns()
  const isHeadline = names.has("is_headline")
  return {
    collections: names.has("collection_id") && names.has("protocol_condition"),
    evaluatorDisplayName: names.has("evaluator_display_name"),
    judgeCondition: names.has("judge_condition"),
    isHeadline,
    legacyHeadline: isHeadline ? null : legacyHeadlineExpression(names),
    metricSourceLabel: names.has("metric_source_label"),
    comparabilityStatus: names.has("comparability_status"),
    scorePublished: names.has("score_published"),
    divergenceFlags:
      names.has("has_variant_divergence") && names.has("has_cross_party_divergence"),
    rank: names.has("position") && names.has("total"),
    leadMetric: names.has("is_lead_metric"),
    split: names.has("split"),
    canonicalScale: names.has("score_canonical") && names.has("scale_conversion"),
    valueAggregation: names.has("value_aggregation"),
    instanceFileUrl: names.has("instance_file_url"),
    metricBounds: names.has("min_score") && names.has("max_score"),
  }
}

/**
 * The lead-metric rule for a snapshot predating `is_lead_metric`: which one
 * of a model's readings on an eval a model-page row leads with.
 *
 * Per (model, eval): the reading on `evals_view.primary_metric_id` when the
 * model has one, else the reading on the metric that ranks the most models
 * (`total`), ties by `metric_id` ascending. It knows nothing of the
 * registry's preferred metric or of diagnostic demotion, so in general it
 * can lead with a cost over an accuracy. It agrees with the pipeline's own
 * metric order on all 121,130 model x eval cells of snapshot
 * 2026-11-20T19-17-21Z (measured), the snapshot the site pins, and on no
 * other snapshot is it known to. It goes away once the pinned snapshot
 * carries `is_lead_metric`.
 *
 * It ranks the rows of `cells`, the model's headline rows with a score, so
 * a reading the page does not show can never be the lead.
 */
const LEGACY_LEAD_METRIC_EXPRESSION = `row_number() OVER (
         PARTITION BY cells.model_key, cells.evaluation_id
         ORDER BY (cells.metric_id = cells.eval_primary_metric_id) DESC NULLS LAST,
                  cells.total DESC NULLS LAST,
                  cells.metric_id ASC
       ) = 1`

async function evalResultsViewHasCollectionColumns(): Promise<boolean> {
  return (await evalResultsViewCapabilities()).collections
}

// Judge conditions, benchmark-scoped scores, and the flat divergence
// verdicts. A snapshot predating the judge axis carries none of it, so the
// headline marker is derived from the producer's own ranking instead — see
// legacyHeadlineExpression. The flat `has_*_divergence` columns are the
// AUTHORITY on the two verdicts: the producer's annotation struct has
// carried them under different names (and, on older snapshots, not at
// all), so withGroupSignals normalises the struct against these.
function issue47Columns(caps: EvalResultsViewCapabilities) {
  return `
  ${caps.judgeCondition ? "r.judge_condition" : "CAST(NULL AS VARCHAR) AS judge_condition"},
  ${headlineProjection(caps)},
  ${caps.metricSourceLabel ? "r.metric_source_label" : "CAST(NULL AS VARCHAR) AS metric_source_label"},
  ${caps.comparabilityStatus ? "r.comparability_status" : "CAST(NULL AS VARCHAR) AS comparability_status"},
  ${caps.scorePublished ? "r.score_published" : "r.score AS score_published"},
  ${caps.divergenceFlags
    ? "r.has_variant_divergence, r.has_cross_party_divergence"
    : "CAST(NULL AS BOOLEAN) AS has_variant_divergence, CAST(NULL AS BOOLEAN) AS has_cross_party_divergence"}`
}

// The headline marker every projection carries: the producer's column, or
// the derived rule on a snapshot without it.
function headlineProjection(caps: EvalResultsViewCapabilities) {
  if (caps.isHeadline) return "r.is_headline"
  if (caps.legacyHeadline) return `${caps.legacyHeadline} AS is_headline`
  return "TRUE AS is_headline"
}

// Headline filter for the pages that show one row per model. The derived
// rule is a window expression, so it filters through QUALIFY rather than
// WHERE — callers append this after the last WHERE predicate and before
// ORDER BY. Empty only when the snapshot cannot be ranked at all.
function headlinePredicate(caps: EvalResultsViewCapabilities, indent = "       ") {
  if (caps.isHeadline) return `\n${indent}AND r.is_headline`
  if (caps.legacyHeadline) return `\n${indent}QUALIFY ${caps.legacyHeadline}`
  return ""
}

function collectionRowColumns(caps: EvalResultsViewCapabilities) {
  return caps.collections
    ? "r.collection_id, r.protocol_condition"
    : "CAST(NULL AS VARCHAR) AS collection_id, CAST(NULL AS VARCHAR) AS protocol_condition"
}

// The row's id in this server's eval_results_view table. Page rows carry it,
// with the page's snapshot_id, so /api/eval-row-reproducibility can read that
// one row's evidence. The table keeps the parquet's row order (DuckDB's
// default insertion order), so the id is fixed for a given snapshot.
const RESULT_ROW_COLUMN = "CAST(r.rowid AS INTEGER) AS result_row"

function additiveEvalRowColumns(caps: EvalResultsViewCapabilities) {
  return `
  ${RESULT_ROW_COLUMN},
  ${collectionRowColumns(caps)},
  ${caps.evaluatorDisplayName
    ? "r.evaluator_display_name"
    : "CAST(NULL AS VARCHAR) AS evaluator_display_name"},
  ${caps.valueAggregation
    ? "r.value_aggregation"
    : "CAST(NULL AS VARCHAR) AS value_aggregation"},
  ${caps.instanceFileUrl
    ? "r.instance_file_url"
    : "CAST(NULL AS VARCHAR) AS instance_file_url"},${issue47Columns(caps)}`
}

function evalCellJoinColumns(caps: EvalResultsViewCapabilities) {
  return `${EVAL_CELL_JOIN_COLUMNS},${additiveEvalRowColumns(caps)}`
}

/**
 * Registry display names for every judge model named on a page, in one
 * query. A judge id is the canonical model id at the time the source
 * published, which can be a dated variant that has since folded into
 * another model row — the same raw-id membership test the model lookup
 * uses resolves those to the surviving row's name.
 *
 * Returns undefined when the page names no judge, and simply omits ids
 * models_view cannot place; the label then reads the raw id. A failed
 * lookup degrades the same way rather than failing the page.
 */
async function fetchJudgeDisplayNames(rows: Row[]): Promise<Record<string, string> | undefined> {
  const judgeIds = new Set<string>()
  for (const row of rows) {
    const condition = parseJudgeCondition(optionalString(row.judge_condition))
    for (const judge of condition?.judges ?? []) judgeIds.add(judge)
  }
  if (judgeIds.size === 0) return undefined

  const ids = [...judgeIds]
  const placeholders = ids.map(() => "?").join(", ")
  let nameRows: Row[]
  try {
    nameRows = await readRows<Row>(
      `WITH judges(judge) AS (SELECT unnest(list_value(${placeholders})))
       SELECT judges.judge AS judge, any_value(m.model_name) AS model_name
       FROM judges
       LEFT JOIN models_view m
         ON lower(m.model_key) = lower(judges.judge)
         OR list_contains(list_transform(m.raw_model_ids, x -> lower(x)), lower(judges.judge))
       GROUP BY 1
       ORDER BY 1`,
      ids,
      { contextLabel: `judge_names=${ids.length}` }
    )
  } catch {
    return undefined
  }

  const names: Record<string, string> = {}
  for (const row of nameRows) {
    const judge = optionalString(row.judge)
    const name = optionalString(row.model_name)
    if (judge && name) names[judge] = name
  }
  return Object.keys(names).length > 0 ? names : undefined
}

async function getModelEvaluationRows(modelKey: string): Promise<Row[]> {
  const evalCols = await evalsViewColumns()
  const caps = await evalResultsViewCapabilities()
  // model_key is the producer's addressable identifier — non-null for both
  // resolved and unresolved models (the latter fall back to the raw source
  // name). Querying by model_id alone would silently miss unresolved models.
  // The model page summarises a model's standing, so it reads headline rows
  // only — a losing judge or protocol arm belongs on the benchmark page.
  // The collection columns ride along so a headline row can still say the
  // setting it was measured under; they do not widen what is selected.
  const cells = `SELECT ${modelCellJoinColumns(evalCols)},${collectionRowColumns(caps)},${issue47Columns(caps)},
       ${caps.rank ? "r.position, r.total" : "CAST(NULL AS INTEGER) AS position, CAST(NULL AS INTEGER) AS total"},
       ${caps.split ? "r.split" : "CAST(NULL AS VARCHAR) AS split"},
       ${caps.canonicalScale ? "r.score_canonical, r.scale_conversion" : "CAST(NULL AS DOUBLE) AS score_canonical, CAST(NULL AS VARCHAR) AS scale_conversion"},
       ${caps.instanceFileUrl ? "r.instance_file_url" : "CAST(NULL AS VARCHAR) AS instance_file_url"},
       r.percentile${caps.leadMetric ? ",\n       r.is_lead_metric" : ""}
     FROM eval_results_view r
     LEFT JOIN evals_view e ON r.evaluation_id = e.evaluation_id
     WHERE r.model_key = ?
       AND r.score IS NOT NULL${headlinePredicate(caps)}`
  // Every row says whether its eval's row leads with it: the pipeline's
  // column, or the derived rule on a snapshot without it.
  return readRows<Row>(
    caps.leadMetric
      ? `${cells}
     ORDER BY r.percentile DESC NULLS LAST, r.rowid`
      : `SELECT cells.*, ${LEGACY_LEAD_METRIC_EXPRESSION} AS is_lead_metric
     FROM (${cells}) cells
     ORDER BY cells.percentile DESC NULLS LAST, cells.evaluation_id, cells.metric_id`,
    [modelKey],
    { contextLabel: `model_key=${modelKey}` }
  )
}

export async function getModelCards(): Promise<EvaluationCardData[]> {
  const rows = await readRows<Row>(
    `SELECT ${MODEL_CARD_COLUMNS}
     FROM models_view
     ORDER BY latest_timestamp DESC NULLS LAST`
  )
  return rows.map(finalizeModelCard)
}

// The full card rows, in the /models index order, that `/api/model-cards-lite`
// served before the lite projection moved to `/api/model-cards-lite/v2`.
export async function getModelCardsIndexRows(): Promise<EvaluationCardData[]> {
  const rows = await readRows<Row>(
    `SELECT ${MODEL_CARD_COLUMNS}
     FROM models_view
     ORDER BY benchmarks_count DESC NULLS LAST, evaluations_count DESC NULLS LAST, model_name ASC`
  )
  return rows.map(finalizeModelCard)
}

export async function getModelCardsLite(): Promise<EvaluationCardData[]> {
  const rows = await readRows<Row>(
    `SELECT ${MODEL_CARD_LITE_COLUMNS}
     FROM models_view
     ORDER BY benchmarks_count DESC NULLS LAST, evaluations_count DESC NULLS LAST, model_name ASC`
  )
  return rows.map(finalizeModelCardLite)
}

export async function getEvalListData(): Promise<{
  evals: BenchmarkEvalListItem[]
  totalModels: number
}> {
  const columns = await evalsViewColumns()
  const [evalRows, countRows] = await Promise.all([
    readRows<BenchmarkEvalListItem & { benchmark_card?: unknown }>(
      `SELECT ${evalListColumns(columns)}
       FROM evals_view
       ORDER BY evaluation_name ASC`
    ),
    readRows<{ n: number }>("SELECT COUNT(*) AS n FROM models_view"),
  ])

  // benchmark_card is JSON-encoded at the SQL layer; parse it, and coerce
  // derived_tags, before handing rows to consumers that expect object shapes.
  const decoded = evalRows.map((row) => {
    const parsedMetricConfig = parseMaybeJson(row.metric_config) as MetricConfig | null
    const topScore = optionalNumber((row as unknown as Row).top_score)
    const repairedMetricConfig = parsedMetricConfig
      ? applyMetricScaleToConfig(parsedMetricConfig, {
          benchmarkId: optionalString(row.benchmark_id),
          evaluationId: optionalString(row.evaluation_id),
          metricId: optionalString((row as unknown as Row).primary_metric_id),
          observedScore: topScore,
        })
      : parsedMetricConfig
    return {
      ...row,
      derived_tags: coerceTags(row.derived_tags),
      metric_config: repairedMetricConfig,
      benchmark_card: parseMaybeJson(row.benchmark_card),
      tags: parseMaybeJson(row.tags),
      instance_data: parseMaybeJson(row.instance_data),
      root_metrics: parseMaybeJson(row.root_metrics),
      subtasks: parseMaybeJson(row.subtasks),
      leaderboard_metrics: parseMaybeJson(row.leaderboard_metrics),
      reproducibility_summary: parseMaybeJson(row.reproducibility_summary),
      provenance_summary: parseMaybeJson(row.provenance_summary),
      comparability_summary: parseMaybeJson(row.comparability_summary),
      source_data: parseMaybeJson(row.source_data),
    }
  }) as unknown as BenchmarkEvalListItem[]

  return {
    evals: decoded,
    totalModels: asNumber(countRows[0]?.n),
  }
}

export async function getEvalListLiteData(): Promise<{
  evals: BenchmarkEvalListItem[]
  totalModels: number
}> {
  return getEvalListData()
}

// One query per process. The index is a few dozen strings that only
// change when the snapshot does, and it is read on every request of the
// segments that render evaluator links.
let evaluatorNameIndexCache: Promise<string[]> | undefined

/**
 * Every reporting org that has an /evaluators/<slug> page: the same
 * universe the slug map is built from, read straight off evals_view so a
 * page can check a name against it without loading the whole eval list.
 * Empty on a snapshot that cannot answer, and an empty index links
 * nothing rather than linking everything.
 */
export async function getEvaluatorNameIndex(): Promise<string[]> {
  if (!evaluatorNameIndexCache) {
    evaluatorNameIndexCache = (async () => {
      const rows = await readRows<{ name: string }>(
        `SELECT DISTINCT unnest(evaluator_names) AS name
         FROM evals_view
         WHERE evaluator_names IS NOT NULL`
      )
      return rows
        .map((row) => asString(row.name).trim())
        .filter((name) => name.length > 0)
        .sort((a, b) => a.localeCompare(b))
    })().catch((err) => {
      console.warn(
        `[view-data] evaluator name index unavailable: ${
          err instanceof Error ? err.message : String(err)
        }`
      )
      // Don't pin a transient failure for the process lifetime.
      evaluatorNameIndexCache = undefined
      return [] as string[]
    })
  }
  return evaluatorNameIndexCache
}

/**
 * Lightweight evaluator rollups computed directly from `evals_view`
 * (`is_slice`, `evaluator_names`, `verified_evaluator_names`,
 * `primary_category`), distinct model counts from `eval_results_view`, and
 * the `organizations.json` sidecar, avoiding the 17+ MB `eval-list-lite`
 * payload when rendering the Evaluators tab.
 */
export async function getEvaluatorRollups(opts?: {
  verifiedOnly?: boolean
}): Promise<EvaluatorGroup[]> {
  const [evalCols, resultCols] = await Promise.all([
    evalsViewColumns(),
    evalResultsViewColumns().catch(() => new Set<string>()),
  ])
  const hasPrimaryCategory = evalCols.has("primary_category")
  const hasModelKey =
    resultCols.has("evaluator_display_name") && resultCols.has("model_key")

  const [rows, orgMeta, modelCountRows] = await Promise.all([
    readRows<Row>(
      `SELECT is_slice,
              benchmark_id,
              parent_benchmark_id,
              CAST(to_json(evaluator_names) AS VARCHAR) AS evaluator_names,
              CAST(to_json(verified_evaluator_names) AS VARCHAR) AS verified_evaluator_names,
              ${hasPrimaryCategory ? "primary_category" : "CAST(NULL AS VARCHAR) AS primary_category"}
       FROM evals_view
       WHERE evaluator_names IS NOT NULL`,
      [],
      { contextLabel: "evaluator_rollups" },
    ),
    fetchOrganizations().catch(() => ({})),
    hasModelKey
      ? readRows<Row>(
          `SELECT evaluator_display_name,
                  COUNT(DISTINCT model_key) AS models_count
           FROM eval_results_view
           WHERE evaluator_display_name IS NOT NULL
             AND evaluator_display_name <> ''
             AND model_key IS NOT NULL
           GROUP BY evaluator_display_name`,
          [],
          { contextLabel: "evaluator_rollup_models" },
        ).catch(() => [] as Row[])
      : Promise.resolve([] as Row[]),
  ])

  const minimalEvals = rows.map((row) => ({
    is_slice: Boolean(row.is_slice),
    benchmark_id: optionalString(row.benchmark_id),
    parent_benchmark_id: optionalString(row.parent_benchmark_id),
    evaluator_names: asArray<unknown>(parseMaybeJson(row.evaluator_names)).filter(
      (v): v is string => typeof v === "string",
    ),
    verified_evaluator_names: asArray<unknown>(
      parseMaybeJson(row.verified_evaluator_names),
    ).filter((v): v is string => typeof v === "string"),
    primary_category: optionalString(row.primary_category) ?? null,
  })) as unknown as BenchmarkEvalListItem[]

  const modelsByOrg = new Map<string, number>()
  for (const row of modelCountRows) {
    const org = optionalString(row.evaluator_display_name)?.trim()
    const count = asNumber(row.models_count, 0)
    if (org && count > 0) modelsByOrg.set(org, count)
  }

  const groups = groupEvalsByEvaluator(minimalEvals, {
    verifiedOnly: opts?.verifiedOnly ?? false,
    orgMeta,
  })
  for (const group of groups) {
    const modelsCount = modelsByOrg.get(group.name)
    if (modelsCount !== undefined) group.modelsCount = modelsCount
  }
  return groups
}

export interface ModelPageMetadata {
  name: string
  developer: string | null
}

/**
 * Lightweight metadata-only lookup for `app/models/[...id]/layout.tsx`
 * `generateMetadata` — reads only name + developer from `models_view` without
 * scanning `eval_results_view` or loading sidecars.
 */
export async function getModelMetadataById(
  routeId: string,
): Promise<ModelPageMetadata | null> {
  const dunder = routeId.includes("__") ? routeId.replace(/__/g, "/") : routeId
  const cols = "model_name, model_family_name, model_id, model_key, developer"
  const rows = await readRows<Row>(
    `SELECT ${cols}
     FROM models_view
     WHERE model_key = ? OR route_id = ? OR model_route_id = ? OR model_group_id = ? OR model_id = ?
        OR model_key = ? OR model_id = ?
     LIMIT 1`,
    [routeId, routeId, routeId, routeId, routeId, dunder, dunder],
    { contextLabel: `model_meta=${routeId}` },
  )
  let modelRow = rows[0]
  if (!modelRow) {
    const decoded = decodeLoose(routeId)
    const decodedDunder = decoded.includes("__") ? decoded.replace(/__/g, "/") : decoded
    const candidates = [...new Set([decoded, decodedDunder, routeId, dunder])]
    const byRaw = await readRows<Row>(
      `SELECT ${cols}
       FROM models_view
       WHERE ${candidates
         .map(() => "list_contains(list_transform(raw_model_ids, x -> lower(x)), lower(?))")
         .join(" OR ")}
       LIMIT 1`,
      candidates,
      { contextLabel: `model_meta_raw=${routeId}` },
    )
    modelRow = byRaw[0]
  }
  if (!modelRow) return null
  const developer = optionalString(modelRow.developer) ?? null
  const rawName = asString(
    modelRow.model_name ?? modelRow.model_family_name ?? modelRow.model_id ?? modelRow.model_key,
    "Model",
  )
  return {
    name: cleanModelDisplayName(rawName, developer) || rawName,
    developer,
  }
}

export interface EvalPageMetadata {
  name: string
  category: string | null
  modelsCount: number | null
}

/**
 * Lightweight metadata-only lookup for `app/evals/[...id]/layout.tsx`
 * `generateMetadata` — reads only identity + count from `merged_evals_view` or
 * `evals_view` without scanning `eval_results_view` or reading eval matrices.
 */
export async function getEvalMetadataById(
  routeId: string,
): Promise<EvalPageMetadata | null> {
  if (!routeId) return null

  if (isMergedEvalId(routeId) && (await hasMergedEvalsView())) {
    const decoded = decodeLoose(routeId)
    const mergedRows = await readRows<Row>(
      `SELECT display_name, benchmark_id, models_count
       FROM merged_evals_view
       WHERE benchmark_id = ? OR evaluation_id = ?
       LIMIT 1`,
      [decoded, routeId],
      { contextLabel: `eval_meta_merged=${routeId}` },
    )
    const row = mergedRows[0]
    if (row) {
      return {
        name: asString(row.display_name, asString(row.benchmark_id, "Benchmark")),
        category: null,
        modelsCount: optionalNumber(row.models_count) ?? null,
      }
    }
  }

  const category = (await evalsViewColumns()).has("primary_category")
    ? "primary_category"
    : "CAST(NULL AS VARCHAR) AS primary_category"
  const evalRows = await readRows<Row>(
    `SELECT canonical_display_name, evaluation_name, composite_display_name, ${category}, models_count
     FROM evals_view
     WHERE evaluation_id = ?
     LIMIT 1`,
    [routeId],
    { contextLabel: `eval_meta=${routeId}` },
  )
  const evalRow = evalRows[0]
  if (!evalRow) return null
  return {
    name: asString(
      evalRow.canonical_display_name ??
        evalRow.evaluation_name ??
        evalRow.composite_display_name,
      "Benchmark",
    ),
    category: optionalString(evalRow.primary_category) ?? null,
    modelsCount: optionalNumber(evalRow.models_count) ?? null,
  }
}

export async function getEvalList() {
  const { evals } = await getEvalListData()
  return evals
}

export async function getDashboardData() {
  const [models, evals] = await Promise.all([
    getModelCards(),
    getEvalList(),
  ])
  return { models, evals }
}

export async function getModelSummaryById(routeId: string): Promise<ModelEvaluationSummary | null> {
  // Lookups use the addressable identifier (`model_key`/`route_id`/
  // `model_route_id`/`model_group_id`) so unresolved models — whose
  // `model_id` is NULL — are still findable. `model_id` is kept in the
  // OR chain as a back-compat fallback for old links.
  //
  // Three slug shapes flow into this route handler:
  //   - URL-encoded form (canonical, e.g. `google%2Fgemini-3-pro`). The
  //     browser page path RE-encodes the decoded Next.js path param
  //     before fetching, and the route handler's searchParams decodes
  //     exactly once, so `routeId` lands here still ENCODED. That is the
  //     right domain for `route_id` / `model_route_id`, which the
  //     producer stores percent-encoded, and the wrong domain for every
  //     plain-spelling column (see the fallback below).
  //   - Plain canonical id with `/` — direct API callers send this.
  //   - Legacy `__`-separated form (e.g. `google__gemini-3-pro`) — the
  //     old client-side family route computation emitted this; bookmarks
  //     may still use it. Convert `__` → `/` for lookup.
  const dunder = routeId.includes("__") ? routeId.replace(/__/g, "/") : routeId
  const rows = await readRows<Row>(
    `SELECT *
     FROM models_view
     WHERE model_key = ? OR route_id = ? OR model_route_id = ? OR model_group_id = ? OR model_id = ?
        OR model_key = ? OR model_id = ?
     LIMIT 1`,
    [routeId, routeId, routeId, routeId, routeId, dunder, dunder],
    { contextLabel: `model_lookup=${routeId}` }
  )
  let modelRow = rows[0]
  if (!modelRow) {
    // The id may be a FOLDED raw id — a dated snapshot / older-cased / variant
    // spelling the producer collapsed into a group (e.g.
    // `mistralai/mistral-medium-2505` folds into `mistralai/mistral-medium`).
    // Such ids exist only inside the owning group row's `raw_model_ids` list,
    // never as their own row, so resolve them to that group. Case-insensitive,
    // since raw_model_ids preserve HF casing. This makes every inbound model
    // link/bookmark resolve to a real page instead of 404-ing.
    //
    // `raw_model_ids` store PLAIN, unencoded spellings
    // (`alibaba/Qwen3-Next-80B-A3B-Instruct`), so the match has to happen in
    // the decoded domain. Matching the encoded form the page path sends
    // never hits, which 404'd every fold the baked redirect map did not
    // already cover. The encoded spellings stay in the candidate list so a
    // caller that passes a raw id containing a literal `%` still resolves.
    const decoded = decodeLoose(routeId)
    const decodedDunder = decoded.includes("__") ? decoded.replace(/__/g, "/") : decoded
    const candidates = [...new Set([decoded, decodedDunder, routeId, dunder])]
    const byRaw = await readRows<Row>(
      `SELECT *
       FROM models_view
       WHERE ${candidates
         .map(() => "list_contains(list_transform(raw_model_ids, x -> lower(x)), lower(?))")
         .join(" OR ")}
       LIMIT 1`,
      candidates
    )
    modelRow = byRaw[0]
  }
  if (!modelRow) return null

  const cellRows = await getModelEvaluationRows(asString(modelRow.model_key ?? modelRow.model_id, routeId))
  return modelSummaryFromRows(modelRow, cellRows, await curatedCollectionsForRows(cellRows))
}

/**
 * The curated sidecar entries for the collections these rows belong to:
 * what gives a row's protocol numbers their declared units and names the
 * study it can be read against. Uncurated ids are left out, so an
 * ordinary result stays ordinary. A missing or unreadable sidecar costs
 * the labels, never the page.
 */
async function curatedCollectionsForRows(
  rows: Row[],
): Promise<Record<string, CollectionsSidecarEntry> | undefined> {
  const ids = new Set(
    rows.map((row) => optionalString(row.collection_id)).filter((id): id is string => Boolean(id)),
  )
  if (ids.size === 0) return undefined
  try {
    const entries = await fetchCollections()
    let collections: Record<string, CollectionsSidecarEntry> | undefined
    for (const id of ids) {
      const entry = entries[id]
      if (!entry?.curated) continue
      collections = collections ?? {}
      collections[id] = entry
    }
    return collections
  } catch (err) {
    console.warn(
      `[view-data] collections lookup failed: ${err instanceof Error ? err.message : String(err)}`
    )
    return undefined
  }
}

// Build-time precomputed multi-metric / per-slice matrix produced by
// `scripts/build-eval-matrices.mjs`. Read once on first request and
// cached in module scope — the file is image-baked so this is a single
// disk read per server start. When the file is missing (local dev where
// nobody ran `pnpm build-eval-matrices` yet), we fall through and the
// summary degrades to single-metric exactly like before.
type MatrixEntry = {
  leaderboard_rows: Array<{
    model_route_id: string
    values: Record<string, number | null>
    verified?: Record<string, boolean>
    comparability_status?: Record<string, ComparabilityStatus | null>
    judge_condition?: Record<string, string | null>
    judge_alternates?: Record<string, JudgeReading[]>
  }>
  subtask_metrics: Array<Record<string, unknown>>
}

type EvalMatricesFile = {
  snapshot_id?: string | null
  evals?: Record<string, MatrixEntry>
}

/**
 * Validate that a baked `data/eval-matrices.json` payload matches the active
 * snapshot. On mismatch, return null so callers fall back to the live DuckDB
 * pivot instead of serving cross-snapshot cells.
 */
export function validateEvalMatricesSnapshot(
  parsed: EvalMatricesFile | null | undefined,
  activeSnapshotId?: string | null,
): Record<string, MatrixEntry> | null {
  if (!parsed || !parsed.evals) return null
  const normalizedActive = normalizeSnapshotId(activeSnapshotId)
  if (normalizedActive) {
    const normalizedBaked = normalizeSnapshotId(parsed.snapshot_id)
    if (!normalizedBaked || normalizedBaked !== normalizedActive) {
      return null
    }
  }
  return parsed.evals
}

let evalMatrixFilePromise: Promise<EvalMatricesFile | null> | undefined
async function loadEvalMatrices(activeSnapshotId?: string | null): Promise<Record<string, MatrixEntry> | null> {
  if (!evalMatrixFilePromise) {
    const matrixPath = path.join(process.cwd(), "data", "eval-matrices.json")
    evalMatrixFilePromise = fs.promises
      .readFile(matrixPath, "utf8")
      .then((text) => JSON.parse(text) as EvalMatricesFile)
      .catch(() => null)
  }
  const file = await evalMatrixFilePromise
  const validated = validateEvalMatricesSnapshot(file, activeSnapshotId)
  if (!validated && file && activeSnapshotId) {
    console.warn(
      `[view-data] eval-matrices.json snapshot_id (${file.snapshot_id ?? "missing"}) ` +
        `does not match active snapshot (${activeSnapshotId}); falling back to live pivot.`,
    )
  }
  return validated
}

export function pivotMultiMetricLeaderboardRows(
  declaredRootMetrics: ReadonlyArray<{
    column_key?: string
    metric_id?: string
    metric_summary_id?: string
    scope?: string
    lower_is_better?: boolean | null
  }>,
  reshapedAllMetricResults: ReadonlyArray<ModelResultForBenchmark>,
  allMetricCellRows: ReadonlyArray<Row>,
  baseRowByRoute: ReadonlyMap<string, ModelResultForBenchmark>,
) {
  const colKeyBySummaryId = new Map<string, string>()
  const colKeyByMetricId = new Map<string, string>()
  const lowerByColKey = new Map<string, boolean | null>()
  for (const m of declaredRootMetrics) {
    const colKey = m.column_key ?? m.metric_id ?? m.metric_summary_id
    if (!colKey) continue
    if (m.metric_summary_id) colKeyBySummaryId.set(m.metric_summary_id, colKey)
    if (m.metric_id && !colKeyByMetricId.has(m.metric_id)) colKeyByMetricId.set(m.metric_id, colKey)
    if (m.column_key && !colKeyByMetricId.has(m.column_key)) colKeyByMetricId.set(m.column_key, colKey)
    lowerByColKey.set(colKey, m.lower_is_better === undefined ? null : m.lower_is_better)
  }

  type PivotAcc = {
    base: ModelResultForBenchmark
    values: Record<string, number>
    assistedByCol: Record<string, boolean>
    verified: Record<string, boolean>
    comparability: Record<string, ComparabilityStatus>
    judgeCondition: Record<string, string>
    judgeAlternates: Record<string, Map<string, number>>
    protocolCondition: Record<string, string>
    protocolAlternates: Record<string, Map<string, number>>
    scoreDetails: Record<string, CellScoreMetadata>
  }
  const byModelRoute = new Map<string, PivotAcc>()

  const makeAcc = (mr: ModelResultForBenchmark): PivotAcc => ({
    base: baseRowByRoute.get(mr.model_route_id!) ?? mr,
    values: {},
    assistedByCol: {},
    verified: {},
    comparability: {},
    judgeCondition: {},
    judgeAlternates: {},
    protocolCondition: {},
    protocolAlternates: {},
    scoreDetails: {},
  })

  for (let i = 0; i < reshapedAllMetricResults.length; i++) {
    const mr = reshapedAllMetricResults[i]
    const rawRow = allMetricCellRows[i]
    const canonical = optionalNumber(rawRow?.score_canonical)
    const cellScore = canonical != null && Number.isFinite(canonical) ? canonical : mr.score
    if (!Number.isFinite(cellScore) || !mr.model_route_id) continue
    const mSummaryId = optionalString(rawRow?.metric_summary_id)
    const mId = optionalString(rawRow?.metric_id)
    const colKey =
      (mSummaryId ? colKeyBySummaryId.get(mSummaryId) : undefined) ??
      (mId ? colKeyByMetricId.get(mId) : undefined)
    if (!colKey) continue

    if (!isHeadlineResult(mr)) {
      const hasProtocol = Boolean(mr.protocol_condition)
      const hasJudge = Boolean(mr.judge_condition)
      if (!hasProtocol && !hasJudge) continue
      const existing = byModelRoute.get(mr.model_route_id) ?? makeAcc(mr)
      if (hasProtocol && mr.protocol_condition) {
        const protoMap = existing.protocolAlternates[colKey] ?? new Map<string, number>()
        if (!protoMap.has(mr.protocol_condition)) {
          protoMap.set(mr.protocol_condition, cellScore as number)
        }
        existing.protocolAlternates[colKey] = protoMap
      }
      if (hasJudge && mr.judge_condition) {
        const altMap = existing.judgeAlternates[colKey] ?? new Map<string, number>()
        if (!altMap.has(mr.judge_condition)) {
          altMap.set(mr.judge_condition, cellScore as number)
        }
        existing.judgeAlternates[colKey] = altMap
      }
      byModelRoute.set(mr.model_route_id, existing)
      continue
    }

    const acc = byModelRoute.get(mr.model_route_id) ?? makeAcc(mr)
    const nextAssisted = isAssistedResult(mr.protocol_condition)
    const hasPrev = Object.prototype.hasOwnProperty.call(acc.values, colKey)
    const prevAssisted = acc.assistedByCol[colKey] ?? false
    const lowerIsBetter = lowerByColKey.get(colKey) ?? null
    const shouldReplace =
      !hasPrev ||
      (prevAssisted && !nextAssisted) ||
      (prevAssisted === nextAssisted &&
        lowerIsBetter != null &&
        (lowerIsBetter ? cellScore < acc.values[colKey] : cellScore > acc.values[colKey]))
    if (shouldReplace) {
      acc.values[colKey] = cellScore as number
      acc.assistedByCol[colKey] = nextAssisted
      if (mr.result?.is_verified_evaluator) acc.verified[colKey] = true
      else delete acc.verified[colKey]
      const comp = comparabilityStatusFromRow(rawRow ?? {})
      if (comp) acc.comparability[colKey] = comp
      else delete acc.comparability[colKey]
      if (mr.judge_condition) acc.judgeCondition[colKey] = mr.judge_condition
      else delete acc.judgeCondition[colKey]
      if (mr.protocol_condition) acc.protocolCondition[colKey] = mr.protocol_condition
      else delete acc.protocolCondition[colKey]
      const cellMeta = extractCellScoreMetadata(mr.score_details)
      if (cellMeta) acc.scoreDetails[colKey] = cellMeta
      else delete acc.scoreDetails[colKey]
    }
    byModelRoute.set(mr.model_route_id, acc)
  }

  return Array.from(byModelRoute.values())
    .filter((acc) => Object.keys(acc.values).length > 0)
    .map((acc) => {
      const alternatesByMetric: Record<string, Array<{ judge_condition: string; score: number }>> = {}
      for (const [col, altMap] of Object.entries(acc.judgeAlternates)) {
        if (!Object.prototype.hasOwnProperty.call(acc.values, col)) continue
        const headlineJudge = acc.judgeCondition[col]
        const entries = Array.from(altMap.entries())
          .filter(([cond]) => cond !== headlineJudge)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([judge_condition, score]) => ({ judge_condition, score }))
        if (entries.length > 0) alternatesByMetric[col] = entries
      }
      const protocolAlternatesByMetric: Record<
        string,
        Array<{ protocol_condition: string; score: number }>
      > = {}
      for (const [col, protoMap] of Object.entries(acc.protocolAlternates)) {
        if (!Object.prototype.hasOwnProperty.call(acc.values, col)) continue
        const headlineProto = acc.protocolCondition[col]
        const entries = Array.from(protoMap.entries())
          .filter(([cond]) => cond !== headlineProto)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([protocol_condition, score]) => ({ protocol_condition, score }))
        if (entries.length > 0) protocolAlternatesByMetric[col] = entries
      }
      return {
        model_info: acc.base.model_info,
        model_route_id: acc.base.model_route_id,
        model_group_id: acc.base.model_group_id,
        evaluation_timestamp: acc.base.evaluation_timestamp,
        source_metadata: acc.base.source_metadata,
        source_data: acc.base.source_data,
        values: acc.values,
        verified: Object.keys(acc.verified).length > 0 ? acc.verified : undefined,
        comparability_status_by_metric:
          Object.keys(acc.comparability).length > 0 ? acc.comparability : undefined,
        judge_condition_by_metric:
          Object.keys(acc.judgeCondition).length > 0 ? acc.judgeCondition : undefined,
        judge_alternates_by_metric:
          Object.keys(alternatesByMetric).length > 0 ? alternatesByMetric : undefined,
        protocol_condition_by_metric:
          Object.keys(acc.protocolCondition).length > 0 ? acc.protocolCondition : undefined,
        protocol_alternates_by_metric:
          Object.keys(protocolAlternatesByMetric).length > 0
            ? protocolAlternatesByMetric
            : undefined,
        score_details_by_metric:
          Object.keys(acc.scoreDetails).length > 0 ? acc.scoreDetails : undefined,
        metrics_present: Object.keys(acc.values).length,
      }
    })
}

export async function getEvalSummaryById(evalId: string): Promise<BenchmarkEvalSummary | null> {
  // Use the same aliased projection as EVAL_LIST_COLUMNS so the legacy
  // `composite_benchmark_*` / `benchmark_family_*` consumer fields are
  // populated. A bare `SELECT *` returns the raw v2 column names which
  // leaves the legacy fields NULL on the deserialised summary.
  // `primary_metric_id` rides along on the detail projection only — the
  // eval LIST has no use for it, and the cell query below already treats the
  // column as required on this table.
  const evalColumns = await evalsViewColumns()
  const evalRows = await readRows<Row>(
    `SELECT ${evalListColumns(evalColumns)},
            primary_metric_id,
            ${saturationColumns(evalColumns)}
     FROM evals_view
     WHERE evaluation_id = ?
     LIMIT 1`,
    [evalId],
    { contextLabel: `eval_lookup=${evalId}` }
  )
  const evalRow = evalRows[0]
  if (!evalRow) return null

  const caps = await evalResultsViewCapabilities()
  // No headline predicate here: the benchmark page deliberately shows the
  // non-headline judge / protocol rows beneath each model's headline row.
  let cellRows = await readRows<Row>(
    `SELECT ${evalCellJoinColumns(caps)}
     FROM eval_results_view r
     LEFT JOIN evals_view e ON r.evaluation_id = e.evaluation_id
     WHERE r.evaluation_id = ?
       AND r.metric_id = (SELECT primary_metric_id FROM evals_view WHERE evaluation_id = ?)
       AND r.score IS NOT NULL
     ORDER BY r.position ASC NULLS LAST, r.rowid`,
    [evalId, evalId],
    { contextLabel: `eval_id=${evalId} primary_metric` }
  )

  if (cellRows.length === 0) {
    cellRows = await readRows<Row>(
      `SELECT ${evalCellJoinColumns(caps)}
       FROM eval_results_view r
       LEFT JOIN evals_view e ON r.evaluation_id = e.evaluation_id
       WHERE r.evaluation_id = ?
         AND r.score IS NOT NULL
       ORDER BY r.position ASC NULLS LAST, r.rowid`,
      [evalId],
      { contextLabel: `eval_id=${evalId} fallback` }
    )
  }

  // The matrix is read asynchronously (cached in memory after first read)
  // before the summary is assembled because the judge ids it names have to
  // reach the display-name lookup: a judge that only ever graded a
  // non-primary metric appears nowhere in `cellRows`, and its matrix cell
  // would then label itself with a raw model id.
  const activeSnapshotId = await evalResultsSnapshotId()
  const matrix = (await loadEvalMatrices(activeSnapshotId))?.[evalId]
  const matrixJudgeRows: Row[] = []
  for (const row of matrix?.leaderboard_rows ?? []) {
    for (const condition of Object.values(row.judge_condition ?? {})) {
      if (condition) matrixJudgeRows.push({ judge_condition: condition })
    }
    for (const readings of Object.values(row.judge_alternates ?? {})) {
      for (const reading of readings) {
        matrixJudgeRows.push({ judge_condition: reading.judge_condition })
      }
    }
  }

  // When an eval declares >1 root metric, fetch all non-null rows for this
  // evaluation BEFORE resolving judge display names and assembling the summary
  // so multi-metric `leaderboard_rows` include every root measure, secondary-only
  // models (e.g. models reporting Attack Success Rate on HarmBench without
  // HarmBench Refusal Score), and non-primary judge display names even when
  // pre-baked data/eval-matrices.json is absent. Single-metric evals skip this.
  const parsedLeaderboardMetrics = parseMaybeJson(evalRow.leaderboard_metrics)
  const declaredMetrics = (Array.isArray(parsedLeaderboardMetrics)
    ? parsedLeaderboardMetrics
    : []) as Array<{
    column_key?: string
    metric_id?: string
    metric_summary_id?: string
    scope?: string
    unit?: string | null
    lower_is_better?: boolean | null
    min_score?: number | null
    max_score?: number | null
  }>
  const declaredRootMetrics = declaredMetrics.filter((m) => m.scope !== "subtask")
  let allMetricCellRows: Row[] = []
  if (declaredRootMetrics.length > 1) {
    allMetricCellRows = await readRows<Row>(
      `SELECT ${evalCellJoinColumns(caps)}
       FROM eval_results_view r
       LEFT JOIN evals_view e ON r.evaluation_id = e.evaluation_id
       WHERE r.evaluation_id = ?
         AND r.score IS NOT NULL
       ORDER BY r.position ASC NULLS LAST, r.rowid`,
      [evalId],
      { contextLabel: `eval_id=${evalId} all_metrics` }
    )
  }

  if (allMetricCellRows.length > 0 && Array.isArray(parsedLeaderboardMetrics)) {
    const boundsByMetric = new Map<string, { min?: number; max?: number }>()
    for (const r of allMetricCellRows) {
      const mId = optionalString(r.metric_id)
      const mSumId = optionalString(r.metric_summary_id)
      const cfg = metricConfigFromRow(r)
      if (cfg.min_score != null || cfg.max_score != null) {
        if (mId && !boundsByMetric.has(mId)) {
          boundsByMetric.set(mId, { min: cfg.min_score, max: cfg.max_score })
        }
        if (mSumId && !boundsByMetric.has(mSumId)) {
          boundsByMetric.set(mSumId, { min: cfg.min_score, max: cfg.max_score })
        }
      }
    }
    for (const m of declaredMetrics) {
      const b =
        (m.metric_id ? boundsByMetric.get(m.metric_id) : undefined) ??
        (m.column_key ? boundsByMetric.get(m.column_key) : undefined) ??
        (m.metric_summary_id ? boundsByMetric.get(m.metric_summary_id) : undefined)
      if (b) {
        if (m.min_score == null && b.min != null) m.min_score = b.min
        if (m.max_score == null && b.max != null) m.max_score = b.max
      }
    }
  }

  const reshapedModelResults = cellRows.map(reshapeCellToModelResult)
  const finitePrimaryScores = reshapedModelResults
    .map((r) => r.score)
    .filter((s): s is number => typeof s === "number" && Number.isFinite(s))
  const parsedEvalMetricConfig = parseMaybeJson(evalRow.metric_config) as MetricConfig | null
  const resolvedEvalMetricConfig = parsedEvalMetricConfig
    ? applyMetricScaleToConfig(parsedEvalMetricConfig, {
        benchmarkId: optionalString(evalRow.benchmark_id),
        evaluationId: optionalString(evalRow.evaluation_id),
        metricId: optionalString(evalRow.primary_metric_id),
        observedMin: finitePrimaryScores.length > 0 ? Math.min(...finitePrimaryScores) : undefined,
        observedMax: finitePrimaryScores.length > 0 ? Math.max(...finitePrimaryScores) : undefined,
      })
    : parsedEvalMetricConfig

  const summary = {
    ...evalRow,
    derived_tags: coerceTags(evalRow.derived_tags),
    metric_config: resolvedEvalMetricConfig,
    // benchmark_card arrives JSON-encoded (the parquet schema nests a
    // JSON-typed field — see CELL_JOIN_COLUMNS / EVAL_LIST_COLUMNS).
    benchmark_card: parseMaybeJson(evalRow.benchmark_card),
    tags: parseMaybeJson(evalRow.tags),
    instance_data: parseMaybeJson(evalRow.instance_data),
    root_metrics: parseMaybeJson(evalRow.root_metrics),
    subtasks: parseMaybeJson(evalRow.subtasks),
    leaderboard_metrics: parsedLeaderboardMetrics,
    reproducibility_summary: parseMaybeJson(evalRow.reproducibility_summary),
    provenance_summary: parseMaybeJson(evalRow.provenance_summary),
    comparability_summary: parseMaybeJson(evalRow.comparability_summary),
    source_data: parseMaybeJson(evalRow.source_data),
    saturation: parseMaybeJson(evalRow.saturation) ?? null,
    saturation_by_metric: parseMaybeJson(evalRow.saturation_by_metric) ?? null,
    model_results: reshapedModelResults,
    snapshot_id: activeSnapshotId,
    judge_display_names: await fetchJudgeDisplayNames([
      ...cellRows,
      ...allMetricCellRows,
      ...matrixJudgeRows,
    ]),
  } as unknown as BenchmarkEvalSummary

  const baseRowByRoute = new Map<string, ModelResultForBenchmark>()
  for (const result of summary.model_results) {
    if (result.model_route_id) {
      baseRowByRoute.set(result.model_route_id, result)
    }
  }
  const reshapedAllMetricResults =
    allMetricCellRows.length > 0 ? allMetricCellRows.map(reshapeCellToModelResult) : []
  for (const result of reshapedAllMetricResults) {
    if (result.model_route_id && !baseRowByRoute.has(result.model_route_id)) {
      baseRowByRoute.set(result.model_route_id, result)
    }
  }

  // Splice in precomputed multi-metric leaderboard_rows and subtask
  // leaderboard_metrics from data/eval-matrices.json. Models in the matrix
  // but not in primary cellRows (zero-coverage primary metric) resolve their
  // base metadata from `baseRowByRoute` (enriched by `allMetricCellRows`).
  if (matrix) {
    const liveEnrichmentByRoute = new Map<
      string,
      ReturnType<typeof pivotMultiMetricLeaderboardRows>[number]
    >()
    if (reshapedAllMetricResults.length > 0) {
      for (const liveRow of pivotMultiMetricLeaderboardRows(
        declaredRootMetrics,
        reshapedAllMetricResults,
        allMetricCellRows,
        baseRowByRoute,
      )) {
        if (liveRow.model_route_id) {
          liveEnrichmentByRoute.set(liveRow.model_route_id, liveRow)
        }
      }
    }

    const leaderboardRows = matrix.leaderboard_rows
      .map((row) => {
        const base = baseRowByRoute.get(row.model_route_id)
        if (!base) return null
        const live = liveEnrichmentByRoute.get(row.model_route_id)
        return {
          model_info: base.model_info,
          model_route_id: row.model_route_id,
          model_group_id: base.model_group_id,
          evaluation_timestamp: base.evaluation_timestamp,
          source_metadata: base.source_metadata,
          source_data: base.source_data,
          values: row.values,
          verified: row.verified,
          // Per-cell comparability verdict from the matrix precompute.
          // Absent on a matrix baked before the column existed, which
          // reads as "no verdict" and renders exactly as it used to.
          comparability_status_by_metric: row.comparability_status,
          // Judge treatment of the pivoted cell: the panel behind the number
          // it shows, plus the readings the headline pick left out. Absent
          // on a matrix baked before the judge axis, which reads as "no
          // judge disclosed" and renders exactly as it used to.
          judge_condition_by_metric: row.judge_condition,
          judge_alternates_by_metric: row.judge_alternates,
          protocol_condition_by_metric: live?.protocol_condition_by_metric,
          protocol_alternates_by_metric: live?.protocol_alternates_by_metric,
          score_details_by_metric: live?.score_details_by_metric,
          metrics_present: Object.values(row.values).filter(
            (v): v is number => typeof v === "number" && Number.isFinite(v),
          ).length,
        }
      })
      .filter((row): row is NonNullable<typeof row> => row !== null)

    if (leaderboardRows.length > 0) {
      summary.leaderboard_rows = dedupeLeaderboardRowsByModelIdentity(leaderboardRows)
    }
    if (matrix.subtask_metrics.length > 0) {
      const existing = (summary.leaderboard_metrics ?? []) as Array<{
        column_key: string
        scope?: string
      }>
      const seen = new Set(existing.map((m) => m.column_key))
      // Root metrics already present from the snapshot. The matrix precompute
      // emits an aggregate slice (`accuracy::overall`) for every measure, whose
      // values are byte-identical to the root metric (`accuracy`). Those would
      // double every column — root "Accuracy" plus a redundant "Accuracy ·
      // overall" twin — so drop a trivial-aggregate slice when its base measure
      // already exists as a root metric. Genuine slices (`score::gaming`) are
      // kept; only overall/all/total/default aggregates are pruned.
      const rootKeys = new Set(
        existing.filter((m) => m.scope !== "subtask").map((m) => m.column_key),
      )
      const TRIVIAL_AGGREGATE = /^(overall|all|total|default)$/i
      const isRedundantAggregate = (columnKey: string) => {
        const parts = columnKey.split("::")
        if (parts.length < 2) return false
        const slice = parts[parts.length - 1]
        const base = parts.slice(0, -1).join("::")
        return TRIVIAL_AGGREGATE.test(slice) && rootKeys.has(base)
      }
      const merged = [
        ...existing,
        ...matrix.subtask_metrics.filter(
          (m): m is typeof m & { column_key: string } =>
            typeof m.column_key === "string" &&
            !seen.has(m.column_key) &&
            !isRedundantAggregate(m.column_key),
        ),
      ]
      summary.leaderboard_metrics =
        merged as unknown as BenchmarkEvalSummary["leaderboard_metrics"]
    }
  }

  // Live multi-metric pivot fallback when data/eval-matrices.json is not baked:
  // build `leaderboard_rows` directly from `allMetricCellRows` across every
  // declared root metric so per-source metric switching works everywhere.
  if (!(summary.leaderboard_rows && summary.leaderboard_rows.length > 0) && reshapedAllMetricResults.length > 0) {
    const pivotedRows = pivotMultiMetricLeaderboardRows(
      declaredRootMetrics,
      reshapedAllMetricResults,
      allMetricCellRows,
      baseRowByRoute,
    )
    if (pivotedRows.length > 0) {
      summary.leaderboard_rows = dedupeLeaderboardRowsByModelIdentity(
        pivotedRows as BenchmarkEvalSummary["leaderboard_rows"] & object[],
      )
    }
  }

  // Live subtask-slice fallback when data/eval-matrices.json is absent or
  // rejected on snapshot_id mismatch. Queries only this eval's slice rows
  // from fact_results.parquet so SliceSelector works live.
  if (
    !matrix &&
    Array.isArray(summary.subtasks) &&
    summary.subtasks.length > 0 &&
    summary.leaderboard_rows &&
    summary.leaderboard_rows.length > 0
  ) {
    try {
      const snapshotBase = process.env.SNAPSHOT_URL?.trim().replace(/\/+$/, "")
      const compositeSlug = optionalString(evalRow.composite_slug)
      const benchmarkId = optionalString(evalRow.benchmark_id)
      if (snapshotBase && compositeSlug && benchmarkId) {
        const factUrl = `${snapshotBase}/fact_results.parquet`
        const factSource = factUrl.startsWith("file://") ? fileURLToPath(factUrl) : factUrl
        const escapedFactSource = `'${factSource.replace(/'/g, "''")}'`
        const factDesc = await readRows<{ column_name: string }>(
          `SELECT column_name FROM (DESCRIBE SELECT * FROM read_parquet(${escapedFactSource}))`,
          [],
          { contextLabel: `live_slice_describe=${evalId}` },
        )
        const factColSet = new Set(factDesc.map((r) => String(r.column_name)))
        const factMetricExpr = factColSet.has("metric_key") ? "f.metric_key" : "f.metric_id"
        const factModelExpr = factModelKeySql("f", factColSet.has("model_aggregation_key"))
        const factScoreExpr = pooledFactScoreSql({
          alias: "f",
          hasCanonical: factColSet.has("score_canonical"),
          hasRelationship: factColSet.has("evaluator_relationship"),
        })
        const sliceRows = await readRows<Row>(
          `SELECT
             ${factMetricExpr} AS metric_id,
             f.slice_key,
             f.slice_name,
             ${factModelExpr} AS model_key,
             ${factColSet.has("judge_condition") ? "f.judge_condition" : "NULL"} AS judge_condition,
             ${factScoreExpr} AS score,
             ${factColSet.has("comparability_status") ? "any_value(f.comparability_status)" : "NULL"} AS comparability_status,
             bool_or(f.is_verified_evaluator) AS is_verified_evaluator
           FROM read_parquet(${escapedFactSource}) f
           WHERE f.composite_slug = ?
             AND f.benchmark_id = ?
             AND f.score IS NOT NULL
             AND f.slice_key IS NOT NULL
             AND ${factMetricExpr} IS NOT NULL
             ${factColSet.has("is_headline") ? "AND f.is_headline" : ""}
             AND regexp_replace(lower(f.slice_key), '[^a-z0-9]+', '', 'g')
                 != regexp_replace(lower(f.benchmark_id), '[^a-z0-9]+', '', 'g')
             AND regexp_replace(lower(f.slice_key), '[^a-z0-9]+', '', 'g')
                 != regexp_replace(lower(f.composite_slug), '[^a-z0-9]+', '', 'g')
             AND NOT regexp_replace(lower(f.composite_slug), '[^a-z0-9]+', '', 'g')
                 LIKE regexp_replace(lower(f.slice_key), '[^a-z0-9]+', '', 'g') || '%'
             AND (
               f.parent_benchmark_id IS NULL
               OR regexp_replace(lower(f.slice_key), '[^a-z0-9]+', '', 'g')
                  != regexp_replace(lower(f.parent_benchmark_id), '[^a-z0-9]+', '', 'g')
             )
           GROUP BY 1,2,3,4,5
           ORDER BY 1,2,3,4,5`,
          [compositeSlug, benchmarkId],
          { contextLabel: `live_slices=${evalId}` },
        )

        if (sliceRows.length > 0) {
          const lbRowByKey = new Map<string, NonNullable<BenchmarkEvalSummary["leaderboard_rows"]>[number]>()
          for (const lbRow of summary.leaderboard_rows) {
            if (lbRow.model_info?.id) lbRowByKey.set(lbRow.model_info.id, lbRow)
            if (lbRow.model_group_id) lbRowByKey.set(lbRow.model_group_id, lbRow)
            if (lbRow.model_route_id) {
              lbRowByKey.set(lbRow.model_route_id, lbRow)
              try {
                lbRowByKey.set(decodeURIComponent(lbRow.model_route_id), lbRow)
              } catch {
                // ignore malformed escape
              }
            }
          }
          for (const rawCell of [...cellRows, ...allMetricCellRows]) {
            const mKey = optionalString(rawCell.model_key)
            const mRoute = optionalString(rawCell.model_route_id)
            if (mKey && mRoute) {
              const target = lbRowByKey.get(mRoute)
              if (target && !lbRowByKey.has(mKey)) lbRowByKey.set(mKey, target)
            }
          }

          const existingMetrics = (summary.leaderboard_metrics ??
            []) as unknown as Array<Record<string, unknown>>
          const rootByMetricId = new Map<string, Record<string, unknown>>()
          const seenCols = new Set<string>()
          const rootKeys = new Set<string>()
          for (const m of existingMetrics) {
            const colKey = typeof m.column_key === "string" ? m.column_key : undefined
            const mId = typeof m.metric_id === "string" ? m.metric_id : colKey
            if (colKey) seenCols.add(colKey)
            if (m.scope !== "subtask") {
              if (colKey) rootKeys.add(colKey)
              if (mId && !rootByMetricId.has(mId)) rootByMetricId.set(mId, m)
            }
          }

          const TRIVIAL_AGGREGATE = /^(overall|all|total|default)$/i
          const addedSubtaskMetrics: Array<Record<string, unknown>> = []
          const chosenJudgeByCell = new Map<string, string | null>()
          for (const sRow of sliceRows) {
            const metricId = optionalString(sRow.metric_id)
            const sliceKey = optionalString(sRow.slice_key)
            const modelKey = optionalString(sRow.model_key)
            const score = optionalNumber(sRow.score)
            if (!metricId || !sliceKey || !modelKey || score == null || !Number.isFinite(score)) {
              continue
            }
            if (TRIVIAL_AGGREGATE.test(sliceKey) && rootKeys.has(metricId)) continue
            const lbRow = lbRowByKey.get(modelKey)
            if (!lbRow) continue
            const colKey = `${metricId}::${sliceKey}`
            const judgeCond = optionalString(sRow.judge_condition) ?? null
            const cellKey = `${modelKey}\0${colKey}`
            const prevJudge = chosenJudgeByCell.get(cellKey)
            if (!winsJudgePick(prevJudge, judgeCond)) continue
            chosenJudgeByCell.set(cellKey, judgeCond)

            lbRow.values[colKey] = score
            lbRow.metrics_present = Object.values(lbRow.values).filter(
              (v): v is number => typeof v === "number" && Number.isFinite(v),
            ).length
            if (judgeCond) {
              lbRow.judge_condition_by_metric = lbRow.judge_condition_by_metric ?? {}
              lbRow.judge_condition_by_metric[colKey] = judgeCond
            } else if (lbRow.judge_condition_by_metric && colKey in lbRow.judge_condition_by_metric) {
              delete lbRow.judge_condition_by_metric[colKey]
            }
            if (sRow.is_verified_evaluator) {
              lbRow.verified = lbRow.verified ?? {}
              lbRow.verified[colKey] = true
            }
            const comp = comparabilityStatusFromRow(sRow)
            if (comp) {
              lbRow.comparability_status_by_metric = lbRow.comparability_status_by_metric ?? {}
              lbRow.comparability_status_by_metric[colKey] = comp
            }

            if (!seenCols.has(colKey)) {
              seenCols.add(colKey)
              const rootMeta = rootByMetricId.get(metricId)
              const sliceName = formatSubtaskSliceLabel(
                optionalString(sRow.slice_name) ?? sliceKey,
                [benchmarkId, summary.evaluation_name, summary.canonical_display_name],
              )
              const unit = (rootMeta?.unit as string | null | undefined) ?? null
              const minScore = rootMeta?.min_score
              const maxScore = rootMeta?.max_score
              addedSubtaskMetrics.push({
                column_key: colKey,
                metric_summary_id:
                  (typeof rootMeta?.metric_summary_id === "string"
                    ? rootMeta.metric_summary_id
                    : undefined) ?? `${evalId}%3A${metricId}`,
                metric_id: metricId,
                metric_name:
                  (typeof rootMeta?.metric_name === "string" ? rootMeta.metric_name : undefined) ??
                  metricId,
                display_name:
                  (typeof rootMeta?.display_name === "string" ? rootMeta.display_name : undefined) ??
                  metricId,
                canonical_display_name:
                  (typeof rootMeta?.canonical_display_name === "string"
                    ? rootMeta.canonical_display_name
                    : null),
                lower_is_better:
                  rootMeta?.lower_is_better === undefined
                    ? false
                    : (rootMeta.lower_is_better as boolean | null),
                unit,
                ...(minScore !== undefined ? { min_score: minScore } : {}),
                ...(maxScore !== undefined ? { max_score: maxScore } : {}),
                scope: "subtask",
                subtask_key: sliceKey,
                subtask_name: sliceName,
              })
            }
          }

          if (addedSubtaskMetrics.length > 0) {
            summary.leaderboard_metrics = [
              ...existingMetrics,
              ...addedSubtaskMetrics,
            ] as unknown as BenchmarkEvalSummary["leaderboard_metrics"]
          }
        }
      }
    } catch (err) {
      console.warn(
        `[view-data] live slice fallback skipped for ${evalId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      )
    }
  }

  // Fallback for leaderboards with no precomputed matrix entry (e.g.
  // big-bench-hard): the matrix block above only populates
  // `leaderboard_rows` when a matrix exists, but consumers like the
  // embed leaderboard read exclusively from that field. Synthesize one
  // row per `model_results` entry. `model_results` holds the
  // `primary_metric_id` readings, so they go under that metric's column
  // and no other.
  const hasRows = (summary.leaderboard_rows?.length ?? 0) > 0
  const columnKey = primaryMetricColumnKey(summary.leaderboard_metrics, summary.primary_metric_id)
  if (!hasRows && columnKey && (summary.model_results?.length ?? 0) > 0) {
    const lowerIsBetter = summary.metric_config?.lower_is_better ?? null
    summary.leaderboard_rows = summary.model_results
      // Headline rows only. Everything downstream of this field ranks or
      // pools it — the embed leaderboard re-ranks it, the distribution and
      // frontier series read it — so a losing judge panel or protocol arm
      // must never reach it. The dedupe below cannot repair it either: it
      // deliberately KEEPS same-model rows whose scores differ.
      .filter((mr) => isHeadlineResult(mr) && Number.isFinite(mr.score) && mr.model_route_id)
      // Deterministic pick order for the identity-dedupe below: clean
      // (non-assisted) rows first, then best score in the metric's
      // direction — an assisted run must never become a model's
      // synthesized leaderboard cell while a clean run exists.
      .sort((a, b) => {
        const assistedDelta =
          Number(isAssistedResult(a.protocol_condition)) -
          Number(isAssistedResult(b.protocol_condition))
        if (assistedDelta !== 0) return assistedDelta
        if (lowerIsBetter == null) return 0
        return lowerIsBetter ? a.score - b.score : b.score - a.score
      })
      .map((mr) => ({
        model_info: mr.model_info,
        model_route_id: mr.model_route_id,
        model_group_id: mr.model_group_id,
        evaluation_timestamp: mr.evaluation_timestamp,
        source_metadata: mr.source_metadata,
        source_data: mr.source_data,
        values: { [columnKey]: mr.score as number },
        verified: mr.result?.is_verified_evaluator
          ? { [columnKey]: true }
          : undefined,
        metrics_present: 1,
      })) as BenchmarkEvalSummary["leaderboard_rows"]
  }

  // Belt-and-suspenders: when leaderboard_rows arrived from the parquet
  // pre-baked (no matrix) the same two-source duplication can appear, so
  // dedup whatever is set on the summary before returning.
  if (summary.leaderboard_rows && summary.leaderboard_rows.length > 1) {
    summary.leaderboard_rows = dedupeLeaderboardRowsByModelIdentity(summary.leaderboard_rows)
  }

  // R0 — source ↔ merged switcher data. Attached only when the canonical
  // benchmark has a merged page and/or sibling per-source pages; both
  // lookups degrade to absence (old snapshots, probe blips) so the page
  // renders exactly as before.
  try {
    const benchmarkId = optionalString(evalRow.benchmark_id)
    if (benchmarkId) {
      const siblingRows = await readRows<Row>(
        `SELECT evaluation_id, composite_slug, composite_display_name, models_count,
                CAST(to_json(evaluator_names) AS VARCHAR) AS evaluator_names
         FROM evals_view
         WHERE benchmark_id = ?
         ORDER BY composite_display_name ASC, evaluation_id ASC`,
        [benchmarkId],
        { contextLabel: `source_options=${evalId}` }
      )
      let mergedEvaluationId: string | null = null
      if (await hasMergedEvalsView()) {
        const mergedRows = await readRows<Row>(
          `SELECT evaluation_id FROM merged_evals_view WHERE benchmark_id = ? LIMIT 1`,
          [benchmarkId]
        )
        mergedEvaluationId = optionalString(mergedRows[0]?.evaluation_id) ?? null
      }
      // A sibling inside a curated collection is listed by who ran it, not
      // by the study's title.
      // by the study's title. A snapshot without collection ids names
      // every sibling by its composite.
      const studyEvaluationIds = new Set<string>()
      try {
        const collections = await fetchCollections()
        const collectionRows = await readRows<Row>(
          `SELECT DISTINCT evaluation_id, collection_id
           FROM eval_results_view
           WHERE benchmark_id = ? AND collection_id IS NOT NULL`,
          [benchmarkId],
          { contextLabel: `source_options_collections=${evalId}` }
        )
        for (const row of collectionRows) {
          const collectionId = optionalString(row.collection_id)
          if (collectionId && collections[collectionId]?.curated) {
            studyEvaluationIds.add(asString(row.evaluation_id))
          }
        }
      } catch {
        studyEvaluationIds.clear()
      }
      const sourceNames = sourceDisplayNames(
        siblingRows.map((row) => {
          const evaluationId = asString(row.evaluation_id)
          return {
            key: evaluationId,
            compositeName:
              optionalString(row.composite_display_name) ??
              optionalString(row.composite_slug) ??
              evaluationId,
            studyEvaluators: studyEvaluationIds.has(evaluationId)
              ? coerceTags(row.evaluator_names)
              : null,
          }
        }),
      )
      const sources = siblingRows
        .map((row) => ({
          evaluation_id: asString(row.evaluation_id),
          composite_slug: optionalString(row.composite_slug),
          composite_display_name: optionalString(row.composite_display_name),
          display_name: sourceNames.get(asString(row.evaluation_id)),
          models_count: optionalNumber(row.models_count),
        }))
        .filter((source) => source.evaluation_id.length > 0)
      if (mergedEvaluationId || sources.length > 1) {
        summary.source_options = { merged_evaluation_id: mergedEvaluationId, sources }
      }
    }
  } catch (err) {
    console.warn(
      `[view-data] source_options lookup failed for ${evalId}: ${
        err instanceof Error ? err.message : String(err)
      }`
    )
  }

  // Registered child/sibling slice evals under the same composite_slug,
  // populated on both the parent page and each child slice page so navigation
  // works in both directions.
  try {
    const benchmarkId = optionalString(evalRow.benchmark_id)
    const compositeSlug = optionalString(evalRow.composite_slug)
    const parentBenchId = evalRow.is_slice
      ? optionalString(evalRow.parent_benchmark_id)
      : benchmarkId
    if (parentBenchId && compositeSlug) {
      const [childRows, parentRows] = await Promise.all([
        readRows<Row>(
          `SELECT evaluation_id,
                  benchmark_id,
                  COALESCE(canonical_display_name, evaluation_name, benchmark_id) AS display_name
           FROM evals_view
           WHERE parent_benchmark_id = ?
             AND composite_slug = ?
             AND is_slice = TRUE
           ORDER BY evaluation_id ASC`,
          [parentBenchId, compositeSlug],
          { contextLabel: `child_slice_evals=${evalId}` },
        ),
        evalRow.is_slice
          ? readRows<Row>(
              `SELECT evaluation_id,
                      benchmark_id,
                      COALESCE(canonical_display_name, evaluation_name, benchmark_id) AS display_name
               FROM evals_view
               WHERE benchmark_id = ?
                 AND composite_slug = ?
                 AND (is_slice IS NULL OR is_slice = FALSE)
               LIMIT 1`,
              [parentBenchId, compositeSlug],
              { contextLabel: `parent_slice_eval=${evalId}` },
            )
          : Promise.resolve([] as Row[]),
      ])
      const childSliceEvals = childRows
        .map((r) => ({
          evaluation_id: asString(r.evaluation_id),
          benchmark_id: asString(r.benchmark_id),
          display_name: asString(r.display_name),
        }))
        .filter((r) => r.evaluation_id.length > 0 && r.benchmark_id.length > 0)
      if (childSliceEvals.length > 0) {
        summary.child_slice_evals = childSliceEvals
      }
      if (evalRow.is_slice && parentRows[0]) {
        const pEvalId = asString(parentRows[0].evaluation_id)
        const pBenchId = asString(parentRows[0].benchmark_id)
        if (pEvalId && pBenchId) {
          summary.parent_slice_eval = {
            evaluation_id: pEvalId,
            benchmark_id: pBenchId,
            display_name: asString(parentRows[0].display_name, pBenchId),
          }
        }
      }
    }
  } catch (err) {
    console.warn(
      `[view-data] child_slice_evals lookup failed for ${evalId}: ${
        err instanceof Error ? err.message : String(err)
      }`
    )
  }

  // Curated-collection attachment, keyed by the page rows' collection_id
  // (NOT the composite slug).
  try {
    const collectionId = cellRows
      .map((row) => optionalString(row.collection_id))
      .find((value): value is string => Boolean(value))
    if (collectionId) {
      const [entries, orgMeta] = await Promise.all([
        fetchCollections(),
        fetchOrganizations().catch(() => ({} as Record<string, { id?: string; name?: string; url?: string }>)),
      ])
      const attachment = buildCollectionAttachment(
        collectionId,
        entries[collectionId],
        optionalString(evalRow.benchmark_id),
        cellRows.map((row) => optionalString(row.protocol_condition) ?? null)
      )
      if (attachment) {
        if (attachment.organizations && attachment.organizations.length > 0) {
          const orgNameById = new Map<string, string>()
          for (const [normKey, meta] of Object.entries(orgMeta)) {
            const label = meta.name?.trim()
            if (!label) continue
            if (meta.id) orgNameById.set(meta.id.toLowerCase(), label)
            orgNameById.set(normKey, label)
          }
          attachment.organizations = attachment.organizations.map((org) => {
            if (org.display_name) return org
            const resolved =
              orgNameById.get(org.org_id.toLowerCase()) ??
              orgNameById.get(normalizeOrgKey(org.org_id))
            return resolved ? { ...org, display_name: resolved } : org
          })
        }
        summary.collection = attachment
        const [contextSidecar, panelsSidecar] = await Promise.all([
          fetchCollectionContext(),
          fetchCollectionPanels(),
        ])
        const benchmarkKey = optionalString(evalRow.benchmark_id)
        const rawContextEntry = benchmarkKey
          ? contextSidecar[collectionId]?.[benchmarkKey]
          : undefined
        attachment.context = buildScaffoldContext(rawContextEntry, summary)
        attachment.population_context = buildPopulationContext(rawContextEntry)
        const collectionPanels = panelsSidecar.panels?.[collectionId]
        if (benchmarkKey && collectionPanels) {
          const modelNameByKey = new Map<string, string>()
          for (const res of summary.model_results) {
            if (res.model_info?.id && res.model_info?.name) {
              modelNameByKey.set(res.model_info.id, res.model_info.name)
            }
            if (res.model_group_id && res.model_info?.name) {
              modelNameByKey.set(res.model_group_id, res.model_info.name)
            }
          }
          for (const row of cellRows) {
            const mk = optionalString(row.model_key)
            const mi = parseMaybeJson(row.model_info) as ModelInfo | null | undefined
            if (mk && mi?.name && !modelNameByKey.has(mk)) {
              modelNameByKey.set(mk, mi.name)
            }
          }
          const rawPartition = collectionPanels.partitions?.[benchmarkKey]
          const rawSensitivity = collectionPanels.sensitivity?.[benchmarkKey]
          const rawAttribution = collectionPanels.attribution?.[benchmarkKey]
          const hydrateModels = <T extends { model_key: string; display_name?: string }>(
            list: T[],
          ): T[] =>
            sortModelsConsistently(
              list.map((m) => ({
                ...m,
                display_name: m.display_name ?? modelNameByKey.get(m.model_key) ?? m.model_key,
              })),
            )
          const partitionModels = drawablePartitionModels(rawPartition)
          const partition =
            rawPartition && partitionModels.length > 0
              ? {
                  ...rawPartition,
                  models: hydrateModels(partitionModels),
                }
              : null
          const sensitivity =
            rawSensitivity &&
            rawSensitivity.overall &&
            Array.isArray(rawSensitivity.overall.models) &&
            rawSensitivity.overall.models.length > 0
              ? {
                  ...rawSensitivity,
                  overall: {
                    ...rawSensitivity.overall,
                    models: hydrateModels(rawSensitivity.overall.models),
                  },
                  categories: Array.isArray(rawSensitivity.categories)
                    ? rawSensitivity.categories.map((cat) => ({
                        ...cat,
                        models: hydrateModels(cat.models ?? []),
                      }))
                    : [],
                }
              : null
          const attribution =
            rawAttribution &&
            Array.isArray(rawAttribution.models) &&
            rawAttribution.models.length > 0
              ? {
                  ...rawAttribution,
                  models: hydrateModels(rawAttribution.models),
                }
              : null
          if (partition || sensitivity || attribution) {
            attachment.panels = { partition, sensitivity, attribution }
          }
        }
      }
    }
  } catch (err) {
    console.warn(
      `[view-data] collection attachment failed for ${evalId}: ${
        err instanceof Error ? err.message : String(err)
      }`
    )
  }

  return summary
}

// ---------------------------------------------------------------------------
// Merged benchmark view (merged-benchmark-view spec F1).
// ---------------------------------------------------------------------------

// `merged_evals_view` is an additive artifact (2026-08 producer): old
// snapshots don't ship it and connection init loads it best-effort, so
// probe the catalog once per process instead of letting every merged
// lookup binder-error.
let mergedEvalsViewPresenceCache: boolean | undefined
async function hasMergedEvalsView(): Promise<boolean> {
  if (mergedEvalsViewPresenceCache === undefined) {
    try {
      const rows = await readRows<{ n: number }>(
        "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_name = 'merged_evals_view'"
      )
      const present = asNumber(rows[0]?.n) > 0
      // Cache only the positive: a transient init failure of the
      // optional parquet must not pin merged pages to "absent" for the
      // process lifetime — absent-table probes are trivial to repeat.
      if (present) mergedEvalsViewPresenceCache = true
      return present
    } catch {
      // Probe failed (connection blip) — don't cache; retry next request.
      return false
    }
  }
  return mergedEvalsViewPresenceCache
}

const MERGED_ROW_COLUMNS = `
  evaluation_id, benchmark_id, display_name,
  family_id, family_display_name, grain,
  preferred_metric_id, preferred_metric_display_name,
  preferred_from_registry, lower_is_better,
  sources_count, all_sources_count, results_count, models_count,
  CAST(to_json(best_result) AS VARCHAR) AS best_result,
  CAST(to_json(aggregate_sources) AS VARCHAR) AS aggregate_sources,
  CAST(to_json(metrics) AS VARCHAR) AS metrics,
  CAST(to_json(slices) AS VARCHAR) AS slices
`

function mergedResultColumns(caps: EvalResultsViewCapabilities) {
  const bounds = caps.metricBounds
    ? "r.min_score, r.max_score"
    : "CAST(NULL AS DOUBLE) AS min_score, CAST(NULL AS DOUBLE) AS max_score"
  return `${MERGED_RESULT_COLUMNS},
  ${bounds},${additiveEvalRowColumns(caps)}`
}

const MERGED_RESULT_COLUMNS = `
  r.evaluation_id,
  r.benchmark_id,
  r.composite_slug,
  r.composite_display_name,
  r.model_key,
  r.model_route_id,
  CAST(to_json(r.model_info) AS VARCHAR) AS model_info,
  r.metric_id_effective,
  r.score,
  r.score_canonical,
  r.scale_conversion,
  r.score_details.sample_size AS sample_size,
  CAST(r.evaluation_timestamp AS VARCHAR) AS evaluation_timestamp,
  CAST(to_json(r.generation_config) AS VARCHAR) AS generation_config,
  CAST(to_json(r.source_metadata) AS VARCHAR) AS source_metadata,
  CAST(to_json(r.source_data) AS VARCHAR) AS source_data,
  r.source_record_url,
  r.eee_record_url,
  r.instance_file_path,
  json_extract_string(to_json(r.evalcards_annotations.reproducibility_gap), '$.item_states')
    AS item_states,
  r.is_verified_evaluator
`

function mergedObservationFromRow(row: Row): MergedObservationRow {
  const modelInfo = parseMaybeJson(row.model_info)
  const generationConfig = parseMaybeJson(row.generation_config)
  return {
    model_info: (modelInfo ?? modelInfoFromModelRow(row)) as ModelInfo,
    model_route_id: optionalString(row.model_route_id),
    model_key: optionalString(row.model_key),
    evaluation_id: asString(row.evaluation_id),
    composite_slug: asString(row.composite_slug),
    composite_display_name: optionalString(row.composite_display_name),
    score: asNumber(row.score),
    score_canonical: optionalNumber(row.score_canonical) ?? null,
    scale_conversion: (optionalString(row.scale_conversion) ?? null) as MergedScaleConversion | null,
    sample_size: optionalNumber(row.sample_size),
    evaluation_timestamp: asString(row.evaluation_timestamp, ""),
    source_metadata: sourceMetadataFromRow(row),
    source_data: (parseMaybeJson(row.source_data) ?? undefined) as SourceData | undefined,
    source_record_url: optionalString(row.source_record_url),
    eee_record_url: optionalString(row.eee_record_url),
    detailed_evaluation_results_url:
      optionalString(row.instance_file_url) ?? optionalString(row.instance_file_path),
    generation_config: (generationConfig ?? undefined) as GenerationConfig | undefined,
    item_states: optionalString(row.item_states),
    result_row: optionalNumber(row.result_row),
    is_verified_evaluator:
      row.is_verified_evaluator == null ? undefined : Boolean(row.is_verified_evaluator),
    evaluator_display_name: optionalString(row.evaluator_display_name),
    collection_id: optionalString(row.collection_id),
    protocol_condition: optionalString(row.protocol_condition) ?? undefined,
    judge_condition: optionalString(row.judge_condition) ?? undefined,
    is_headline: row.is_headline == null ? undefined : Boolean(row.is_headline),
    metric_source_label: optionalString(row.metric_source_label),
    comparability_status: comparabilityStatusFromRow(row),
    score_published: optionalNumber(row.score_published),
  }
}

/**
 * Merged all-sources benchmark page payload: the `merged_evals_view` row
 * for a canonical benchmark plus its observation-grain leaderboard rows
 * (one per (model, source) score) queried live from `eval_results_view`
 * on `metric_id_effective`.
 *
 * Deliberately does NOT call `dedupeLeaderboardRowsByModelIdentity` —
 * aggregator echo rows stay visible (spec design pt 3 / Q3) — and does
 * not touch `loadEvalMatrices` (merged pages always use live results).
 *
 * Returns null when the benchmark has no merged row OR the snapshot
 * predates `merged_evals_view.parquet`.
 */
export async function getMergedBenchmarkSummary(
  benchmarkId: string,
  metricId?: string,
  sliceId?: string,
): Promise<MergedBenchmarkSummary | null> {
  if (!benchmarkId) return null
  if (!(await hasMergedEvalsView())) return null

  // Accept either the decoded canonical benchmark_id ("mmlu-pro") or its
  // percent-encoded single-segment evaluation_id — equivalent by contract.
  const decoded = decodeLoose(benchmarkId)
  const rows = await readRows<Row>(
    `SELECT ${MERGED_ROW_COLUMNS},
            ${saturationColumns(await mergedEvalsViewColumns())}
     FROM merged_evals_view
     WHERE benchmark_id = ? OR evaluation_id = ?
     LIMIT 1`,
    [decoded, benchmarkId],
    { contextLabel: `merged_lookup=${benchmarkId}` }
  )
  const row = rows[0]
  if (!row) return null

  const allAggregateSources = asArray<MergedBenchmarkSummary["aggregate_sources"][number]>(
    parseMaybeJson(row.aggregate_sources)
  )
  // A withheld source's rows are gone from the tables, but this
  // precomputed list still names it.
  const aggregateSources = allAggregateSources.filter(
    (source) => !isExcludedSource(source.composite_slug),
  )
  const sourcesWithheld = allAggregateSources.length - aggregateSources.length
  const metrics = asArray<MergedMetricOption>(parseMaybeJson(row.metrics))
  const slices = asArray<MergedSliceOption>(parseMaybeJson(row.slices))
  const grain: MergedBenchmarkSummary["grain"] = row.grain === "slice" ? "slice" : "benchmark"
  const preferredMetricId = asString(row.preferred_metric_id)

  // Unknown metric ids fall back to the page default rather than
  // rendering an empty table.
  let selectedMetricId =
    metricId && metrics.some((m) => m.metric_id === metricId) ? metricId : preferredMetricId
  let selectedMetric = metrics.find((m) => m.metric_id === selectedMetricId)
  // null = the pipeline states no direction for this metric (its sources
  // disagree). It is carried through as null, never read as "higher".
  const resolveLowerIsBetter = (m: MergedMetricOption | undefined, id: string): boolean | null => {
    const dir = m?.lower_is_better ?? (id === preferredMetricId ? row.lower_is_better : null)
    return dir == null ? null : Boolean(dir)
  }
  let selectedLowerIsBetter: boolean | null = resolveLowerIsBetter(selectedMetric, selectedMetricId)

  let selectedSliceId =
    grain === "slice"
      ? (sliceId && slices.some((s) => s.slice_id === sliceId) ? sliceId : slices[0]?.slice_id ?? null)
      : null

  // Observation-grain rows, sorted by canonical score in the metric's
  // direction (spec Q6). Flagged rows (score_canonical NULL) sort last;
  // the raw-score tiebreak keeps their relative order sensible. A model's
  // other arms from a source (`is_headline` false) come too: the page
  // lists them beneath the model's row and counts none of them.
  let resultRows: Row[] = []
  if (grain === "benchmark" || selectedSliceId) {
    const caps = await evalResultsViewCapabilities()
    const queryMergedResults = (
      targetBenchmarkId: string,
      targetMetricId: string,
      lowerIsBetter: boolean | null,
    ) => {
      const dir = lowerIsBetter ? "ASC" : "DESC"
      return readRows<Row>(
        `SELECT ${mergedResultColumns(caps)}
         FROM eval_results_view r
         WHERE r.benchmark_id = ?
           AND r.metric_id_effective = ?
           AND ${grain === "slice" ? "r.is_slice" : "NOT r.is_slice"}
           AND r.score IS NOT NULL
         ORDER BY r.score_canonical ${dir} NULLS LAST,
                  r.score ${dir} NULLS LAST,
                  r.model_key ASC,
                  r.rowid`,
        [targetBenchmarkId, targetMetricId],
        { contextLabel: `merged_results=${row.benchmark_id} metric=${targetMetricId}` }
      )
    }
    const targetBenchmarkId = grain === "slice" ? selectedSliceId! : asString(row.benchmark_id)
    resultRows = await queryMergedResults(targetBenchmarkId, selectedMetricId, selectedLowerIsBetter)
    // On a slice-grain benchmark where slices report different metrics (e.g.
    // RealGuardrails):
    //  - When no explicit slice was requested, pick the first slice that
    //    carries the chosen metric.
    //  - When an explicit slice was requested and does not report the chosen
    //    metric, fall back to the first metric that slice does report.
    if (grain === "slice" && resultRows.length === 0) {
      if (!sliceId && slices.length > 1) {
        const sliceIds = slices.map((s) => s.slice_id)
        const populated = await readRows<Row>(
          `SELECT DISTINCT r.benchmark_id
           FROM eval_results_view r
           WHERE r.benchmark_id IN (${sliceIds.map(() => "?").join(", ")})
             AND r.metric_id_effective = ?
             AND r.is_slice
             AND r.score IS NOT NULL`,
          [...sliceIds, selectedMetricId],
          { contextLabel: `merged_slice_fallback=${row.benchmark_id}` }
        )
        const available = new Set(populated.map((r) => asString(r.benchmark_id)))
        const fallback = slices.find((s) => available.has(s.slice_id))?.slice_id ?? null
        if (fallback && fallback !== selectedSliceId) {
          selectedSliceId = fallback
          resultRows = await queryMergedResults(fallback, selectedMetricId, selectedLowerIsBetter)
        }
      } else if (sliceId && selectedSliceId && metrics.length > 1) {
        const availableMetrics = await readRows<Row>(
          `SELECT DISTINCT r.metric_id_effective AS metric_id
           FROM eval_results_view r
           WHERE r.benchmark_id = ?
             AND r.is_slice
             AND r.score IS NOT NULL`,
          [selectedSliceId],
          { contextLabel: `merged_slice_metric_fallback=${selectedSliceId}` }
        )
        const available = new Set(availableMetrics.map((r) => asString(r.metric_id)))
        const fallbackMetric = metrics.find((m) => available.has(m.metric_id))
        if (fallbackMetric && fallbackMetric.metric_id !== selectedMetricId) {
          selectedMetricId = fallbackMetric.metric_id
          selectedMetric = fallbackMetric
          selectedLowerIsBetter = resolveLowerIsBetter(selectedMetric, selectedMetricId)
          resultRows = await queryMergedResults(selectedSliceId, selectedMetricId, selectedLowerIsBetter)
        }
      }
    }
  }

  // Benchmark card: merged pages surface the same card a per-source page
  // shows. Any instantiation of this benchmark that authored one will do;
  // prefer a source that reports the preferred metric.
  let benchmarkCard: BenchmarkCard | null = null
  let benchmarkCardSourcePath: string | null = null
  // Slice-grain fallback: for benchmarks with no top-level data the cards
  // live under the slice ids (rewardbench-2 → rewardbench-2-factuality),
  // so include them in the lookup.
  const cardIds = [
    asString(row.benchmark_id),
    ...(grain === "slice" ? slices.map((s) => s.slice_id) : []),
  ]
  const cardRows = await readRows<Row>(
    `SELECT composite_slug, CAST(to_json(benchmark_card) AS VARCHAR) AS benchmark_card,
            ${benchmarkCardSourcePathColumn(await evalsViewColumns())}
     FROM evals_view
     WHERE benchmark_id IN (${cardIds.map(() => "?").join(", ")})
       AND benchmark_card IS NOT NULL`,
    cardIds,
    { contextLabel: `merged_card=${benchmarkId}` }
  )
  if (cardRows.length > 0) {
    const preferredSlugs = new Set(
      aggregateSources.filter((s) => s.reports_preferred).map((s) => s.composite_slug)
    )
    const cardRow =
      cardRows.find((r) => preferredSlugs.has(asString(r.composite_slug))) ?? cardRows[0]
    benchmarkCard = (parseMaybeJson(cardRow.benchmark_card) ?? null) as BenchmarkCard | null
    benchmarkCardSourcePath = optionalString(cardRow.benchmark_card_source_path) ?? null
  }

  // A bounds-less metric gets no conversion from the producer, so sources
  // that publish percent and sources that publish fractions would be
  // pooled as-is. Put them on one scale before anything reads the rows.
  const harmonized = harmonizeUnboundedScales(
    resultRows.map(mergedObservationFromRow),
    selectedLowerIsBetter,
    PUBLISHED_TOTAL_MAX[asString(row.benchmark_id)],
  )
  const observations = harmonized.rows
  const headlineRows = resultRows.filter((r) =>
    isHeadlineResult({ is_headline: r.is_headline as boolean | null | undefined }),
  )
  const publishedBounds = new Set(
    headlineRows.map((r) => `${optionalNumber(r.min_score)}|${optionalNumber(r.max_score)}`),
  )
  const boundsAgree = publishedBounds.size === 1
  let bestResult = (parseMaybeJson(row.best_result) ?? null) as MergedBestResult | null
  // The producer picked its best result across the mismatched scales, so
  // once rows move, the best is whatever now leads the pool the page shows.
  if (harmonized.toPercent != null && selectedLowerIsBetter != null) {
    const top = observations.find(
      (obs) =>
        isHeadlineResult(obs) &&
        !isAssistedResult(obs.protocol_condition) &&
        obs.score_canonical != null &&
        Number.isFinite(obs.score_canonical),
    )
    if (top) {
      bestResult = {
        model_name: top.model_info?.name ?? null,
        model_key: top.model_key ?? null,
        score: top.score,
        score_canonical: top.score_canonical,
        composite_slug: top.composite_slug,
        evaluation_id: top.evaluation_id,
      }
    }
  }

  // Curated-collection entries for the collections these rows belong to.
  // The reader needs them to name the study a row comes from and to give
  // its protocol numbers their declared units; uncurated entries carry
  // neither, and every ordinary row has a collection_id.
  let collections: Record<string, CollectionsSidecarEntry> | undefined
  try {
    const ids = new Set(
      observations.map((obs) => obs.collection_id).filter((id): id is string => Boolean(id)),
    )
    if (ids.size > 0) {
      const [entries, orgMeta] = await Promise.all([
        fetchCollections(),
        fetchOrganizations().catch(() => ({} as Record<string, { id?: string; name?: string }>)),
      ])
      const orgNameById = new Map<string, string>()
      for (const [normName, meta] of Object.entries(orgMeta)) {
        const name = meta.name?.trim()
        if (!name) continue
        if (meta.id) orgNameById.set(meta.id.toLowerCase(), name)
        orgNameById.set(normName, name)
      }
      for (const id of ids) {
        const entry = entries[id]
        if (!entry?.curated) continue
        collections = collections ?? {}
        collections[id] = entry.organizations?.length
          ? {
              ...entry,
              organizations: entry.organizations.map((org) => ({
                ...org,
                display_name:
                  org.display_name ?? orgNameById.get(org.org_id.toLowerCase()) ?? org.org_id,
              })),
            }
          : entry
      }
    }
  } catch (err) {
    console.warn(
      `[view-data] merged collections lookup failed for ${benchmarkId}: ${
        err instanceof Error ? err.message : String(err)
      }`
    )
  }

  let childSlices: MergedBenchmarkSummary["child_slices"]
  if (grain === "benchmark") {
    try {
      const hasMerged = await hasMergedEvalsView()
      const childRows = await readRows<Row>(
        `SELECT e.benchmark_id,
                COALESCE(e.canonical_display_name, e.evaluation_name, e.benchmark_id) AS display_name,
                e.evaluation_id,
                e.composite_slug,
                e.composite_display_name,
                ${hasMerged ? "m.evaluation_id" : "NULL"} AS merged_evaluation_id
         FROM evals_view e
         ${hasMerged ? "LEFT JOIN merged_evals_view m ON m.benchmark_id = e.benchmark_id" : ""}
         WHERE e.parent_benchmark_id = ?
           AND e.is_slice = TRUE
         ORDER BY e.benchmark_id ASC, e.composite_display_name ASC, e.evaluation_id ASC`,
        [benchmarkId],
        { contextLabel: `merged_child_slices=${benchmarkId}` },
      )
      const byBench = new Map<string, Row[]>()
      for (const r of childRows) {
        const bId = asString(r.benchmark_id)
        const eId = asString(r.evaluation_id)
        if (!bId || !eId) continue
        const list = byBench.get(bId) ?? []
        list.push(r)
        byBench.set(bId, list)
      }
      const parsed: NonNullable<MergedBenchmarkSummary["child_slices"]> = []
      for (const [bId, bRows] of byBench) {
        const mergedEvalId = optionalString(bRows[0]?.merged_evaluation_id)
        const baseDisplay = asString(bRows[0]?.display_name, bId)
        if (mergedEvalId) {
          parsed.push({
            benchmark_id: bId,
            display_name: baseDisplay,
            evaluation_id: asString(bRows[0].evaluation_id),
            target_id: mergedEvalId,
            has_merged_page: true,
            sources_count: bRows.length,
          })
        } else if (bRows.length === 1) {
          const onlyId = asString(bRows[0].evaluation_id)
          parsed.push({
            benchmark_id: bId,
            display_name: baseDisplay,
            evaluation_id: onlyId,
            target_id: onlyId,
            has_merged_page: false,
            sources_count: 1,
          })
        } else {
          for (const r of bRows) {
            const eId = asString(r.evaluation_id)
            const sourceLabel =
              optionalString(r.composite_display_name) ?? optionalString(r.composite_slug) ?? eId
            parsed.push({
              benchmark_id: bId,
              display_name: `${baseDisplay} — ${sourceLabel}`,
              evaluation_id: eId,
              target_id: eId,
              has_merged_page: false,
              sources_count: bRows.length,
            })
          }
        }
      }
      if (parsed.length > 0) childSlices = parsed
    } catch (err) {
      console.warn(
        `[view-data] merged child_slices lookup failed for ${benchmarkId}: ${
          err instanceof Error ? err.message : String(err)
        }`
      )
    }
  }

  return {
    merged: true,
    snapshot_id: await evalResultsSnapshotId(),
    evaluation_id: asString(row.evaluation_id),
    benchmark_id: asString(row.benchmark_id),
    display_name: asString(row.display_name, asString(row.benchmark_id)),
    family_id: optionalString(row.family_id) ?? null,
    family_display_name: optionalString(row.family_display_name) ?? null,
    grain,
    preferred_metric_id: preferredMetricId,
    preferred_metric_display_name: asString(row.preferred_metric_display_name, preferredMetricId),
    preferred_from_registry: Boolean(row.preferred_from_registry),
    lower_is_better: row.lower_is_better == null ? null : Boolean(row.lower_is_better),
    sources_count: Math.max(0, asNumber(row.sources_count) - sourcesWithheld),
    all_sources_count: Math.max(0, asNumber(row.all_sources_count) - sourcesWithheld),
    results_count: asNumber(row.results_count),
    models_count: asNumber(row.models_count),
    best_result: bestResult,
    aggregate_sources: aggregateSources,
    metrics,
    slices: grain === "slice" ? slices : null,
    selected_metric_id: selectedMetricId,
    selected_lower_is_better: selectedLowerIsBetter,
    selected_min_score: boundsAgree ? (optionalNumber(headlineRows[0].min_score) ?? null) : null,
    selected_max_score: boundsAgree ? (optionalNumber(headlineRows[0].max_score) ?? null) : null,
    selected_slice_id: selectedSliceId,
    results: observations,
    saturation: (parseMaybeJson(row.saturation) ?? null) as Saturation | null,
    saturation_by_metric: (parseMaybeJson(row.saturation_by_metric) ?? null) as Saturation[] | null,
    // Same batched models_view lookup the per-source page runs: a merged
    // page carries judged rows too, and without the map every one of them
    // labels its judge with a raw canonical id.
    judge_display_names: await fetchJudgeDisplayNames(resultRows),
    benchmark_card: benchmarkCard,
    benchmark_card_source_path: benchmarkCardSourcePath,
    collections,
    ...(childSlices ? { child_slices: childSlices } : {}),
  }
}

/**
 * The field and value behind each disclosed setup item of one result row,
 * plus the fields each item accepts. Read on demand because page payloads
 * carry only the item states. `resultRow` is the row's `result_row` on a
 * page built from `snapshotId`. Null when this server holds another
 * snapshot (a page opened before a data update), when the snapshot has no
 * evidence column, or when there is no such row.
 */
export async function getEvalRowReproducibility(
  resultRow: number,
  snapshotId: string,
): Promise<EvalRowReproducibility | null> {
  if (snapshotId !== (await evalResultsSnapshotId())) return null
  if (!(await evalResultsViewColumns()).has("reproducibility_evidence")) return null
  const rows = await readRows<Row>(
    `SELECT CAST(to_json(reproducibility_evidence) AS VARCHAR) AS evidence
     FROM eval_results_view
     WHERE rowid = ?`,
    [resultRow],
    { contextLabel: `result_row=${resultRow}` }
  )
  if (rows.length === 0) return null
  const headline = await fetchHeadline()
  return {
    evidence: asArray<ReproducibilityEvidence>(parseMaybeJson(rows[0].evidence)),
    accepted_fields: Object.fromEntries(
      (headline.setup_items ?? []).map((item) => [item.id, item.accepted_fields]),
    ),
  }
}

export async function getDeveloperList(): Promise<DeveloperListEntry[]> {
  const headline = await fetchHeadline()
  return [...(headline.developers ?? [])].sort((a, b) => a.developer.localeCompare(b.developer))
}

function decodeLoose(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export async function getDeveloperSummaryById(routeId: string) {
  const developers = await getDeveloperList()
  // `route_id` is stored pre-percent-encoded for names with spaces/parens
  // (e.g. "Mistral AI" -> "Mistral%20AI"), but the incoming routeId arrives
  // already decoded (routeIdFromSegments only round-trips %2F). An address no
  // route_id matches is an old developer value: the snapshot lists those as
  // the developer's `aliases`.
  const target = decodeLoose(routeId)
  const developer =
    developers.find((entry) => entry.route_id === routeId) ??
    developers.find((entry) => decodeLoose(entry.route_id) === target) ??
    developers.find((entry) => entry.aliases?.includes(target))
  if (!developer) return null

  const modelRows = await readRows<Row>(
    `SELECT ${MODEL_CARD_COLUMNS}
     FROM models_view
     WHERE developer = ?
     ORDER BY benchmarks_count DESC NULLS LAST, evaluations_count DESC NULLS LAST, model_name ASC`,
    [developer.developer]
  )

  return {
    ...developer,
    models: modelRows.map(finalizeModelCard),
  }
}

// ---------------------------------------------------------------------------
// Collection trajectory panels (per-source study pages).
// ---------------------------------------------------------------------------

// `collection_trajectories` is an additive optional artifact — same
// probe/degrade lifecycle as merged_evals_view above.
let collectionTrajectoriesPresenceCache: boolean | undefined
async function hasCollectionTrajectoriesTable(): Promise<boolean> {
  if (collectionTrajectoriesPresenceCache === undefined) {
    try {
      const rows = await readRows<{ n: number }>(
        "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_name = 'collection_trajectories'"
      )
      const present = asNumber(rows[0]?.n) > 0
      if (present) collectionTrajectoriesPresenceCache = true
      return present
    } catch {
      return false
    }
  }
  return collectionTrajectoriesPresenceCache
}

function coerceCondition(value: unknown): FeedbackCondition {
  return value === "none" || value === "answer_feedback" ? value : "unknown"
}

// Shared trajectory scope: the page's collection AND canonical benchmark.
// Joined on coalesce(benchmark_id, benchmark_key) — benchmark_id can be
// NULL in older extracts (producer follow-up filed); benchmark_key is
// populated for every row. The feedback CONDITION is lifted out of the
// protocol_condition JSON here so every aggregate groups by it.
const TRAJECTORY_SCOPE = `
  SELECT *,
         coalesce(json_extract_string(protocol_condition, '$.feedback'), 'unknown') AS feedback_condition
  FROM collection_trajectories
  WHERE collection_id = ? AND coalesce(benchmark_id, benchmark_key) = ?
`

/**
 * Server-shaped trajectory panels for one per-source eval page
 * (`?id=<url-encoded evaluation_id>`). Resolution chain: evaluation_id →
 * benchmark_id (evals_view) → collection_id (the page's
 * eval_results_view rows) → trajectory aggregates → canonical model
 * identity via models_view raw-id list membership. Any empty step, a
 * missing table/sidecar, or an uncurated collection returns null and the
 * page renders exactly as today. Scores are aggregated in SQL and shaped
 * by the pure builders — never recomputed client-side.
 */
export async function getEvalTrajectories(evalId: string): Promise<EvalTrajectoriesPayload | null> {
  if (!(await evalResultsViewHasCollectionColumns())) return null
  if (!(await hasCollectionTrajectoriesTable())) return null

  const evalRows = await readRows<Row>(
    `SELECT benchmark_id FROM evals_view WHERE evaluation_id = ? LIMIT 1`,
    [evalId],
    { contextLabel: `trajectories_eval=${evalId}` }
  )
  const benchmarkId = optionalString(evalRows[0]?.benchmark_id)
  if (!benchmarkId) return null

  const collectionRows = await readRows<Row>(
    `SELECT collection_id FROM eval_results_view
     WHERE evaluation_id = ? AND collection_id IS NOT NULL
     LIMIT 1`,
    [evalId],
    { contextLabel: `trajectories_collection=${evalId}` }
  )
  const collectionId = optionalString(collectionRows[0]?.collection_id)
  if (!collectionId) return null

  const entry = (await fetchCollections())[collectionId]
  if (!entry?.curated) return null

  const scopeParams = [collectionId, benchmarkId]
  const taskRows = await readRows<Row>(
    `SELECT model_key, feedback_condition, task_id,
            count(*) AS attempts,
            count(is_correct) AS scored_attempts,
            coalesce(sum(CASE WHEN is_correct THEN 1 ELSE 0 END), 0) AS correct_attempts,
            min(total_tokens) FILTER (WHERE stop_reason = 'completed_on_successful_submit' AND is_correct)
              AS min_success_tokens,
            max(total_tokens) AS max_observed_tokens
     FROM (${TRAJECTORY_SCOPE})
     GROUP BY 1, 2, 3`,
    scopeParams,
    { contextLabel: `trajectories_tasks=${evalId}` }
  )
  if (taskRows.length === 0) return null

  const stopRows = await readRows<Row>(
    `SELECT model_key, feedback_condition, stop_reason, count(*) AS n,
            coalesce(sum(CASE WHEN is_correct THEN 1 ELSE 0 END), 0) AS correct_n,
            count(is_correct) AS scored_n
     FROM (${TRAJECTORY_SCOPE})
     GROUP BY 1, 2, 3`,
    scopeParams,
    { contextLabel: `trajectories_stops=${evalId}` }
  )

  // Canonical model identity: trajectory ids are dated raw ids that need
  // not match the page's canonical model_keys, but every one should map
  // through a models_view row's raw_model_ids list. Unmapped ids render
  // under their raw name flagged unmatched — never guessed.
  const modelMapRows = await readRows<Row>(
    `SELECT t.model_key AS traj_key,
            any_value(t.benchmark_raw) AS benchmark_raw,
            any_value(m.model_key) AS canonical_key,
            any_value(m.model_name) AS model_name,
            any_value(CAST(m.release_date AS VARCHAR)) AS release_date
     FROM (
       SELECT DISTINCT model_key, model_raw, model_id, benchmark_raw
       FROM collection_trajectories
       WHERE collection_id = ? AND coalesce(benchmark_id, benchmark_key) = ?
     ) t
     LEFT JOIN models_view m
       ON m.model_key = t.model_key
       OR list_contains(list_transform(m.raw_model_ids, x -> lower(x)), lower(t.model_key))
       OR list_contains(list_transform(m.raw_model_ids, x -> lower(x)), lower(t.model_raw))
       OR list_contains(list_transform(m.raw_model_ids, x -> lower(x)), lower(t.model_id))
     GROUP BY 1`,
    scopeParams,
    { contextLabel: `trajectories_models=${evalId}` }
  )

  const modelByTrajKey = new Map<string, TrajectoryModelEntry>()
  let benchmarkRaw: string | undefined
  for (const row of modelMapRows) {
    const trajKey = asString(row.traj_key)
    if (!trajKey || modelByTrajKey.has(trajKey)) continue
    benchmarkRaw = benchmarkRaw ?? optionalString(row.benchmark_raw)
    const canonical = optionalString(row.canonical_key)
    modelByTrajKey.set(trajKey, {
      key: canonical ?? trajKey,
      label: optionalString(row.model_name) ?? trajKey,
      releaseDate: optionalString(row.release_date) ?? null,
      unmatched: canonical == null,
    })
  }
  const canonicalKey = (trajKey: string) => modelByTrajKey.get(trajKey)?.key ?? trajKey

  const taskAggs: TrajectoryTaskAgg[] = taskRows.map((row) => ({
    modelKey: canonicalKey(asString(row.model_key)),
    condition: coerceCondition(row.feedback_condition),
    taskId: asString(row.task_id),
    attempts: asNumber(row.attempts),
    scoredAttempts: asNumber(row.scored_attempts),
    correctAttempts: asNumber(row.correct_attempts),
    minSuccessTokens: optionalNumber(row.min_success_tokens) ?? null,
    maxObservedTokens: optionalNumber(row.max_observed_tokens) ?? null,
  }))
  const stopAggs: TrajectoryStopAgg[] = stopRows.map((row) => ({
    modelKey: canonicalKey(asString(row.model_key)),
    condition: coerceCondition(row.feedback_condition),
    stopReason: asString(row.stop_reason, "unknown"),
    n: asNumber(row.n),
    correctN: asNumber(row.correct_n),
    scoredN: asNumber(row.scored_n),
  }))

  const outcomeType =
    (benchmarkRaw ? entry.outcome_type?.[benchmarkRaw] : undefined) ?? null
  const outcomeIsBinary = outcomeType === "binary"
  const presentConditions = new Set(taskAggs.map((agg) => agg.condition))
  const conditions = CONDITION_ORDER.filter((condition) => presentConditions.has(condition))

  const models = Array.from(modelByTrajKey.values()).sort((a, b) => {
    if (a.unmatched !== b.unmatched) return a.unmatched ? 1 : -1
    if (a.releaseDate == null || b.releaseDate == null) {
      if (a.releaseDate == null && b.releaseDate == null) return a.label.localeCompare(b.label)
      return a.releaseDate == null ? 1 : -1
    }
    return a.releaseDate.localeCompare(b.releaseDate)
  })

  // Difficulty bins are shared across every condition panel (the
  // paper's difficulty axis pools both feedback conditions).
  const reliabilityBins = outcomeIsBinary ? buildReliabilityBins(taskAggs) : null

  return {
    evaluation_id: evalId,
    benchmark_id: benchmarkId,
    collection_id: collectionId,
    outcome_type: outcomeType,
    task_count: new Set(taskAggs.map((agg) => agg.taskId)).size,
    models,
    conditions,
    tokens_to_success: outcomeIsBinary ? buildTokensToSuccess(taskAggs) : null,
    reliability: reliabilityBins
      ? conditions
          .map((condition) => buildReliabilityHeatmap(taskAggs, condition, reliabilityBins))
          .filter((panel): panel is NonNullable<typeof panel> => panel !== null)
      : [],
    termination: buildTerminationSummaries(stopAggs, outcomeIsBinary),
  }
}

export async function getBenchmarkMetadataMap(): Promise<Record<string, BenchmarkCard>> {
  const rows = await readRows<Row>(
    `SELECT evaluation_id, evaluation_name,
            family_id AS composite_benchmark_key,
            benchmark_id,
            benchmark_card
     FROM evals_view
     WHERE benchmark_card IS NOT NULL`
  )
  const result: Record<string, BenchmarkCard> = {}

  for (const row of rows) {
    const card = parseMaybeJson(row.benchmark_card) as BenchmarkCard | null | undefined
    if (!card) continue

    const keys = [
      row.evaluation_id,
      row.evaluation_name,
      row.composite_benchmark_key,
      row.benchmark_id,
      card.benchmark_details?.name,
    ].filter((key): key is string => typeof key === "string" && key.length > 0)

    for (const key of keys) {
      result[key] = card
    }
  }

  return result
}

// ---------------------------------------------------------------------------
// Flat benchmark index (lib/benchmark-index.ts): one entry per benchmark,
// every source folded in. Four small aggregate queries, assembled once per
// process — the snapshot is immutable for the life of the connection.
// ---------------------------------------------------------------------------

let benchmarkIndexCache: Promise<BenchmarkIndexPayload> | undefined

export async function getBenchmarkIndex(): Promise<BenchmarkIndexPayload> {
  if (!benchmarkIndexCache) {
    const pending = loadBenchmarkIndex()
    benchmarkIndexCache = pending
    // Don't pin a transient failure for the process lifetime.
    pending.catch(() => {
      if (benchmarkIndexCache === pending) benchmarkIndexCache = undefined
    })
  }
  return benchmarkIndexCache
}

/**
 * The index over one reporting org's own evaluations (eval-level
 * attribution, as `getEvalsForEvaluator`): every figure counts only its
 * runs, and the metric label and top score both read the org's own lead
 * metric. Names, groups and categories are the benchmark's, from the full
 * index, so rows read the same as on /evals.
 */
export async function getEvaluatorBenchmarkIndex(evaluator: string): Promise<BenchmarkIndexPayload> {
  const [full, own] = await Promise.all([getBenchmarkIndex(), loadBenchmarkIndex(evaluator)])
  const byId = new Map(full.entries.map((entry) => [entry.id, entry]))
  return {
    asOf: own.asOf,
    entries: own.entries.map((entry) => {
      const benchmark = byId.get(entry.id)
      if (!benchmark) return entry
      const {
        name,
        group,
        href,
        description,
        tags,
        category,
        tagsBasis,
        agentic,
        knownDeveloperModelsCount,
      } = benchmark
      return {
        ...entry,
        name,
        group,
        href,
        description,
        tags,
        category,
        tagsBasis,
        agentic,
        ...(knownDeveloperModelsCount != null ? { knownDeveloperModelsCount } : {}),
      }
    }),
  }
}

/** The SQL form of `largestEvalFirst`: a benchmark's largest eval's metric. */
const LARGEST_EVAL_METRIC = "first(e.primary_metric_id ORDER BY e.models_count DESC, e.evaluation_id)"

async function loadBenchmarkIndex(evaluator?: string): Promise<BenchmarkIndexPayload> {
  const hasMerged = await hasMergedEvalsView()
  const scopeParams = evaluator == null ? [] : [evaluator]
  const inScope =
    evaluator == null
      ? ""
      : "\n       AND r.evaluation_id IN (SELECT evaluation_id FROM evals_view WHERE list_contains(evaluator_names, ?))"
  const caps = await evalResultsViewCapabilities()
  const evalCols = await evalsViewColumns()
  // The headline rule keeps a model's losing judge panels and secondary
  // protocol arms out of the model counts.
  // (A snapshot too old to carry `is_headline` is counted unfiltered: its
  // fallback rule is a window clause, which an aggregate cannot take.)
  const headline = caps.isHeadline ? "\n       AND r.is_headline" : ""

  const evalRows = await readRows<Row>(
    `SELECT evaluation_id, composite_slug, composite_display_name, benchmark_id, primary_metric_id,
            is_slice, parent_benchmark_id, evaluation_name, canonical_display_name,
            derived_tags, models_count,
            ${evalCols.has("primary_category") ? "primary_category" : "CAST(NULL AS VARCHAR) AS primary_category"},
            ${evalCols.has("tags_basis") ? "tags_basis" : "CAST(NULL AS VARCHAR) AS tags_basis"},
            ${evalCols.has("metrics_count") ? "metrics_count" : "CAST(NULL AS INTEGER) AS metrics_count"},
            ${evalCols.has("metric_names") ? "CAST(to_json(metric_names) AS VARCHAR) AS metric_names" : "CAST(NULL AS VARCHAR) AS metric_names"},
            ${evalCols.has("top_score") ? "top_score" : "CAST(NULL AS DOUBLE) AS top_score"},
            metric_config.min_score AS metric_min_score,
            metric_config.max_score AS metric_max_score,
            metric_config.lower_is_better AS metric_lower_is_better,
            metric_config.unit AS metric_unit,
            CAST(to_json(evaluator_names) AS VARCHAR) AS evaluator_names,
            CAST(to_json(verified_evaluator_names) AS VARCHAR) AS verified_evaluator_names,
            json_extract_string(to_json(metric_config), '$.evaluation_description') AS metric_name,
            benchmark_card.benchmark_details.overview AS overview,
            benchmark_card.purpose_and_intended_users.goal AS goal,
            source_data.dataset_name AS dataset_name,
            CAST(to_json(list_concat(
              COALESCE(benchmark_card.benchmark_details.domains, []),
              COALESCE(benchmark_card.purpose_and_intended_users.tasks, []),
              COALESCE(tags.domains, []),
              COALESCE(tags.tasks, [])
            )) AS VARCHAR) AS domains,
            reproducibility_summary.results_total AS repro_total,
            reproducibility_summary.has_reproducibility_gap_count AS repro_gap,
            provenance_summary.total_groups AS prov_groups,
            provenance_summary.multi_source_groups AS prov_multi,
            provenance_summary.total_results AS prov_results,
            provenance_summary.source_type_distribution.first_party AS prov_first_party,
            provenance_summary.source_type_distribution.third_party AS prov_third_party,
            comparability_summary.groups_with_variant_check AS cmp_variant_checks,
            comparability_summary.groups_with_cross_party_check AS cmp_cross_checks,
            comparability_summary.variant_divergent_count AS cmp_variant_divergent,
            comparability_summary.cross_party_divergent_count AS cmp_cross_divergent
     FROM evals_view${evaluator == null ? "" : "\n     WHERE list_contains(evaluator_names, ?)"}`,
    scopeParams,
    { contextLabel: "benchmark_index=evals" },
  )

  const mergedRows = hasMerged && evaluator == null
    ? await readRows<Row>(
        `SELECT benchmark_id, evaluation_id, display_name,
                preferred_metric_display_name AS metric_name, preferred_metric_id,
                models_count, results_count,
                CAST(to_json(aggregate_sources) AS VARCHAR) AS aggregate_sources
         FROM merged_evals_view`,
        [],
        { contextLabel: "benchmark_index=merged" },
      )
    : []

  // A slice's rows count toward its parent benchmark: the parent's entry
  // is where the reader finds them.
  const officialDevSql = [...OFFICIAL_DEVELOPER_NAMES]
    .map((name) => `'${name.replace(/'/g, "''")}'`)
    .join(", ")
  const resultRows = await readRows<Row>(
    `SELECT COALESCE(r.parent_benchmark_id, r.benchmark_id) AS benchmark_id,
            COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key)) AS models,
            COUNT(DISTINCT COALESCE(r.model_route_id, r.model_key))
              FILTER (WHERE trim(COALESCE(r.model_info.developer, '')) IN (${officialDevSql})) AS known_developer_models,
            COUNT(*) AS results,
            COUNT(DISTINCT r.metric_id) AS distinct_metrics,
            -- A cost is lower-is-better: a score published as higher-is-better
            -- in dollars (smb-bench net worth, a vending bank balance) is not one.
            bool_or(regexp_matches(
              COALESCE(r.metric_id, '') || ' ' || COALESCE(r.metric_display_name, '') || ' ' || COALESCE(r.metric_unit, ''),
              '(cost|price|usd|[$]|dollar)',
              'i'
            ) AND COALESCE(r.lower_is_better, TRUE)) AS has_cost_metric,
            bool_or(regexp_matches(
              COALESCE(r.metric_id, '') || ' ' || COALESCE(r.metric_display_name, '') || ' ' || COALESCE(r.metric_unit, ''),
              '(latency|ttft|time[_ -]?to[_ -]?first|tokens?[_ -]?per[_ -]?second|tok/s|throughput|duration|(^|[^a-z])(ms|seconds?)([^a-z]|$))',
              'i'
            )) AS has_latency_metric,
            -- Release dates arrive as YYYY-MM-DD or as YYYY-MM.
            CAST(MAX(COALESCE(TRY_CAST(r.model_info.release_date AS DATE), TRY_CAST(r.model_info.release_date || '-01' AS DATE))) AS VARCHAR) AS newest_model_date,
            first(r.model_info.name ORDER BY COALESCE(TRY_CAST(r.model_info.release_date AS DATE), TRY_CAST(r.model_info.release_date || '-01' AS DATE)) DESC, r.model_info.name)
              FILTER (WHERE COALESCE(TRY_CAST(r.model_info.release_date AS DATE), TRY_CAST(r.model_info.release_date || '-01' AS DATE)) IS NOT NULL) AS newest_model_name,
            -- When the results were run: the fallback for benchmarks whose
            -- models the registry has not dated (most paper-only models).
            CAST(MAX(CAST(r.evaluation_timestamp AS DATE)) AS VARCHAR) AS last_run_date,
            AVG(r.completeness_score) AS completeness
     FROM eval_results_view r
     WHERE r.score IS NOT NULL${headline}${inScope}
     GROUP BY 1`,
    scopeParams,
    { contextLabel: "benchmark_index=results" },
  )

  const strings = (value: unknown) =>
    asArray<unknown>(parseMaybeJson(value)).filter((v): v is string => typeof v === "string" && v.length > 0)

  const latencyPattern =
    /(latency|ttft|time[_ -]?to[_ -]?first|tokens?[_ -]?per[_ -]?second|tok\/s|throughput|duration|(?:^|[^a-z])(?:ms|seconds?)(?:[^a-z]|$))/i

  // The fallback top score comes only from evals that lead with the metric
  // the row's label names (the merged board's preferred metric, else the
  // largest eval's, as buildBenchmarkIndex picks),
  // never another metric.
  const ownLeadMetric = new Map<string, string>()
  {
    const largest = new Map<string, { models_count: number; evaluation_id: string; metric: string }>()
    for (const row of evalRows) {
      if (row.is_slice) continue
      const id = asString(row.benchmark_id)
      const candidate = {
        models_count: asNumber(row.models_count),
        evaluation_id: asString(row.evaluation_id),
        metric: asString(row.primary_metric_id),
      }
      const cur = largest.get(id)
      if (!cur || largestEvalFirst(candidate, cur) < 0) largest.set(id, candidate)
    }
    for (const [id, row] of largest) ownLeadMetric.set(id, row.metric)
    for (const row of mergedRows) {
      const preferred = optionalString(row.preferred_metric_id)
      if (preferred) ownLeadMetric.set(asString(row.benchmark_id), preferred)
    }
  }

  const extraByBenchmark = new Map<
    string,
    {
      metricsCount: number
      hasCostMetric: boolean
      hasLatencyMetric: boolean
      topScore: number | null
    }
  >()

  for (const row of resultRows) {
    const id = asString(row.benchmark_id)
    if (!id) continue
    extraByBenchmark.set(id, {
      metricsCount: asNumber(row.distinct_metrics, 0),
      hasCostMetric: Boolean(row.has_cost_metric),
      hasLatencyMetric: Boolean(row.has_latency_metric),
      topScore: null,
    })
  }

  for (const row of evalRows) {
    if (row.is_slice) continue
    const id = asString(row.benchmark_id)
    if (!id) continue
    const cur = extraByBenchmark.get(id) ?? {
      metricsCount: 0,
      hasCostMetric: false,
      hasLatencyMetric: false,
      topScore: null,
    }
    const evalMetricsCount = asNumber(row.metrics_count, 0)
    if (evalMetricsCount > cur.metricsCount) cur.metricsCount = evalMetricsCount
    const metricNames = strings(row.metric_names)
    if (!cur.hasLatencyMetric && metricNames.some((n) => latencyPattern.test(n))) {
      cur.hasLatencyMetric = true
    }
    const minScore = optionalNumber(row.metric_min_score)
    const maxScore = optionalNumber(row.metric_max_score)
    // Only higher-is-better (lower_is_better === false) metrics enter topScore;
    // directionless (null) and lower-is-better (true) metrics are excluded.
    const isHigherIsBetter = row.metric_lower_is_better === false
    // Declared 0 to 1: by bounds, or by unit where no bounds are given
    // (a percent is put on 0 to 1).
    const unit = minScore == null && maxScore == null ? optionalString(row.metric_unit) : undefined
    const declaredUnit = (minScore === 0 && maxScore === 1) || unit === "proportion" || unit === "percent"
    const reported = optionalNumber(row.top_score)
    const rawTop = reported != null && unit === "percent" ? reported / 100 : reported
    if (
      asString(row.primary_metric_id) === ownLeadMetric.get(id) &&
      declaredUnit &&
      isHigherIsBetter &&
      rawTop != null &&
      rawTop >= 0 &&
      rawTop <= 1
    ) {
      cur.topScore = cur.topScore == null ? rawTop : Math.max(cur.topScore, rawTop)
    }
    extraByBenchmark.set(id, cur)
  }

  // The producer's saturation record per benchmark: on the lead metric for
  // the full index, on the org's own lead metric for an org's index.
  const saturation: Record<string, Saturation | null> = {}
  for (const [id, published] of Object.entries(await fetchBenchmarkIndexSaturation())) {
    saturation[id] =
      (evaluator == null ? published.saturation : published.saturation_by_evaluator?.[evaluator]) ?? null
  }

  const payload = buildBenchmarkIndex({
    asOf: await evalResultsSnapshotId(),
    evals: evalRows.map((row) => ({
      evaluation_id: asString(row.evaluation_id),
      composite_slug: asString(row.composite_slug),
      composite_display_name: optionalString(row.composite_display_name) ?? null,
      benchmark_id: asString(row.benchmark_id),
      is_slice: Boolean(row.is_slice),
      parent_benchmark_id: optionalString(row.parent_benchmark_id) ?? null,
      evaluation_name: optionalString(row.evaluation_name) ?? null,
      canonical_display_name: optionalString(row.canonical_display_name) ?? null,
      derived_tags: coerceTags(row.derived_tags),
      primary_category: optionalString(row.primary_category) ?? null,
      tags_basis: (optionalString(row.tags_basis) as TagsBasis | undefined) ?? null,
      models_count: asNumber(row.models_count),
      evaluator_names: strings(row.evaluator_names),
      verified_evaluator_names: strings(row.verified_evaluator_names),
      metric_name: optionalString(row.metric_name) ?? null,
      overview: optionalString(row.overview) ?? null,
      goal: optionalString(row.goal) ?? null,
      dataset_name: optionalString(row.dataset_name) ?? null,
      domains: strings(row.domains),
      repro_total: asNumber(row.repro_total),
      repro_gap: asNumber(row.repro_gap),
      prov_groups: asNumber(row.prov_groups),
      prov_multi: asNumber(row.prov_multi),
      prov_results: asNumber(row.prov_results),
      prov_first_party: asNumber(row.prov_first_party),
      prov_third_party: asNumber(row.prov_third_party),
      cmp_variant_checks: asNumber(row.cmp_variant_checks),
      cmp_cross_checks: asNumber(row.cmp_cross_checks),
      cmp_variant_divergent: asNumber(row.cmp_variant_divergent),
      cmp_cross_divergent: asNumber(row.cmp_cross_divergent),
    })),
    merged: mergedRows.map((row) => ({
      benchmark_id: asString(row.benchmark_id),
      evaluation_id: asString(row.evaluation_id),
      display_name: optionalString(row.display_name) ?? null,
      metric_name: optionalString(row.metric_name) ?? null,
      models_count: asNumber(row.models_count),
      results_count: asNumber(row.results_count),
      counts_stale: asArray<{ composite_slug: string }>(parseMaybeJson(row.aggregate_sources)).some(
        (s) => isExcludedSource(s.composite_slug),
      ),
      sources: asArray<MergedBenchmarkSummary["aggregate_sources"][number]>(
        parseMaybeJson(row.aggregate_sources),
      )
        .filter((s) => !isExcludedSource(s.composite_slug))
        .map((s) => ({
        evaluation_id: s.evaluation_id ?? null,
        composite_slug: s.composite_slug,
        composite_display_name: s.composite_display_name ?? null,
        models_count: asNumber(s.models_count),
      })),
    })),
    results: resultRows.map((row) => ({
      benchmark_id: asString(row.benchmark_id),
      models: asNumber(row.models),
      known_developer_models: asNumber(row.known_developer_models, 0),
      results: asNumber(row.results),
      newest_model_date: optionalString(row.newest_model_date) ?? null,
      newest_model_name: optionalString(row.newest_model_name) ?? null,
      last_run_date: optionalString(row.last_run_date) ?? null,
      completeness: optionalNumber(row.completeness) ?? null,
    })),
    saturation,
  })

  // Attach additive metric-capability & top-score hints onto each entry while
  // staying strictly compatible with `BenchmarkIndexEntry`.
  for (const entry of payload.entries) {
    const extra = extraByBenchmark.get(entry.id)
    if (!extra) continue
    Object.assign(entry, {
      metricsCount: Math.max(1, extra.metricsCount),
      hasCostMetric: extra.hasCostMetric,
      hasLatencyMetric: extra.hasLatencyMetric,
      topScore: extra.topScore,
    })
  }

  return payload
}

/**
 * Reported results per benchmark, bucketed by the half-year in which the
 * model was released. Feeds the home page's "what gets measured" chart.
 * Rows without a parseable release date are left out.
 */
let resultsByPeriodCache: Promise<Array<{ benchmark_id: string; period: string; results: number }>> | undefined
export async function getResultsByReleasePeriod() {
  if (!resultsByPeriodCache) {
    const caps = await evalResultsViewCapabilities()
    const pending = readRows<Row>(
      `SELECT COALESCE(r.parent_benchmark_id, r.benchmark_id) AS benchmark_id,
              CAST(year(d) AS VARCHAR) || CASE WHEN month(d) <= 6 THEN ' H1' ELSE ' H2' END AS period,
              COUNT(*) AS results
       FROM (SELECT *, TRY_CAST(model_info.release_date AS DATE) AS d FROM eval_results_view) r
       WHERE r.d IS NOT NULL AND r.score IS NOT NULL${caps.isHeadline ? "\n         AND r.is_headline" : ""}
       GROUP BY 1, 2`,
      [],
      { contextLabel: "results_by_release_period" },
    ).then((rows) =>
      rows.map((row) => ({
        benchmark_id: asString(row.benchmark_id),
        period: asString(row.period),
        results: asNumber(row.results),
      })),
    )
    resultsByPeriodCache = pending
    pending.catch(() => {
      if (resultsByPeriodCache === pending) resultsByPeriodCache = undefined
    })
  }
  return resultsByPeriodCache
}

// ---------------------------------------------------------------------------
// Insights (app/insights): corpus-level analyses over the result rows.
// Every analysis reads scores on a 0–1 scale only (declared bounds 0 and 1,
// higher is better), so numbers from different sources can be compared
// without guessing a scale. Built once per process.
// ---------------------------------------------------------------------------

export interface InsightsPayload {
  claims: Array<{ benchmark_id: string; model_key: string; model: string; lab: number; others: number; sources: string[] }>
  lifecycle: Array<{
    benchmark_id: string
    month: string
    models: number
    best: number
    /** The model behind `best`, and who made it. */
    best_model: string | null
    best_developer: string | null
  }>
  openClosed: Array<{ benchmark_id: string; open_best: number; open_model: string; closed_best: number; closed_model: string; open_n: number; closed_n: number }>
  topModels: Array<{ benchmark_id: string; model_key: string; model: string; developer: string | null; score: number; source: string; released: string | null }>
}

/** A slice benchmark and the benchmark it is a slice of, as published. */
export interface BenchmarkSliceLink {
  benchmarkId: string
  parentBenchmarkId: string
  parentName: string | null
}

let sliceLinksCache: Promise<BenchmarkSliceLink[]> | undefined

/**
 * Every published slice → parent link from `evals_view`, without loading
 * the whole eval list. Empty when the snapshot cannot answer, which leaves
 * every benchmark ungrouped rather than failing the page.
 */
export async function getBenchmarkSliceLinks(): Promise<BenchmarkSliceLink[]> {
  if (!sliceLinksCache) {
    sliceLinksCache = (async () => {
      const cols = await evalsViewColumns()
      const parentName = cols.has("parent_benchmark_display_name")
        ? "parent_benchmark_display_name"
        : "CAST(NULL AS VARCHAR)"
      const rows = await readRows<Row>(
        `SELECT DISTINCT benchmark_id, parent_benchmark_id, ${parentName} AS parent_name
         FROM evals_view
         WHERE is_slice AND benchmark_id IS NOT NULL AND parent_benchmark_id IS NOT NULL`,
        [],
        { contextLabel: "benchmark_slice_links" },
      )
      return rows.map((row) => ({
        benchmarkId: asString(row.benchmark_id),
        parentBenchmarkId: asString(row.parent_benchmark_id),
        parentName: optionalString(row.parent_name) ?? null,
      }))
    })().catch((err) => {
      console.warn(
        `[view-data] slice links unavailable: ${err instanceof Error ? err.message : String(err)}`,
      )
      sliceLinksCache = undefined
      return [] as BenchmarkSliceLink[]
    })
  }
  return sliceLinksCache
}

let insightsCache: Promise<InsightsPayload> | undefined

export async function getInsights(): Promise<InsightsPayload> {
  if (!insightsCache) {
    const pending = loadInsights()
    insightsCache = pending
    pending.catch(() => {
      if (insightsCache === pending) insightsCache = undefined
    })
  }
  return insightsCache
}

/** One row per reading on a 0–1, higher-is-better scale. */
/**
 * One row per reading on a 0–1, higher-is-better scale, on each
 * benchmark's LEAD metric only: the combined leaderboard's preferred
 * metric, else the metric the most models report. A benchmark that scores
 * several metrics (accuracy, calibration, sub-scores) would otherwise mix
 * them, and a model's "best" could come from a different metric than its
 * neighbours'.
 */
/** Build SQL CASE expression normalizing bounded higher-is-better readings onto [0, 1],
 *  returning NULL for unbounded metrics or out-of-range rows. */
function comparableUnitScoreSql(scoreExpr: string, metricKeyExpr: string): string {
  const quoteList = (vals: readonly string[]) =>
    vals.map((v) => `'${v.replace(/'/g, "''")}'`).join(", ")
  const unboundedMetrics = quoteList(WAREHOUSE_UNBOUNDED_METRIC_IDS)
  const unboundedUnits = quoteList(WAREHOUSE_UNBOUNDED_UNITS)

  const overrideClauses = WAREHOUSE_BOUNDED_SCALE_OVERRIDES.map(({ benchmarkIds, min, max }) => {
    const ids = quoteList(benchmarkIds)
    const span = max - min
    return `WHEN LOWER(r.benchmark_id) IN (${ids.toLowerCase()})
              AND COALESCE(LOWER(${metricKeyExpr}), 'score') IN ('score', 'points', '')
              AND ${scoreExpr} BETWEEN ${min} AND ${max}
         THEN (${scoreExpr} - (${min})) / ${span}.0`
  }).join("\n        ")

  return `CASE
        WHEN LOWER(COALESCE(${metricKeyExpr}, '')) IN (${unboundedMetrics})
          OR LOWER(COALESCE(r.metric_unit, '')) IN (${unboundedUnits})
        THEN NULL
        ${overrideClauses}
        WHEN r.min_score = 0 AND r.max_score = 100
          AND ${scoreExpr} BETWEEN 0 AND 100
        THEN ${scoreExpr} / 100.0
        WHEN LOWER(COALESCE(r.metric_unit, '')) = 'percent'
          AND ${scoreExpr} > 1.0001 AND ${scoreExpr} <= 100.0
        THEN ${scoreExpr} / 100.0
        WHEN r.min_score = 0 AND r.max_score = 1
          AND ${scoreExpr} BETWEEN 0 AND 1
        THEN ${scoreExpr}
        ELSE NULL
      END`
}

function comparableReadingsSql(caps: EvalResultsViewCapabilities, hasMerged: boolean, scoped = false): string {
  const score = caps.canonicalScale ? "COALESCE(r.score_canonical, r.score)" : "r.score"
  const metricKey = caps.canonicalScale ? "COALESCE(r.metric_id_effective, r.metric_id)" : "r.metric_id"
  const unitScore = comparableUnitScoreSql(score, metricKey)
  const leadMetric = hasMerged
    ? `COALESCE(any_value(m.preferred_metric_id), ${LARGEST_EVAL_METRIC})`
    : LARGEST_EVAL_METRIC
  return `
    SELECT benchmark_id, model_key, model, developer, open_weights,
           released, evaluated, relationship, source, s
    FROM (
      SELECT r.benchmark_id,
             COALESCE(r.model_route_id, r.model_key) AS model_key,
             r.model_info.name AS model,
             r.model_info.developer AS developer,
             r.model_info.open_weights AS open_weights,
             COALESCE(TRY_CAST(r.model_info.release_date AS DATE),
                      TRY_CAST(r.model_info.release_date || '-01' AS DATE)) AS released,
             CAST(r.evaluation_timestamp AS DATE) AS evaluated,
             r.source_metadata.evaluator_relationship AS relationship,
             COALESCE(r.composite_display_name, r.composite_slug) AS source,
             ${unitScore} AS s
      FROM eval_results_view r${scoped ? "" : `
      JOIN (
        SELECT e.benchmark_id, ${leadMetric} AS metric
        FROM evals_view e
        ${hasMerged ? "LEFT JOIN merged_evals_view m ON m.benchmark_id = e.benchmark_id" : ""}
        WHERE NOT e.is_slice
        GROUP BY 1
      ) lead_metric ON lead_metric.benchmark_id = r.benchmark_id
                   AND (${caps.canonicalScale ? "r.metric_id_effective = lead_metric.metric OR " : ""}r.metric_id = lead_metric.metric)`}
      WHERE ${scoped ? `r.benchmark_id = ? AND ${caps.canonicalScale ? "? IN (r.metric_id_effective, r.metric_id)" : "r.metric_id = ?"}
        AND ` : ""}NOT r.is_slice
        AND r.score IS NOT NULL
        AND r.lower_is_better IS NOT NULL
        AND r.lower_is_better = FALSE${caps.isHeadline ? "\n        AND r.is_headline" : ""}
    )
    WHERE s IS NOT NULL`
}

export interface ModelStanding {
  benchmark_id: string
  score: number
  /** 1 = best; ties share a rank. */
  rank: number
  /** Models with a comparable score on this benchmark. */
  total: number
  first_party: boolean
  third_party: boolean
}

/**
 * Every model's standing on every benchmark it has a comparable score on:
 * its best reading, and where that puts it among all models scored there.
 * One pass over the snapshot, kept for the life of the process.
 */
let standingsCache: Promise<Map<string, ModelStanding[]>> | undefined
export async function getModelStandings(): Promise<Map<string, ModelStanding[]>> {
  if (!standingsCache) {
    const pending = (async () => {
      const caps = await evalResultsViewCapabilities()
      const rows = await readRows<Row>(
        `WITH r AS (${comparableReadingsSql(caps, await hasMergedEvalsView())}),
         per_model AS (
           SELECT benchmark_id, model_key, MAX(s) AS s,
                  bool_or(relationship = 'first_party') AS first_party,
                  bool_or(relationship = 'third_party') AS third_party
           FROM r GROUP BY 1, 2
         )
         SELECT benchmark_id, model_key, s, first_party, third_party,
                rank() OVER (PARTITION BY benchmark_id ORDER BY s DESC) AS rank,
                COUNT(*) OVER (PARTITION BY benchmark_id) AS total
         FROM per_model
         ORDER BY benchmark_id, s DESC, model_key`,
        [],
        { contextLabel: "model_standings" },
      )
      const byModel = new Map<string, ModelStanding[]>()
      for (const row of rows) {
        const key = asString(row.model_key)
        const list = byModel.get(key) ?? []
        list.push({
          benchmark_id: asString(row.benchmark_id),
          score: asNumber(row.s),
          rank: asNumber(row.rank),
          total: asNumber(row.total),
          first_party: Boolean(row.first_party),
          third_party: Boolean(row.third_party),
        })
        byModel.set(key, list)
      }
      return byModel
    })()
    standingsCache = pending
    pending.catch(() => {
      if (standingsCache === pending) standingsCache = undefined
    })
  }
  return standingsCache
}

export interface FieldPoint {
  /** Model route id. */
  key: string
  model: string
  developer: string | null
  score: number
  rank: number
  /** When the model came out; its earliest evaluation run stands in only
   *  when no release date is recorded. */
  date: string | null
  dateKind: "release" | "run" | null
}

/**
 * Every model's best comparable score on every benchmark, best first.
 * Backs the per-benchmark "field" a model's chart is drawn against.
 */
async function readBenchmarkFields(scope?: { benchmarkId: string; metricId: string }): Promise<Map<string, FieldPoint[]>> {
  const caps = await evalResultsViewCapabilities()
  const rows = await readRows<Row>(
    `WITH r AS (${comparableReadingsSql(caps, await hasMergedEvalsView(), Boolean(scope))}),
     per_model AS (
       SELECT benchmark_id, model_key, any_value(model) AS model, any_value(developer) AS developer, MAX(s) AS s,
              CAST(MIN(released) AS VARCHAR) AS released, CAST(MIN(evaluated) AS VARCHAR) AS evaluated
       FROM r GROUP BY 1, 2
     )
     SELECT *, rank() OVER (PARTITION BY benchmark_id ORDER BY s DESC) AS rank
     FROM per_model
     ORDER BY benchmark_id, s DESC, model_key`,
    scope ? [scope.benchmarkId, scope.metricId] : [],
    { contextLabel: scope ? `benchmark_field=${scope.benchmarkId} metric=${scope.metricId}` : "benchmark_fields" },
  )
  const out = new Map<string, FieldPoint[]>()
  for (const row of rows) {
    const id = asString(row.benchmark_id)
    const list = out.get(id) ?? []
    const released = optionalString(row.released)
    const evaluated = optionalString(row.evaluated)
    list.push({
      key: asString(row.model_key),
      model: asString(row.model),
      developer: optionalString(row.developer) ?? null,
      score: asNumber(row.s),
      rank: asNumber(row.rank),
      date: (released ?? evaluated)?.slice(0, 10) ?? null,
      dateKind: released ? "release" : evaluated ? "run" : null,
    })
    out.set(id, list)
  }
  return out
}

let fieldsCache: Promise<Map<string, FieldPoint[]>> | undefined
export async function getBenchmarkFields(): Promise<Map<string, FieldPoint[]>> {
  if (!fieldsCache) {
    const pending = readBenchmarkFields()
    fieldsCache = pending
    pending.catch(() => {
      if (fieldsCache === pending) fieldsCache = undefined
    })
  }
  return fieldsCache
}

/** One benchmark's field on a chosen metric in place of its lead metric. */
export async function getBenchmarkMetricField(benchmarkId: string, metricId: string): Promise<FieldPoint[] | undefined> {
  return (await readBenchmarkFields({ benchmarkId, metricId })).get(benchmarkId)
}

export interface BenchmarkFieldScale {
  /** True for 0–1 scores displayed as 0–100%; false for native scores (e.g. 0–4 points, Elo, ms). */
  isPercent: boolean
  /** Published scale bounds when finite and consistent with the data, else null. */
  min: number | null
  max: number | null
  unit: string | null
  lowerIsBetter: boolean | null
}

export interface NativeBenchmarkField {
  points: FieldPoint[]
  scale: BenchmarkFieldScale
}

const UNBOUNDED_METRIC_SET = new Set(WAREHOUSE_UNBOUNDED_METRIC_IDS.map((s) => s.toLowerCase()))
const UNBOUNDED_UNIT_SET = new Set(WAREHOUSE_UNBOUNDED_UNITS.map((s) => s.toLowerCase()))
const nativeFieldCache = new Map<string, Promise<NativeBenchmarkField | null>>()
const MAX_NATIVE_FIELD_CACHE = 96

/**
 * Native-scale field for one benchmark (bounded non-0–1 scales such as 0–4 or
 * 1–10, lower-is-better metrics, or unbounded scores like Elo/latency). Used by
 * the benchmark "At a glance" charts when the benchmark does not live on the
 * cross-benchmark 0–1 higher-is-better scale, so every leaderboard page renders
 * the same two-column frontier + distribution band on its true published scale.
 */
export async function getNativeBenchmarkField(
  benchmarkId: string,
  metricId?: string | null,
  sliceId?: string | null,
): Promise<NativeBenchmarkField | null> {
  const isSlice = Boolean(sliceId)
  const targetId = sliceId || benchmarkId
  const cacheKey = `${targetId}::${metricId ?? ""}::${isSlice ? "slice" : "root"}`
  const hit = nativeFieldCache.get(cacheKey)
  if (hit) return hit

  const pending = (async (): Promise<NativeBenchmarkField | null> => {
    const caps = await evalResultsViewCapabilities()
    const hasMerged = await hasMergedEvalsView()
    const scoreExpr = caps.canonicalScale ? "COALESCE(r.score_canonical, r.score)" : "r.score"
    const metricExpr = caps.canonicalScale ? "COALESCE(r.metric_id_effective, r.metric_id)" : "r.metric_id"
    const leadMetric =
      hasMerged && !isSlice
        ? `COALESCE(any_value(m.preferred_metric_id), ${LARGEST_EVAL_METRIC})`
        : LARGEST_EVAL_METRIC

    const scoped = Boolean(metricId)
    const rows = await readRows<Row>(
      `SELECT COALESCE(r.model_route_id, r.model_key) AS model_key,
              r.model_info.name AS model,
              r.model_info.developer AS developer,
              ${scoreExpr} AS s,
              COALESCE(TRY_CAST(r.model_info.release_date AS DATE),
                       TRY_CAST(r.model_info.release_date || '-01' AS DATE)) AS released,
              CAST(r.evaluation_timestamp AS DATE) AS evaluated,
              r.lower_is_better AS lower_is_better,
              r.min_score AS min_score,
              r.max_score AS max_score,
              r.metric_unit AS metric_unit,
              ${metricExpr} AS metric_key
       FROM eval_results_view r${
         scoped
           ? ""
           : `
       JOIN (
         SELECT e.benchmark_id, ${leadMetric} AS metric
         FROM evals_view e
         ${hasMerged && !isSlice ? "LEFT JOIN merged_evals_view m ON m.benchmark_id = e.benchmark_id" : ""}
         WHERE ${isSlice ? "e.is_slice" : "NOT e.is_slice"} AND e.benchmark_id = ?
         GROUP BY 1
       ) lead_metric ON lead_metric.benchmark_id = r.benchmark_id
                    AND (${caps.canonicalScale ? "r.metric_id_effective = lead_metric.metric OR " : ""}r.metric_id = lead_metric.metric)`
       }
       WHERE r.benchmark_id = ?${
         scoped
           ? ` AND ${caps.canonicalScale ? "? IN (r.metric_id_effective, r.metric_id)" : "r.metric_id = ?"}`
           : ""
       }
         AND ${isSlice ? "r.is_slice" : "NOT r.is_slice"}
         AND r.score IS NOT NULL${caps.isHeadline ? "\n         AND r.is_headline" : ""}`,
      scoped ? [targetId, metricId!] : [targetId, targetId],
      { contextLabel: `native_benchmark_field=${targetId}${metricId ? ` metric=${metricId}` : ""}${isSlice ? " (slice)" : ""}` },
    )
    if (rows.length === 0) return null

    let sawLowerTrue = false
    let sawLowerFalse = false
    const observedBounds = new Set<string>()
    let boundMin: number | null = null
    let boundMax: number | null = null
    let unit: string | null = null
    let metricKey = ""

    for (const row of rows) {
      if (row.lower_is_better === true) sawLowerTrue = true
      else if (row.lower_is_better === false) sawLowerFalse = true
      if (!unit) unit = optionalString(row.metric_unit) ?? null
      if (!metricKey) metricKey = optionalString(row.metric_key) ?? ""
      const lo = typeof row.min_score === "number" && Number.isFinite(row.min_score) ? row.min_score : null
      const hi = typeof row.max_score === "number" && Number.isFinite(row.max_score) ? row.max_score : null
      if (lo !== null && hi !== null && hi > lo) {
        observedBounds.add(`${lo}:${hi}`)
        boundMin = lo
        boundMax = hi
      }
    }
    // Never pool rows with conflicting score directions.
    if (sawLowerTrue && sawLowerFalse) return null
    const lowerIsBetter: boolean | null = sawLowerTrue ? true : sawLowerFalse ? false : null

    type Acc = {
      key: string
      model: string
      developer: string | null
      score: number
      released: string | null
      evaluated: string | null
    }
    const byModel = new Map<string, Acc>()
    for (const row of rows) {
      const s = asNumber(row.s)
      if (!Number.isFinite(s)) continue
      const key = asString(row.model_key)
      const released = optionalString(row.released)?.slice(0, 10) ?? null
      const evaluated = optionalString(row.evaluated)?.slice(0, 10) ?? null
      const prev = byModel.get(key)
      if (!prev) {
        byModel.set(key, {
          key,
          model: asString(row.model),
          developer: optionalString(row.developer) ?? null,
          score: s,
          released,
          evaluated,
        })
      } else {
        const better = lowerIsBetter === true ? s < prev.score : s > prev.score
        if (better) prev.score = s
        if (released && (!prev.released || released < prev.released)) prev.released = released
        if (evaluated && (!prev.evaluated || evaluated < prev.evaluated)) prev.evaluated = evaluated
      }
    }

    const sorted = [...byModel.values()].sort((a, b) => {
      const cmp = lowerIsBetter === true ? a.score - b.score : b.score - a.score
      return cmp !== 0 ? cmp : a.key.localeCompare(b.key)
    })
    if (sorted.length === 0) return null

    const points: FieldPoint[] = []
    let prevScore: number | null = null
    let prevRank = 1
    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i]
      const rank = prevScore !== null && item.score === prevScore ? prevRank : i + 1
      prevScore = item.score
      prevRank = rank
      points.push({
        key: item.key,
        model: item.model,
        developer: item.developer,
        score: item.score,
        rank,
        date: item.released ?? item.evaluated,
        dateKind: item.released ? "release" : item.evaluated ? "run" : null,
      })
    }

    const isExplicitlyUnbounded =
      UNBOUNDED_METRIC_SET.has(metricKey.toLowerCase()) ||
      UNBOUNDED_UNIT_SET.has((unit ?? "").toLowerCase())
    const hasConsistentBounds =
      !isExplicitlyUnbounded &&
      observedBounds.size === 1 &&
      boundMin !== null &&
      boundMax !== null &&
      points.every((p) => p.score >= boundMin! - 1e-6 && p.score <= boundMax! + 1e-6)

    const min = hasConsistentBounds ? boundMin : null
    const max = hasConsistentBounds ? boundMax : null
    const isPercent =
      min === 0 && max === 1 && ((unit ?? "").toLowerCase() === "percent" || lowerIsBetter !== true)

    return {
      points,
      scale: { isPercent, min, max, unit, lowerIsBetter },
    }
  })()

  if (nativeFieldCache.size >= MAX_NATIVE_FIELD_CACHE) {
    const oldest = nativeFieldCache.keys().next().value
    if (oldest !== undefined) nativeFieldCache.delete(oldest)
  }
  nativeFieldCache.set(cacheKey, pending)
  pending.catch(() => {
    if (nativeFieldCache.get(cacheKey) === pending) nativeFieldCache.delete(cacheKey)
  })
  return pending
}

export interface BenchmarkSpread {
  min: number
  q1: number
  median: number
  q3: number
  max: number
}

/** The spread of every model's best score on each benchmark (0–1). */
let spreadCache: Promise<Map<string, BenchmarkSpread>> | undefined
export async function getBenchmarkSpreads(): Promise<Map<string, BenchmarkSpread>> {
  if (!spreadCache) {
    const pending = (async () => {
      const caps = await evalResultsViewCapabilities()
      const rows = await readRows<Row>(
        `WITH r AS (${comparableReadingsSql(caps, await hasMergedEvalsView())}),
         per_model AS (SELECT benchmark_id, model_key, MAX(s) AS s FROM r GROUP BY 1, 2)
         SELECT benchmark_id, MIN(s) AS lo, quantile_cont(s, 0.25) AS q1, quantile_cont(s, 0.5) AS med,
                quantile_cont(s, 0.75) AS q3, MAX(s) AS hi
         FROM per_model GROUP BY 1`,
        [],
        { contextLabel: "benchmark_spreads" },
      )
      return new Map(
        rows.map((row) => [
          asString(row.benchmark_id),
          { min: asNumber(row.lo), q1: asNumber(row.q1), median: asNumber(row.med), q3: asNumber(row.q3), max: asNumber(row.hi) },
        ]),
      )
    })()
    spreadCache = pending
    pending.catch(() => {
      if (spreadCache === pending) spreadCache = undefined
    })
  }
  return spreadCache
}

async function loadInsights(): Promise<InsightsPayload> {
  const caps = await evalResultsViewCapabilities()
  const readings = comparableReadingsSql(caps, await hasMergedEvalsView())

  const [claims, lifecycle, openClosed, topModels] = await Promise.all([
    // A lab's own number for a model beside what third parties report for
    // the same model and benchmark.
    readRows<Row>(
      `WITH r AS (${readings})
       SELECT benchmark_id, model_key, any_value(model) AS model,
              AVG(s) FILTER (WHERE relationship = 'first_party') AS lab,
              AVG(s) FILTER (WHERE relationship = 'third_party') AS others,
              CAST(to_json(list(DISTINCT source ORDER BY source) FILTER (WHERE relationship = 'third_party')) AS VARCHAR) AS sources
       FROM r
       GROUP BY benchmark_id, model_key
       HAVING lab IS NOT NULL AND others IS NOT NULL
       ORDER BY benchmark_id, model_key`,
      [],
      { contextLabel: "insights=claims" },
    ),
    // Per benchmark and month of model release: how many models were
    // reported, and the best score among them.
    readRows<Row>(
      `WITH r AS (${readings})
       SELECT benchmark_id, strftime(released, '%Y-%m') AS month,
              COUNT(DISTINCT model_key) AS models, MAX(s) AS best,
              first(model ORDER BY s DESC, model, model_key) AS best_model,
              first(developer ORDER BY s DESC, model, model_key) AS best_developer
       FROM r
       WHERE released >= DATE '2022-01-01'
       GROUP BY 1, 2
       ORDER BY 1, 2`,
      [],
      { contextLabel: "insights=lifecycle" },
    ),
    readRows<Row>(
      `WITH r AS (${readings}),
       per_model AS (
         SELECT benchmark_id, model_key, any_value(model) AS model,
                bool_or(open_weights) AS open_weights, MAX(s) AS s
         FROM r WHERE open_weights IS NOT NULL
         GROUP BY 1, 2
       )
       -- "Best" is the median of each side's top three models: one bad
       -- record cannot set the frontier on its own.
       SELECT benchmark_id,
              list_median((list(s ORDER BY s DESC) FILTER (WHERE open_weights))[1:3]) AS open_best,
              first(model ORDER BY s DESC, model, model_key) FILTER (WHERE open_weights) AS open_model,
              list_median((list(s ORDER BY s DESC) FILTER (WHERE NOT open_weights))[1:3]) AS closed_best,
              first(model ORDER BY s DESC, model, model_key) FILTER (WHERE NOT open_weights) AS closed_model,
              COUNT(*) FILTER (WHERE open_weights) AS open_n,
              COUNT(*) FILTER (WHERE NOT open_weights) AS closed_n
       FROM per_model
       GROUP BY 1
       HAVING open_n >= 10 AND closed_n >= 10
       ORDER BY 1`,
      [],
      { contextLabel: "insights=open_closed" },
    ),
    readRows<Row>(
      `WITH r AS (${readings}),
       per_model AS (
         SELECT benchmark_id, model_key, any_value(model) AS model, any_value(developer) AS developer, MAX(s) AS s,
                first(source ORDER BY s DESC, source) AS source, CAST(MIN(released) AS VARCHAR) AS released
         FROM r GROUP BY 1, 2
       )
       SELECT * FROM per_model
       QUALIFY row_number() OVER (PARTITION BY benchmark_id ORDER BY s DESC, model, model_key) <= 5
       ORDER BY benchmark_id, s DESC, model, model_key`,
      [],
      { contextLabel: "insights=top_models" },
    ),
  ])

  return {
    claims: claims.map((row) => ({
      benchmark_id: asString(row.benchmark_id),
      model_key: asString(row.model_key),
      model: asString(row.model),
      lab: asNumber(row.lab),
      others: asNumber(row.others),
      sources: asArray<unknown>(parseMaybeJson(row.sources)).filter((v): v is string => typeof v === "string"),
    })),
    lifecycle: lifecycle.map((row) => ({
      benchmark_id: asString(row.benchmark_id),
      month: asString(row.month),
      models: asNumber(row.models),
      best: asNumber(row.best),
      best_model: optionalString(row.best_model) ?? null,
      best_developer: optionalString(row.best_developer) ?? null,
    })),
    openClosed: openClosed.map((row) => ({
      benchmark_id: asString(row.benchmark_id),
      open_best: asNumber(row.open_best),
      open_model: asString(row.open_model),
      closed_best: asNumber(row.closed_best),
      closed_model: asString(row.closed_model),
      open_n: asNumber(row.open_n),
      closed_n: asNumber(row.closed_n),
    })),
    topModels: topModels.map((row) => ({
      benchmark_id: asString(row.benchmark_id),
      model_key: asString(row.model_key),
      model: asString(row.model),
      developer: optionalString(row.developer) ?? null,
      score: asNumber(row.s),
      source: asString(row.source),
      released: optionalString(row.released) ?? null,
    })),
  }
}

export interface BenchmarkBrief {
  overview: string | null
  goal: string | null
  tasks: string[]
  size: string | null
  format: string | null
  methods: string[]
  limitations: string | null
}

const BRIEF_PLACEHOLDER = /^(not specified|n\/?a|none|unknown|tbd|not available|not provided)\.?$/i

/** What a benchmark is, from its benchmark card, or null without one. */
export async function getBenchmarkBrief(benchmarkId: string): Promise<BenchmarkBrief | null> {
  const rows = await readRows<Row>(
    `SELECT CAST(to_json(benchmark_card) AS VARCHAR) AS card
     FROM evals_view
     WHERE benchmark_id = ? AND benchmark_card IS NOT NULL
     LIMIT 1`,
    [benchmarkId],
    { contextLabel: `benchmark_brief=${benchmarkId}` },
  )
  const card = parseMaybeJson(rows[0]?.card) as BenchmarkCard | null | undefined
  if (!card) return null
  const text = (value: unknown): string | null => {
    const t = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : ""
    return t && !BRIEF_PLACEHOLDER.test(t) ? t : null
  }
  const list = (value: unknown): string[] =>
    (Array.isArray(value) ? value : []).map(text).filter((v): v is string => Boolean(v)).slice(0, 4)
  const brief: BenchmarkBrief = {
    overview: text(card.benchmark_details?.overview),
    goal: text(card.purpose_and_intended_users?.goal),
    tasks: list(card.purpose_and_intended_users?.tasks),
    size: text(card.data?.size),
    format: text(card.data?.format),
    methods: list(card.methodology?.methods),
    limitations: text(card.purpose_and_intended_users?.limitations),
  }
  return Object.values(brief).some((v) => (Array.isArray(v) ? v.length > 0 : v)) ? brief : null
}

/** Distinct model count evaluated across a given set of evaluation IDs. */
export async function getDistinctModelCountForEvaluations(
  evaluationIds: readonly string[],
): Promise<number | null> {
  const expanded = new Set<string>()
  for (const raw of evaluationIds) {
    const trimmed = raw?.trim()
    if (!trimmed) continue
    expanded.add(trimmed)
    expanded.add(encodeURIComponent(trimmed))
    try {
      expanded.add(decodeURIComponent(trimmed))
    } catch {
      // ignore malformed percent sequence
    }
  }
  const unique = Array.from(expanded)
  if (unique.length === 0) return null
  const rows = await readRows<Row>(
    `SELECT COUNT(DISTINCT model_key) AS n
     FROM eval_results_view
     WHERE evaluation_id IN (SELECT unnest(?))`,
    [listValue(unique)],
    { contextLabel: "evaluator_distinct_models" },
  )
  const n = asNumber(rows[0]?.n)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Assemble the study overview payload for `/collections/[id]`.
 * Reads `collections.json`, `organizations.json`, `getEvaluatorNameIndex()`,
 * and live headline rows from `eval_results_view` / `evals_view`.
 *
 * Returns null when `collectionId` does not match a curated entry in
 * `collections.json`.
 */
/** Curated collections with results in this snapshot, by display name. */
export async function getCollectionIndexData(): Promise<CollectionIndexEntry[]> {
  const collections = await fetchCollections()
  const curatedIds = Object.entries(collections)
    .filter(([, entry]) => entry?.curated)
    .map(([id]) => id)
  const overviews = await Promise.all(
    curatedIds.map((id) => getCollectionOverviewData(id).catch(() => null)),
  )
  return overviews
    .map((overview) => (overview ? collectionIndexEntry(overview) : null))
    .filter((entry): entry is CollectionIndexEntry => entry !== null)
    .sort((a, b) => a.display_name.localeCompare(b.display_name))
}

export async function getCollectionOverviewData(
  collectionId: string,
): Promise<CollectionOverviewPayload | null> {
  const [collections, orgMeta, evaluatorNames, snapshotId] = await Promise.all([
    fetchCollections(),
    fetchOrganizations(),
    getEvaluatorNameIndex(),
    evalResultsSnapshotId().catch(() => null),
  ])

  const entry = collections[collectionId]
  if (!entry?.curated) return null

  const evaluatorNameSet = new Set(evaluatorNames.map((n) => normalizeOrgKey(n)))
  const orgById = new Map<string, { id?: string; displayName: string; url?: string | null }>()
  for (const [normName, meta] of Object.entries(orgMeta)) {
    const displayName = meta.name?.trim() || normName
    const rec = { id: meta.id, displayName, url: meta.url ?? null }
    if (meta.id) orgById.set(meta.id.toLowerCase(), rec)
    orgById.set(normName, rec)
  }

  const resolveOrgEntry = (
    orgId: string,
    role: CollectionOverviewOrgResolved["role"],
    displayNameHint?: string,
    urlHint?: string,
  ): CollectionOverviewOrgResolved => {
    const resolved =
      orgById.get(orgId.toLowerCase()) ??
      orgById.get(normalizeOrgKey(orgId)) ??
      (displayNameHint ? orgById.get(normalizeOrgKey(displayNameHint)) : undefined)
    const displayName = displayNameHint ?? resolved?.displayName ?? orgId
    const hasEvaluatorPage =
      evaluatorNameSet.has(normalizeOrgKey(displayName)) ||
      evaluatorNameSet.has(normalizeOrgKey(orgId))
    const slug = hasEvaluatorPage ? evaluatorSlugFor(displayName, orgMeta) : null
    return {
      org_id: resolved?.id ?? orgId,
      role,
      display_name: displayName,
      evaluator_href: slug ? `/evaluators/${encodeURIComponent(slug)}` : null,
      external_url: urlHint ?? resolved?.url ?? null,
    }
  }

  const rawOrgs = normalizeCollectionOrganizations(entry.organizations) ?? []
  const organizations: CollectionOverviewOrgResolved[] = rawOrgs.map((org) =>
    resolveOrgEntry(org.org_id, org.role, org.display_name, org.url),
  )

  const caps = await evalResultsViewCapabilities()
  let rows: Row[] = []
  if (caps.collections) {
    rows = await readRows<Row>(
      `SELECT
         r.evaluation_id,
         r.benchmark_id,
         r.metric_id,
         ${caps.canonicalScale ? "COALESCE(r.metric_id_effective, r.metric_id) AS effective_metric_id," : "r.metric_id AS effective_metric_id,"}
         r.model_key,
         r.model_route_id,
         CAST(to_json(r.model_info) AS VARCHAR) AS model_info,
         r.metric_display_name,
         r.metric_unit,
         r.lower_is_better,
         r.score,
         ${caps.canonicalScale ? "r.score_canonical" : "NULL AS score_canonical"},
         CAST(to_json(r.score_details) AS VARCHAR) AS score_details,
         ${caps.isHeadline ? "r.is_headline" : "TRUE AS is_headline"},
         ${caps.evaluatorDisplayName ? "r.evaluator_display_name" : "NULL AS evaluator_display_name"},
         CAST(to_json(r.source_metadata) AS VARCHAR) AS source_metadata,
         e.evaluation_name AS eval_evaluation_name,
         e.canonical_display_name AS eval_canonical_display_name,
         e.primary_metric_id AS eval_primary_metric_id
       FROM eval_results_view r
       LEFT JOIN evals_view e ON r.evaluation_id = e.evaluation_id
       WHERE r.collection_id = ?
         AND r.score IS NOT NULL`,
      [collectionId],
      { contextLabel: `collection_overview=${collectionId}` },
    )
  }

  const modelColumnsMap = new Map<string, CollectionOverviewModelColumn>()
  const rowsByBenchmark = new Map<string, Row[]>()
  const derivedEvaluatorNames = new Map<string, string>()

  for (const row of rows) {
    const modelKey = optionalString(row.model_key) ?? optionalString(row.model_route_id)
    const modelInfo = parseMaybeJson(row.model_info) as ModelInfo | null | undefined
    if (modelKey && !modelColumnsMap.has(modelKey)) {
      modelColumnsMap.set(modelKey, {
        model_key: modelKey,
        model_route_id: optionalString(row.model_route_id),
        display_name: modelInfo?.name ?? modelKey,
        developer: modelInfo?.developer,
      })
    }
    const benchId = optionalString(row.benchmark_id)
    if (benchId) {
      const list = rowsByBenchmark.get(benchId) ?? []
      list.push(row)
      rowsByBenchmark.set(benchId, list)
    }
    if (organizations.length === 0) {
      const sourceMeta = parseMaybeJson(row.source_metadata) as SourceMetadata | null | undefined
      const evName =
        optionalString(row.evaluator_display_name) ??
        optionalString(sourceMeta?.source_organization_name)
      if (evName) {
        const key = normalizeOrgKey(evName)
        if (key && !derivedEvaluatorNames.has(key)) derivedEvaluatorNames.set(key, evName)
      }
    }
  }

  if (organizations.length === 0 && derivedEvaluatorNames.size > 0) {
    for (const [normKey, evName] of derivedEvaluatorNames) {
      organizations.push(resolveOrgEntry(normKey, "evaluator", evName))
    }
  }

  const allModels = Array.from(modelColumnsMap.values())
  const allowedOverviewModels =
    Array.isArray(entry.overview_models) && entry.overview_models.length > 0
      ? new Set(entry.overview_models)
      : null
  const filteredModels = allowedOverviewModels
    ? allModels.filter((m) => allowedOverviewModels.has(m.model_key))
    : allModels
  const models = sortModelsConsistently(filteredModels.length > 0 ? filteredModels : allModels)

  let hasMultiProtocol = Boolean(entry.has_trajectories)

  const buildRowFromSelected = (
    benchId: string,
    selectedRows: Row[],
    overrides?: {
      evaluation_id?: string | null
      display_name?: string
      description?: string | null
      evaluator_display_name?: string
      primary_metric_label?: string | null
      unit?: string | null
      lower_is_better?: boolean | null
    },
  ): CollectionOverviewRowData => {
    const repRow = selectedRows.find(isHeadlineResult) ?? selectedRows[0]
    const distinctModels = new Set<string>()
    const countPerModel = new Map<string, number>()
    const cells: Record<string, CollectionOverviewCell> = {}
    const headlineSet = new Set<string>()

    for (const r of selectedRows) {
      const mKey = optionalString(r.model_key) ?? optionalString(r.model_route_id)
      if (!mKey) continue
      distinctModels.add(mKey)
      const nextCount = (countPerModel.get(mKey) ?? 0) + 1
      countPerModel.set(mKey, nextCount)
      if (!entry.headline_protocol && nextCount > 2) hasMultiProtocol = true

      const isHeadline = isHeadlineResult(r)
      if (cells[mKey] && (headlineSet.has(mKey) || !isHeadline)) continue
      const rowUnit = overrides?.unit ?? optionalString(r.metric_unit) ?? null
      const rawScore = optionalNumber(r.score) ?? null
      const canonical = optionalNumber(r.score_canonical)
      const score =
        isProportionUnit(rowUnit) &&
        rawScore != null &&
        rawScore > 1.0001 &&
        canonical != null &&
        Number.isFinite(canonical) &&
        canonical <= 1.0001
          ? canonical
          : rawScore ?? (canonical != null && Number.isFinite(canonical) ? canonical : null)
      const meta = extractCellScoreMetadata(scoreDetailsFromRow(r))
      cells[mKey] = {
        score,
        confidence_interval: meta?.confidence_interval
          ? { lower: meta.confidence_interval.lower, upper: meta.confidence_interval.upper }
          : null,
      }
      if (isHeadline) headlineSet.add(mKey)
    }

    const displayName =
      overrides?.display_name ??
      optionalString(repRow?.eval_canonical_display_name) ??
      optionalString(repRow?.eval_evaluation_name) ??
      benchId
    const lowerIsBetter =
      overrides?.lower_is_better !== undefined
        ? overrides.lower_is_better
        : repRow?.lower_is_better == null
          ? null
          : Boolean(repRow.lower_is_better)

    return {
      benchmark_id: benchId,
      evaluation_id: overrides?.evaluation_id ?? optionalString(repRow?.evaluation_id) ?? null,
      display_name: displayName,
      description: overrides?.description ?? null,
      evaluator_display_name: overrides?.evaluator_display_name,
      primary_metric_label:
        overrides?.primary_metric_label ??
        optionalString(repRow?.metric_display_name) ??
        optionalString(repRow?.metric_id) ??
        null,
      unit: overrides?.unit ?? optionalString(repRow?.metric_unit) ?? null,
      lower_is_better: lowerIsBetter,
      models_count: distinctModels.size,
      runs_count: selectedRows.length,
      cells,
    }
  }

  const evaluations: CollectionOverviewRowData[] = []
  const rowByDedupeKey = new Map<string, CollectionOverviewRowData>()
  const groups: CollectionOverviewGroupData[] = []
  const declaredGroups = resolveCollectionOverviewGroups(entry)

  if (declaredGroups.length > 0) {
    for (const group of declaredGroups) {
      const groupRows: CollectionOverviewRowData[] = []
      for (const evSpec of group.evaluations) {
        const benchId = evSpec.benchmark_id ?? ""
        const benchRows = benchId ? (rowsByBenchmark.get(benchId) ?? []) : []
        const explicitMetricId = evSpec.metric_id ?? evSpec.primary_metric_id ?? null
        const targetMetricId =
          explicitMetricId ??
          optionalString(benchRows[0]?.eval_primary_metric_id) ??
          optionalString(benchRows[0]?.metric_id) ??
          null
        const matchingRows = targetMetricId
          ? benchRows.filter(
              (r) =>
                optionalString(r.metric_id) === targetMetricId ||
                optionalString(r.effective_metric_id) === targetMetricId,
            )
          : benchRows
        const selectedRows = explicitMetricId
          ? matchingRows
          : matchingRows.length > 0
            ? matchingRows
            : benchRows
        if (evSpec.status === "not_in_logs") {
          const placeholderName = evSpec.display_name?.trim() || benchId
          if (placeholderName) {
            const evOrg = evSpec.evaluator_org_id
              ? organizations.find((o) => o.org_id === evSpec.evaluator_org_id)
              : undefined
            const slugKey =
              benchId ||
              `report-only-${placeholderName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`
            groupRows.push({
              benchmark_id: slugKey,
              evaluation_id: null,
              display_name: placeholderName,
              description: evSpec.description ?? null,
              evaluator_display_name:
                evSpec.runner ?? evOrg?.display_name ?? evSpec.evaluator_org_id,
              primary_metric_label: evSpec.primary_metric_label ?? "Report only",
              unit: evSpec.unit ?? null,
              lower_is_better: evSpec.lower_is_better ?? null,
              status: "not_in_logs",
              models_count: 0,
              runs_count: 0,
              cells: {},
            })
          }
          continue
        }
        if (selectedRows.length === 0) continue

        const repRow = selectedRows.find(isHeadlineResult) ?? selectedRows[0]
        const displayName =
          evSpec.display_name ??
          optionalString(repRow?.eval_canonical_display_name) ??
          optionalString(repRow?.eval_evaluation_name) ??
          benchId
        const dedupeKey = benchId || displayName

        let builtRow = rowByDedupeKey.get(dedupeKey)
        if (!builtRow) {
          const evOrg = evSpec.evaluator_org_id
            ? organizations.find((o) => o.org_id === evSpec.evaluator_org_id)
            : undefined
          builtRow = buildRowFromSelected(benchId || dedupeKey, selectedRows, {
            evaluation_id:
              evSpec.evaluation_id ??
              optionalString(repRow?.evaluation_id) ??
              (evSpec.composite_slug && benchId ? `${evSpec.composite_slug}%2F${benchId}` : null),
            display_name: displayName,
            description: evSpec.description ?? null,
            evaluator_display_name:
              evSpec.runner ?? evOrg?.display_name ?? evSpec.evaluator_org_id,
            primary_metric_label:
              evSpec.primary_metric_label ??
              optionalString(repRow?.metric_display_name) ??
              targetMetricId,
            unit: evSpec.unit ?? optionalString(repRow?.metric_unit) ?? null,
            lower_is_better: evSpec.lower_is_better,
          })
          rowByDedupeKey.set(dedupeKey, builtRow)
          evaluations.push(builtRow)
        }
        groupRows.push(builtRow)
      }

      if (groupRows.length > 0) {
        groups.push({
          id: group.id,
          number: group.number,
          title: group.title,
          rows: groupRows,
        })
      }
    }
  } else {
    for (const [benchId, benchRows] of rowsByBenchmark) {
      const targetMetricId =
        optionalString(benchRows[0]?.eval_primary_metric_id) ??
        optionalString(benchRows[0]?.metric_id) ??
        null
      const matchingRows = targetMetricId
        ? benchRows.filter(
            (r) =>
              optionalString(r.metric_id) === targetMetricId ||
              optionalString(r.effective_metric_id) === targetMetricId,
          )
        : benchRows
      const selectedRows = matchingRows.length > 0 ? matchingRows : benchRows
      evaluations.push(buildRowFromSelected(benchId, selectedRows))
    }
    evaluations.sort((a, b) => a.display_name.localeCompare(b.display_name))
  }

  return {
    collection_id: collectionId,
    display_name: entry.display_name,
    kind: entry.kind,
    summary: entry.summary ?? null,
    url: entry.url,
    resource_label: entry.resource_label ?? (entry.kind === "paper_study" ? "paper" : "report"),
    caution_banner: resolveCollectionCautionBanner({
      collection_id: collectionId,
      caution_banner: entry.caution_banner,
    }),
    organizations,
    models,
    has_multi_protocol: hasMultiProtocol,
    evaluations,
    groups,
    snapshot_id: snapshotId,
  }
}
