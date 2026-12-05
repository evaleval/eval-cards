import "server-only"

import { createHash } from "node:crypto"
import { gunzip, gzip } from "node:zlib"
import { promisify } from "node:util"

import { stringifyJsonWithBounds } from "@/lib/json-bounds"

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

// These index and detail payloads can be large (model-cards-lite, eval-summary
// up to ~18 MB uncompressed, comparison-index slices up to ~13 MB). Memoising
// the serialized, gzipped bytes per process with a TTL means:
//   - payloads are computed once per TTL window (not per request),
//   - clients download the gzipped form (~10–15x smaller) with an ETag for
//     sub-millisecond conditional 304s on repeat visits, and
//   - parameterized detail endpoints stay bounded in memory via an LRU capped
//     by entry count and by retained bytes (and drop the uncompressed Buffer
//     for large entries to avoid 10x RAM).

const MAX_RAW_BUFFER_BYTES = 256 * 1024
const DEFAULT_LRU_MAX_ENTRIES = 64
// Typical slices are 0.07-0.7 MB gzipped (eval/model summaries, median
// comparison slice 0.5 MB), so 64 of them fit; the 3-4 MB comparison slices
// of heavily evaluated models would otherwise hold about 200 MB.
const DEFAULT_LRU_MAX_BYTES = 64 * 1024 * 1024
const DEFAULT_TTL_MS = 600_000

type Entry = { gz: Buffer; raw: Buffer | null; etag: string }

type CacheSlot = {
  at: number
  entry?: Entry
  promise: Promise<Entry | null>
}

const inflight = new Map<string, CacheSlot>()
const lruCache = new Map<string, CacheSlot>()
let lruBytes = 0

function entryBytes(entry: Entry): number {
  return entry.gz.byteLength + (entry.raw?.byteLength ?? 0)
}

function deleteLru(key: string): void {
  const slot = lruCache.get(key)
  if (!slot) return
  lruCache.delete(key)
  if (slot.entry) lruBytes -= entryBytes(slot.entry)
}

// Oldest first; byte pressure only evicts resolved entries, since an
// in-flight slot holds no bytes yet.
function evictLru(maxEntries: number, maxBytes: number): void {
  for (const [key, slot] of lruCache) {
    if (lruCache.size <= maxEntries && lruBytes <= maxBytes) break
    if (lruCache.size > maxEntries || slot.entry) deleteLru(key)
  }
}

const CACHE_CONTROL = "public, max-age=600, stale-while-revalidate=3600"

function currentSnapshotNamespace(): string {
  return (
    process.env.SNAPSHOT_URL?.trim() ||
    process.env.HF_DATA_LOCAL_DIR?.trim() ||
    ""
  )
}

function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false
  const trimmed = ifNoneMatch.trim()
  if (trimmed === "*") return true
  for (const part of trimmed.split(",")) {
    const candidate = part.trim().replace(/^W\//, "")
    if (candidate === etag) return true
  }
  return false
}

async function buildEntry(data: unknown): Promise<Entry> {
  // Bound wire form: a bare JSON.stringify would turn a revived infinite
  // registry bound into null on its way to the browser.
  const raw = Buffer.from(stringifyJsonWithBounds(data))
  const gz = await gzipAsync(raw)
  const etag = `"${createHash("sha1").update(raw).digest("hex").slice(0, 27)}"`
  return {
    gz,
    raw: raw.byteLength <= MAX_RAW_BUFFER_BYTES ? raw : null,
    etag,
  }
}

async function produceEntry(
  producer: () => Promise<unknown>,
  allowEmpty: boolean,
): Promise<Entry | null> {
  const data = await producer()
  if (allowEmpty && data == null) return null
  return buildEntry(data)
}

function notModifiedResponse(etag: string, cacheControl: string): Response {
  return new Response(null, {
    status: 304,
    headers: { etag, "cache-control": cacheControl },
  })
}

async function respond(
  request: Request,
  entry: Entry,
  cacheControl = CACHE_CONTROL,
): Promise<Response> {
  if (etagMatches(request.headers.get("if-none-match"), entry.etag)) {
    return notModifiedResponse(entry.etag, cacheControl)
  }

  const acceptsGzip = (request.headers.get("accept-encoding") ?? "").includes("gzip")
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": cacheControl,
    etag: entry.etag,
    vary: "Accept-Encoding",
  }
  if (acceptsGzip) headers["content-encoding"] = "gzip"

  const buf = acceptsGzip ? entry.gz : (entry.raw ?? (await gunzipAsync(entry.gz)))
  // Hand the Response the raw bytes. A Node Buffer is a valid body at
  // runtime (undici), but its generic type isn't assignable to BodyInit, so
  // cast through unknown.
  return new Response(buf as unknown as BodyInit, { headers })
}

