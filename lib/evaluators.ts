/**
 * Evaluator (reporting-org) grouping + slug helpers for the /evals
 * "group by Evaluator" view and the /evaluators/<slug> detail route.
 *
 * Frontend-only: every function operates on the already-loaded eval list
 * (`BenchmarkEvalListItem[]` from /api/eval-list-lite). An eval carries
 * `evaluator_names` (de-aliased reporting orgs) and a `verified_evaluator_names`
 * subset (validated submitters). A single eval may name multiple evaluators.
 *
 * Membership rule:
 *   - normal:        (eval, org) counts when org ∈ eval.evaluator_names
 *   - verified-only: (eval, org) counts when org ∈ eval.verified_evaluator_names
 *
 * Slugs are derived deterministically from the full org universe so the
 * list page and the detail route agree on slug→org without a server round
 * trip. Junk org strings (a long university list, "CapArena (Cheng et al.,
 * 2025)") still produce a valid, unique, non-empty slug.
 */

import type { OrgMetadata } from "@/lib/backend-artifacts"
import type { BenchmarkEvalListItem } from "@/lib/eval-processing"
import { normalizeOrgKey } from "@/lib/evaluator-logo"

/** Display-name → registry org metadata (incl. the stable canonical `id`),
 *  as delivered by the organizations.json sidecar (keyed by normalizeOrgKey). */
export type OrgMetaMap = Record<string, OrgMetadata>

/**
 * "Recognized" evaluator orgs — automated adapter APIs and official public
 * leaderboards ingested by `every_eval_ever` adapters (see
 * `every_eval_ever/adapters/catalog.py`) that are not submitter-verified.
 * They get the grey VerifiedBadge tier (blue submitter-verified always takes
 * precedence when both apply). Matched case-insensitively (see
 * `isRecognizedEvaluator`).
 */
export const RECOGNIZED_EVALUATOR_NAMES = new Set([
  // API-backed & aggregator adapters
  "artificial analysis",
  "llm stats",
  "hugging face",
  "kaggle",
  "vals.ai",
  "aixamine",
  "papers with code",
  // Official benchmark & leaderboard adapters
  "aider",
  "ai2",
  "allen institute for ai",
  "amazonscience",
  "arc prize",
  "arc prize foundation",
  "arena",
  "bytedance",
  "bytedance-seed",
  "cocoabench",
  "critpt",
  "epoch ai",
  "kensho",
  "lexam-benchmark",
  "livebench",
  "lmsys",
  "max planck institute for intelligent systems",
  "open eval commons",
  "open life science ai",
  "oro ai",
  "princeton sage team",
  "scale",
  "sierra",
  "swe-bench",
  "terminal-bench",
  "terminal-bench-science",
  "tiger-lab",
  "uc berkeley gorilla",
  "vectara",
])

/** True when the org name is one of the recognized adapter API / leaderboard sources. */
export function isRecognizedEvaluator(name: string | null | undefined): boolean {
  if (!name) return false
  return RECOGNIZED_EVALUATOR_NAMES.has(name.trim().toLowerCase())
}

export interface EvaluatorTopic {
  /** Published `primary_category` value from `evals_view`. */
  category: string
  /** Number of root benchmarks this evaluator reports in that category. */
  count: number
}

export interface EvaluatorGroup {
  /** Canonical org name as it appears in `evaluator_names`. */
  name: string
  /** URL-safe slug for /evaluators/<slug>. Unique across the corpus. */
  slug: string
  /** Number of evals this org reported (respecting the verified filter). */
  evalCount: number
  /** Number of those evals carrying a trust badge for this org — blue
   *  (verified evaluator for the eval) or grey (org is a recognized source).
   *  For a recognized-only org this equals evalCount. */
  verifiedCount: number
  /** True when the org is a verified evaluator for ≥1 eval (regardless of filter). */
  isVerified: boolean
  /** Published benchmark categories covered by this org, ordered by count desc. */
  topics?: EvaluatorTopic[]
  /** Distinct models evaluated by this org (when available from eval_results_view). */
  modelsCount?: number
}

