import { NextResponse } from "next/server"

import { cachedLruGzipJson } from "@/lib/cached-json-response"
import { getCollectionOverviewData } from "@/lib/data-backend"

const TTL_MS = 600_000
const MAX_ENTRIES = 32

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const id = searchParams.get("id")?.trim()

  if (!id) {
    return NextResponse.json({ error: "Missing collection id" }, { status: 400 })
  }

  return cachedLruGzipJson(
    request,
    `collection-overview:${id}`,
    () => getCollectionOverviewData(id),
    {
      ttlMs: TTL_MS,
      maxEntries: MAX_ENTRIES,
      onEmpty: () => NextResponse.json({ error: "Collection not found" }, { status: 404 }),
    },
  )
}
