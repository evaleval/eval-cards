/**
 * Five-category benchmark versioning taxonomy for eval.cards.
 *
 * Only Type 1 (Patch / Maintenance Revisions) are folded on model detail pages
 * (leading with the newest revision and tucking earlier patch runs behind a
 * "+N earlier version(s)" expander — NEVER averaging scores across versions)
 * and carry a "newer revision available" banner on /evals/[id].
 *
 * Explicitly NEVER folded together as patch revisions:
 *  - Type 2 (Major generational successors): ARC-AGI 1/2/3, Terminal-Bench 2.x vs 3.0 vs 4.0,
 *    RewardBench 1 vs 2, BFCL v2/v3/v4, IOI v1 vs v2, CritPt vs v2, Vending Bench 1 vs 2.
 *  - Type 3 (Rolling / time-window editions): AIME 2024/2025/2026, LiveCodeBench v5/v6,
 *    LiveBench dated drops, Vals Index v1..v2.2.
 *  - Type 4 (Companion benchmarks & subsets): Vibe Code Bench vs VCB 1-100, SWE-bench
 *    Verified/Lite/Pro/Multilingual/Multimodal, MMLU vs MMLU-Pro, GPQA vs GPQA Diamond,
 *    SimpleQA vs SimpleQA Verified, MMMU vs MMMU-Pro, FrontierMath Tiers 1-3 vs Tier 4.
 *  - Type 5 (Subtask splits of one benchmark): handled by lib/model-suite-groups.ts.
 */

import { communityAuthor, communityGroupPrefix, parseVersion } from "@/lib/benchmark-names"

export type VersionFoldKind = "patch" | "edition"

export interface PatchRevisionInfo {
  /** Whether this series is a Type 1 patch/maintenance revision or a Type 3 rolling edition. */
  kind: VersionFoldKind
  /** Stable key shared by all foldable versions of the same benchmark. */
  seriesKey: string
  /** Clean display label for the benchmark series (e.g., "Vibe Code Bench", "AIME"). */
  seriesLabel: string
  /** Version label for this revision (e.g., "v1.1.1", "v1.1", "2.1", "2026"). */
  versionLabel: string
  /** Monotonic ordering within the series — higher = newer. */
  rank: number
}

interface PatchRule {
  kind: VersionFoldKind
  seriesKey: string
  seriesLabel: string
  match: (idLower: string, nameLower: string) => { versionLabel: string; rank: number } | null
}

