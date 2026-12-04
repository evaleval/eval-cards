// Smart multi-subtask & multi-metric suite grouping for Model Detail pages.
//
// Solves flat row explosion (e.g., Vals.ai `fabv2-1` spawning 11 rows,
// `Legal Index` spawning 10+, `Finance Index`, `EMB v1.1`, `RSI Index`,
// `Robo Bench`) by:
//   1. Grouping explicit `is_slice && parent_benchmark_id` children with their parent.
//   2. Grouping sibling subtasks that share a `(sourceSlug, suiteStem)` or curated
//      multi-subtask prefix stem (using `lib/benchmark-names` + suite stem detection).
//   3. Partitioning metrics into four roles:
//        - `primary`: headline capability score driving the main cell & peer strip
//        - `secondary`: alternate capability measures (clickable inline pivot chips)
//        - `operational`: cost / latency / throughput / tokens (attached horizontally)
//        - `uncertainty`: stderr / CI (attached onto the parent score as `±SE`)
//   4. Anchoring official `Overall` / aggregate rows at the top of a suite and
//      NEVER fabricating an average across heterogeneous units or scales.

import { areaOf, type AreaId } from "@/lib/benchmark-areas"
import { assignGroups, displayName, nameTokens } from "@/lib/benchmark-names"

export type MetricRole = "primary" | "secondary" | "operational" | "uncertainty"

export type ProvenanceKind = "first_party" | "third_party" | "collaborative" | "unspecified"

export interface MetricReading {
  metricId: string
  label: string
  role: MetricRole
  value: number
  displayValue: string
  canonicalValue?: number | null
  unit?: string | null
  /** True when the reading is on a 0–1 or 0–100 percent-like scale. */
  isPercentScale?: boolean
  /** Non-null when this reading is a plain physical/points quantity (Elo, USD, s, tok). */
  plainUnit?: string | null
  statedUnitless?: boolean
  lowerIsBetter?: boolean | null
  stderr?: number | null
  rank?: { position: number; total: number } | null
  provenance: ProvenanceKind
  sourceName: string
  evalHref: string
  evalSummaryId?: string
}

/** Input row normalized from either OverlapRow or summary/glance data. */
export interface ModelMetricRowInput<TRaw = unknown> {
  rowKey: string
  canonicalKey: string
  displayName: string
  evalSummaryId: string
  evalHref: string
  category: string
  area?: AreaId
  /** Explicit slice / parent links when provided by the warehouse. */
  isSlice?: boolean
  parentBenchmarkId?: string | null
  /** Source / composite family key (e.g. "vals-ai", "artificial-analysis"). */
  sourceKey: string
  sourceName: string
  provenance: ProvenanceKind
  /** Optional related group key from benchmark-index / categories endpoint. */
  relatedGroupKey?: string | null
  /** Primary reading for this row. */
  primary: MetricReading
  /** Extra metrics on the same evaluation (secondary capability, operational, uncertainty). */
  extraMetrics?: MetricReading[]
  /** Component parts already attached to an appearance (e.g. `app.parts` / `app.ownEvalParts`). */
  parts?: Array<{
    evalSummaryId: string
    name: string
    metricName: string
    score: number
    displayScore: string
    unit: string | null
    statedUnitless?: boolean
    rank: { position: number; total: number } | null
    evalHref?: string
  }>
  /** Multiple sources reporting the same canonical row (for dedupe badges). */
  sources?: Array<{
    key: string
    name: string
    provenance: ProvenanceKind
    displayScore?: string
  }>
  /** Order index from benchmark-index (lower = higher priority). */
  orderIndex?: number
  /** Arbitrary reference back to the original row object for UI rendering. */
  raw?: TRaw
}

export interface SuiteSubtaskRow<TRaw = unknown> {
  subtaskKey: string
  /** Prefix-stripped subtask name (e.g., "Earnings Analysis", "Other Civil"). */
  label: string
  /** Full original benchmark/subtask name. */
  fullName: string
  evalSummaryId: string
  evalHref: string
  primary: MetricReading
  secondary: MetricReading[]
  operational: MetricReading[]
  uncertainty: MetricReading | null
  sources: Array<{
    key: string
    name: string
    provenance: ProvenanceKind
    displayScore?: string
  }>
  orderIndex: number
  raw?: TRaw
}

export interface SubtaskSpreadPoint {
  subtaskKey: string
  label: string
  /** 0..1 normalized bar height for the micro sparkbar. */
  norm: number
  raw: string
  rank: { position: number; total: number } | null
}

export interface SubtaskSpreadSummary {
  min: number
  max: number
  minDisplay: string
  maxDisplay: string
  unit: string | null
  strongest: SubtaskSpreadPoint
  weakest: SubtaskSpreadPoint
  scores: SubtaskSpreadPoint[]
}

export interface ModelSuiteGroup<TRaw = unknown> {
  /** Stable key for expansion state & `?open=` URL sync. */
  suiteKey: string
  /** URL-safe short slug for `?open=<slug>`. */
  openSlug: string
  /** Normalized parent display name (e.g. "FAB v2.1", "Legal Index", "Robo Bench"). */
  displayName: string
  category: string
  area: AreaId
  /** True when this group collapses >=2 subtasks or >=2 capability/operational metrics. */
  isSuite: boolean
  /** True when this group has folded subtasks (vs. a single task with multiple metrics). */
  hasSubtasks: boolean
  /** Official overall/aggregate row when present (e.g. `fabv2 1 Overall`, `Legal Index Overall`).
   *  Null when no official aggregate exists or units are heterogeneous — NEVER fabricated. */
  officialAggregate: MetricReading | null
  /** Original raw row backing the official aggregate (for peer strip & hover card). */
  officialAggregateRaw?: TRaw
  /** Operational companion metrics (cost, latency, tokens) surfaced horizontally on the parent row. */
  operational: MetricReading[]
  /** Secondary capability metrics on the root/parent eval (clickable inline pivot chips). */
  secondaryMetrics: MetricReading[]
  /** Uncertainty companion metric attached to the official aggregate (if present). */
  uncertainty: MetricReading | null
  /** Subtasks folded inside the expandable nested Subtask × Metric matrix. */
  subtasks: SuiteSubtaskRow<TRaw>[]
  /** Homogeneous min..max spread + sparkbar points across subtasks (null if heterogeneous). */
  subtaskSpread: SubtaskSpreadSummary | null
  /** Median rank across ranked subtasks when no official aggregate rank exists. */
  medianRank: { position: number; total: number } | null
  /** Distinct secondary + operational column headers across subtasks for the Subtask Matrix. */
  matrixColumns: Array<{
    key: string
    label: string
    role: "secondary" | "operational"
    unit?: string | null
  }>
  /** Deduplicated sources across the suite. */
  sources: Array<{
    key: string
    name: string
    provenance: ProvenanceKind
    displayScore?: string
  }>
  /** True when all subtasks share the exact same source set (so the drawer can omit per-row source). */
  sourcesUniform: boolean
  /** Ordering rank inherited from the highest-priority constituent row. */
  orderIndex: number
  /** Count of underlying raw rows folded into this suite. */
  rawRowCount: number
  /** For non-suite single rows, direct pointer to the single underlying row. */
  singleRaw?: TRaw
}

