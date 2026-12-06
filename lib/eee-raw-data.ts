/**
 * Every Eval Ever (EEE) raw data & provenance URL resolver.
 *
 * Pure, client-safe helpers that extract verified, deduplicated raw data URLs
 * for both Model pages (`ModelEvaluationSummary`) and Evaluation / Leaderboard
 * pages (`BenchmarkEvalSummary` or `MergedBenchmarkSummary`).
 *
 * URLs are grouped into three clear provenance tiers:
 *   1. `eee`      — Every Eval Ever (EEE) dataset files (raw `evaleval/EEE_datastore`
 *                   record JSONs, processed `evaleval/card_backend` record JSONs,
 *                   instance-level evaluation files, and the canonical EEE datastore).
 *   2. `api`      — Evaluation Cards snapshot & API (direct `/api/model-summary` or
 *                   `/api/eval-summary` JSON endpoints, constituent per-source API
 *                   endpoints for merged benchmarks, Auto-BenchmarkCards files, and
 *                   the `evaleval/card_backend` snapshot dataset).
 *   3. `upstream` — Upstream source pages (papers, leaderboards, evaluation reports,
 *                   benchmark Hugging Face datasets, curated studies, and evaluator
 *                   organization links).
 *
 * Never fabricates unverified file paths: every record/file link comes directly
 * from structured payload provenance fields or canonical EvalEval repositories.
 */

import { AUTO_BENCHMARKCARDS_DATASET_URL } from "@/lib/benchmark-metadata-utils"
import type {
  BenchmarkEvaluation,
  ModelEvaluationSummary,
  ModelVariantSummary,
  SourceData,
  SourceMetadata,
} from "@/lib/benchmark-schema"
import type {
  BenchmarkEvalSummary,
  MergedBenchmarkSummary,
  MergedObservationRow,
  ModelResultForBenchmark,
} from "@/lib/eval-processing"
import { isMergedBenchmarkSummary } from "@/lib/merged-adapter"
import { routeIdFromSegments } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Verified canonical EvalEval / EEE repository URLs
// ---------------------------------------------------------------------------

export const EEE_DATASTORE_REPO = "evaleval/EEE_datastore"
export const EEE_DATASTORE_URL = `https://huggingface.co/datasets/${EEE_DATASTORE_REPO}`
export const EEE_SCHEMA_REPO_URL = "https://github.com/evaleval/every_eval_ever"
export const EEE_HOME_URL = "https://evalevalai.com/every_eval_ever/"
export const CARD_BACKEND_REPO = "evaleval/card_backend"
export const CARD_BACKEND_DATASET_URL = `https://huggingface.co/datasets/${CARD_BACKEND_REPO}`

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type RawDataLinkGroupId = "eee" | "api" | "upstream"

export type RawDataLinkKind =
  | "eee_record"
  | "card_backend_record"
  | "instance_data"
  | "eee_datastore"
  | "api_json"
  | "api_source_json"
  | "benchmark_card"
  | "card_backend_dataset"
  | "upstream_source"
  | "upstream_study"
  | "upstream_dataset"
  | "upstream_org"

export interface RawDataLink {
  /** Verified http(s) URL or root-relative `/api/...` URL. */
  url: string
  /** Optional direct raw-file download URL (e.g. HF `/resolve/<ref>/...` sibling). */
  rawUrl?: string
  /** Optional browser viewer URL (e.g. HF `/blob/<ref>/...` sibling). */
  viewerUrl?: string
  /** Clean file name when this link points directly to a file (e.g. `5a15...json`). */
  fileName?: string
  /** Repo-relative file path when this link points to an HF dataset file. */
  filePath?: string
  /** True when the URL resolves directly to a `.json` or `.jsonl` file. */
  isDirectJson?: boolean
  /** Concise human-readable label (filename, source title, dataset, or endpoint). */
  label: string
  /** Secondary context line (repo slug, host, or constituent source). */
  subtitle?: string
  /** Provenance category group. */
  group: RawDataLinkGroupId
  /** Specific link classification used for ordering and badges. */
  kind: RawDataLinkKind
  /** Short badge label rendered alongside the link. */
  badge: string
  /** Distinct benchmark or model names linked to this URL (sorted). */
  benchmarks: string[]
  /** Distinct evaluator/source names linked to this URL (sorted). */
  sources: string[]
  /** Number of distinct evaluation observations referencing this URL. */
  resultCount: number
}

export interface RawDataLinkGroup {
  id: RawDataLinkGroupId
  title: string
  description: string
  links: RawDataLink[]
}

export interface RawDataCollection {
  entityKind: "model" | "eval"
  entityName: string
  entityId: string
  /** Direct Evaluation Cards JSON API URL for this entity. */
  apiJsonUrl: string
  /** True when collected from a merged multi-source benchmark view. */
  isMerged?: boolean
  /** Count of direct EEE record / pipeline JSON / instance-level file links. */
  eeeFileCount: number
  /** Count of raw `evaleval/EEE_datastore` (or explicit `eee_record_url`) direct file links. */
  eeeRecordCount: number
  /** Sources present on this page that lacked row-level direct `.json` URLs in `EEE_datastore`. */
  unlinkedEeeSources?: string[]
  /** Total deduplicated URLs across all groups. */
  totalLinks: number
  /** Ordered non-empty groups: `eee` → `api` → `upstream`. */
  groups: RawDataLinkGroup[]
}

export interface ConstituentSourceHint {
  evaluation_id?: string | null
  composite_slug?: string
  composite_display_name?: string
  slug?: string
  name?: string
  models?: number
  models_count?: number
  /** Optional EvalDetail page href such as `/evals/helm_classic/truthfulqa`. */
  href?: string
}

export interface RawDataCollectOptions {
  /** Optional site origin (e.g. `window.location.origin`) to qualify `/api/...` links. */
  origin?: string
  /** Optional active variant on a model page to scope collected links. */
  variant?: ModelVariantSummary | null
  /** Optional raw `MergedBenchmarkSummary` alongside an adapted `BenchmarkEvalSummary`. */
  mergedSummary?: MergedBenchmarkSummary | null
  /** Optional constituent sources (accepts `EvalDetail`'s `mergedSources` or `source_options.sources`). */
  constituentSources?: ReadonlyArray<ConstituentSourceHint>
  /** Optional active metric query param for merged eval API URLs. */
  selectedMetricId?: string | null
  /** Optional active slice query param for merged eval API URLs. */
  selectedSliceId?: string | null
}

