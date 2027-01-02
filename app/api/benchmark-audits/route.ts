import { auditsByBenchmark } from "@/lib/benchmark-audits"
import { cachedGzipJson } from "@/lib/cached-json-response"
import { getBenchmarkAuditsData } from "@/lib/data-backend"

/** Benchmark id -> its independent reviews. Small: a few dozen benchmarks. */
export async function GET(request: Request) {
  return cachedGzipJson(request, "benchmark-audits", 600_000, async () =>
    auditsByBenchmark(await getBenchmarkAuditsData()),
  )
}