// ---------------------------------------------------------------------------
// 1. Metric role classification
// ---------------------------------------------------------------------------

const UNCERTAINTY_PATTERN =
  /(?:^|[\s_\-/:.])(stderr|std_err|standard_error|sem|ci95|ci_95|confidence_interval|margin_of_error|std_dev|stddev)(?:$|[\s_\-/:.])/i

const COST_PATTERN =
  /(?:^|[\s_\-/:.])(cost|price|usd|dollar|spend|pricing|cost_per_task|cost_per_trajectory|total_cost|blended_price)(?:$|[\s_\-/:.])/i

const LATENCY_PATTERN =
  /(?:^|[\s_\-/:.])(latency|duration|response_time|mean_response_time|ttft|time_to_first|elapsed|runtime|wall_time|rtfx|speed|throughput|tokens_per_second|tok_per_sec|tok\/s|ms|sec|seconds)(?:$|[\s_\-/:.])/i

const TOKENS_PATTERN =
  /(?:^|[\s_\-/:.])(tokens|token_count|avg_tokens|output_tokens|input_tokens|response_length|summary_length|word_count|char_count|avg_length)(?:$|[\s_\-/:.])/i

const OPERATIONAL_UNIT_PATTERN =
  /^(?:usd|usd_per_.*|\$|dollars?|s|sec|secs|seconds?|ms|milliseconds?|min|minutes?|tokens?|tok|tokens_per_second|tok\/s|rtfx|words?|chars?)$/i

const SECONDARY_CAPABILITY_PATTERN =
  /(?:^|[\s_\-/:.])(pass\^[2-9]|pass@(?:[2-9]|\d{2,})|calibration|ece|brier|macro_f1|micro_f1|loose|strict|lenient|refusal|answer_rate|hallucination|avg_attempts|attempts|length_controlled|discrete_win_rate|all_pass)(?:$|[\s_\-/:.])/i

export function classifyMetricRole(input: {
  metricId?: string | null
  label?: string | null
  unit?: string | null
  group?: string | null
  isPrimaryHint?: boolean
}): MetricRole {
  const id = (input.metricId ?? "").trim()
  const label = (input.label ?? "").trim()
  const unit = (input.unit ?? "").trim()
  const group = (input.group ?? "").trim().toLowerCase()
  const combined = `${id} ${label}`.trim()

  if (UNCERTAINTY_PATTERN.test(combined) || group === "uncertainty" || group === "stderr") {
    return "uncertainty"
  }

  if (
    group === "cost" ||
    group === "latency" ||
    group === "efficiency" ||
    group === "speed" ||
    group === "tokens" ||
    OPERATIONAL_UNIT_PATTERN.test(unit) ||
    COST_PATTERN.test(combined) ||
    LATENCY_PATTERN.test(combined) ||
    TOKENS_PATTERN.test(combined)
  ) {
    return "operational"
  }

  if (input.isPrimaryHint) {
    return "primary"
  }

  if (SECONDARY_CAPABILITY_PATTERN.test(combined)) {
    return "secondary"
  }

  return "primary"
}

// ---------------------------------------------------------------------------
// 2. Suite stem detection & display name normalization
// ---------------------------------------------------------------------------

/** Explicit suite stems that appear as flat sibling rows (notably Vals.ai & multi-subtask indices). */
const KNOWN_SUITE_PATTERNS: Array<{
  pattern: RegExp
  stemKey: string
  displayName: string
}> = [
  { pattern: /^fab\s*v?2[\s._-]*1(?:\b|$)/i, stemKey: "fabv2-1", displayName: "FAB v2.1" },
  { pattern: /^fab\s*v?2(?:\b|$)/i, stemKey: "fabv2", displayName: "FAB v2" },
  { pattern: /^fab\s*24(?:\s*v?1)?(?:\b|$)/i, stemKey: "fab24-v1", displayName: "FAB24 v1" },
  { pattern: /^emb[\s._-]*v?1[\s._-]*1(?:\b|$)/i, stemKey: "emb-v1-1", displayName: "EMB v1.1" },
  { pattern: /^emb[\s._-]*v?1(?:\b|$)/i, stemKey: "emb-v1", displayName: "EMB v1" },
  { pattern: /^legal[\s._-]+index(?:\b|$)/i, stemKey: "legal-index", displayName: "Legal Index" },
  { pattern: /^finance[\s._-]+index(?:\b|$)/i, stemKey: "finance-index", displayName: "Finance Index" },
  { pattern: /^rsi[\s._-]+index(?:\b|$)/i, stemKey: "rsi-index", displayName: "RSI Index" },
  { pattern: /^robo[\s._-]+bench(?:\b|$)/i, stemKey: "robo-bench", displayName: "Robo Bench" },
  { pattern: /^medqa[\s._-]+index(?:\b|$)/i, stemKey: "medqa-index", displayName: "MedQA Index" },
  { pattern: /^tax[\s._-]+bench(?:\b|$)/i, stemKey: "tax-bench", displayName: "Tax Bench" },
  { pattern: /^case[\s._-]+law(?:\s*v?2)?(?:\b|$)/i, stemKey: "case-law", displayName: "Case Law" },
  { pattern: /^corpfin[\s._-]*v?2(?:\b|$)/i, stemKey: "corpfin-v2", displayName: "CorpFin v2" },
  { pattern: /^mortgage[\s._-]+bench(?:\b|$)/i, stemKey: "mortgage-bench", displayName: "Mortgage Bench" },
]