/**
 * Base slug from an arbitrary org string: lowercase, non-alphanumerics →
 * single hyphen, trimmed. Falls back to "evaluator" when the string has no
 * usable characters so we never emit an empty path segment. Length-capped
 * so a pathological org (e.g. a multi-institution author list) doesn't
 * produce an absurd URL — uniqueness is restored by the suffix step.
 */
export function evaluatorSlug(name: string): string {
  const slug = (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "")
  return slug || "evaluator"
}

/**
 * Stable, URL-safe slug for an evaluator — the SINGLE source of truth for
 * /evaluators/<slug> URLs (every link builder and the detail-route resolver
 * go through this).
 *
 * When the org resolves to a registry entity (`orgMeta` carries its canonical
 * `id`), the slug is derived from that STABLE id, so renaming the display name
 * never changes the URL. Orgs with no registry entry (raw corpus strings,
 * which can't be renamed) fall back to the display-name slug. `evaluatorSlug`
 * is applied to the id too so the slug stays lowercase/url-safe regardless of
 * id casing (e.g. id "TIGER-Lab" → "tiger-lab").
 */
export function evaluatorSlugFor(name: string, orgMeta?: OrgMetaMap): string {
  const id = orgMeta?.[normalizeOrgKey(name)]?.id
  return id && id.trim() ? evaluatorSlug(id) : evaluatorSlug(name)
}

/** @deprecated internal alias — use {@link evaluatorSlug}. */
const baseSlug = evaluatorSlug

/**
 * Build a deterministic, collision-free slug↔org map over every org that
 * appears in any eval's `evaluator_names`. Orgs are processed in a stable
 * order (name-sorted) so the same corpus always yields the same slugs;
 * collisions get a numeric suffix (`-2`, `-3`, …).
 */
export function buildEvaluatorSlugMap(
  evals: BenchmarkEvalListItem[],
  orgMeta?: OrgMetaMap,
): {
  slugToName: Map<string, string>
  nameToSlug: Map<string, string>
} {
  const names = new Set<string>()
  for (const ev of evals) {
    for (const org of ev.evaluator_names ?? []) {
      const trimmed = (org ?? "").trim()
      if (trimmed) names.add(trimmed)
    }
  }

  const slugToName = new Map<string, string>()
  const nameToSlug = new Map<string, string>()
  const used = new Map<string, number>()

  for (const name of Array.from(names).sort((a, b) => a.localeCompare(b))) {
    const base = evaluatorSlugFor(name, orgMeta)
    const seen = used.get(base) ?? 0
    const slug = seen === 0 ? base : `${base}-${seen + 1}`
    used.set(base, seen + 1)
    slugToName.set(slug, name)
    nameToSlug.set(name, slug)
  }

  return { slugToName, nameToSlug }
}

/**
 * Group the eval list by evaluator org. When `verifiedOnly` is true, an
 * (eval, org) membership only counts where org ∈ verified_evaluator_names,
 * so the result collapses to the genuine validated runners. Returns groups
 * sorted by eval count descending (name as the tie-break).
 */