/**
 * Build (or reuse a cached) gzipped JSON response for `key`, recomputing at
 * most once per `ttlMs`. Honors If-None-Match (304 before compute on cache hit)
 * and Accept-Encoding (falls back to identity when gzip is not accepted).
 */
export async function cachedGzipJson(
  request: Request,
  key: string,
  ttlMs: number,
  producer: () => Promise<unknown>,
): Promise<Response> {
  const fullKey = `${currentSnapshotNamespace()}\0${key}`
  const now = Date.now()
  const hit = inflight.get(fullKey)

  if (hit && now - hit.at < ttlMs) {
    if (hit.entry && etagMatches(request.headers.get("if-none-match"), hit.entry.etag)) {
      return notModifiedResponse(hit.entry.etag, CACHE_CONTROL)
    }
    const entry = await hit.promise
    if (entry) return respond(request, entry)
  }

  const slot: CacheSlot = {
    at: now,
    promise: produceEntry(producer, false),
  }
  inflight.set(fullKey, slot)
  slot.promise.then(
    (entry) => {
      if (entry) slot.entry = entry
    },
    () => {
      if (inflight.get(fullKey) === slot) inflight.delete(fullKey)
    },
  )

  const entry = await slot.promise
  return respond(request, entry!)
}

export interface CachedLruOptions {
  /** Maximum cached entries across parameterized routes (default 64). */
  maxEntries?: number
  /** Maximum retained gzip + raw bytes across parameterized routes (default 64 MiB). */
  maxBytes?: number
  /** Time-to-live in milliseconds (default 600_000 / 10 min). */
  ttlMs?: number
  /** Cache-Control header value. */
  cacheControl?: string
  /** Optional snapshot key override; defaults to current SNAPSHOT_URL / local dir. */
  snapshotKey?: string
  /** If set and producer resolves to null/undefined, evict and return this Response. */
  onEmpty?: () => Response
}

/**
 * Bounded-LRU variant of `cachedGzipJson` for parameterized endpoints
 * (`/api/eval-summary`, `/api/model-summary`, `/api/comparison-index`, etc.).
 *
 * Keyed by `snapshot + route/query`, caps memory via LRU eviction, checks
 * `If-None-Match` against the cached ETag *before* computing on hits, and
 * evicts rejected or empty (`onEmpty`) results so misses are never pinned.
 */
export async function cachedLruGzipJson(
  request: Request,
  key: string,
  producer: () => Promise<unknown>,
  options: CachedLruOptions = {},
): Promise<Response> {
  const maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_LRU_MAX_ENTRIES)
  const maxBytes = options.maxBytes ?? DEFAULT_LRU_MAX_BYTES
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  const cacheControl = options.cacheControl ?? CACHE_CONTROL
  const snapshotKey = options.snapshotKey ?? currentSnapshotNamespace()
  const fullKey = `${snapshotKey}\0${key}`
  const now = Date.now()

  const hit = lruCache.get(fullKey)
  if (hit && now - hit.at < ttlMs) {
    // Refresh LRU recency.
    lruCache.delete(fullKey)
    lruCache.set(fullKey, hit)

    // Fast path: check If-None-Match synchronously against resolved cached ETag.
    if (hit.entry && etagMatches(request.headers.get("if-none-match"), hit.entry.etag)) {
      return notModifiedResponse(hit.entry.etag, cacheControl)
    }

    const entry = await hit.promise
    if (entry) return respond(request, entry, cacheControl)
    if (options.onEmpty) return options.onEmpty()
  }

  const allowEmpty = Boolean(options.onEmpty)
  const slot: CacheSlot = {
    at: now,
    promise: produceEntry(producer, allowEmpty),
  }
  deleteLru(fullKey)
  lruCache.set(fullKey, slot)
  evictLru(maxEntries, maxBytes)

  slot.promise.then(
    (entry) => {
      if (entry) {
        slot.entry = entry
        if (lruCache.get(fullKey) === slot) {
          lruBytes += entryBytes(entry)
          evictLru(maxEntries, maxBytes)
        }
      } else if (lruCache.get(fullKey) === slot) {
        lruCache.delete(fullKey)
      }
    },
    () => {
      if (lruCache.get(fullKey) === slot) lruCache.delete(fullKey)
    },
  )

  const entry = await slot.promise
  if (!entry) {
    return options.onEmpty ? options.onEmpty() : respond(request, await buildEntry(null), cacheControl)
  }
  return respond(request, entry, cacheControl)
}

/** The same gzip / ETag response for a payload built per request, without
 *  the per-process memo. */
export async function gzipJson(request: Request, data: unknown): Promise<Response> {
  return respond(request, await buildEntry(data))
}

/** Test-only helper to clear in-process response caches between test cases. */
export function clearCachedGzipResponsesForTesting(): void {
  inflight.clear()
  lruCache.clear()
  lruBytes = 0
}