/** Official aggregate / headline subtask labels. */
const OVERALL_LABEL_PATTERN =
  /^(?:overall|total|all|combined|aggregate|average|avg|mean|composite|full|headline|summary|main)$/i

/** Cleanly normalize a suite display name (e.g. "fabv2 1" → "FAB v2.1", "emb v1 1" → "EMB v1.1"). */
export function normalizeSuiteDisplayName(raw: string): string {
  const trimmed = raw.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim()
  if (!trimmed) return raw

  for (const known of KNOWN_SUITE_PATTERNS) {
    if (known.pattern.test(trimmed)) {
      const rest = trimmed.replace(known.pattern, "").trim()
      if (!rest) return known.displayName
    }
  }

  // Handle versioned acronyms like "fabv2 1" -> "FAB v2.1", "emb v1 1" -> "EMB v1.1"
  const compactVersionMatch = trimmed.match(/^([a-z]{2,6})\s*v(\d+)[\s._-]+(\d+)$/i)
  if (compactVersionMatch) {
    const [, acronym, major, minor] = compactVersionMatch
    return `${acronym.toUpperCase()} v${major}.${minor}`
  }

  return displayName(trimmed)
}

/** Match a benchmark name against known multi-subtask suite patterns. */
export function matchKnownSuitePattern(name: string): {
  stemKey: string
  displayName: string
  subtaskLabel: string
} | null {
  const cleaned = name.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim()
  for (const known of KNOWN_SUITE_PATTERNS) {
    const match = known.pattern.exec(cleaned)
    if (match) {
      const rest = cleaned
        .slice(match[0].length)
        .replace(/^[\s\-_:/|·]+/, "")
        .trim()
      return {
        stemKey: known.stemKey,
        displayName: known.displayName,
        subtaskLabel: rest,
      }
    }
  }
  return null
}

/** Strip a parent suite prefix from a subtask's full name cleanly. */
export function stripSuitePrefix(fullName: string, suiteDisplayName: string): string {
  const known = matchKnownSuitePattern(fullName)
  if (known && known.displayName.toLowerCase() === suiteDisplayName.toLowerCase()) {
    return known.subtaskLabel ? displayName(known.subtaskLabel) : "Overall"
  }

  const fullTokens = nameTokens(fullName)
  const suiteTokens = nameTokens(suiteDisplayName)
  if (
    suiteTokens.length > 0 &&
    fullTokens.length > suiteTokens.length &&
    suiteTokens.every((tok, idx) => fullTokens[idx] === tok)
  ) {
    // Walk through fullName consuming `suiteTokens.length` alphanumeric runs
    let consumed = 0
    let inToken = false
    let splitIdx = 0
    for (let i = 0; i < fullName.length; i++) {
      const isAlphaNum = /[a-z0-9+]/i.test(fullName[i])
      if (isAlphaNum && !inToken) {
        consumed += 1
        inToken = true
      } else if (!isAlphaNum && inToken) {
        inToken = false
        if (consumed === suiteTokens.length) {
          splitIdx = i
          break
        }
      }
    }
    if (splitIdx > 0) {
      const stripped = fullName
        .slice(splitIdx)
        .replace(/^[\s\-_:/|·]+/, "")
        .trim()
      if (stripped) return displayName(stripped)
    }
  }

  return displayName(fullName)
}

/** True when a stripped subtask label designates the suite's official aggregate/overall row. */
export function isOfficialAggregateLabel(subtaskLabel: string, fullName?: string, suiteName?: string): boolean {
  const trimmed = subtaskLabel.trim()
  if (!trimmed) return true
  if (OVERALL_LABEL_PATTERN.test(trimmed)) return true
  if (fullName && suiteName && nameTokens(fullName).join(" ") === nameTokens(suiteName).join(" ")) {
    return true
  }
  return false
}

