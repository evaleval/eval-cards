import { gzipJson } from "@/lib/cached-json-response"
import { getBenchmarkGlance } from "@/lib/glance"

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id")
  if (!id) return Response.json({ error: "id is required" }, { status: 400 })
  return fresh(await gzipJson(request, await getBenchmarkGlance(id)))
}

/** These payloads are small and their shape tracks the page that reads
 *  them, so the browser revalidates (ETag) instead of reusing a stale copy. */
function fresh(response: Response): Response {
  response.headers.set("cache-control", "no-cache")
  return response
}
