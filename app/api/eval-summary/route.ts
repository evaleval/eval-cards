import { NextResponse } from "next/server"

import { cachedLruGzipJson } from "@/lib/cached-json-response"
import { getEvalSummaryById, getMergedBenchmarkSummary } from "@/lib/data-backend"
import { isMergedEvalId, routeIdFromSegments } from "@/lib/utils"

const TTL_MS = 600_000
const MAX_ENTRIES = 64

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const id = searchParams.get("id")

  if (!id) {
    return NextResponse.json({ error: "Missing evaluation id" }, { status: 400 })
  }

  const mergedCandidate = isMergedEvalId(id)
  const metricId = mergedCandidate ? (searchParams.get("metric")?.trim() || undefined) : undefined
  const sliceId = mergedCandidate ? (searchParams.get("slice")?.trim() || undefined) : undefined
  const cacheKey = mergedCandidate
    ? `eval-summary:merged:${id}:m=${metricId ?? ""}:s=${sliceId ?? ""}`
    : `eval-summary:${id}`

  return cachedLruGzipJson(
    request,
    cacheKey,
    async () => {
      // Merged benchmark page: single-segment ids (no %2F after
      // normalization) resolve through the merged accessor and return the
      // `{ merged: true, ... }` discriminated payload. Two-segment
      // per-source ids keep the existing path untouched. When the snapshot
      // predates merged_evals_view (accessor returns null) we fall through
      // to the per-source lookup so old snapshots behave exactly as before.
      if (mergedCandidate) {
        try {
          const merged = await getMergedBenchmarkSummary(routeIdFromSegments(id), metricId, sliceId)
          if (merged) {
            return merged
          }
        } catch (error) {
          // A connection reset can drop the optional merged table between
          // the presence probe and the query — degrade to the per-source
          // lookup/404 instead of a 500.
          console.warn(`[eval-summary] merged lookup failed for ${id}:`, error)
        }
      }

      return getEvalSummaryById(id)
    },
    {
      ttlMs: TTL_MS,
      maxEntries: MAX_ENTRIES,
      onEmpty: () => NextResponse.json({ error: "Evaluation not found" }, { status: 404 }),
    },
  )
}
