import type { OrgMetadata } from "@/lib/backend-artifacts"
import type { BenchmarkIndexEntry, BenchmarkIndexSource } from "@/lib/benchmark-index"
import { normalizeOrgKey, resolveOrgLogoSrc } from "@/lib/evaluator-logo"
import { evaluatorSlugFor, type OrgMetaMap } from "@/lib/evaluators"

export interface ReportingOrgRollup {
  /** Clean canonical display name (e.g. "aiXamine", "Epoch AI", "Stanford CRFM"). */
  name: string
  /** URL-safe evaluator slug matching `/evaluators/<slug>` (or source slug fallback). */
  slug: string
  /** Destination link (`/evaluators/<slug>` for canonical orgs, `/evals?source=...` fallback). */
  href: string
  /** Distinct benchmarks reported by this organization across all its suites/collections. */
  benchmarks: number
  /** Number of distinct source suites/collections owned by this organization. */
  suitesCount: number
  /** Largest model count reported on any single benchmark by this organization's own sources. */
  maxModels: number
  /** Verified logo path from organizations.json or public/org-logos/, or null for monogram fallback. */
  logoSrc: string | null
}

export interface EvaluatorRollupSummary {
  topOrgs: ReportingOrgRollup[]
  totalOrgs: number
  totalSources: number
}

/** Display-name casing overrides for registry entries whose canonical name is all-lowercase/slug-cased. */
const DISPLAY_NAME_OVERRIDES: Readonly<Record<string, string>> = {
  aixamine: "aiXamine",
  lmsys: "LMSYS",
  "swiss-ai-initiative": "Swiss AI Initiative",
  "swiss ai initiative": "Swiss AI Initiative",
  vectara: "Vectara",
  "vals.ai": "Vals.ai",
  "vals-ai": "Vals.ai",
  "llm stats": "LLM Stats",
  "llm-stats": "LLM Stats",
  "epoch ai": "Epoch AI",
  "epoch-ai": "Epoch AI",
  "stanford crfm": "Stanford CRFM",
  "artificial analysis": "Artificial Analysis",
  "papers with code": "Papers with Code",
  "uk ai security institute": "UK AI Security Institute",
  "open eval commons": "Open Eval Commons",
}

/** Suite/collection-title → canonical reporting organization rules. */
const SUITE_TO_ORG_RULES: ReadonlyArray<{ pattern: RegExp; org: string; lookupKey?: string }> = [
  { pattern: /^aixamine\b/i, org: "aiXamine", lookupKey: "aiXamine" },
  { pattern: /^epoch(?:\s+ai)?\b/i, org: "Epoch AI", lookupKey: "Epoch AI" },
  {
    pattern: /^weatherbench\s*2\b/i,
    org: "Google Research / WeatherBench 2",
    lookupKey: "Google",
  },
  { pattern: /^helm\b/i, org: "Stanford CRFM", lookupKey: "Stanford CRFM" },
  { pattern: /^vals\.?ai\b/i, org: "Vals.ai", lookupKey: "Vals.ai" },
  { pattern: /^llm[\s-]*stats\b/i, org: "LLM Stats", lookupKey: "LLM Stats" },
  {
    pattern: /^artificial[\s-]*analysis\b/i,
    org: "Artificial Analysis",
    lookupKey: "Artificial Analysis",
  },
  { pattern: /^papers\s*with\s*code\b/i, org: "Papers with Code", lookupKey: "Papers with Code" },
  { pattern: /^apertus\b/i, org: "Swiss AI Initiative", lookupKey: "swiss-ai-initiative" },
  {
    pattern: /^bridging the gap\b/i,
    org: "Institute for Disease Modeling",
    lookupKey: "Institute for Disease Modeling",
  },
  { pattern: /^openeval\b/i, org: "Open Eval Commons", lookupKey: "Open Eval Commons" },
]

/**
 * Detect raw single-model run / paper / split-list titles that leaked into
 * `composite_display_name` or `source_name` (e.g.
 * "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, ...)" or
 * "ResearchGym local evaluation run").
 */
