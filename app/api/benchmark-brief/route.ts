import { gzipJson } from "@/lib/cached-json-response"
import { getBenchmarkBrief } from "@/lib/data-backend"

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id")
  if (!id) return Response.json({ error: "id is required" }, { status: 400 })
  return gzipJson(request, await getBenchmarkBrief(id))
}