/**
 * Structural extension for `BenchmarkEvaluation` / `MergedObservationRow`
 * payloads that carry row-level EEE / card_backend provenance URLs (already
 * present in legacy HF JSON fixtures and `eval_results_view`, and consumed
 * automatically once projected onto model/merged API payloads).
 */
type EvaluationWithProvenance = BenchmarkEvaluation & {
  eee_record_url?: string | null
  source_record_url?: string | null
  detailed_evaluation_results?: string | null
}

type ObservationWithProvenance = MergedObservationRow & {
  eee_record_url?: string | null
  source_record_url?: string | null
  detailed_evaluation_results_url?: string | null
}

// ---------------------------------------------------------------------------
// Group metadata & priority ordering
// ---------------------------------------------------------------------------

const GROUP_META: Record<RawDataLinkGroupId, { title: string; description: string }> = {
  eee: {
    title: "Every Eval Ever (EEE) dataset files",
    description:
      "Raw structured evaluation records, processed EEE pipeline JSONs, and instance-level result files.",
  },
  api: {
    title: "Evaluation Cards snapshot & API",
    description:
      "Direct machine-readable JSON endpoints for this page and the Evaluation Cards warehouse dataset.",
  },
  upstream: {
    title: "Upstream source pages",
    description:
      "Original papers, leaderboards, evaluation datasets, and publisher pages cited by these results.",
  },
}

const KIND_PRIORITY: Record<RawDataLinkKind, number> = {
  eee_record: 1,
  card_backend_record: 2,
  instance_data: 3,
  eee_datastore: 4,
  api_json: 10,
  api_source_json: 11,
  benchmark_card: 12,
  card_backend_dataset: 13,
  upstream_source: 20,
  upstream_study: 21,
  upstream_dataset: 22,
  upstream_org: 23,
}

const KIND_BADGE: Record<RawDataLinkKind, string> = {
  eee_record: "EEE JSON",
  card_backend_record: "Pipeline JSON",
  instance_data: "Instance Data",
  eee_datastore: "EEE Datastore",
  api_json: "JSON API",
  api_source_json: "Source API",
  benchmark_card: "Benchmark Card",
  card_backend_dataset: "HF Snapshot",
  upstream_source: "Source",
  upstream_study: "Study",
  upstream_dataset: "Dataset",
  upstream_org: "Evaluator",
}

// ---------------------------------------------------------------------------
// URL validation & Hugging Face helpers
// ---------------------------------------------------------------------------

export interface HfDatasetFileInfo {
  repoSlug: string
  ref: string
  filePath: string
  fileName: string
  viewerUrl: string
  rawUrl: string
}

const HF_DATASET_FILE_RE =
  /^https:\/\/huggingface\.co\/datasets\/([^/]+\/[^/]+)\/(resolve|raw|blob)\/([^/]+)\/(.+)$/

const HF_DATASET_TREE_RE =
  /^https:\/\/huggingface\.co\/datasets\/([^/]+\/[^/]+)\/tree\/([^/]+)(?:\/(.*))?$/

/** True when a URL points to an HF dataset directory (`/tree/<ref>/...`) rather than a file. */
export function isHfDatasetDirectoryUrl(url: string): boolean {
  return HF_DATASET_TREE_RE.test(url)
}

/** True when a URL resolves directly to a `.json` or `.jsonl` file (never a directory). */
export function isDirectJsonUrl(url: string): boolean {
  if (isHfDatasetDirectoryUrl(url)) return false
  try {
    const pathname = new URL(url).pathname.toLowerCase()
    return pathname.endsWith(".json") || pathname.endsWith(".jsonl")
  } catch {
    return false
  }
}

/**
 * Validate and normalize an external `http(s)` URL. Rejects relative paths,
 * non-http(s) schemes (`javascript:`, `file:`, `data:`), and malformed hosts.
 */
export function normalizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 4096) return null
  if (!/^https?:\/\//i.test(trimmed)) return null

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
    const host = parsed.hostname
    if (!host || (!host.includes(".") && host !== "localhost")) return null
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Convert a Hugging Face dataset slug (`org/dataset`) or full HF URL into a
 * verified `https://huggingface.co/datasets/<org>/<dataset>` URL.
 */
export function normalizeHfDatasetUrl(hfRepo: unknown): string | null {
  if (typeof hfRepo !== "string") return null
  const trimmed = hfRepo.trim().replace(/^\/+|\/+$/g, "")
  if (!trimmed) return null

  if (/^https?:\/\//i.test(trimmed)) {
    return normalizeHttpUrl(trimmed)
  }

  // Reject placeholders or paths with whitespace/traversal.
  if (/\s/.test(trimmed) || trimmed.includes("..")) return null
  const segments = trimmed.split("/").filter(Boolean)
  if (segments.length !== 2) return null
  if (segments.some((seg) => seg === "." || seg === "..")) return null

  return `https://huggingface.co/datasets/${segments[0]}/${segments[1]}`
}

/**
 * Parse a Hugging Face dataset file URL (`/blob/`, `/resolve/`, or `/raw/`)
 * into canonical viewer (`/blob/`) and raw download (`/resolve/`) siblings.
 */
export function parseHfDatasetFileUrl(url: string): HfDatasetFileInfo | null {
  const match = url.match(HF_DATASET_FILE_RE)
  if (!match) return null
  const [, repoSlug, , ref, filePath] = match
  const base = `https://huggingface.co/datasets/${repoSlug}`
  const segments = filePath.split("/").filter(Boolean)
  const fileName = segments[segments.length - 1] || filePath
  return {
    repoSlug,
    ref,
    filePath,
    fileName,
    viewerUrl: `${base}/blob/${ref}/${filePath}`,
    rawUrl: `${base}/resolve/${ref}/${filePath}`,
  }
}

/**
 * Build a verified Auto-BenchmarkCards file URL from `benchmark_card_source_path`,
 * mirroring `components/auto-benchmarkcards-info.tsx`.
 */
export function buildAutoBenchmarkCardUrl(sourcePath?: string | null): string | null {
  if (!sourcePath || typeof sourcePath !== "string") return null
  const trimmed = sourcePath.trim().replace(/^\/+/, "")
  if (!trimmed) return null
  const segments = trimmed.split("/")
  if (!segments.every((seg) => seg && seg !== "." && seg !== "..")) return null
  return `${AUTO_BENCHMARKCARDS_DATASET_URL}/blob/main/${segments.map(encodeURIComponent).join("/")}`
}

/**
 * Resolve a root-relative API path (`/api/...`) against an optional `http(s)` origin.
 */
export function resolveApiUrl(apiPath: string, origin?: string): string {
  const normalizedPath = apiPath.startsWith("/") ? apiPath : `/${apiPath}`
  if (!origin) return normalizedPath
  const validOrigin = normalizeHttpUrl(origin)
  if (!validOrigin) return normalizedPath
  return `${validOrigin.replace(/\/+$/, "")}${normalizedPath}`
}

function isEeeDatastoreUrl(url: string): boolean {
  const lower = url.toLowerCase()
  return (
    lower.includes("huggingface.co/datasets/evaleval/eee_datastore") ||
    lower.includes("github.com/evaleval/every_eval_ever")
  )
}

function isCardBackendUrl(url: string): boolean {
  return url.toLowerCase().includes("huggingface.co/datasets/evaleval/card_backend")
}

function formatHostLabel(url: string): string {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^www\./, "")
    const cleanPath = parsed.pathname.replace(/\/+$/, "")
    if (!cleanPath || cleanPath === "/") return host
    const segments = cleanPath.split("/").filter(Boolean)
    const tail = segments.slice(-2).join("/")
    return tail.length <= 48 ? `${host}/${tail}` : `${host}/…/${segments[segments.length - 1]}`
  } catch {
    return url
  }
}

