import { gzipJson } from "@/lib/cached-json-response"
import { getBenchmarkField } from "@/lib/glance"

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const id = params.get("id")
  if (!id) return Response.json({ error: "id is required" }, { status: 400 })
  return gzipJson(
    request,
    await getBenchmarkField(
      id,
      params.get("keep"),
      params.get("metric")?.trim() || null,
      params.get("slice")?.trim() || null,
    ),
  )
}
