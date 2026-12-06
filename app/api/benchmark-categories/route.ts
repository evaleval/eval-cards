import { cachedGzipJson } from "@/lib/cached-json-response"
import { getBenchmarkIndex } from "@/lib/data-backend"

// Benchmark id -> [category, related-benchmark group key]. Small, and the
// model page needs both for every row, including benchmarks whose scores
// cannot be placed on a 0-100% scale and so carry no other payload.
export async function GET(request: Request) {
  return cachedGzipJson(request, "benchmark-categories-v2", 600_000, async () => {
    const { entries } = await getBenchmarkIndex()
    return Object.fromEntries(entries.map((e) => [e.id, [e.category, e.group?.key ?? null]]))
  })
}