export function groupEvalsByEvaluator(
  evals: BenchmarkEvalListItem[],
  opts?: { verifiedOnly?: boolean; orgMeta?: OrgMetaMap },
): EvaluatorGroup[] {
  const verifiedOnly = opts?.verifiedOnly ?? false
  const { nameToSlug } = buildEvaluatorSlugMap(evals, opts?.orgMeta)

  const acc = new Map<
    string,
    {
      evalCount: number
      verifiedCount: number
      isVerified: boolean
      topicCounts: Map<string, number>
      rootBenchmarks: Set<string>
    }
  >()

  // Track slice rows per (org, parent_benchmark_id) so slice-only benchmarks
  // (no standalone root row in evals_view, e.g. RealGuardrails, WeatherBench 2)
  // count once per parent benchmark instead of disappearing or overcounting.
  const sliceOnlyParents = new Map<
    string,
    Map<string, { verified: boolean; category: string }>
  >()

  const readCategory = (ev: BenchmarkEvalListItem) =>
    typeof (ev as { primary_category?: unknown }).primary_category === "string"
      ? ((ev as { primary_category?: string }).primary_category ?? "").trim().toLowerCase()
      : ""

  for (const ev of evals) {
    const orgs = ev.evaluator_names ?? []
    const verifiedSet = new Set(ev.verified_evaluator_names ?? [])
    const category = readCategory(ev)
    if (ev.is_slice) {
      const parentId = ev.parent_benchmark_id?.trim()
      if (!parentId) continue
      for (const raw of orgs) {
        const org = (raw ?? "").trim()
        if (!org) continue
        const isVerifiedHere = verifiedSet.has(org)
        let byParent = sliceOnlyParents.get(org)
        if (!byParent) {
          byParent = new Map()
          sliceOnlyParents.set(org, byParent)
        }
        const prev = byParent.get(parentId)
        if (prev) {
          if (isVerifiedHere) prev.verified = true
          if (!prev.category && category) prev.category = category
        } else {
          byParent.set(parentId, { verified: isVerifiedHere, category })
        }
      }
      continue
    }
    const benchId = ev.benchmark_id?.trim()
    for (const raw of orgs) {
      const org = (raw ?? "").trim()
      if (!org) continue
      const isVerifiedHere = verifiedSet.has(org)
      const recognized = isRecognizedEvaluator(org)
      // In verified-only mode, the membership counts when the org carries a
      // trust badge for this eval — either blue (verified *for this eval*) or
      // grey (a recognized source). Both are surfaced.
      if (verifiedOnly && !isVerifiedHere && !recognized) continue
      const cur = acc.get(org) ?? {
        evalCount: 0,
        verifiedCount: 0,
        isVerified: false,
        topicCounts: new Map<string, number>(),
        rootBenchmarks: new Set<string>(),
      }
      cur.evalCount += 1
      if (benchId) cur.rootBenchmarks.add(benchId)
      // verifiedCount spans both trust tiers (blue verified-here or grey
      // recognized) so a recognized-only org reports its full count, not 0.
      // isVerified stays blue-only — it drives the blue vs grey badge tier.
      if (isVerifiedHere || recognized) cur.verifiedCount += 1
      if (isVerifiedHere) cur.isVerified = true
      if (category) {
        cur.topicCounts.set(category, (cur.topicCounts.get(category) ?? 0) + 1)
      }
      acc.set(org, cur)
    }
  }

  for (const [org, byParent] of sliceOnlyParents) {
    const recognized = isRecognizedEvaluator(org)
    for (const [parentId, info] of byParent) {
      const existing = acc.get(org)
      if (existing?.rootBenchmarks.has(parentId)) continue
      if (verifiedOnly && !info.verified && !recognized) continue
      const cur = existing ?? {
        evalCount: 0,
        verifiedCount: 0,
        isVerified: false,
        topicCounts: new Map<string, number>(),
        rootBenchmarks: new Set<string>(),
      }
      cur.evalCount += 1
      if (info.verified || recognized) cur.verifiedCount += 1
      if (info.verified) cur.isVerified = true
      if (info.category) {
        cur.topicCounts.set(info.category, (cur.topicCounts.get(info.category) ?? 0) + 1)
      }
      acc.set(org, cur)
    }
  }

  const groups: EvaluatorGroup[] = []
  for (const [name, v] of acc) {
    const rawTopics = Array.from(v.topicCounts.entries()).map(([category, count]) => ({
      category,
      count,
    }))
    // Drop the "general" catch-all when the evaluator has specific published
    // categories so topic pills stay informative.
    const specificTopics = rawTopics.filter((t) => t.category !== "general")
    const topics = (specificTopics.length > 0 ? specificTopics : rawTopics).sort(
      (a, b) => b.count - a.count || a.category.localeCompare(b.category),
    )
    groups.push({
      name,
      slug: nameToSlug.get(name) ?? evaluatorSlugFor(name, opts?.orgMeta),
      evalCount: v.evalCount,
      verifiedCount: v.verifiedCount,
      isVerified: v.isVerified,
      ...(topics.length > 0 ? { topics } : {}),
    })
  }

  groups.sort((a, b) => b.evalCount - a.evalCount || a.name.localeCompare(b.name))
  return groups
}

