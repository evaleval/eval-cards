import { cachedGzipJson } from "@/lib/cached-json-response"
import { getDeveloperList } from "@/lib/data-backend"

const TTL_MS = 600_000

export async function GET(request: Request) {
  return cachedGzipJson(request, "developers", TTL_MS, getDeveloperList)
}