/** Build a URL-safe short slug for `?open=` query synchronization. */
export function toOpenSlug(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

// ---------------------------------------------------------------------------
// 3. Unit / scale homogeneity & sparkbar normalization
// ---------------------------------------------------------------------------

function unitSignature(reading: MetricReading): string {
  if (reading.plainUnit) return `plain:${reading.plainUnit.toLowerCase()}`
  if (reading.statedUnitless) return "unitless"
  if (reading.isPercentScale || reading.unit === "%" || reading.unit === "percent" || reading.unit === "proportion") {
    return "percent"
  }
  if (reading.unit) return `unit:${reading.unit.toLowerCase()}`
  return "percent"
}

/** Normalize a reading onto 0..1 for sparkbar rendering when homogeneous. */
function normalizeReadingValue(reading: MetricReading, sig: string, minVal: number, maxVal: number): number {
  if (typeof reading.canonicalValue === "number" && Number.isFinite(reading.canonicalValue)) {
    return Math.max(0, Math.min(1, reading.canonicalValue))
  }
  if (sig === "percent") {
    if (reading.value >= 0 && reading.value <= 1 && !reading.isPercentScale) {
      return reading.value
    }
    if (reading.value >= 0 && reading.value <= 100) {
      return reading.value / 100
    }
  }
  const span = maxVal - minVal
  if (span > 0) {
    const t = (reading.value - minVal) / span
    return reading.lowerIsBetter ? 1 - t : t
  }
  return 0.5
}

/** Convert a reading to a comparable numeric value on the group's shared scale. */
function comparableNumeric(reading: MetricReading, sig: string): number {
  if (sig === "percent") {
    if (reading.isPercentScale || reading.value > 1.5) return reading.value
    return reading.value * 100
  }
  return reading.value
}

function formatSpreadBound(val: number, sample: MetricReading, sig: string): string {
  if (sig === "percent") {
    return `${val.toFixed(1)}%`
  }
  if (sample.plainUnit) {
    const abs = Math.abs(val)
    const num = abs >= 100 ? val.toFixed(0) : abs >= 10 ? val.toFixed(1) : val.toFixed(2)
    return `${num} ${sample.plainUnit}`
  }
  const abs = Math.abs(val)
  return abs >= 100 ? val.toFixed(1) : abs >= 10 ? val.toFixed(2) : val.toFixed(2)
}

function computeMedianRank(
  ranks: Array<{ position: number; total: number }>,
): { position: number; total: number } | null {
  if (ranks.length === 0) return null
  const sorted = [...ranks].sort(
    (a, b) => a.position / Math.max(1, a.total) - b.position / Math.max(1, b.total),
  )
  const mid = Math.floor(sorted.length / 2)
  return sorted[mid]
}

// ---------------------------------------------------------------------------
// 4. Compact operational metric formatting (e.g. "$0.42/task · 18.4s · 12k tok")
// ---------------------------------------------------------------------------

export function formatOperationalChip(reading: MetricReading): string {
  const labelLower = `${reading.metricId} ${reading.label} ${reading.unit ?? ""}`.toLowerCase()
  const v = reading.value
  if (!Number.isFinite(v)) return `${reading.label}: —`

  if (COST_PATTERN.test(labelLower) || /usd|\$/.test(reading.unit ?? "")) {
    const formatted =
      v >= 10 ? `$${v.toFixed(1)}` : v >= 0.1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(2)}`
    if (/per_1m|1m/i.test(labelLower)) return `${formatted}/1M`
    if (/per_task|trajectory/i.test(labelLower)) return `${formatted}/task`
    return formatted
  }

  if (/tokens_per_second|tok\/s|tok_per_sec/i.test(labelLower)) {
    return `${v >= 10 ? v.toFixed(0) : v.toFixed(1)} tok/s`
  }

  if (LATENCY_PATTERN.test(labelLower) || /^(?:s|sec|seconds?|ms|milliseconds?)$/i.test(reading.unit ?? "")) {
    if (/^ms|millisecond/i.test(reading.unit ?? "") || /_ms$/i.test(reading.metricId)) {
      return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`
    }
    return `${v >= 10 ? v.toFixed(1) : v.toFixed(2)}s`
  }

  if (TOKENS_PATTERN.test(labelLower) || /^tok/i.test(reading.unit ?? "")) {
    if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M tok`
    if (v >= 1_000) return `${(v / 1_000).toFixed(1)}k tok`
    return `${Math.round(v)} tok`
  }

  return reading.displayValue || `${v}`
}

// ---------------------------------------------------------------------------
// 5. Core grouping algorithm: groupModelRowsIntoSuites
// ---------------------------------------------------------------------------

/** Deduplicate source badges across rows in stable order. */
function dedupeSources(
  lists: Array<Array<{ key: string; name: string; provenance: ProvenanceKind; displayScore?: string }>>,
): Array<{ key: string; name: string; provenance: ProvenanceKind; displayScore?: string }> {
  const seen = new Map<string, { key: string; name: string; provenance: ProvenanceKind; displayScore?: string }>()
  for (const list of lists) {
    for (const s of list) {
      const k = s.name.toLowerCase()
      if (!seen.has(k)) seen.set(k, s)
    }
  }
  return Array.from(seen.values())
}

function sourceSignature(
  sources: Array<{ name: string; provenance: ProvenanceKind }>,
): string {
  return sources
    .map((s) => `${s.name.toLowerCase()}:${s.provenance}`)
    .sort()
    .join("|")
}

/**
 * Group flat model benchmark rows into hierarchical Parent Suite Groups.
 *
 * Priority order:
 *   1. Explicit `isSlice && parentBenchmarkId` links.
 *   2. Known multi-subtask suite stems (`fabv2-1`, `legal-index`, `finance-index`,
 *      `emb-v1-1`, `rsi-index`, `robo-bench`, etc.) scoped by `(sourceKey, stemKey)`.
 *   3. Shared stem detected by `assignGroups()` within the same source when >=2
 *      siblings exist AND at least one sibling looks like a subtask (e.g. has an
 *      `Overall` anchor or >=3 siblings sharing the stem from the same source,
 *      avoiding collapsing unrelated distinct versions like ARC-AGI 1 / ARC-AGI 2
 *      unless they share a true subtask suite!).
 *   4. Same `canonicalKey` rows with multiple metrics (e.g. primary + secondary/operational).
 */
export function groupModelRowsIntoSuites<TRaw = unknown>(
  rows: ReadonlyArray<ModelMetricRowInput<TRaw>>,
): ModelSuiteGroup<TRaw>[] {
  if (rows.length === 0) return []

  // Step A: Discover candidate stem groups within each source via assignGroups().
  const bySource = new Map<string, Array<{ id: string; name: string; row: ModelMetricRowInput<TRaw> }>>()
  for (const row of rows) {
    const src = row.sourceKey || "default"
    const list = bySource.get(src) ?? []
    list.push({ id: row.rowKey, name: row.displayName, row })
    bySource.set(src, list)
  }

  // Stem-group assignments per rowKey
  const stemClusterByRowKey = new Map<string, { key: string; label: string }>()

  // Priority 1 & 2: explicit parentBenchmarkId or known suite pattern
  const explicitParents = new Set<string>()
  for (const row of rows) {
    if (row.isSlice && row.parentBenchmarkId) {
      explicitParents.add(row.parentBenchmarkId)
    }
  }

  for (const row of rows) {
    if (row.isSlice && row.parentBenchmarkId) {
      const parentKey = `parent::${row.parentBenchmarkId}`
      stemClusterByRowKey.set(row.rowKey, {
        key: parentKey,
        label: normalizeSuiteDisplayName(
          row.parentBenchmarkId.split(/\/|%2F/).pop() ?? row.parentBenchmarkId,
        ),
      })
      continue
    }
    if (explicitParents.has(row.evalSummaryId) || explicitParents.has(row.canonicalKey)) {
      const pid = explicitParents.has(row.evalSummaryId) ? row.evalSummaryId : row.canonicalKey
      stemClusterByRowKey.set(row.rowKey, {
        key: `parent::${pid}`,
        label: normalizeSuiteDisplayName(row.displayName),
      })
      continue
    }

    const known = matchKnownSuitePattern(row.displayName)
    if (known) {
      const src = row.sourceKey || "default"
      stemClusterByRowKey.set(row.rowKey, {
        key: `suite::${src}::${known.stemKey}`,
        label: known.displayName,
      })
    }
  }

  // Priority 3: general stem siblings within the same source using assignGroups()
  for (const [src, items] of bySource.entries()) {
    const unclustered = items.filter((item) => !stemClusterByRowKey.has(item.id))
    if (unclustered.length < 2) continue

    const assigned = assignGroups(unclustered.map((u) => ({ id: u.id, name: u.name })))
    // Group members by assigned group key
    const grouped = new Map<string, Array<{ item: (typeof unclustered)[number]; memberLabel: string; label: string }>>()
    for (const item of unclustered) {
      const g = assigned.get(item.id)
      if (!g) continue
      // Don't collapse pure version series ("ARC-AGI 1", "ARC-AGI 2") into a subtask suite!
      // Version series have keys starting with "series:" or purely numeric/version member labels.
      if (g.key.startsWith("series:")) continue
      const list = grouped.get(g.key) ?? []
      list.push({ item, memberLabel: g.memberLabel, label: g.label })
      grouped.set(g.key, list)
    }

    for (const [gKey, members] of grouped.entries()) {
      if (members.length < 2) continue
      // Verify this is a genuine subtask/multi-aspect suite (not just two versioned benchmarks):
      // Qualifies if:
      //   - there are >= 3 siblings from the same source sharing the stem, OR
      //   - one member is an official aggregate ("Overall", "Total", exact stem), OR
      //   - members share non-version subtask words (not pure version numbers like "1.0", "2.0", "2024", "2025").
      const versionOnly = members.every((m) =>
        /^(?:v?\d+(?:\.\d+)*|20\d{2}|original)$/i.test(m.memberLabel.trim()),
      )
      if (versionOnly) continue

      const hasOverallAnchor = members.some((m) =>
        isOfficialAggregateLabel(m.memberLabel, m.item.name, m.label),
      )
      if (members.length >= 3 || hasOverallAnchor) {
        const suiteLabel = normalizeSuiteDisplayName(members[0].label)
        for (const m of members) {
          stemClusterByRowKey.set(m.item.id, {
            key: `stem::${src}::${gKey}`,
            label: suiteLabel,
          })
        }
      }
    }
  }

  // Step B: Bucket rows into cluster buckets.
  // Also group rows sharing the exact same `canonicalKey` (e.g. same benchmark reported on
  // two different metrics that arrived as separate rows).
  const buckets = new Map<
    string,
    { label: string; rows: ModelMetricRowInput<TRaw>[]; isExplicitCluster: boolean }
  >()

  for (const row of rows) {
    const cluster = stemClusterByRowKey.get(row.rowKey)
    const bucketKey = cluster ? cluster.key : `canon::${row.canonicalKey}`
    const existing = buckets.get(bucketKey)
    if (existing) {
      existing.rows.push(row)
    } else {
      buckets.set(bucketKey, {
        label: cluster ? cluster.label : normalizeSuiteDisplayName(row.displayName),
        rows: [row],
        isExplicitCluster: Boolean(cluster),
      })
    }
  }

  // Step C: Build ModelSuiteGroup for each bucket.
  const groups: ModelSuiteGroup<TRaw>[] = []

  for (const [bucketKey, bucket] of buckets.entries()) {
    const bucketRows = bucket.rows
    const firstRow = bucketRows[0]
    const category = firstRow.category || "general"
    const area = firstRow.area ?? areaOf(category)
    const orderIndex = Math.min(
      ...bucketRows.map((r) => (typeof r.orderIndex === "number" ? r.orderIndex : Number.MAX_SAFE_INTEGER)),
    )

    // Partition metrics across rows.
    // Case 1: Single row without embedded parts and without extra secondary/operational metrics
    const singleRowExtraMetrics = firstRow.extraMetrics ?? []
    const singleRowParts = firstRow.parts ?? []

    if (bucketRows.length === 1 && singleRowParts.length === 0) {
      const operational = singleRowExtraMetrics.filter((m) => m.role === "operational")
      const secondary = singleRowExtraMetrics.filter((m) => m.role === "secondary")
      const uncertainty = singleRowExtraMetrics.find((m) => m.role === "uncertainty") ?? null
      const sources = firstRow.sources?.length
        ? firstRow.sources
        : [
            {
              key: firstRow.sourceKey,
              name: firstRow.sourceName,
              provenance: firstRow.provenance,
              displayScore: firstRow.primary.displayValue,
            },
          ]

      const hasExtraMetrics = operational.length > 0 || secondary.length > 0

      groups.push({
        suiteKey: bucketKey,
        openSlug: toOpenSlug(firstRow.canonicalKey || bucketKey),
        displayName: firstRow.displayName,
        category,
        area,
        isSuite: hasExtraMetrics,
        hasSubtasks: false,
        officialAggregate: firstRow.primary,
        officialAggregateRaw: firstRow.raw,
        operational,
        secondaryMetrics: secondary,
        uncertainty,
        subtasks: [],
        subtaskSpread: null,
        medianRank: firstRow.primary.rank ?? null,
        matrixColumns: [],
        sources,
        sourcesUniform: true,
        orderIndex,
        rawRowCount: 1,
        singleRaw: firstRow.raw,
      })
      continue
    }

    // Case 2: Multi-row bucket OR single row with component `parts`
    // Distinguish whether rows are distinct subtasks vs. multiple metrics of the same single task.
    const distinctEvalNames = new Set(bucketRows.map((r) => nameTokens(r.displayName).join(" ")))
    const isSameTaskMultiMetric =
      !bucket.isExplicitCluster && bucketRows.length > 1 && distinctEvalNames.size === 1 && singleRowParts.length === 0

    if (isSameTaskMultiMetric) {
      // Fold multiple metric rows of the same task into 1 row with primary + secondary pivot chips + operational
      const allReadings: Array<{ reading: MetricReading; row: ModelMetricRowInput<TRaw> }> = []
      for (const r of bucketRows) {
        allReadings.push({ reading: r.primary, row: r })
        for (const extra of r.extraMetrics ?? []) {
          allReadings.push({ reading: extra, row: r })
        }
      }

      const primaryCandidate =
        allReadings.find((x) => x.reading.role === "primary") ?? allReadings[0]
      const secondary: MetricReading[] = []
      const operational: MetricReading[] = []
      let uncertainty: MetricReading | null = null

      for (const item of allReadings) {
        if (item === primaryCandidate) continue
        if (item.reading.role === "uncertainty") {
          if (!uncertainty) uncertainty = item.reading
        } else if (item.reading.role === "operational") {
          operational.push(item.reading)
        } else {
          secondary.push({ ...item.reading, role: "secondary" })
        }
      }

      const sources = dedupeSources(
        bucketRows.map((r) =>
          r.sources?.length
            ? r.sources
            : [{ key: r.sourceKey, name: r.sourceName, provenance: r.provenance, displayScore: r.primary.displayValue }],
        ),
      )

      groups.push({
        suiteKey: bucketKey,
        openSlug: toOpenSlug(firstRow.canonicalKey || bucketKey),
        displayName: firstRow.displayName,
        category,
        area,
        isSuite: secondary.length > 0 || operational.length > 0,
        hasSubtasks: false,
        officialAggregate: primaryCandidate.reading,
        officialAggregateRaw: primaryCandidate.row.raw,
        operational,
        secondaryMetrics: secondary,
        uncertainty,
        subtasks: [],
        subtaskSpread: null,
        medianRank: primaryCandidate.reading.rank ?? null,
        matrixColumns: [],
        sources,
        sourcesUniform: true,
        orderIndex,
        rawRowCount: bucketRows.length,
        singleRaw: primaryCandidate.row.raw,
      })
      continue
    }

    // Case 3: Multi-subtask suite (e.g. `fabv2-1` with 11 rows, `Legal Index`, `Robo Bench`, or explicit `parts`)
    const suiteDisplayName = bucket.isExplicitCluster
      ? bucket.label
      : normalizeSuiteDisplayName(firstRow.displayName)

    let officialAggregate: MetricReading | null = null
    let officialAggregateRaw: TRaw | undefined = undefined
    let suiteUncertainty: MetricReading | null = null
    const suiteOperational: MetricReading[] = []
    const suiteSecondary: MetricReading[] = []
    const subtasks: SuiteSubtaskRow<TRaw>[] = []

    // If a single row carries explicit `parts` (e.g. `app.parts` or `app.ownEvalParts`):
    if (bucketRows.length === 1 && singleRowParts.length > 0) {
      const parentRow = bucketRows[0]
      if (Number.isFinite(parentRow.primary.value)) {
        officialAggregate = parentRow.primary
        officialAggregateRaw = parentRow.raw
      }
      for (const extra of parentRow.extraMetrics ?? []) {
        if (extra.role === "operational") suiteOperational.push(extra)
        else if (extra.role === "uncertainty" && !suiteUncertainty) suiteUncertainty = extra
        else if (extra.role === "secondary") suiteSecondary.push(extra)
      }
      const parentSources = parentRow.sources?.length
        ? parentRow.sources
        : [{ key: parentRow.sourceKey, name: parentRow.sourceName, provenance: parentRow.provenance }]

      for (const part of singleRowParts) {
        const stripped = stripSuitePrefix(part.name, suiteDisplayName)
        const role = classifyMetricRole({
          metricId: part.metricName,
          label: part.metricName,
          unit: part.unit,
          isPrimaryHint: true,
        })
        const reading: MetricReading = {
          metricId: part.metricName || "score",
          label: part.metricName || "Score",
          role: role === "operational" ? "operational" : "primary",
          value: part.score,
          displayValue: part.displayScore,
          unit: part.unit,
          statedUnitless: part.statedUnitless,
          isPercentScale: !part.statedUnitless && (!part.unit || part.unit === "%" || part.unit === "percent"),
          rank: part.rank,
          provenance: parentRow.provenance,
          sourceName: parentRow.sourceName,
          evalHref: part.evalHref ?? parentRow.evalHref,
          evalSummaryId: part.evalSummaryId,
        }
        subtasks.push({
          subtaskKey: part.evalSummaryId || `${bucketKey}::${stripped}`,
          label: stripped,
          fullName: part.name,
          evalSummaryId: part.evalSummaryId,
          evalHref: part.evalHref ?? parentRow.evalHref,
          primary: reading,
          secondary: [],
          operational: [],
          uncertainty: null,
          sources: parentSources,
          orderIndex: parentRow.orderIndex ?? Number.MAX_SAFE_INTEGER,
        })
      }
    } else {
      // Multiple rows in the suite bucket: separate official aggregate, suite-level operational/secondary
      // rows (e.g. `fabv2-1 All Pass`), and individual subtask rows.
      const subtaskMap = new Map<string, SuiteSubtaskRow<TRaw>>()

      for (const row of bucketRows) {
        const stripped = stripSuitePrefix(row.displayName, suiteDisplayName)
        const isOverall = isOfficialAggregateLabel(stripped, row.displayName, suiteDisplayName)
        const rowSources = row.sources?.length
          ? row.sources
          : [
              {
                key: row.sourceKey,
                name: row.sourceName,
                provenance: row.provenance,
                displayScore: row.primary.displayValue,
              },
            ]

        const rowExtras = row.extraMetrics ?? []
        const rowOps = rowExtras.filter((m) => m.role === "operational")
        const rowSecs = rowExtras.filter((m) => m.role === "secondary")
        const rowUnc = rowExtras.find((m) => m.role === "uncertainty") ?? null

        // Check if this entire row is a suite-level operational metric (e.g. "FAB v2.1 Cost" or "Latency")
        const rowSelfRole = classifyMetricRole({
          metricId: row.primary.metricId,
          label: stripped,
          unit: row.primary.unit ?? row.primary.plainUnit,
          isPrimaryHint: false,
        })

        if (isOverall) {
          if (row.primary.role === "operational") {
            suiteOperational.push(row.primary)
          } else if (row.primary.role === "uncertainty") {
            if (!suiteUncertainty) suiteUncertainty = row.primary
          } else if (!officialAggregate) {
            officialAggregate = row.primary
            officialAggregateRaw = row.raw
          } else {
            suiteSecondary.push({ ...row.primary, role: "secondary" })
          }
          suiteOperational.push(...rowOps)
          suiteSecondary.push(...rowSecs)
          if (rowUnc && !suiteUncertainty) suiteUncertainty = rowUnc
          continue
        }

        if (rowSelfRole === "operational" || row.primary.role === "operational") {
          suiteOperational.push({
            ...row.primary,
            label: stripped || row.primary.label,
            role: "operational",
          })
          continue
        }

        if (rowSelfRole === "uncertainty" || row.primary.role === "uncertainty") {
          if (!suiteUncertainty) suiteUncertainty = row.primary
          continue
        }

        // Merge duplicate subtask names (different metrics for the same subtask!) into one matrix row
        const subKeyNorm = nameTokens(stripped).join("-") || row.rowKey
        const existingSub = subtaskMap.get(subKeyNorm)
        if (existingSub) {
          existingSub.secondary.push({ ...row.primary, role: "secondary" })
          existingSub.secondary.push(...rowSecs)
          existingSub.operational.push(...rowOps)
          if (rowUnc && !existingSub.uncertainty) existingSub.uncertainty = rowUnc
          existingSub.sources = dedupeSources([existingSub.sources, rowSources])
        } else {
          subtaskMap.set(subKeyNorm, {
            subtaskKey: row.rowKey,
            label: stripped,
            fullName: row.displayName,
            evalSummaryId: row.evalSummaryId,
            evalHref: row.evalHref,
            primary: row.primary,
            secondary: [...rowSecs],
            operational: [...rowOps],
            uncertainty: rowUnc,
            sources: rowSources,
            orderIndex: row.orderIndex ?? Number.MAX_SAFE_INTEGER,
            raw: row.raw,
          })
        }
      }

      subtasks.push(...subtaskMap.values())
    }

    // Sort subtasks deterministically: alphabetical by default (or preserving natural numeric order)
    subtasks.sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" }),
    )

    // Compute homogeneous subtask spread for the collapsed header + sparkbar
    const finiteSubtasks = subtasks.filter((s) => Number.isFinite(s.primary.value))
    const unitSigs = new Set(finiteSubtasks.map((s) => unitSignature(s.primary)))
    const isHomogeneous = finiteSubtasks.length >= 2 && unitSigs.size === 1

    let subtaskSpread: SubtaskSpreadSummary | null = null
    if (isHomogeneous) {
      const sig = Array.from(unitSigs)[0]
      const numericVals = finiteSubtasks.map((s) => comparableNumeric(s.primary, sig))
      const minVal = Math.min(...numericVals)
      const maxVal = Math.max(...numericVals)
      const points: SubtaskSpreadPoint[] = finiteSubtasks.map((s, i) => ({
        subtaskKey: s.subtaskKey,
        label: s.label,
        norm: normalizeReadingValue(s.primary, sig, minVal, maxVal),
        raw: s.primary.displayValue,
        rank: s.primary.rank ?? null,
      }))
      const lowerBetter = finiteSubtasks[0].primary.lowerIsBetter === true
      let strongest = points[0]
      let weakest = points[0]
      for (let i = 1; i < points.length; i++) {
        const val = numericVals[i]
        const strongVal = numericVals[points.indexOf(strongest)]
        const weakVal = numericVals[points.indexOf(weakest)]
        if (lowerBetter ? val < strongVal : val > strongVal) strongest = points[i]
        if (lowerBetter ? val > weakVal : val < weakVal) weakest = points[i]
      }
      subtaskSpread = {
        min: minVal,
        max: maxVal,
        minDisplay: formatSpreadBound(minVal, finiteSubtasks[0].primary, sig),
        maxDisplay: formatSpreadBound(maxVal, finiteSubtasks[0].primary, sig),
        unit: finiteSubtasks[0].primary.plainUnit ?? finiteSubtasks[0].primary.unit ?? null,
        strongest,
        weakest,
        scores: points,
      }
    }

    // Never fabricate an average if officialAggregate is null!
    // Compute medianRank across ranked subtasks as the honest summary standing.
    const rankedSubtasks = subtasks
      .map((s) => s.primary.rank)
      .filter((r): r is { position: number; total: number } => Boolean(r && r.total > 0))
    const medianRank = officialAggregate?.rank ?? computeMedianRank(rankedSubtasks)

    // Collect distinct matrix columns across subtasks (secondary first, then operational)
    const colMap = new Map<
      string,
      { key: string; label: string; role: "secondary" | "operational"; unit?: string | null }
    >()
    for (const sub of subtasks) {
      for (const m of sub.secondary) {
        const k = `sec:${m.label.toLowerCase()}`
        if (!colMap.has(k)) colMap.set(k, { key: k, label: m.label, role: "secondary", unit: m.unit })
      }
    }
    for (const sub of subtasks) {
      for (const m of sub.operational) {
        const k = `op:${m.label.toLowerCase()}`
        if (!colMap.has(k)) colMap.set(k, { key: k, label: m.label, role: "operational", unit: m.unit })
      }
    }

    // Deduplicate sources & check uniformity across subtasks
    const allSourceLists = [
      ...(officialAggregate
        ? [
            bucketRows
              .filter((r) => r.primary === officialAggregate)
              .flatMap((r) =>
                r.sources?.length
                  ? r.sources
                  : [{ key: r.sourceKey, name: r.sourceName, provenance: r.provenance }],
              ),
          ]
        : []),
      ...subtasks.map((s) => s.sources),
    ]
    const sources = dedupeSources(allSourceLists)
    const subSigs = new Set(subtasks.map((s) => sourceSignature(s.sources)))
    const sourcesUniform = subSigs.size <= 1

    groups.push({
      suiteKey: bucketKey,
      openSlug: toOpenSlug(suiteDisplayName || bucketKey),
      displayName: suiteDisplayName,
      category,
      area,
      isSuite: subtasks.length > 0 || suiteSecondary.length > 0 || suiteOperational.length > 0,
      hasSubtasks: subtasks.length > 0,
      officialAggregate,
      officialAggregateRaw,
      operational: suiteOperational,
      secondaryMetrics: suiteSecondary,
      uncertainty: suiteUncertainty,
      subtasks,
      subtaskSpread,
      medianRank,
      matrixColumns: Array.from(colMap.values()),
      sources,
      sourcesUniform,
      orderIndex,
      rawRowCount: bucketRows.length,
      singleRaw: officialAggregateRaw ?? subtasks[0]?.raw,
    })
  }

  return groups
}

// ---------------------------------------------------------------------------
// 6. Glance rollup helper: roll subtasks into parent suites for ModelGlanceBand
// ---------------------------------------------------------------------------

export interface GlanceBenchmarkItem {
  id: string
  name: string
  href: string
  rank: number
  total: number
  score: number
}

export interface GlanceRolledItem extends GlanceBenchmarkItem {
  /** Number of subtasks rolled under this suite (0 if standalone benchmark). */
  subtaskCount: number
  /** Count of subtasks where this model ranked #1. */
  subtaskFirstCount: number
  /** True when the entry represents a rolled-up suite rather than a standalone benchmark. */
  isSuiteRollup: boolean
}

/**
 * Roll flat subtask entries (e.g. `fabv2 1 Market Analysis`, `fabv2 1 Disclosure Analysis`,
 * `Legal Index Other Civil`) into their parent suite for `ModelGlanceBand`'s
 * "Where it ranks" strip and "Number one on" ribbon.
 *
 * When a suite has an official `Overall` entry, that entry represents the suite.
 * Otherwise, the best-ranked (or median-ranked) subtask represents the suite with a
 * `subtaskCount` badge so subtasks never flood the top ribbon or inflate `#1` counts.
 */
export function collapseGlanceBenchmarksBySuite(
  items: ReadonlyArray<GlanceBenchmarkItem>,
): GlanceRolledItem[] {
  if (items.length === 0) return []

  const knownClusters = new Map<string, { displayName: string; items: GlanceBenchmarkItem[] }>()
  const unmatched: GlanceBenchmarkItem[] = []

  for (const item of items) {
    const known = matchKnownSuitePattern(item.name)
    if (known) {
      const existing = knownClusters.get(known.stemKey)
      if (existing) existing.items.push(item)
      else knownClusters.set(known.stemKey, { displayName: known.displayName, items: [item] })
    } else {
      unmatched.push(item)
    }
  }

  // Also detect generic >=3 subtask suites among unmatched items via assignGroups
  const assigned = assignGroups(unmatched.map((u) => ({ id: u.id, name: u.name })))
  const genericClusters = new Map<string, { displayName: string; items: GlanceBenchmarkItem[] }>()
  const standalone: GlanceBenchmarkItem[] = []

  const byGroupKey = new Map<string, Array<{ item: GlanceBenchmarkItem; label: string; memberLabel: string }>>()
  for (const item of unmatched) {
    const g = assigned.get(item.id)
    if (!g || g.key.startsWith("series:")) {
      standalone.push(item)
      continue
    }
    const list = byGroupKey.get(g.key) ?? []
    list.push({ item, label: g.label, memberLabel: g.memberLabel })
    byGroupKey.set(g.key, list)
  }

  for (const [gKey, members] of byGroupKey.entries()) {
    const versionOnly = members.every((m) =>
      /^(?:v?\d+(?:\.\d+)*|20\d{2}|original)$/i.test(m.memberLabel.trim()),
    )
    const hasOverall = members.some((m) =>
      isOfficialAggregateLabel(m.memberLabel, m.item.name, m.label),
    )
    if (!versionOnly && (members.length >= 3 || (members.length >= 2 && hasOverall))) {
      genericClusters.set(gKey, {
        displayName: normalizeSuiteDisplayName(members[0].label),
        items: members.map((m) => m.item),
      })
    } else {
      for (const m of members) standalone.push(m.item)
    }
  }

  const out: GlanceRolledItem[] = standalone.map((item) => ({
    ...item,
    subtaskCount: 0,
    subtaskFirstCount: 0,
    isSuiteRollup: false,
  }))

  const foldCluster = (clusterKey: string, cluster: { displayName: string; items: GlanceBenchmarkItem[] }) => {
    if (cluster.items.length === 1) {
      const only = cluster.items[0]
      out.push({
        ...only,
        subtaskCount: 0,
        subtaskFirstCount: 0,
        isSuiteRollup: false,
      })
      return
    }
    const overall = cluster.items.find((item) => {
      const stripped = stripSuitePrefix(item.name, cluster.displayName)
      return isOfficialAggregateLabel(stripped, item.name, cluster.displayName)
    })
    const firstCount = cluster.items.filter((i) => i.rank === 1).length
    if (overall) {
      out.push({
        id: overall.id,
        name: cluster.displayName,
        href: overall.href,
        rank: overall.rank,
        total: overall.total,
        score: overall.score,
        subtaskCount: cluster.items.length - 1,
        subtaskFirstCount: firstCount,
        isSuiteRollup: true,
      })
      return
    }
    // No official overall row: represent with median-ranked subtask (honest suite standing)
    const sorted = [...cluster.items].sort(
      (a, b) => a.rank / Math.max(1, a.total) - b.rank / Math.max(1, b.total),
    )
    const rep = sorted[Math.floor(sorted.length / 2)]
    out.push({
      id: `suite:${clusterKey}`,
      name: cluster.displayName,
      href: rep.href,
      rank: rep.rank,
      total: rep.total,
      score: rep.score,
      subtaskCount: cluster.items.length,
      subtaskFirstCount: firstCount,
      isSuiteRollup: true,
    })
  }

  for (const [k, c] of knownClusters) foldCluster(k, c)
  for (const [k, c] of genericClusters) foldCluster(k, c)

  return out.sort(
    (a, b) => a.rank / Math.max(1, a.total) - b.rank / Math.max(1, b.total) || b.total - a.total,
  )
}