function urlDedupeKey(url: string): string {
  const hfFile = parseHfDatasetFileUrl(url)
  if (hfFile) {
    return `hf-file:${hfFile.repoSlug.toLowerCase()}/${hfFile.ref}/${hfFile.filePath}`
  }
  if (url.startsWith("/")) {
    return `rel:${url}`
  }
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    const path = parsed.pathname === "/" ? "/" : parsed.pathname.replace(/\/+$/, "")
    return `url:${parsed.protocol}//${host}${path}${parsed.search}`
  } catch {
    return `raw:${url}`
  }
}

function extractEvalIdFromHref(href?: string): string | null {
  if (!href || typeof href !== "string") return null
  const trimmed = href.trim()
  const match = trimmed.match(/^\/evals\/(.+?)(?:[?#].*)?$/)
  if (!match) return null
  const rawPath = match[1].replace(/^\/+|\/+$/g, "")
  if (!rawPath) return null
  return routeIdFromSegments(rawPath)
}

function cleanLabel(value?: string | null): string | undefined {
  if (!value || typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

// ---------------------------------------------------------------------------
// Internal link accumulator with deterministic deduplication
// ---------------------------------------------------------------------------

interface LinkBucket {
  url: string
  rawUrl?: string
  viewerUrl?: string
  fileName?: string
  filePath?: string
  isDirectJson?: boolean
  label: string
  subtitle?: string
  group: RawDataLinkGroupId
  kind: RawDataLinkKind
  badge: string
  benchmarks: Set<string>
  sources: Set<string>
  seenObservations: Set<string>
  fallbackCount: number
}

interface AddLinkInput {
  url: string
  rawUrl?: string
  viewerUrl?: string
  fileName?: string
  filePath?: string
  isDirectJson?: boolean
  label?: string
  subtitle?: string
  group: RawDataLinkGroupId
  kind: RawDataLinkKind
  badge?: string
  benchmark?: string
  source?: string
  sources?: readonly string[]
  observationKey?: string
}

class RawDataAccumulator {
  private buckets = new Map<string, LinkBucket>()

  add(input: AddLinkInput): void {
    const isApiRelative = input.url.startsWith("/api/")
    const normalized = isApiRelative ? input.url : normalizeHttpUrl(input.url)
    if (!normalized) return

    const hfFile = isApiRelative ? null : parseHfDatasetFileUrl(normalized)
    const key = urlDedupeKey(normalized)
    const badge = input.badge ?? KIND_BADGE[input.kind]
    const defaultLabel = hfFile ? hfFile.fileName : isApiRelative ? normalized : formatHostLabel(normalized)
    const defaultSubtitle = hfFile
      ? hfFile.repoSlug
      : isApiRelative
        ? "Evaluation Cards JSON API"
        : (() => {
            try {
              return new URL(normalized).hostname.replace(/^www\./, "")
            } catch {
              return undefined
            }
          })()
    const resolvedFileName = input.fileName ?? hfFile?.fileName
    const resolvedFilePath = input.filePath ?? hfFile?.filePath
    const resolvedIsDirectJson =
      input.isDirectJson ?? (!isApiRelative && isDirectJsonUrl(normalized))

    const existing = this.buckets.get(key)
    if (!existing) {
      const bucket: LinkBucket = {
        url: normalized,
        rawUrl: input.rawUrl ?? hfFile?.rawUrl,
        viewerUrl: input.viewerUrl ?? hfFile?.viewerUrl,
        fileName: resolvedFileName,
        filePath: resolvedFilePath,
        isDirectJson: resolvedIsDirectJson || undefined,
        label: cleanLabel(input.label) ?? defaultLabel,
        subtitle: cleanLabel(input.subtitle) ?? defaultSubtitle,
        group: input.group,
        kind: input.kind,
        badge,
        benchmarks: new Set(),
        sources: new Set(),
        seenObservations: new Set(),
        fallbackCount: 0,
      }
      if (input.benchmark) bucket.benchmarks.add(input.benchmark)
      if (input.source) bucket.sources.add(input.source)
      for (const s of input.sources ?? []) {
        if (s) bucket.sources.add(s)
      }
      if (input.observationKey) bucket.seenObservations.add(input.observationKey)
      else bucket.fallbackCount = 1
      this.buckets.set(key, bucket)
      return
    }

    // Upgrade classification when a higher-priority (more specific) provenance
    // tier references the exact same URL (e.g. eee_record > upstream_source).
    if (KIND_PRIORITY[input.kind] < KIND_PRIORITY[existing.kind]) {
      existing.group = input.group
      existing.kind = input.kind
      existing.badge = badge
      existing.url = normalized
      if (input.label) existing.label = cleanLabel(input.label) ?? existing.label
      if (input.subtitle) existing.subtitle = cleanLabel(input.subtitle) ?? existing.subtitle
    } else if (existing.label === defaultLabel && input.label) {
      existing.label = cleanLabel(input.label) ?? existing.label
    }

    if (hfFile || input.rawUrl || input.viewerUrl) {
      existing.rawUrl = existing.rawUrl ?? input.rawUrl ?? hfFile?.rawUrl
      existing.viewerUrl = existing.viewerUrl ?? input.viewerUrl ?? hfFile?.viewerUrl
    }
    if (resolvedFileName && !existing.fileName) existing.fileName = resolvedFileName
    if (resolvedFilePath && !existing.filePath) existing.filePath = resolvedFilePath
    if (resolvedIsDirectJson) existing.isDirectJson = true
    if (input.benchmark) existing.benchmarks.add(input.benchmark)
    if (input.source) existing.sources.add(input.source)
    for (const s of input.sources ?? []) {
      if (s) existing.sources.add(s)
    }
    if (input.observationKey) existing.seenObservations.add(input.observationKey)
    else if (existing.seenObservations.size === 0 && existing.fallbackCount === 0) {
      existing.fallbackCount = 1
    }
  }

  hasKind(kind: RawDataLinkKind): boolean {
    for (const bucket of this.buckets.values()) {
      if (bucket.kind === kind) return true
    }
    return false
  }

  addRecordUrl(
    rawUrl: string | null | undefined,
    sourceKind: "eee" | "card_backend",
    ctx: { benchmark?: string; source?: string; observationKey?: string },
  ): boolean {
    const normalized = normalizeHttpUrl(rawUrl)
    if (!normalized) return false

    // Directory URLs (`/tree/<ref>/...`) are secondary datastore fallbacks,
    // never promoted as direct `.json` files.
    if (isHfDatasetDirectoryUrl(normalized)) {
      this.add({
        url: normalized,
        label: formatHostLabel(normalized),
        subtitle: "EEE datastore directory (fallback)",
        group: "eee",
        kind: "eee_datastore",
        benchmark: ctx.benchmark,
        source: ctx.source,
        observationKey: ctx.observationKey,
      })
      return false
    }

    const hfFile = parseHfDatasetFileUrl(normalized)
    const isEee = sourceKind === "eee" || isEeeDatastoreUrl(normalized)
    const kind: RawDataLinkKind = isEee ? "eee_record" : "card_backend_record"
    const directJson = isDirectJsonUrl(normalized)
    // Prefer the Hugging Face `/blob/<ref>/...json` viewer URL as the primary
    // direct link for HF dataset files, while preserving `/resolve/<ref>/...json`
    // in `rawUrl` for one-click raw JSON download.
    const primaryUrl = hfFile ? hfFile.viewerUrl : normalized
    const label = hfFile ? hfFile.fileName : formatHostLabel(normalized)
    const subtitle = hfFile
      ? `${hfFile.repoSlug} · ${hfFile.filePath}`
      : isEee
        ? EEE_DATASTORE_REPO
        : isCardBackendUrl(normalized)
          ? CARD_BACKEND_REPO
          : undefined

    this.add({
      url: primaryUrl,
      rawUrl: hfFile?.rawUrl,
      viewerUrl: hfFile?.viewerUrl,
      fileName: hfFile?.fileName,
      filePath: hfFile?.filePath,
      isDirectJson: directJson,
      label,
      subtitle,
      group: "eee",
      kind,
      badge: kind === "eee_record" ? (directJson ? "EEE JSON" : "EEE Record") : undefined,
      benchmark: ctx.benchmark,
      source: ctx.source,
      observationKey: ctx.observationKey,
    })
    return isEee
  }

  addInstanceUrl(
    rawUrl: string | null | undefined,
    ctx: { benchmark?: string; source?: string; observationKey?: string },
  ): void {
    const normalized = normalizeHttpUrl(rawUrl)
    if (!normalized) return
    const hfFile = parseHfDatasetFileUrl(normalized)
    this.add({
      url: normalized,
      label: hfFile ? hfFile.fileName : formatHostLabel(normalized),
      subtitle: hfFile ? `${hfFile.repoSlug} · instance-level results` : "Instance-level evaluation data",
      group: "eee",
      kind: "instance_data",
      benchmark: ctx.benchmark,
      source: ctx.source,
      observationKey: ctx.observationKey,
    })
  }

  addSourceMetadataUrls(
    metadata: SourceMetadata | null | undefined,
    ctx: { benchmark?: string; source?: string; observationKey?: string },
  ): void {
    if (!metadata) return
    const sourceLabel =
      cleanLabel(metadata.source_name) ??
      cleanLabel(metadata.source_organization_name) ??
      ctx.source

    if (metadata.source_url) {
      const normalized = normalizeHttpUrl(metadata.source_url)
      if (normalized) {
        if (isEeeDatastoreUrl(normalized) && parseHfDatasetFileUrl(normalized)) {
          this.addRecordUrl(normalized, "eee", { ...ctx, source: sourceLabel })
        } else {
          this.add({
            url: normalized,
            label: sourceLabel ?? formatHostLabel(normalized),
            subtitle: cleanLabel(metadata.source_organization_name),
            group: "upstream",
            kind: "upstream_source",
            benchmark: ctx.benchmark,
            source: sourceLabel,
            observationKey: ctx.observationKey,
          })
        }
      }
    }

    if (metadata.source_organization_url) {
      const normalized = normalizeHttpUrl(metadata.source_organization_url)
      if (normalized) {
        this.add({
          url: normalized,
          label: cleanLabel(metadata.source_organization_name) ?? formatHostLabel(normalized),
          subtitle: "Evaluator organization",
          group: "upstream",
          kind: "upstream_org",
          benchmark: ctx.benchmark,
          source: sourceLabel,
          observationKey: ctx.observationKey,
        })
      }
    }
  }

  addSourceDataUrls(
    sourceData: string[] | SourceData | null | undefined,
    ctx: { benchmark?: string; source?: string; observationKey?: string },
  ): void {
    if (!sourceData) return
    if (Array.isArray(sourceData)) {
      for (const item of sourceData) {
        const normalized = normalizeHttpUrl(item)
        if (!normalized) continue
        this.add({
          url: normalized,
          label: formatHostLabel(normalized),
          group: "upstream",
          kind: "upstream_dataset",
          badge: normalized.includes("huggingface.co/datasets/") ? "HF Dataset" : "Dataset",
          benchmark: ctx.benchmark,
          source: ctx.source,
          observationKey: ctx.observationKey,
        })
      }
      return
    }

    const datasetName = cleanLabel(sourceData.dataset_name)

    if (sourceData.hf_repo) {
      const hfUrl = normalizeHfDatasetUrl(sourceData.hf_repo)
      if (hfUrl) {
        this.add({
          url: hfUrl,
          label: datasetName ? `${datasetName} (${sourceData.hf_repo})` : sourceData.hf_repo,
          subtitle: "Hugging Face dataset",
          group: "upstream",
          kind: "upstream_dataset",
          badge: "HF Dataset",
          benchmark: ctx.benchmark,
          source: ctx.source,
          observationKey: ctx.observationKey,
        })
      }
    }

    if (sourceData.dataset_url) {
      const normalized = normalizeHttpUrl(sourceData.dataset_url)
      if (normalized) {
        this.add({
          url: normalized,
          label: datasetName ?? formatHostLabel(normalized),
          subtitle: "Benchmark dataset",
          group: "upstream",
          kind: "upstream_dataset",
          badge: normalized.includes("huggingface.co/datasets/") ? "HF Dataset" : "Dataset",
          benchmark: ctx.benchmark,
          source: ctx.source,
          observationKey: ctx.observationKey,
        })
      }
    }

    if (Array.isArray(sourceData.url)) {
      for (const candidate of sourceData.url) {
        const normalized = normalizeHttpUrl(candidate)
        if (!normalized) continue
        this.add({
          url: normalized,
          label: datasetName ? `${datasetName} · ${formatHostLabel(normalized)}` : formatHostLabel(normalized),
          group: "upstream",
          kind: "upstream_dataset",
          badge: normalized.includes("huggingface.co/datasets/") ? "HF Dataset" : "Dataset",
          benchmark: ctx.benchmark,
          source: ctx.source,
          observationKey: ctx.observationKey,
        })
      }
    }
  }

  finalize(meta: {
    entityKind: "model" | "eval"
    entityName: string
    entityId: string
    apiJsonUrl: string
    isMerged?: boolean
    unlinkedEeeSources?: string[]
  }): RawDataCollection {
    const grouped: Record<RawDataLinkGroupId, RawDataLink[]> = {
      eee: [],
      api: [],
      upstream: [],
    }

    for (const bucket of this.buckets.values()) {
      const link: RawDataLink = {
        url: bucket.url,
        ...(bucket.rawUrl ? { rawUrl: bucket.rawUrl } : {}),
        ...(bucket.viewerUrl ? { viewerUrl: bucket.viewerUrl } : {}),
        ...(bucket.fileName ? { fileName: bucket.fileName } : {}),
        ...(bucket.filePath ? { filePath: bucket.filePath } : {}),
        ...(bucket.isDirectJson ? { isDirectJson: true } : {}),
        label: bucket.label,
        ...(bucket.subtitle ? { subtitle: bucket.subtitle } : {}),
        group: bucket.group,
        kind: bucket.kind,
        badge: bucket.badge,
        benchmarks: Array.from(bucket.benchmarks).sort((a, b) => a.localeCompare(b)),
        sources: Array.from(bucket.sources).sort((a, b) => a.localeCompare(b)),
        resultCount: Math.max(bucket.seenObservations.size, bucket.fallbackCount),
      }
      grouped[bucket.group].push(link)
    }

    const sortLinks = (links: RawDataLink[]) =>
      links.sort(
        (a, b) =>
          KIND_PRIORITY[a.kind] - KIND_PRIORITY[b.kind] ||
          b.resultCount - a.resultCount ||
          a.label.localeCompare(b.label) ||
          a.url.localeCompare(b.url),
      )

    const groupOrder: RawDataLinkGroupId[] = ["eee", "api", "upstream"]
    const groups: RawDataLinkGroup[] = []
    for (const id of groupOrder) {
      const links = sortLinks(grouped[id])
      if (links.length === 0) continue
      groups.push({
        id,
        title: GROUP_META[id].title,
        description: GROUP_META[id].description,
        links,
      })
    }

    const eeeLinks = grouped.eee
    const eeeRecordCount = eeeLinks.filter((l) => l.kind === "eee_record").length
    const eeeFileCount = eeeLinks.filter(
      (l) =>
        l.kind === "eee_record" ||
        l.kind === "card_backend_record" ||
        l.kind === "instance_data",
    ).length
    const totalLinks = groups.reduce((acc, group) => acc + group.links.length, 0)

    return {
      entityKind: meta.entityKind,
      entityName: meta.entityName,
      entityId: meta.entityId,
      apiJsonUrl: meta.apiJsonUrl,
      ...(meta.isMerged ? { isMerged: true } : {}),
      eeeFileCount,
      eeeRecordCount,
      ...(meta.unlinkedEeeSources && meta.unlinkedEeeSources.length > 0
        ? { unlinkedEeeSources: meta.unlinkedEeeSources }
        : {}),
      totalLinks,
      groups,
    }
  }
}

// ---------------------------------------------------------------------------
// Public collectors
// ---------------------------------------------------------------------------

/**
 * Collect deduplicated, grouped EEE raw data, Evaluation Cards API/snapshot,
 * and upstream provenance URLs for a Model detail page.
 */
export function collectModelRawDataLinks(
  summary: ModelEvaluationSummary,
  options: RawDataCollectOptions = {},
): RawDataCollection {
  const acc = new RawDataAccumulator()
  const modelId =
    cleanLabel(summary.model_route_id) ??
    cleanLabel(summary.model_group_id) ??
    cleanLabel(summary.model_info?.id) ??
    "model"
  const modelName = cleanLabel(summary.model_info?.name) ?? modelId
  const apiJsonUrl = resolveApiUrl(`/api/model-summary?id=${encodeURIComponent(modelId)}`, options.origin)

  const targetCore = options.variant ?? summary
  const byTag = targetCore.evaluations_by_tag ?? {}

  // Multi-tag evaluations appear under multiple keys in `evaluations_by_tag`
  // (shared object references from `lib/view-data.ts`). Deduplicate before
  // traversing so result counts stay exact.
  const uniqueEvals: EvaluationWithProvenance[] = []
  const seenRefs = new Set<BenchmarkEvaluation>()
  const seenKeys = new Set<string>()

  const pushEval = (ev: BenchmarkEvaluation) => {
    if (seenRefs.has(ev)) return
    seenRefs.add(ev)
    const firstResult = ev.evaluation_results?.[0]
    const dedupeSig = [
      ev.evaluation_id,
      ev.eval_summary_id ?? "",
      ev.retrieved_timestamp ?? "",
      firstResult?.metric_summary_id ?? firstResult?.metric_key ?? firstResult?.evaluation_name ?? "",
    ].join("|")
    if (seenKeys.has(dedupeSig)) return
    seenKeys.add(dedupeSig)
    uniqueEvals.push(ev as EvaluationWithProvenance)
  }

  for (const list of Object.values(byTag)) {
    if (!Array.isArray(list)) continue
    for (const ev of list) pushEval(ev)
  }

  if (uniqueEvals.length === 0 && !options.variant && Array.isArray(summary.variants)) {
    for (const variant of summary.variants) {
      for (const list of Object.values(variant.evaluations_by_tag ?? {})) {
        if (!Array.isArray(list)) continue
        for (const ev of list) pushEval(ev)
      }
    }
  }

  const allSources = new Set<string>()
  const sourcesWithDirectEee = new Set<string>()

  for (let i = 0; i < uniqueEvals.length; i++) {
    const ev = uniqueEvals[i]
    const benchmark =
      cleanLabel(ev.canonical_display_name) ??
      cleanLabel(ev.display_name) ??
      cleanLabel(ev.benchmark) ??
      cleanLabel(ev.evaluation_id)
    const source =
      cleanLabel(ev.source_metadata?.source_name) ??
      cleanLabel(ev.source_metadata?.source_organization_name) ??
      cleanLabel(ev.composite_slug)
    if (source) allSources.add(source)
    const obsKey = `eval:${ev.evaluation_id}:${i}`

    if (ev.eee_record_url) {
      const addedDirectEee = acc.addRecordUrl(ev.eee_record_url, "eee", {
        benchmark,
        source,
        observationKey: obsKey,
      })
      if (addedDirectEee && source) sourcesWithDirectEee.add(source)
    }
    if (ev.source_record_url) {
      const addedDirectEee = acc.addRecordUrl(ev.source_record_url, "card_backend", {
        benchmark,
        source,
        observationKey: obsKey,
      })
      if (addedDirectEee && source) sourcesWithDirectEee.add(source)
    }
    if (ev.detailed_evaluation_results) {
      acc.addInstanceUrl(ev.detailed_evaluation_results, {
        benchmark,
        source,
        observationKey: obsKey,
      })
    }

    acc.addSourceMetadataUrls(ev.source_metadata, { benchmark, source, observationKey: obsKey })
    acc.addSourceDataUrls(ev.source_data, { benchmark, source, observationKey: obsKey })

    for (const res of ev.evaluation_results ?? []) {
      if (res.detailed_evaluation_results_url) {
        acc.addInstanceUrl(res.detailed_evaluation_results_url, {
          benchmark,
          source,
          observationKey: obsKey,
        })
      }
      if (res.source_data) {
        acc.addSourceDataUrls(res.source_data, { benchmark, source, observationKey: obsKey })
      }
    }
  }

  // Curated study references attached to the model summary.
  const collections = targetCore.collections ?? summary.collections
  if (collections) {
    for (const entry of Object.values(collections)) {
      if (!entry?.url) continue
      const normalized = normalizeHttpUrl(entry.url)
      if (!normalized) continue
      acc.add({
        url: normalized,
        label: cleanLabel(entry.display_name) ?? formatHostLabel(normalized),
        subtitle: "Curated study",
        group: "upstream",
        kind: "upstream_study",
      })
    }
  }

  const unlinkedEeeSources = Array.from(allSources)
    .filter((s) => !sourcesWithDirectEee.has(s))
    .sort((a, b) => a.localeCompare(b))

  // Surface the canonical EEE datastore repository only when no direct `.json`
  // file URL exists on the page, or as a compact secondary fallback when some
  // sources lack row-level `.json` URLs.
  if (!acc.hasKind("eee_record")) {
    acc.add({
      url: EEE_DATASTORE_URL,
      label: "Every Eval Ever Datastore (evaleval/EEE_datastore)",
      subtitle: "Canonical raw EEE evaluation records on Hugging Face",
      group: "eee",
      kind: "eee_datastore",
      sources: unlinkedEeeSources,
    })
  } else if (unlinkedEeeSources.length > 0) {
    const preview = unlinkedEeeSources.slice(0, 3).join(", ")
    const extra =
      unlinkedEeeSources.length > 3 ? ` +${unlinkedEeeSources.length - 3} more` : ""
    acc.add({
      url: EEE_DATASTORE_URL,
      label: "Every Eval Ever Datastore (directory fallback)",
      subtitle: `For sources without row-level JSON links: ${preview}${extra}`,
      group: "eee",
      kind: "eee_datastore",
      sources: unlinkedEeeSources,
    })
  }

  // Evaluation Cards API & snapshot dataset links.
  acc.add({
    url: apiJsonUrl,
    label: `Model summary JSON (${modelName})`,
    subtitle: "Direct Evaluation Cards API payload for this model",
    group: "api",
    kind: "api_json",
  })

  acc.add({
    url: CARD_BACKEND_DATASET_URL,
    label: "Evaluation Cards Warehouse (evaleval/card_backend)",
    subtitle: "Processed Parquet views and JSON records on Hugging Face",
    group: "api",
    kind: "card_backend_dataset",
  })

  return acc.finalize({
    entityKind: "model",
    entityName: modelName,
    entityId: modelId,
    apiJsonUrl,
    unlinkedEeeSources,
  })
}

/**
 * Collect deduplicated, grouped EEE raw data, Evaluation Cards API/snapshot,
 * and upstream provenance URLs for a single-source or merged Evaluation /
 * Leaderboard page.
 */
export function collectEvalRawDataLinks(
  summary: BenchmarkEvalSummary | MergedBenchmarkSummary,
  options: RawDataCollectOptions = {},
): RawDataCollection {
  const acc = new RawDataAccumulator()
  const isRawMerged = isMergedBenchmarkSummary(summary)
  const isMerged = isRawMerged || Boolean(summary.merged_view) || Boolean(options.mergedSummary)

  const evalId =
    cleanLabel(summary.evaluation_id) ??
    cleanLabel(summary.benchmark_id) ??
    "evaluation"
  const evalName = isRawMerged
    ? cleanLabel(summary.display_name) ?? evalId
    : cleanLabel(summary.canonical_display_name) ??
      cleanLabel(summary.evaluation_name) ??
      evalId

  const apiParams = new URLSearchParams({ id: evalId })
  const metricParam =
    cleanLabel(options.selectedMetricId) ??
    (isRawMerged
      ? cleanLabel(summary.selected_metric_id)
      : cleanLabel(options.mergedSummary?.selected_metric_id))
  const sliceParam =
    cleanLabel(options.selectedSliceId) ??
    (isRawMerged
      ? cleanLabel(summary.selected_slice_id)
      : cleanLabel(options.mergedSummary?.selected_slice_id))
  if (isMerged && metricParam) apiParams.set("metric", metricParam)
  if (isMerged && sliceParam) apiParams.set("slice", sliceParam)

  const apiJsonUrl = resolveApiUrl(`/api/eval-summary?${apiParams.toString()}`, options.origin)

  const allSources = new Set<string>()
  const sourcesWithDirectEee = new Set<string>()

  const ingestMergedObservationRows = (mergedRows: ReadonlyArray<MergedObservationRow>) => {
    for (let i = 0; i < mergedRows.length; i++) {
      const row = mergedRows[i] as ObservationWithProvenance
      const modelLabel = cleanLabel(row.model_info?.name) ?? cleanLabel(row.model_info?.id)
      const sourceLabel =
        cleanLabel(row.evaluator_display_name) ??
        cleanLabel(row.composite_display_name) ??
        cleanLabel(row.source_metadata?.source_name) ??
        cleanLabel(row.source_metadata?.source_organization_name) ??
        cleanLabel(row.composite_slug)
      if (sourceLabel) allSources.add(sourceLabel)
      const obsKey =
        row.result_row != null
          ? `row:${row.result_row}`
          : `merged-row:${row.evaluation_id}:${row.model_key ?? row.model_route_id ?? i}:${i}`

      if (row.eee_record_url) {
        const addedDirectEee = acc.addRecordUrl(row.eee_record_url, "eee", {
          benchmark: modelLabel,
          source: sourceLabel,
          observationKey: obsKey,
        })
        if (addedDirectEee && sourceLabel) sourcesWithDirectEee.add(sourceLabel)
      }
      if (row.source_record_url) {
        const addedDirectEee = acc.addRecordUrl(row.source_record_url, "card_backend", {
          benchmark: modelLabel,
          source: sourceLabel,
          observationKey: obsKey,
        })
        if (addedDirectEee && sourceLabel) sourcesWithDirectEee.add(sourceLabel)
      }
      if (row.detailed_evaluation_results_url) {
        acc.addInstanceUrl(row.detailed_evaluation_results_url, {
          benchmark: modelLabel,
          source: sourceLabel,
          observationKey: obsKey,
        })
      }
      acc.addSourceMetadataUrls(row.source_metadata, {
        benchmark: modelLabel,
        source: sourceLabel,
        observationKey: obsKey,
      })
      acc.addSourceDataUrls(row.source_data, {
        benchmark: modelLabel,
        source: sourceLabel,
        observationKey: obsKey,
      })
    }
  }

  if (isRawMerged) {
    ingestMergedObservationRows(summary.results ?? [])

    if (summary.collections) {
      for (const entry of Object.values(summary.collections)) {
        if (!entry?.url) continue
        const normalized = normalizeHttpUrl(entry.url)
        if (!normalized) continue
        acc.add({
          url: normalized,
          label: cleanLabel(entry.display_name) ?? formatHostLabel(normalized),
          subtitle: "Curated study",
          group: "upstream",
          kind: "upstream_study",
        })
      }
    }
  } else {
    const rows: ModelResultForBenchmark[] = summary.model_results ?? []
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const modelLabel = cleanLabel(row.model_info?.name) ?? cleanLabel(row.model_info?.id)
      const sourceLabel =
        cleanLabel(row.evaluator_display_name) ??
        cleanLabel(row.source_metadata?.source_name) ??
        cleanLabel(row.source_metadata?.source_organization_name) ??
        cleanLabel(row.merged_source_slug)
      if (sourceLabel) allSources.add(sourceLabel)
      const obsKey =
        row.result_row != null
          ? `row:${row.result_row}`
          : `eval-row:${row.model_route_id ?? row.model_info?.id ?? i}:${i}`

      if (row.eee_record_url) {
        const addedDirectEee = acc.addRecordUrl(row.eee_record_url, "eee", {
          benchmark: modelLabel,
          source: sourceLabel,
          observationKey: obsKey,
        })
        if (addedDirectEee && sourceLabel) sourcesWithDirectEee.add(sourceLabel)
      }
      if (row.source_record_url) {
        const addedDirectEee = acc.addRecordUrl(row.source_record_url, "card_backend", {
          benchmark: modelLabel,
          source: sourceLabel,
          observationKey: obsKey,
        })
        if (addedDirectEee && sourceLabel) sourcesWithDirectEee.add(sourceLabel)
      }
      if (row.result?.detailed_evaluation_results_url) {
        acc.addInstanceUrl(row.result.detailed_evaluation_results_url, {
          benchmark: modelLabel,
          source: sourceLabel,
          observationKey: obsKey,
        })
      }
      acc.addSourceMetadataUrls(row.source_metadata, {
        benchmark: modelLabel,
        source: sourceLabel,
        observationKey: obsKey,
      })
      acc.addSourceDataUrls(row.source_data, {
        benchmark: modelLabel,
        source: sourceLabel,
        observationKey: obsKey,
      })
    }

    // When a raw MergedBenchmarkSummary accompanies an adapted summary,
    // also harvest its rows so any assisted/unconvertible observations'
    // direct `.json` links are preserved (deduplicated against visible rows).
    if (options.mergedSummary?.results?.length) {
      ingestMergedObservationRows(options.mergedSummary.results)
    }

    // Benchmark-level source_data and instance sample URLs.
    acc.addSourceDataUrls(summary.source_data, { benchmark: evalName })
    for (const sampleUrl of summary.instance_data?.sample_urls ?? []) {
      acc.addInstanceUrl(sampleUrl, { benchmark: evalName })
    }
    for (const study of summary.study_refs ?? []) {
      if (!study?.url) continue
      const normalized = normalizeHttpUrl(study.url)
      if (!normalized) continue
      acc.add({
        url: normalized,
        label: cleanLabel(study.name) ?? formatHostLabel(normalized),
        subtitle: "Curated study",
        group: "upstream",
        kind: "upstream_study",
      })
    }
  }

  // Benchmark card resource URLs & Auto-BenchmarkCards JSON provenance.
  const benchmarkCard = summary.benchmark_card ?? options.mergedSummary?.benchmark_card
  const cardSourcePath =
    summary.benchmark_card_source_path ?? options.mergedSummary?.benchmark_card_source_path
  const cardUrl = buildAutoBenchmarkCardUrl(cardSourcePath)
  if (cardUrl) {
    acc.add({
      url: cardUrl,
      label: `Auto-BenchmarkCard (${cardSourcePath})`,
      subtitle: "evaleval/auto-benchmarkcards",
      group: "api",
      kind: "benchmark_card",
    })
  }
  for (const resource of benchmarkCard?.benchmark_details?.resources ?? []) {
    const normalized = normalizeHttpUrl(resource)
    if (!normalized) continue
    const isDataset = normalized.includes("huggingface.co/datasets/")
    acc.add({
      url: normalized,
      label: isDataset
        ? `${evalName} · ${formatHostLabel(normalized)}`
        : formatHostLabel(normalized),
      subtitle: "Benchmark card resource",
      group: "upstream",
      kind: isDataset ? "upstream_dataset" : "upstream_source",
      badge: isDataset ? "HF Dataset" : "Resource",
    })
  }

  // Collect constituent per-source API endpoints for merged benchmarks.
  // Each per-source endpoint exposes full row-level EEE record links
  // (`eee_record_url` & `source_record_url`). Single-source pages stay
  // strictly scoped to their own source rather than listing unrelated siblings.
  const constituentPool: ConstituentSourceHint[] = []
  if (isRawMerged) {
    constituentPool.push(...(summary.aggregate_sources ?? []))
  } else if (options.mergedSummary?.aggregate_sources) {
    constituentPool.push(...options.mergedSummary.aggregate_sources)
  }
  if (options.constituentSources) {
    constituentPool.push(...options.constituentSources)
  }

  const unlinkedEeeSources = Array.from(allSources)
    .filter((s) => !sourcesWithDirectEee.has(s))
    .sort((a, b) => a.localeCompare(b))

  // Surface the canonical EEE datastore repository only when no direct `.json`
  // file URL exists on the page, or as a compact secondary fallback when some
  // sources lack row-level `.json` URLs.
  if (!acc.hasKind("eee_record")) {
    acc.add({
      url: EEE_DATASTORE_URL,
      label: "Every Eval Ever Datastore (evaleval/EEE_datastore)",
      subtitle: "Canonical raw EEE evaluation records on Hugging Face",
      group: "eee",
      kind: "eee_datastore",
      sources: unlinkedEeeSources,
    })
  } else if (unlinkedEeeSources.length > 0) {
    const preview = unlinkedEeeSources.slice(0, 3).join(", ")
    const extra =
      unlinkedEeeSources.length > 3 ? ` +${unlinkedEeeSources.length - 3} more` : ""
    acc.add({
      url: EEE_DATASTORE_URL,
      label: "Every Eval Ever Datastore (directory fallback)",
      subtitle: `For sources without row-level JSON links: ${preview}${extra}`,
      group: "eee",
      kind: "eee_datastore",
      sources: unlinkedEeeSources,
    })
  }

  // Evaluation Cards primary JSON API endpoint.
  acc.add({
    url: apiJsonUrl,
    label: isMerged
      ? `Merged leaderboard JSON (${evalName})`
      : `Leaderboard summary JSON (${evalName})`,
    subtitle: "Direct Evaluation Cards API payload for this benchmark",
    group: "api",
    kind: "api_json",
  })

  // Constituent per-source JSON API endpoints (deduplicated against main API URL).
  const seenSourceEvalIds = new Set<string>([evalId])
  for (const src of constituentPool) {
    const srcEvalId =
      cleanLabel(src.evaluation_id) ?? extractEvalIdFromHref(src.href) ?? null
    if (!srcEvalId || seenSourceEvalIds.has(srcEvalId)) continue
    seenSourceEvalIds.add(srcEvalId)

    const srcName =
      cleanLabel(src.composite_display_name) ??
      cleanLabel(src.name) ??
      cleanLabel(src.composite_slug) ??
      cleanLabel(src.slug) ??
      srcEvalId
    const modelsCount = src.models_count ?? src.models
    const srcApiUrl = resolveApiUrl(
      `/api/eval-summary?id=${encodeURIComponent(srcEvalId)}`,
      options.origin,
    )

    acc.add({
      url: srcApiUrl,
      label: `${srcName} — per-source JSON API`,
      subtitle:
        typeof modelsCount === "number" && modelsCount > 0
          ? `${modelsCount.toLocaleString()} ${modelsCount === 1 ? "model" : "models"} · includes row-level EEE record links`
          : "Per-source Evaluation Cards API payload",
      group: "api",
      kind: "api_source_json",
      source: srcName,
    })
  }

  acc.add({
    url: CARD_BACKEND_DATASET_URL,
    label: "Evaluation Cards Warehouse (evaleval/card_backend)",
    subtitle: "Processed Parquet views and JSON records on Hugging Face",
    group: "api",
    kind: "card_backend_dataset",
  })

  return acc.finalize({
    entityKind: "eval",
    entityName: evalName,
    entityId: evalId,
    apiJsonUrl,
    isMerged,
    unlinkedEeeSources,
  })
}

/**
 * Filter a `RawDataCollection` by search query and/or group id.
 * Pure helper shared by `RawDataButton` and unit tests.
 */
export function filterRawDataGroups(
  groups: readonly RawDataLinkGroup[],
  query: string,
  groupFilter: RawDataLinkGroupId | "all" = "all",
): RawDataLinkGroup[] {
  const q = query.trim().toLowerCase()
  const filtered: RawDataLinkGroup[] = []

  for (const group of groups) {
    if (groupFilter !== "all" && group.id !== groupFilter) continue
    const links = !q
      ? group.links
      : group.links.filter((link) => {
          if (link.url.toLowerCase().includes(q)) return true
          if (link.rawUrl?.toLowerCase().includes(q)) return true
          if (link.viewerUrl?.toLowerCase().includes(q)) return true
          if (link.fileName?.toLowerCase().includes(q)) return true
          if (link.filePath?.toLowerCase().includes(q)) return true
          if (link.label.toLowerCase().includes(q)) return true
          if (link.subtitle?.toLowerCase().includes(q)) return true
          if (link.badge.toLowerCase().includes(q)) return true
          if (link.benchmarks.some((b) => b.toLowerCase().includes(q))) return true
          if (link.sources.some((s) => s.toLowerCase().includes(q))) return true
          return false
        })
    if (links.length > 0) {
      filtered.push({ ...group, links })
    }
  }

  return filtered
}

/**
 * Format all links across groups as a clean newline-delimited URL list for
 * one-click "Copy all URLs".
 */
export function formatRawDataUrlsForCopy(groups: readonly RawDataLinkGroup[]): string {
  const urls: string[] = []
  const seen = new Set<string>()
  for (const group of groups) {
    for (const link of group.links) {
      if (seen.has(link.url)) continue
      seen.add(link.url)
      urls.push(link.url)
    }
  }
  return urls.join("\n")
}
