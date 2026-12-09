import { cachedGzipJson } from "@/lib/cached-json-response"
import { getCollectionIndexData } from "@/lib/data-backend"

const TTL_MS = 600_000

/** Curated collections with results in the snapshot, for the /evals
 *  Collections tab. */
export async function GET(request: Request) {
  return cachedGzipJson(request, "collections-index", TTL_MS, () => getCollectionIndexData())
}
