import { NextResponse } from "next/server"

import { cachedLruGzipJson } from "@/lib/cached-json-response"
import { getModelSummaryById } from "@/lib/data-backend"

const TTL_MS = 600_000
const MAX_ENTRIES = 64

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const id = searchParams.get("id")

  if (!id) {
    return NextResponse.json({ error: "Missing model id" }, { status: 400 })
  }

  return cachedLruGzipJson(
    request,
    `model-summary:${id}`,
    () => getModelSummaryById(id),
    {
      ttlMs: TTL_MS,
      maxEntries: MAX_ENTRIES,
      onEmpty: () => NextResponse.json({ error: "Model not found" }, { status: 404 }),
    },
  )
}
