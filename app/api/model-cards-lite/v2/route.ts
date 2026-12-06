import { getModelCardsLite } from "@/lib/data-backend"
import { cachedGzipJson } from "@/lib/cached-json-response"

// 10-minute in-process TTL; warm-startup-cache primes this at boot so the
// first real visit to /models gets the cached, gzipped payload.
const TTL_MS = 600_000

// Per-model `benchmark_names` (used by /models search) are sent as indices
// into one shared, sorted name table, which costs about half the extra gzip
// bytes of inline names.
async function getModelCardsLitePayload() {
  const cards = await getModelCardsLite()
  const names = Array.from(
    new Set(cards.flatMap((card) => (card.benchmark_names ?? []).filter((name) => typeof name === "string"))),
  ).sort()
  const index = new Map(names.map((name, i) => [name, i]))
  const models = cards.map(({ benchmark_names, ...card }) => ({
    ...card,
    benchmark_ids: (benchmark_names ?? []).flatMap((name) => index.get(name) ?? []),
  }))
  return { models, benchmark_names: names }
}

export async function GET(request: Request) {
  return cachedGzipJson(request, "model-cards-lite-v2", TTL_MS, getModelCardsLitePayload)
}
