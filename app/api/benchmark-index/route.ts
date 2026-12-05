import { NextResponse } from "next/server"

import { getBenchmarkIndex, getEvaluatorBenchmarkIndex, getEvaluatorSummaryBySlug } from "@/lib/data-backend"
import { cachedGzipJson } from "@/lib/cached-json-response"

// The flat benchmark index behind /evals and the home page. Built once per
// process from the snapshot; the TTL only bounds how long the gzipped
// bytes are reused. `?evaluator=<slug>` scopes it to that org's own runs.
const TTL_MS = 600_000

export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("evaluator")
  if (!slug) return cachedGzipJson(request, "benchmark-index", TTL_MS, getBenchmarkIndex)

  const summary = await getEvaluatorSummaryBySlug(slug)
  if (!summary) {
    return NextResponse.json({ error: "Evaluator not found" }, { status: 404 })
  }
  return cachedGzipJson(request, `benchmark-index:evaluator:${summary.name}`, TTL_MS, () =>
    getEvaluatorBenchmarkIndex(summary.name),
  )
}
