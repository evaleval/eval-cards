// Shared matrix pooling, judge-arm tie-breaking, and snapshot-id normalization
// used identically by `scripts/build-eval-matrices.mjs` (build-time bake) and
// `lib/view-data.ts` (live DuckDB slice fallback).

/**
 * Canonicalize snapshot identifiers across JSON (`2026-11-27T00:00:00Z`),
 * DuckDB `CAST(TIMESTAMP AS VARCHAR)` (`2026-11-27 00:00:00` or `+00`),
 * and filename-safe UTC timestamps (`2026-11-27T00-00-00Z`) to a single
 * ISO-8601 UTC representation (`YYYY-MM-DDTHH:MM:SSZ`) when timestamp-shaped.
 */
export function normalizeSnapshotId(raw) {
  if (typeof raw !== "string") return ""
  const trimmed = raw.trim()
  if (!trimmed || trimmed === "unknown") return ""
  const m = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2})[:\-](\d{2})[:\-](\d{2})(?:\.\d+)?(?:Z|[+-]00(?::?00)?)?$/,
  )
  if (m) {
    return `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`
  }
  return trimmed
}

/**
 * Deterministic pick among a cell's judge arms when the snapshot marks no
 * headline: the widest panel wins, then the canonical condition JSON ascending.
 */
export function judgeRank(condition) {
  if (!condition) return 0
  try {
    const parsed = JSON.parse(condition)
    return Array.isArray(parsed?.judges) ? parsed.judges.length : 0
  } catch {
    return 0
  }
}

export function winsJudgePick(previous, condition) {
  if (previous === undefined) return true
  const delta = judgeRank(condition) - judgeRank(previous)
  if (delta !== 0) return delta > 0
  return String(condition ?? "") < String(previous ?? "")
}

export function factModelKeySql(alias, hasAggregationKey) {
  return hasAggregationKey
    ? `COALESCE(${alias}.model_aggregation_key, ${alias}.model_id)`
    : `${alias}.model_id`
}

/**
 * Pool one score column by the producer's rule: MEDIAN of first-party rows,
 * falling back to MEDIAN of all rows.
 */
export function pooledMedianSql(column, { alias = "f", hasRelationship = true } = {}) {
  const col = `${alias}.${column}`
  const allRows = `MEDIAN(${col}) FILTER (WHERE ${col} IS NOT NULL)`
  if (!hasRelationship) return allRows
  return (
    `COALESCE(MEDIAN(${col}) FILTER (` +
    `WHERE ${alias}.evaluator_relationship = 'first_party' AND ${col} IS NOT NULL), ` +
    `${allRows})`
  )
}

/**
 * Pool a cell's score identically to Stage J: canonical and raw scales pool
 * separately and canonical wins.
 */
export function pooledFactScoreSql({
  alias = "f",
  hasCanonical = true,
  hasRelationship = true,
} = {}) {
  const raw = pooledMedianSql("score", { alias, hasRelationship })
  if (!hasCanonical) return raw
  return `COALESCE(${pooledMedianSql("score_canonical", { alias, hasRelationship })}, ${raw})`
}