export function isSingleModelArtifactTitle(raw: string): boolean {
  const s = raw.trim()
  if (!s) return true
  if (/\b\d+(?:\.\d+)?[BM]\b.*\b(?:BF16|FP16|FP8|INT[48]|GGUF)\b/i.test(s)) return true
  if (/\bAll\s+\d+\s+.+\bSplits\b/i.test(s)) return true
  if (/\blocal evaluation run\b/i.test(s)) return true
  if (s.length > 72 && /[—–(]/.test(s)) return true
  return false
}

/**
 * Canonicalize a raw evaluator or source collection name to a clean reporting
 * organization name + lookup key for registry/logo resolution.
 */
export function canonicalizeReportingOrg(
  raw: string,
  orgMeta?: OrgMetaMap,
): { name: string; lookupKey: string } | null {
  const cleaned = raw.trim().replace(/\s+/g, " ")
  if (!cleaned) return null
  if (isSingleModelArtifactTitle(cleaned)) return null

  const normalized = normalizeOrgKey(cleaned)

  // 1. Direct registry match from organizations.json (with clean display casing).
  const regEntry = orgMeta?.[normalized]
  if (regEntry?.name) {
    const regKey = normalizeOrgKey(regEntry.name)
    const display =
      DISPLAY_NAME_OVERRIDES[regKey] ?? DISPLAY_NAME_OVERRIDES[normalized] ?? regEntry.name
    return { name: display, lookupKey: regEntry.name }
  }

  // 2. Clean display casing overrides.
  if (DISPLAY_NAME_OVERRIDES[normalized]) {
    return { name: DISPLAY_NAME_OVERRIDES[normalized], lookupKey: cleaned }
  }

  // 3. Rollup rules for multi-suite collections (aiXamine *, Epoch AI Benchmarking Hub,
  //    WeatherBench 2 Scorecard, HELM *, etc.).
  for (const rule of SUITE_TO_ORG_RULES) {
    if (rule.pattern.test(cleaned)) {
      return { name: rule.org, lookupKey: rule.lookupKey ?? rule.org }
    }
  }

  // 4. Strip verbose legal/registration parentheticals (e.g. "Council of AI (CSOAI Ltd, UK company ...)").
  const stripped = cleaned
    .replace(/\s*\([^)]*(?:Ltd|Inc|LLC|company|GmbH|Corp)[^)]*\)\s*$/i, "")
    .trim()
  return { name: stripped || cleaned, lookupKey: cleaned }
}

function resolveLogoForRollup(
  name: string,
  lookupKey: string,
  orgMeta?: Record<string, OrgMetadata>,
): string | null {
  const direct = resolveOrgLogoSrc(name, orgMeta) ?? resolveOrgLogoSrc(lookupKey, orgMeta)
  if (direct) return direct
  if (name.includes("/")) {
    const lead = name.split("/")[0]?.trim()
    if (lead) return resolveOrgLogoSrc(lead, orgMeta)
  }
  return null
}

function sourceMatchesOrg(
  src: BenchmarkIndexSource,
  orgName: string,
  orgSlug: string,
  orgMeta?: OrgMetaMap,
): boolean {
  const targetKey = normalizeOrgKey(orgName)
  const fromName = canonicalizeReportingOrg(src.name, orgMeta)
  if (fromName && normalizeOrgKey(fromName.name) === targetKey) return true
  const fromSlug = canonicalizeReportingOrg(src.slug.replace(/-/g, " "), orgMeta)
  if (fromSlug && normalizeOrgKey(fromSlug.name) === targetKey) return true
  const compactSlug = src.slug.toLowerCase().replace(/[^a-z0-9]/g, "")
  const compactOrg = orgSlug.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (compactOrg.length >= 3 && compactSlug.startsWith(compactOrg)) return true
  return false
}

type IndexLike = Pick<BenchmarkIndexEntry, "id" | "modelsCount" | "evaluators" | "sources">

/**
 * Roll up benchmark index entries into canonical reporting organizations for the
 * homepage "Who runs evaluations" panel.
 *
 * Prefers `entry.evaluators` (de-aliased reporting orgs from `evals_view`) so
 * multi-suite orgs like aiXamine (10 suites) and Stanford CRFM (8 HELM suites)
 * unify into one row instead of fragmenting by collection title. Falls back to
 * canonicalized `entry.sources` only when `entry.evaluators` is empty.
 *
 * Measures each org's `suitesCount` and `maxModels` from its OWN sources (not
 * unrelated sources on merged benchmarks), so single-model artifacts like Oruk's
 * Fourier 2B BF16 GigaSpeechBench run (85 splits, 1 model) are cleanly excluded
 * from top reporting organizations while preserving a safe fallback for tiny fixtures.
 */
