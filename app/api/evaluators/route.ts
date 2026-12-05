import { cachedGzipJson } from "@/lib/cached-json-response"
import { getEvaluatorRollups } from "@/lib/view-data"

const TTL_MS = 600_000

/**
 * Lightweight evaluator rollup endpoint backed directly by DuckDB's
 * `evals_view` (projecting only `is_slice`, `evaluator_names`, and
 * `verified_evaluator_names`), replacing the 17+ MB `eval-list-lite` fetch on
 * the `/evals` Evaluators tab.
 */
export async function GET(request: Request) {
  const verifiedParam = new URL(request.url).searchParams.get("verifiedOnly")
  const verifiedOnly = verifiedParam === "1" || verifiedParam === "true"
  const key = verifiedOnly ? "evaluators:verified" : "evaluators:all"
  return cachedGzipJson(request, key, TTL_MS, () => getEvaluatorRollups({ verifiedOnly }))
}