/**
 * Evals reported by a single evaluator org (resolved from its slug). When
 * `verifiedOnly` is true, restrict to evals where the org is a verified
 * evaluator. Returns `{ name, evals }`; `name` is null when the slug
 * resolves to no org (404 on the detail page).
 */
export function getEvalsForEvaluator(
  allEvals: BenchmarkEvalListItem[],
  slug: string,
  opts?: { verifiedOnly?: boolean; orgMeta?: OrgMetaMap },
): { name: string | null; isVerified: boolean; evals: BenchmarkEvalListItem[] } {
  const verifiedOnly = opts?.verifiedOnly ?? false
  const { slugToName } = buildEvaluatorSlugMap(allEvals, opts?.orgMeta)
  // Direct hit on the (possibly collision-suffixed) full slug, else fall back
  // to base-slug matching so links built from the shared `evaluatorSlug(name)`
  // helper — which can't see the suffix step — still resolve. The fallback is
  // deterministic via the same name-sorted order buildEvaluatorSlugMap uses.
  let name = slugToName.get(slug) ?? null
  if (!name) {
    for (const [, candidate] of Array.from(slugToName.entries()).sort((a, b) =>
      a[1].localeCompare(b[1]),
    )) {
      if (evaluatorSlugFor(candidate, opts?.orgMeta) === slug) {
        name = candidate
        break
      }
    }
  }
  if (!name) return { name: null, isVerified: false, evals: [] }

  let isVerified = false
  const recognized = isRecognizedEvaluator(name)
  const rootBenchmarks = new Set<string>()
  const rootEvals: BenchmarkEvalListItem[] = []
  const slicesByParent = new Map<string, BenchmarkEvalListItem[]>()

  for (const ev of allEvals) {
    const orgs = ev.evaluator_names ?? []
    if (!orgs.includes(name)) continue
    if (ev.is_slice) {
      const parentId = ev.parent_benchmark_id?.trim()
      if (!parentId) continue
      const list = slicesByParent.get(parentId)
      if (list) list.push(ev)
      else slicesByParent.set(parentId, [ev])
      continue
    }
    const benchId = ev.benchmark_id?.trim()
    if (benchId) rootBenchmarks.add(benchId)
    const verifiedHere = (ev.verified_evaluator_names ?? []).includes(name)
    if (verifiedHere) isVerified = true
    // Verified-only keeps both trust tiers: blue (verified for this eval) and
    // grey (recognized source — applies to all of the org's evals).
    if (!verifiedOnly || verifiedHere || recognized) {
      rootEvals.push(ev)
    }
  }

  // Promote slice-only benchmarks (no non-slice row for this parent) to a
  // single representative row per parent_benchmark_id, picking the largest
  // slice by models_count (matching buildBenchmarkIndex's lead selection).
  for (const [parentId, slices] of slicesByParent) {
    if (rootBenchmarks.has(parentId)) continue
    const verifiedHere = slices.some((ev) => (ev.verified_evaluator_names ?? []).includes(name))
    if (verifiedHere) isVerified = true
    if (verifiedOnly && !verifiedHere && !recognized) continue
    const lead = [...slices].sort(
      (a, b) =>
        (b.models_count ?? 0) - (a.models_count ?? 0) ||
        a.evaluation_id.localeCompare(b.evaluation_id),
    )[0]
    if (lead) {
      rootEvals.push(
        verifiedHere && !(lead.verified_evaluator_names ?? []).includes(name)
          ? {
              ...lead,
              verified_evaluator_names: [...(lead.verified_evaluator_names ?? []), name],
            }
          : lead,
      )
    }
  }

  return { name, isVerified, evals: rootEvals }
}

/**
 * Evaluation_ids that have ≥1 verified evaluator — drives the Family-mode
 * "Verified only" filter (restrict the family tree to verified evals).
 */
export function verifiedEvalIds(evals: BenchmarkEvalListItem[]): Set<string> {
  const out = new Set<string>()
  for (const ev of evals) {
    if ((ev.verified_evaluator_names ?? []).length > 0) out.add(ev.evaluation_id)
  }
  return out
}
