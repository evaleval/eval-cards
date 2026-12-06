import { cachedLruGzipJson } from "@/lib/cached-json-response"
import { MAX_EVAL_IDS } from "@/lib/comparison-table"
import { fetchComparisonSlice } from "@/lib/hf-data"

// Serves the comparison index sliced to one page: `?model=<route_id>` for a
// model page and its embeds, `?evals=<id,id,...>` for the cross-suite siblings
// an eval page reads. Bounded-LRU memoises serialized gzipped bytes per slice
// so warm hits and conditional 304s return in <2ms without re-querying DuckDB.

const TTL_MS = 600_000
const MAX_ENTRIES = 64

function badRequest(message: string) {
  return Response.json({ error: message }, { status: 400 })
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const model = params.get("model")
  const evalsParam = params.get("evals")

  let cacheKey: string
  let loadSlice: () => Promise<unknown>
  if (model && evalsParam == null) {
    cacheKey = `comparison-index:model:${model}`
    loadSlice = () => fetchComparisonSlice({ model })
  } else if (evalsParam != null && !model) {
    const ids = [...new Set(evalsParam.split(",").filter(Boolean))].sort()
    if (ids.length === 0) return badRequest("evals must list at least one evaluation id")
    if (ids.length > MAX_EVAL_IDS) return badRequest(`evals accepts at most ${MAX_EVAL_IDS} ids`)
    cacheKey = `comparison-index:evals:${ids.join(",")}`
    loadSlice = () => fetchComparisonSlice({ evals: ids })
  } else {
    return badRequest("pass exactly one of ?model=<route_id> or ?evals=<id,id,...>")
  }

  return cachedLruGzipJson(request, cacheKey, loadSlice, {
    ttlMs: TTL_MS,
    maxEntries: MAX_ENTRIES,
    onEmpty: () =>
      Response.json({ error: "comparison data unavailable for this snapshot" }, { status: 503 }),
  })
}
