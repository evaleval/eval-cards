import { getInsights } from "@/lib/data-backend"
import { cachedGzipJson } from "@/lib/cached-json-response"

const TTL_MS = 600_000

export async function GET(request: Request) {
  return cachedGzipJson(request, "insights", TTL_MS, getInsights)
}
