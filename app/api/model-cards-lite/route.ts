import { getModelCardsIndexRows } from "@/lib/data-backend"
import { cachedGzipJson } from "@/lib/cached-json-response"

const TTL_MS = 600_000

// The response this URL has always served (an array of full card rows),
// kept for pages and HTTP caches still on the earlier client, which read
// top_scores, score_summary and benchmark_names from it. /models now reads
// the lighter `/api/model-cards-lite/v2`.
export async function GET(request: Request) {
  return cachedGzipJson(request, "model-cards-lite", TTL_MS, getModelCardsIndexRows)
}
