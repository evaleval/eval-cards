import { getModelCardsLite } from "@/lib/data-backend"
import { cachedGzipJson } from "@/lib/cached-json-response"

const TTL_MS = 600_000

// The original array of rows, kept for clients and HTTP caches that still
// read this URL; /models now reads `/api/model-cards-lite/v2`.
async function getModelCardsLiteRows() {
  return (await getModelCardsLite()).map(({ benchmark_names, ...card }) => card)
}

export async function GET(request: Request) {
  return cachedGzipJson(request, "model-cards-lite", TTL_MS, getModelCardsLiteRows)
}