export function rollupReportingOrgs(
  entries: readonly IndexLike[],
  opts?: {
    orgMeta?: OrgMetaMap
    limit?: number
    minMaxModels?: number
  },
): EvaluatorRollupSummary {
  const orgMeta = opts?.orgMeta
  const limit = opts?.limit ?? 8
  const minMaxModels = opts?.minMaxModels ?? 2

  const allSourceSlugs = new Set<string>()
  const buckets = new Map<
    string,
    {
      name: string
      lookupKey: string
      slug: string
      fromEvaluator: boolean
      fallbackSourceSlug: string | null
      benchmarks: Set<string>
      suites: Set<string>
      maxModels: number
    }
  >()

  for (const entry of entries) {
    for (const src of entry.sources) {
      if (src.slug) allSourceSlugs.add(src.slug)
    }

    const seenInEntry = new Set<string>()
    const rawEvaluators = (entry.evaluators ?? []).map((e) => e.trim()).filter(Boolean)

    if (rawEvaluators.length > 0) {
      const hasWeatherBenchOnly =
        entry.sources.length > 0 &&
        entry.sources.every((s) => /weatherbench/i.test(s.slug) || /weatherbench/i.test(s.name))
      const singleOrgEntry = rawEvaluators.length === 1

      for (const rawOrg of rawEvaluators) {
        let canonical = canonicalizeReportingOrg(rawOrg, orgMeta)
        if (!canonical) continue

        if (normalizeOrgKey(canonical.name) === "google" && hasWeatherBenchOnly) {
          canonical = { name: "Google Research / WeatherBench 2", lookupKey: rawOrg }
        }

        const key = normalizeOrgKey(canonical.name)
        if (seenInEntry.has(key)) continue
        seenInEntry.add(key)

        const slug = evaluatorSlugFor(canonical.lookupKey, orgMeta)
        let bucket = buckets.get(key)
        if (!bucket) {
          bucket = {
            name: canonical.name,
            lookupKey: canonical.lookupKey,
            slug,
            fromEvaluator: true,
            fallbackSourceSlug: entry.sources[0]?.slug ?? null,
            benchmarks: new Set(),
            suites: new Set(),
            maxModels: 0,
          }
          buckets.set(key, bucket)
        }
        bucket.benchmarks.add(entry.id)

        // Attribute only this org's own sources so merged benchmarks don't inflate
        // suitesCount or let a 1-model org inherit another org's model count.
        const ownedSources = singleOrgEntry
          ? entry.sources
          : entry.sources.filter((s) => sourceMatchesOrg(s, canonical.name, slug, orgMeta))

        for (const s of ownedSources) {
          if (s.slug) bucket.suites.add(s.slug)
          if (s.models > bucket.maxModels) bucket.maxModels = s.models
        }
        if (singleOrgEntry && ownedSources.length === 0 && entry.modelsCount > bucket.maxModels) {
          bucket.maxModels = entry.modelsCount
        }
      }
    } else {
      // Fallback when an entry lacks evaluator_names: canonicalize source names.
      for (const src of entry.sources) {
        const canonical = canonicalizeReportingOrg(src.name || src.slug, orgMeta)
        if (!canonical) continue
        const key = normalizeOrgKey(canonical.name)
        if (seenInEntry.has(key)) continue
        seenInEntry.add(key)

        const slug = src.slug || evaluatorSlugFor(canonical.lookupKey, orgMeta)
        let bucket = buckets.get(key)
        if (!bucket) {
          bucket = {
            name: canonical.name,
            lookupKey: canonical.lookupKey,
            slug,
            fromEvaluator: false,
            fallbackSourceSlug: src.slug,
            benchmarks: new Set(),
            suites: new Set(),
            maxModels: 0,
          }
          buckets.set(key, bucket)
        }
        bucket.benchmarks.add(entry.id)
        if (src.slug) bucket.suites.add(src.slug)
        const count = src.models > 0 ? src.models : entry.modelsCount
        if (count > bucket.maxModels) bucket.maxModels = count
      }
    }
  }

  const allRollups: ReportingOrgRollup[] = [...buckets.values()].map((b) => {
    const href = b.fromEvaluator
      ? `/evaluators/${encodeURIComponent(b.slug)}`
      : `/evals?source=${encodeURIComponent(b.fallbackSourceSlug || b.slug)}`
    return {
      name: b.name,
      slug: b.slug,
      href,
      benchmarks: b.benchmarks.size,
      suitesCount: b.suites.size,
      maxModels: b.maxModels,
      logoSrc: resolveLogoForRollup(b.name, b.lookupKey, orgMeta),
    }
  })

  allRollups.sort(
    (a, b) => b.benchmarks - a.benchmarks || b.maxModels - a.maxModels || a.name.localeCompare(b.name),
  )

  const multiModelOrgs = allRollups.filter((o) => o.maxModels >= minMaxModels)
  const pool = multiModelOrgs.length > 0 ? multiModelOrgs : allRollups

  return {
    topOrgs: pool.slice(0, limit),
    totalOrgs: allRollups.length,
    totalSources: allSourceSlugs.size,
  }
}
