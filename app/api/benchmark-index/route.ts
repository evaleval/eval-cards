import { getBenchmarkIndex } from "@/lib/data-backend"
import { cachedGzipJson } from "@/lib/cached-json-response"

// The flat benchmark index behind /evals and the home page. Built once per
// process from the snapshot; the TTL only bounds how long the gzipped
// bytes are reused.
const TTL_MS = 600_000

export async function GET(request: Request) {
  return cachedGzipJson(request, "benchmark-index", TTL_MS, getBenchmarkIndex)
}