function normId(raw: string | null | undefined): string {
  return (raw ?? "").trim().toLowerCase().replace(/^vals-ai%2f|^vals-ai\//, "")
}

/**
 * Curated Type 1 patch-revision families verified directly against upstream
 * publisher metadata (vals.ai/benchmarks version switchers, Terminal-Bench
 * semver releases, and Epoch AI FrontierMath v2 bugfix notes).
 */
const CURATED_PATCH_RULES: readonly PatchRule[] = [
  // Vals.ai Vibe Code Bench: v1 -> v1.1 (ingested as "vibe-code") -> v1.1.1 (latest)
  // NOTE: VCB-1-100 is a separate companion benchmark (Type 4) and MUST NOT match here.
  {
    kind: "patch",
    seriesKey: "patch:vibe-code-bench",
    seriesLabel: "Vibe Code Bench",
    match: (id, name) => {
      if (id === "vibe-code-v1-1-1 overall" || id === "vibe-code-v1-1-1" || /\bvibe code v1\.1\.1\b/.test(name)) {
        return { versionLabel: "v1.1.1", rank: 10101 }
      }
      if (id === "vibe-code-v1-1 overall" || id === "vibe-code-v1-1" || id === "vibe-code" || name === "vibe code") {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "vibe-code-v1 overall" || id === "vibe-code-v1" || /\bvibe code v1(?:\s+overall)?$/.test(name)) {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai VCB 1-100: v1 -> v1.1
  {
    kind: "patch",
    seriesKey: "patch:vcb-1-100",
    seriesLabel: "VCB-1-100",
    match: (id, name) => {
      if (id === "vcb-1-100-v1-1 overall" || id === "vcb-1-100-v1-1" || /\bvcb-1-100 v1\.1\b/.test(name)) {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "vcb-1-100 overall" || id === "vcb-1-100" || name === "vcb-1-100") {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Terminal-Bench 2.0 -> 2.1 (verified refresh of the exact same 89 tasks).
  // Terminal-Bench 1.0, 3.0, and 4.0 are major successors (Type 2) and stay separate.
  {
    kind: "patch",
    seriesKey: "patch:terminal-bench-2",
    seriesLabel: "Terminal-Bench 2",
    match: (id, name) => {
      if (id === "terminal-bench-2-1" || id === "terminal-bench-2.1" || /\bterminal[- ]bench 2\.1\b/.test(name)) {
        return { versionLabel: "2.1", rank: 20100 }
      }
      if (id === "terminal-bench-2" || id === "terminal-bench-2.0" || /\bterminal[- ]bench 2\.0\b/.test(name)) {
        return { versionLabel: "2.0", rank: 20000 }
      }
      return null
    },
  },
  // Vals.ai Code Migration: v1 ("code-migration") -> v1.1 ("code-migration-v1-1")
  {
    kind: "patch",
    seriesKey: "patch:code-migration",
    seriesLabel: "Code Migration",
    match: (id, name) => {
      if (
        id === "code-migration-v1-1 overall" ||
        id === "code-migration-v1-1" ||
        /^code migration v1\.1(?:\s+overall)?$/.test(name)
      ) {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "code-migration" || name === "code migration") {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai Excel Modeling Benchmark (EMB): v1 ("emb-vals") -> v1.1 ("emb-v1-1")
  {
    kind: "patch",
    seriesKey: "patch:emb",
    seriesLabel: "EMB",
    match: (id, name) => {
      if (id === "emb-v1-1 overall" || id === "emb-v1-1" || /^emb v1\.1(?:\s+overall)?$/.test(name)) {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "emb-vals" || id === "emb" || name === "emb") {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai HLAB (Harvey's Legal Agent Benchmark): v1 ("hlab-v1") -> v1.1 ("hlab")
  {
    kind: "patch",
    seriesKey: "patch:hlab",
    seriesLabel: "HLAB",
    match: (id, name) => {
      if (id === "hlab" || name === "hlab" || name === "harvey's legal agent benchmark") {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "hlab-v1 overall" || id === "hlab-v1" || /^hlab v1(?:\s+overall)?$/.test(name)) {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai SAGE: v1 ("sage-v1") -> v1.1 ("sage")
  {
    kind: "patch",
    seriesKey: "patch:sage",
    seriesLabel: "SAGE",
    match: (id, name) => {
      if (id === "sage" || name === "sage") {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "sage-v1 overall" || id === "sage-v1" || /^sage v1(?:\s+overall)?$/.test(name)) {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai Proof Bench: v1 ("proof bench v1 overall") -> v1.1 ("proof-bench")
  {
    kind: "patch",
    seriesKey: "patch:proof-bench",
    seriesLabel: "Proof Bench",
    match: (id, name) => {
      if (id === "proof-bench" || id === "proof_bench" || name === "proof bench") {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (
        id === "proof bench v1 overall" ||
        id === "proof-bench-v1" ||
        /^proof bench v1(?:\s+overall)?$/.test(name)
      ) {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai CyberBench: v1 ("cyber-v1") -> v1.1 ("cyberbench")
  {
    kind: "patch",
    seriesKey: "patch:cyberbench",
    seriesLabel: "CyberBench",
    match: (id, name) => {
      if (id === "cyberbench" || id === "cyber" || name === "cyberbench") {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (id === "cyber-v1 overall" || id === "cyber-v1" || /^cyber v1(?:\s+overall)?$/.test(name)) {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Vals.ai Finance Agent v2: v2 ("finance-agent-v2" / "fabv2") -> v2.1 ("fabv2-1")
  {
    kind: "patch",
    seriesKey: "patch:finance-agent-v2",
    seriesLabel: "Finance Agent v2",
    match: (id, name) => {
      if (id === "fabv2-1 overall" || id === "fabv2-1" || /^fab v2\.1(?:\s+overall)?$/.test(name)) {
        return { versionLabel: "v2.1", rank: 20100 }
      }
      if (id === "finance-agent-v2" || id === "fabv2" || name === "finance agent (v2)" || name === "fab v2") {
        return { versionLabel: "v2", rank: 20000 }
      }
      return null
    },
  },
  // Vals.ai Finance Agent v1: v1 ("finance agent v1 overall") -> v1.1 ("finance-agent")
  {
    kind: "patch",
    seriesKey: "patch:finance-agent-v1",
    seriesLabel: "Finance Agent v1",
    match: (id, name) => {
      if (id === "finance-agent" || name === "finance agent") {
        return { versionLabel: "v1.1", rank: 10100 }
      }
      if (
        id === "finance agent v1 overall" ||
        id === "finance-agent-v1" ||
        /^finance agent v1(?:\s+overall)?$/.test(name)
      ) {
        return { versionLabel: "v1", rank: 10000 }
      }
      return null
    },
  },
  // Epoch AI FrontierMath Tiers 1-3: dated v1 (2025-02-28) -> v2 bugfix
  {
    kind: "patch",
    seriesKey: "patch:frontiermath-tiers-1-3",
    seriesLabel: "FrontierMath Tiers 1–3",
    match: (id, name) => {
      if (id.includes("frontiermath-tiers-1-3-v2") || /frontiermath tiers 1[\s-]3 v2/.test(name)) {
        return { versionLabel: "v2", rank: 20000 }
      }
      if (id.includes("frontiermath-2025-02-28") || /frontiermath 2025[\s-]02[\s-]28/.test(name)) {
        return { versionLabel: "v1 (2025-02-28)", rank: 10000 }
      }
      return null
    },
  },
  // Epoch AI FrontierMath Tier 4: dated v1 (2025-07-01) -> v2 bugfix
  {
    kind: "patch",
    seriesKey: "patch:frontiermath-tier-4",
    seriesLabel: "FrontierMath Tier 4",
    match: (id, name) => {
      if (id.includes("frontiermath-tier-4-v2") || /frontiermath tier 4 v2/.test(name)) {
        return { versionLabel: "v2", rank: 20000 }
      }
      if (id.includes("frontiermath-tier-4-2025-07-01") || /frontiermath tier 4 2025[\s-]07[\s-]01/.test(name)) {
        return { versionLabel: "v1 (2025-07-01)", rank: 10000 }
      }
      return null
    },
  },
  // DeepSWE: 1.0 ("deepswe") -> 1.1 ("deepswe-1-1")
  {
    kind: "patch",
    seriesKey: "patch:deepswe-1",
    seriesLabel: "DeepSWE",
    match: (id, name) => {
      if (id === "deepswe-1-1" || id === "deepswe-1.1" || name === "deepswe 1.1") {
        return { versionLabel: "1.1", rank: 10100 }
      }
      if (id === "deepswe" || name === "deepswe") {
        return { versionLabel: "1.0", rank: 10000 }
      }
      return null
    },
  },

  // -------------------------------------------------------------------------
  // Type 3: Rolling / Time-Window Editions (folded under "+N older edition(s)")
  // -------------------------------------------------------------------------

  // AIME annual competition editions (excludes "Tool Integrated" & "Otis Mock AIME")
  {
    kind: "edition",
    seriesKey: "edition:aime",
    seriesLabel: "AIME",
    match: (id, name) => {
      if (/tool|otis|mock/.test(id) || /tool|otis|mock/.test(name)) return null
      const m = /^(?:aime)[\s-]+(202\d)$/.exec(id) ?? /^(?:aime)\s+(202\d)$/.exec(name)
      if (m) {
        const year = Number(m[1])
        return { versionLabel: String(year), rank: year * 100 }
      }
      if (id === "aime" || name === "aime") {
        return { versionLabel: "rolling", rank: 202300 }
      }
      return null
    },
  },
  // LiveCodeBench rolling problem-window releases (v1..v6 + rolling); excludes "Pro"
  {
    kind: "edition",
    seriesKey: "edition:livecodebench",
    seriesLabel: "LiveCodeBench",
    match: (id, name) => {
      if (/\bpro\b/.test(id) || /\bpro\b/.test(name)) return null
      const m =
        /^livecodebench[\s-]+v(\d+)(?:[\s-]+.*)?$/.exec(id) ??
        /^livecodebench\s+v(\d+)(?:\s+.*)?$/.exec(name)
      if (m) {
        const v = Number(m[1])
        return { versionLabel: `v${v}`, rank: v * 100 }
      }
      if (id === "livecodebench" || name === "livecodebench") {
        return { versionLabel: "rolling", rank: 450 }
      }
      return null
    },
  },
  // LiveBench rolling vs dated snapshot drops (excludes sub-domains like Coding/Math/Reasoning)
  {
    kind: "edition",
    seriesKey: "edition:livebench",
    seriesLabel: "LiveBench",
    match: (id, name) => {
      if (id === "livebench" || name === "livebench") {
        return { versionLabel: "latest", rank: 99999999 }
      }
      const m =
        /^livebench[\s-]+(\d{4})[-]?(\d{2})[-]?(\d{2})$/.exec(id) ??
        /^livebench\s+(\d{4})[-]?(\d{2})[-]?(\d{2})$/.exec(name)
      if (m) {
        const ymd = Number(`${m[1]}${m[2]}${m[3]}`)
        return { versionLabel: `${m[1]}-${m[2]}-${m[3]}`, rank: ymd }
      }
      return null
    },
  },
  // HMMT seasonal competition editions (e.g. HMMT Feb 2025, HMMT Nov 2025, HMMT 2026)
  {
    kind: "edition",
    seriesKey: "edition:hmmt",
    seriesLabel: "HMMT",
    match: (id, name) => {
      const m =
        /^hmmt[\s-]+(?:(feb(?:ruary)?|nov(?:ember)?)[\s-]+)?(202\d)$/.exec(id) ??
        /^hmmt\s+(?:(feb(?:ruary)?|nov(?:ember)?)\s+)?(202\d)$/.exec(name)
      if (!m) return null
      const year = Number(m[2])
      const mon = m[1]?.startsWith("nov") ? 11 : m[1]?.startsWith("feb") ? 2 : 6
      const label = m[1] ? `${m[1].startsWith("nov") ? "Nov" : "Feb"} ${year}` : String(year)
      return { versionLabel: label, rank: year * 100 + mon }
    },
  },
]

/**
 * Return Type 1 (patch revision) or Type 3 (rolling edition) metadata for a
 * benchmark, or null if it should never be folded into a version group.
 */
export function getPatchRevisionInfo(
  benchmarkId: string | null | undefined,
  displayName?: string | null,
): PatchRevisionInfo | null {
  const id = normId(benchmarkId)
  const name = (displayName ?? "").trim().toLowerCase()
  if (!id && !name) return null
  for (const rule of CURATED_PATCH_RULES) {
    const hit = rule.match(id, name)
    if (hit) {
      return {
        kind: rule.kind,
        seriesKey: rule.seriesKey,
        seriesLabel: rule.seriesLabel,
        versionLabel: hit.versionLabel,
        rank: hit.rank,
      }
    }
  }
  return null
}

export interface SupersededPatchNotice {
  kind: VersionFoldKind
  seriesLabel: string
  currentVersion: string
  latestId: string
  latestName: string
  latestVersion: string
  latestHref: string
}

/**
 * Given a benchmark and the full benchmark index, return a notice when the
 * benchmark is an older Type 1 patch revision or Type 3 rolling edition and a
 * newer version exists in the corpus.
 */
export function findSupersedingPatch(
  entry: { id: string; name: string },
  allEntries: ReadonlyArray<{ id: string; name: string; href: string }>,
): SupersededPatchNotice | null {
  const current = getPatchRevisionInfo(entry.id, entry.name)
  if (!current) return null

  let best: { entry: { id: string; name: string; href: string }; info: PatchRevisionInfo } | null = null
  for (const candidate of allEntries) {
    if (candidate.id === entry.id) continue
    const info = getPatchRevisionInfo(candidate.id, candidate.name)
    if (!info || info.seriesKey !== current.seriesKey) continue
    if (info.rank <= current.rank) continue
    if (!best || info.rank > best.info.rank) {
      best = { entry: candidate, info }
    }
  }
  if (!best) return null

  return {
    kind: current.kind,
    seriesLabel: current.seriesLabel,
    currentVersion: current.versionLabel,
    latestId: best.entry.id,
    latestName: best.entry.name,
    latestVersion: best.info.versionLabel,
    latestHref: best.entry.href,
  }
}

export interface FoldedOlderVersions<T> {
  kind: VersionFoldKind
  seriesLabel: string
  leadVersion: string
  items: Array<{ item: T; versionLabel: string; rank: number }>
}

/**
 * Fold older Type 1 patch revisions and Type 3 rolling editions under their
 * newest revision/edition on a model detail page. Never averages scores —
 * older items are kept intact for an expandable sub-list.
 */
export function foldOlderBenchmarkVersions<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  getRevision: (item: T) => PatchRevisionInfo | null,
): {
  visible: T[]
  olderByLeadKey: Map<string, FoldedOlderVersions<T>>
} {
  const bySeries = new Map<string, Array<{ item: T; info: PatchRevisionInfo }>>()
  for (const item of items) {
    const info = getRevision(item)
    if (!info) continue
    const list = bySeries.get(info.seriesKey) ?? []
    list.push({ item, info })
    bySeries.set(info.seriesKey, list)
  }

  const leadKeyBySeries = new Map<string, string>()
  const hiddenKeys = new Set<string>()
  const olderByLeadKey = new Map<string, FoldedOlderVersions<T>>()

  for (const [seriesKey, members] of bySeries) {
    if (members.length < 2) continue
    // Highest rank = newest revision/edition leads the row.
    const sorted = [...members].sort((a, b) => b.info.rank - a.info.rank)
    // Only fold when there are genuinely distinct revisions/editions.
    const distinctRanks = new Set(sorted.map((m) => m.info.rank))
    if (distinctRanks.size < 2) continue
    const lead = sorted[0]
    const leadKey = getKey(lead.item)
    leadKeyBySeries.set(seriesKey, leadKey)
    const older = sorted.slice(1)
    for (const o of older) hiddenKeys.add(getKey(o.item))
    olderByLeadKey.set(leadKey, {
      kind: lead.info.kind,
      seriesLabel: lead.info.seriesLabel,
      leadVersion: lead.info.versionLabel,
      items: older.map((o) => ({
        item: o.item,
        versionLabel: o.info.versionLabel,
        rank: o.info.rank,
      })),
    })
  }

  const visible: T[] = []
  const emittedLeadKeys = new Set<string>()
  for (const item of items) {
    const key = getKey(item)
    if (hiddenKeys.has(key)) continue
    if (emittedLeadKeys.has(key)) continue
    emittedLeadKeys.add(key)
    visible.push(item)
  }

  return { visible, olderByLeadKey }
}

export function formatOlderVersionsPillLabel(folded: {
  kind: VersionFoldKind
  items: readonly unknown[]
}): string {
  const n = folded.items.length
  if (folded.kind === "edition") {
    return `+${n} older ${n === 1 ? "edition" : "editions"}`
  }
  return `+${n} earlier ${n === 1 ? "version" : "versions"}`
}

// ---------------------------------------------------------------------------
// Companion & sibling-series adjacency clustering (for model detail pages)
// ---------------------------------------------------------------------------

/** Leading evaluator / publisher prefixes stripped when matching companion stems. */
const EVALUATOR_PREFIX_RE =
  /^(?:epoch[\s-]+ai|vals[\s.-]*ai|scale(?:\s+ai)?|openai|anthropic|google|deepmind|meta|councilof[\s-]*ai|lmarena|artificial\s+analysis)\s+/i

/** Single-word stems that are too generic to cluster unrelated benchmarks on their own. */
const GENERIC_CLUSTER_STEMS = new Set([
  "agent",
  "arena",
  "audio",
  "auto",
  "bench",
  "benchmark",
  "chat",
  "code",
  "coding",
  "core",
  "data",
  "deep",
  "eval",
  "frontier",
  "general",
  "hard",
  "index",
  "lite",
  "live",
  "long",
  "math",
  "mega",
  "mini",
  "multi",
  "omni",
  "open",
  "pro",
  "real",
  "reasoning",
  "safety",
  "score",
  "simple",
  "super",
  "test",
  "tool",
  "ultra",
  "vibe",
  "video",
  "vision",
  "web",
])

/** Trailing variant suffixes that should sort *after* their base benchmark inside a cluster. */
const SECONDARY_VARIANT_SUFFIX_RE =
  /\b(?:bash|lite|mini|hard|extended|private|public|offline|online|science|small|micro|nano|tiny|base|raw|subset|fast|quick|short)\b/i

/**
 * Explicit cross-alias companion bridges where two distinct companion benchmarks
 * intentionally stay separate rows (never merged or averaged) but belong adjacent
 * to each other visually inside the same category.
 */
const EXPLICIT_COMPANION_BRIDGES: ReadonlyArray<{
  clusterKey: string
  match: (idLower: string, nameLower: string) => boolean
}> = [
  // Vals.ai Vibe Code Bench <-> VCB-1-100 (explicitly excludes Reka's Vibe Eval)
  {
    clusterKey: "companion:vibe-code",
    match: (id, name) =>
      /\bvibe[\s-]+code\b/.test(id) ||
      /\bvibe[\s-]+code\b/.test(name) ||
      /\bvcb[\s-]+1[\s-]+100\b/.test(id) ||
      /\bvcb[\s-]+1[\s-]+100\b/.test(name),
  },
  // Vals.ai FAB (Finance Agent Benchmark) <-> Finance Agent
  {
    clusterKey: "companion:finance-agent",
    match: (id, name) =>
      /^fab(?:v?2|24)\b/.test(id) ||
      /^fab\s+(?:v?2|24)\b/.test(name) ||
      /\bfinance[\s-]+agent\b/.test(id) ||
      /\bfinance[\s-]+agent\b/.test(name),
  },
  // Recursive Self-Improvement (RSI) suite & companion evals
  {
    clusterKey: "companion:rsi",
    match: (id, name) => /\brsi\b/.test(id) || /\brsi\b/.test(name),
  },
]

function cleanClusterTokens(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function stripLeadingEvaluator(clean: string): string {
  const stripped = clean.replace(EVALUATOR_PREFIX_RE, "").trim()
  if (!stripped || stripped.length < 3) return clean
  const firstToken = stripped.split(" ")[0] ?? ""
  if (!stripped.includes(" ") && GENERIC_CLUSTER_STEMS.has(firstToken)) return clean
  return stripped
}

/**
 * Compute a stable companion/sibling cluster key for a benchmark row.
 *
 * Rows sharing a key within the same category are placed adjacent to each other
 * (anchored at their highest-relevance member) with a subtle visual rail, without
 * merging or averaging their scores.
 */
export function getCompanionClusterKey(input: {
  id?: string | null
  name: string
  relatedGroupKey?: string | null
}): string | null {
  // A community page's name can match a benchmark it has nothing to do with, so
  // only its own author's group counts, never a key found through its name.
  const author = communityAuthor(input.id)
  if (author) {
    return input.relatedGroupKey?.startsWith(communityGroupPrefix(author)) ? `group:${input.relatedGroupKey}` : null
  }

  const idClean = cleanClusterTokens(normId(input.id))
  const nameClean = cleanClusterTokens(input.name)

  for (const bridge of EXPLICIT_COMPANION_BRIDGES) {
    if (bridge.match(idClean, nameClean)) {
      return bridge.clusterKey
    }
  }

  // Primary signal: normalized relatedGroupKey from lib/benchmark-names.ts
  if (input.relatedGroupKey) {
    const groupNorm = stripLeadingEvaluator(cleanClusterTokens(input.relatedGroupKey))
    if (groupNorm && (!GENERIC_CLUSTER_STEMS.has(groupNorm) || groupNorm.includes(" "))) {
      return `group:${groupNorm}`
    }
  }

  // Fallback for rows that missed assignGroups due to an evaluator prefix (e.g.
  // "Epoch AI PosttrainBench" alongside "PosttrainBench Lite", or "Epoch AI FrontierCode"
  // alongside "FrontierCode 2.0").
  let stem = stripLeadingEvaluator(nameClean)
  // Peel trailing version / edition / common companion modifiers to find the core stem.
  stem = stem
    .replace(/\s+(?:overall|private|public|verified|pro|lite|mini|hard|bash|extended|main|online|offline)$/g, "")
    .replace(/\s+(?:v?\d+(?:\s+\d+){0,2}|20\d{2})$/g, "")
    .trim()

  if (!stem || stem.length < 4) return null
  if (!stem.includes(" ") && GENERIC_CLUSTER_STEMS.has(stem)) return null
  return `group:${stem}`
}

export type CompanionClusterPosition = "solo" | "start" | "middle" | "end"

export interface CompanionClusteredItem<T> {
  item: T
  clusterKey: string | null
  position: CompanionClusterPosition
  clusterSize: number
}

function versionNumericTuple(name: string): { base: string; nums: number[] } | null {
  const clean = stripLeadingEvaluator(cleanClusterTokens(name))
  const parsed = parseVersion(name)
  if (!parsed || parsed.parts.length === 0) return null
  const base = stripLeadingEvaluator(cleanClusterTokens(parsed.stemLabel))
  if (!base || base === clean) return null
  return { base, nums: parsed.parts }
}

function compareTuplesDesc(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    if (av !== bv) return bv - av
  }
  return 0
}

/**
 * Sort benchmark items within a single category so companion benchmarks and sibling
 * series sit immediately adjacent to each other, anchored at the position of their
 * highest-ranked (most relevant) member.
 */
export function sortWithCompanionAdjacency<T>(
  items: readonly T[],
  opts: {
    getOrderIndex: (item: T) => number
    getDisplayName: (item: T) => string
    getClusterKey: (item: T) => string | null
  },
): CompanionClusteredItem<T>[] {
  if (items.length <= 1) {
    return items.map((item) => ({ item, clusterKey: null, position: "solo", clusterSize: 1 }))
  }

  type Bucket = {
    key: string | null
    anchorOrder: number
    anchorName: string
    members: Array<{ item: T; orderIndex: number; displayName: string; normName: string }>
  }

  const byCluster = new Map<string, Bucket>()
  const buckets: Bucket[] = []

  for (const item of items) {
    const orderIndex = opts.getOrderIndex(item)
    const displayName = opts.getDisplayName(item)
    const normName = stripLeadingEvaluator(cleanClusterTokens(displayName))
    const clusterKey = opts.getClusterKey(item)

    if (!clusterKey) {
      buckets.push({
        key: null,
        anchorOrder: orderIndex,
        anchorName: displayName,
        members: [{ item, orderIndex, displayName, normName }],
      })
      continue
    }

    let bucket = byCluster.get(clusterKey)
    if (!bucket) {
      bucket = {
        key: clusterKey,
        anchorOrder: orderIndex,
        anchorName: displayName,
        members: [],
      }
      byCluster.set(clusterKey, bucket)
      buckets.push(bucket)
    }
    bucket.members.push({ item, orderIndex, displayName, normName })
    if (
      orderIndex < bucket.anchorOrder ||
      (orderIndex === bucket.anchorOrder &&
        displayName.localeCompare(bucket.anchorName, undefined, { numeric: true, sensitivity: "base" }) < 0)
    ) {
      bucket.anchorOrder = orderIndex
      bucket.anchorName = displayName
    }
  }

  // Order clusters by their anchor (most relevant member first).
  buckets.sort(
    (a, b) =>
      a.anchorOrder - b.anchorOrder ||
      a.anchorName.localeCompare(b.anchorName, undefined, { numeric: true, sensitivity: "base" }),
  )

  const out: CompanionClusteredItem<T>[] = []
  for (const bucket of buckets) {
    if (bucket.members.length === 1) {
      out.push({
        item: bucket.members[0].item,
        clusterKey: null,
        position: "solo",
        clusterSize: 1,
      })
      continue
    }

    // Order members inside an adjacent companion cluster:
    // 1. If two rows share the exact same base stem with different numeric versions
    //    (e.g. ARC-AGI 3 vs 2, Terminal-Bench 4.0 vs 2.1), newest version first.
    // 2. If one row is a strict base prefix of the other and the extra suffix is a
    //    secondary modifier (e.g. Ramp SWE-bench v2 vs Bash, PosttrainBench vs Lite,
    //    HealthBench vs Hard), base row first.
    // 3. Otherwise keep relevance order (orderIndex asc), then displayName asc.
    const sortedMembers = [...bucket.members].sort((a, b) => {
      const va = versionNumericTuple(a.displayName)
      const vb = versionNumericTuple(b.displayName)
      if (va && vb && va.base === vb.base) {
        const cmp = compareTuplesDesc(va.nums, vb.nums)
        if (cmp !== 0) return cmp
      } else if (va && !vb && va.base === b.normName) {
        // Versioned successor (e.g. "ARC-AGI 2") ahead of unversioned v1 ("ARC-AGI").
        return -1
      } else if (vb && !va && vb.base === a.normName) {
        return 1
      }

      if (b.normName.startsWith(`${a.normName} `)) {
        const tail = b.normName.slice(a.normName.length + 1)
        if (SECONDARY_VARIANT_SUFFIX_RE.test(tail)) return -1
      }
      if (a.normName.startsWith(`${b.normName} `)) {
        const tail = a.normName.slice(b.normName.length + 1)
        if (SECONDARY_VARIANT_SUFFIX_RE.test(tail)) return 1
      }

      return (
        a.orderIndex - b.orderIndex ||
        a.displayName.localeCompare(b.displayName, undefined, { numeric: true, sensitivity: "base" })
      )
    })

    const size = sortedMembers.length
    sortedMembers.forEach((m, i) => {
      out.push({
        item: m.item,
        clusterKey: bucket.key,
        position: i === 0 ? "start" : i === size - 1 ? "end" : "middle",
        clusterSize: size,
      })
    })
  }

  return out
}
