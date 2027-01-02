import type {
  BackendManifestStatus,
  ComparisonIndex,
  CorpusAggregates,
  EvalHierarchy,
  OrgMetadata,
  PeerRanksMap,
} from "@/lib/backend-artifacts"
import type { BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import type { HFEvalDetail } from "@/lib/hf-data"
import type {
  BenchmarkCard,
  BenchmarkEvalListItem,
  BenchmarkEvalSummary,
  MergedBenchmarkSummary,
  ModelEvaluationSummary,
} from "@/lib/eval-processing"
import type { BenchmarkAuditWithSource } from "@/lib/benchmark-audits"
import type { CollectionIndexEntry } from "@/lib/collections"
import type { EvaluatorGroup } from "@/lib/evaluators"
import { isMergedBenchmarkSummary, mergedSummaryToEvalSummary } from "@/lib/merged-adapter"
import { parseJsonWithBounds } from "@/lib/json-bounds"
import type { BenchmarkIndexPayload } from "@/lib/benchmark-index"

export interface EvalListResponse {
  evals: BenchmarkEvalListItem[]
  totalModels: number
}

export interface DeveloperListItem {
  developer: string
  route_id: string
  model_count: number
  benchmark_count: number
  evaluation_count: number
  popular_evals: Array<{
    benchmark: string
    model_count: number
  }>
}

export interface DeveloperSummaryResponse {
  developer: string
  route_id: string
  model_count: number
  benchmark_count: number
  evaluation_count: number
  popular_evals: Array<{
    benchmark: string
    model_count: number
  }>
  models: BenchmarkEvaluationCardData[]
}

export interface ModelCardsLitePayload {
  models: BenchmarkEvaluationCardData[]
  // Shared table for each model's `benchmark_ids`.
  benchmark_names: string[]
}

// In-memory client-side promise/TTL cache so SPA navigations across /models,
// /evals, and detail pages reuse already-parsed index and detail payloads
// without re-fetching or re-running `parseJsonWithBounds` on the main thread.
const INDEX_CACHE_TTL_MS = 5 * 60_000
const DETAIL_CACHE_TTL_MS = 2 * 60_000
const MAX_DETAIL_CACHE_ENTRIES = 32

type ClientCacheEntry<T = unknown> = {
  at: number
  ttlMs: number
  promise: Promise<T>
  resolved?: boolean
}

const indexCache = new Map<string, ClientCacheEntry>()
const detailCache = new Map<string, ClientCacheEntry>()

function getCachedOrFetch<T>(
  store: Map<string, ClientCacheEntry>,
  key: string,
  ttlMs: number,
  loader: () => Promise<T>,
  maxEntries?: number,
): Promise<T> {
  const now = Date.now()
  const hit = store.get(key)
  if (hit && now - hit.at < hit.ttlMs) {
    if (maxEntries != null) {
      store.delete(key)
      store.set(key, hit)
    }
    return hit.promise as Promise<T>
  }

  const entry: ClientCacheEntry<T> = {
    at: now,
    ttlMs,
    promise: loader(),
  }
  store.delete(key)
  store.set(key, entry)

  if (maxEntries != null) {
    while (store.size > maxEntries) {
      const oldest = store.keys().next().value
      if (oldest === undefined) break
      store.delete(oldest)
    }
  }

  entry.promise.then(
    () => {
      entry.resolved = true
    },
    () => {
      if (store.get(key) === entry) store.delete(key)
    },
  )

  return entry.promise
}

/** Clear all client-side in-memory API caches (useful in tests or hard reloads). */
export function clearClientDataCache(): void {
  indexCache.clear()
  detailCache.clear()
}

async function fetchJson<T>(input: string, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init)

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`)
  }

  // Producer-shaped payloads carry infinite registry bounds as "Infinity";
  // the same reviver the server-side readers use restores them.
  return parseJsonWithBounds<T>(await response.text())
}

export function fetchModelCards() {
  return getCachedOrFetch(indexCache, "model-cards-lite-v2", INDEX_CACHE_TTL_MS, () =>
    fetchJson<ModelCardsLitePayload>("/api/model-cards-lite/v2"),
  )
}

export function fetchBenchmarkIndex() {
  return getCachedOrFetch(indexCache, "benchmark-index", INDEX_CACHE_TTL_MS, () =>
    fetchJson<BenchmarkIndexPayload>("/api/benchmark-index"),
  )
}

export function fetchBenchmarkAudits() {
  return getCachedOrFetch(indexCache, "benchmark-audits", INDEX_CACHE_TTL_MS, () =>
    fetchJson<Record<string, BenchmarkAuditWithSource[]>>("/api/benchmark-audits"),
  )
}

export function fetchEvaluatorBenchmarkIndex(slug: string) {
  return getCachedOrFetch(indexCache, `benchmark-index:evaluator:${slug}`, INDEX_CACHE_TTL_MS, () =>
    fetchJson<BenchmarkIndexPayload>(`/api/benchmark-index?evaluator=${encodeURIComponent(slug)}`),
  )
}

export function fetchEvalList() {
  return getCachedOrFetch(indexCache, "eval-list-lite", INDEX_CACHE_TTL_MS, () =>
    fetchJson<EvalListResponse>("/api/eval-list-lite"),
  )
}

export function fetchEvaluators(opts?: { verifiedOnly?: boolean }) {
  const verifiedOnly = Boolean(opts?.verifiedOnly)
  const key = verifiedOnly ? "evaluators:verified" : "evaluators:all"
  const url = verifiedOnly ? "/api/evaluators?verifiedOnly=1" : "/api/evaluators"
  return getCachedOrFetch(indexCache, key, INDEX_CACHE_TTL_MS, () =>
    fetchJson<EvaluatorGroup[]>(url),
  )
}

export function fetchCollectionIndex() {
  return getCachedOrFetch(indexCache, "collections-index", INDEX_CACHE_TTL_MS, () =>
    fetchJson<CollectionIndexEntry[]>("/api/collections"),
  )
}

export function fetchModelSummary(
  modelId: string,
  options?: { signal?: AbortSignal },
) {
  const cacheKey = `model-summary:${modelId}`
  const url = `/api/model-summary?id=${encodeURIComponent(modelId)}`
  const signal = options?.signal

  // If we already have a resolved, unexpired cached entry and the caller
  // hasn't aborted, return it immediately without starting a network call.
  const now = Date.now()
  const hit = detailCache.get(cacheKey)
  if (hit && hit.resolved && now - hit.at < hit.ttlMs && !signal?.aborted) {
    detailCache.delete(cacheKey)
    detailCache.set(cacheKey, hit)
    return hit.promise as Promise<ModelEvaluationSummary>
  }

  if (!signal) {
    return getCachedOrFetch(
      detailCache,
      cacheKey,
      DETAIL_CACHE_TTL_MS,
      () => fetchJson<ModelEvaluationSummary>(url),
      MAX_DETAIL_CACHE_ENTRIES,
    )
  }

  // With an AbortSignal, run unshared so cancelling one modal/navigation never
  // aborts another caller, and populate the cache once resolved.
  const promise = fetchJson<ModelEvaluationSummary>(url, { signal })
  promise.then(
    () => {
      detailCache.delete(cacheKey)
      detailCache.set(cacheKey, {
        at: Date.now(),
        ttlMs: DETAIL_CACHE_TTL_MS,
        promise,
        resolved: true,
      })
      while (detailCache.size > MAX_DETAIL_CACHE_ENTRIES) {
        const oldest = detailCache.keys().next().value
        if (oldest === undefined) break
        detailCache.delete(oldest)
      }
    },
    () => {},
  )
  return promise
}

export function fetchEvalSummary(evalId: string) {
  // Single-segment (merged benchmark) ids come back as the discriminated
  // `{ merged: true, ... }` payload; adapt it to the BenchmarkEvalSummary
  // shape so legacy consumers (embeds especially) render without their
  // own wiring. Two-segment ids pass through byte-identical.
  return getCachedOrFetch(
    detailCache,
    `eval-summary:${evalId}`,
    DETAIL_CACHE_TTL_MS,
    () =>
      fetchJson<BenchmarkEvalSummary | MergedBenchmarkSummary>(
        `/api/eval-summary?id=${encodeURIComponent(evalId)}`,
      ).then((payload) =>
        isMergedBenchmarkSummary(payload) ? mergedSummaryToEvalSummary(payload) : payload,
      ),
    MAX_DETAIL_CACHE_ENTRIES,
  )
}

/**
 * Raw merged-benchmark payload for the merged detail page
 * (merged-benchmark-view spec F1). `metricId`/`sliceId` re-query the
 * observation table server-side. A non-merged payload comes back when
 * the snapshot predates merged_evals_view — callers should treat that
 * as "no merged page".
 *
 * `signal` is worth passing: this payload is every source's rows for the
 * whole benchmark and runs to megabytes on a well-covered one, so a
 * caller that navigates away should stop the transfer rather than just
 * drop the result.
 */
export function fetchMergedBenchmarkSummary(
  benchmarkId: string,
  query: { metricId?: string; sliceId?: string; signal?: AbortSignal } = {},
) {
  const params = new URLSearchParams({ id: benchmarkId })
  if (query.metricId) params.set("metric", query.metricId)
  if (query.sliceId) params.set("slice", query.sliceId)
  const url = `/api/eval-summary?${params.toString()}`
  const cacheKey = `merged-eval-summary:${params.toString()}`

  // If we already have a resolved cached entry and the caller hasn't aborted,
  // return it immediately without starting another network transfer.
  const now = Date.now()
  const hit = detailCache.get(cacheKey)
  if (hit && hit.resolved && now - hit.at < hit.ttlMs && !query.signal?.aborted) {
    detailCache.delete(cacheKey)
    detailCache.set(cacheKey, hit)
    return hit.promise as Promise<MergedBenchmarkSummary | BenchmarkEvalSummary | { error: string }>
  }

  if (!query.signal) {
    return getCachedOrFetch(
      detailCache,
      cacheKey,
      DETAIL_CACHE_TTL_MS,
      () => fetchJson<MergedBenchmarkSummary | BenchmarkEvalSummary | { error: string }>(url),
      MAX_DETAIL_CACHE_ENTRIES,
    )
  }

  // With an AbortSignal, run unshared so cancelling one navigation never
  // aborts another caller, and populate the cache once resolved.
  const promise = fetchJson<MergedBenchmarkSummary | BenchmarkEvalSummary | { error: string }>(
    url,
    { signal: query.signal },
  )
  promise.then(
    () => {
      detailCache.delete(cacheKey)
      detailCache.set(cacheKey, {
        at: Date.now(),
        ttlMs: DETAIL_CACHE_TTL_MS,
        promise,
        resolved: true,
      })
      while (detailCache.size > MAX_DETAIL_CACHE_ENTRIES) {
        const oldest = detailCache.keys().next().value
        if (oldest === undefined) break
        detailCache.delete(oldest)
      }
    },
    () => {},
  )
  return promise
}

/**
 * Trajectory panels for protocol-varied collection pages.
 * Resolves to null on 404 / any failure — absence means the page renders
 * without the Trajectories section, exactly as before.
 */
export function fetchEvalTrajectories(evalId: string) {
  return getCachedOrFetch(
    detailCache,
    `eval-trajectories:${evalId}`,
    DETAIL_CACHE_TTL_MS,
    () =>
      fetchJson<import("@/lib/collection-trajectories").EvalTrajectoriesPayload>(
        `/api/eval-trajectories?id=${encodeURIComponent(evalId)}`,
      ).catch(() => null),
    MAX_DETAIL_CACHE_ENTRIES,
  )
}

export function fetchEvalDetail(evalId: string) {
  return getCachedOrFetch(
    detailCache,
    `eval-detail:${evalId}`,
    DETAIL_CACHE_TTL_MS,
    () => fetchJson<HFEvalDetail>(`/api/eval-detail?id=${encodeURIComponent(evalId)}`),
    MAX_DETAIL_CACHE_ENTRIES,
  )
}

export function fetchDevelopers() {
  return getCachedOrFetch(indexCache, "developers", INDEX_CACHE_TTL_MS, () =>
    fetchJson<DeveloperListItem[]>("/api/developers"),
  )
}

export function fetchDeveloperSummary(developerId: string) {
  return getCachedOrFetch(
    detailCache,
    `developer-summary:${developerId}`,
    DETAIL_CACHE_TTL_MS,
    () =>
      fetchJson<DeveloperSummaryResponse>(
        `/api/developer-summary?id=${encodeURIComponent(developerId)}`,
      ),
    MAX_DETAIL_CACHE_ENTRIES,
  )
}

export function fetchBenchmarkMetadata() {
  return getCachedOrFetch(indexCache, "benchmark-metadata", INDEX_CACHE_TTL_MS, () =>
    fetchJson<Record<string, BenchmarkCard>>("/api/benchmark-metadata"),
  )
}

export function fetchBackendManifest() {
  return fetchJson<BackendManifestStatus>("/api/backend-manifest")
}

export function fetchEvalHierarchy() {
  return getCachedOrFetch(indexCache, "eval-hierarchy", INDEX_CACHE_TTL_MS, () =>
    fetchJson<EvalHierarchy>("/api/eval-hierarchy"),
  )
}

/** The comparison index sliced to what one model page reads. */
export function fetchComparisonIndexForModel(modelRouteId: string) {
  return getCachedOrFetch(
    detailCache,
    `comparison-index:model:${modelRouteId}`,
    DETAIL_CACHE_TTL_MS,
    () => fetchJson<ComparisonIndex>(`/api/comparison-index?model=${encodeURIComponent(modelRouteId)}`),
    MAX_DETAIL_CACHE_ENTRIES,
  )
}

/** Full leaderboards for exactly these evals. */
export function fetchComparisonIndexForEvals(evaluationIds: string[]) {
  const ids = [...new Set(evaluationIds)].sort()
  return getCachedOrFetch(
    detailCache,
    `comparison-index:evals:${ids.join(",")}`,
    DETAIL_CACHE_TTL_MS,
    () => fetchJson<ComparisonIndex>(`/api/comparison-index?evals=${ids.map(encodeURIComponent).join(",")}`),
    MAX_DETAIL_CACHE_ENTRIES,
  )
}

export function fetchCorpusAggregates() {
  return getCachedOrFetch(indexCache, "corpus-aggregates", INDEX_CACHE_TTL_MS, () =>
    fetchJson<CorpusAggregates>("/api/corpus-aggregates"),
  )
}

export function fetchPeerRanks() {
  return getCachedOrFetch(indexCache, "peer-ranks", INDEX_CACHE_TTL_MS, () =>
    fetchJson<PeerRanksMap>("/api/peer-ranks"),
  )
}

export function fetchOrganizations() {
  return getCachedOrFetch(indexCache, "org-metadata", INDEX_CACHE_TTL_MS, () =>
    fetchJson<Record<string, OrgMetadata>>("/api/org-metadata"),
  )
}
