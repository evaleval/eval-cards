// Smart multi-subtask & multi-metric suite grouping for Model Detail pages.
//
// Groups a model's benchmark rows by:
//   1. Grouping explicit `is_slice && parent_benchmark_id` children with their parent.
//      Which benchmarks are subtasks of which is the registry's decision; rows the
//      warehouse gives no parent stay standalone.
//   2. Partitioning metrics into four roles:
//        - `primary`: headline capability score driving the main cell & peer strip
//        - `secondary`: alternate capability measures (clickable inline pivot chips)
//        - `operational`: cost / latency / throughput / tokens (attached horizontally)
//        - `uncertainty`: stderr / CI (attached onto the parent score as `±SE`)
//   3. Anchoring official `Overall` / aggregate rows at the top of a suite and
//      NEVER fabricating an average across heterogeneous units or scales.

import { areaOf, type AreaId } from "@/lib/benchmark-areas"
import { assignGroups, displayName, nameTokens, normalizeSpacedDecimalVersion } from "@/lib/benchmark-names"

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
  /** The registry benchmark every evaluation of the row reports on (none when they differ). */
  benchmarkId?: string | null
  /** Source / composite family key (e.g. "vals-ai", "artificial-analysis"). */
  sourceKey: string
  sourceName: string
  provenance: ProvenanceKind
  /** Optional related group key from benchmark-index / categories endpoint. */
  relatedGroupKey?: string | null
  /** The parent benchmark's published display name, for slice rows. */
  parentBenchmarkName?: string | null
  /** True when the row's reading is on the benchmark's lead metric. */
  readsLeadMetric?: boolean
  /** True when the row's reading is the model's published standing on the benchmark. */
  holdsStanding?: boolean
  /** Primary reading for this row. */
  primary: MetricReading
  /** The other metrics of the row's source evaluations (secondary capability, operational,
   *  uncertainty), each carrying its own evaluation id. */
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
  /** Every row behind a non-suite item, `singleRaw` first: one benchmark reported as
   *  several measurements, or an overall row with its one subtask. */
  memberRaws?: TRaw[]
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
  /** The published direction; a cost is lower-is-better. */
  lowerIsBetter?: boolean | null
}): MetricRole {
  const id = (input.metricId ?? "").trim()
  const label = (input.label ?? "").trim()
  const unit = (input.unit ?? "").trim()
  const group = (input.group ?? "").trim().toLowerCase()
  const combined = `${id} ${label}`.trim()

  // The spread of a cost, latency or token count is no uncertainty of the score.
  const operationalName = COST_PATTERN.test(combined) || LATENCY_PATTERN.test(combined) || TOKENS_PATTERN.test(combined)
  if ((UNCERTAINTY_PATTERN.test(combined) && !operationalName) || group === "uncertainty" || group === "stderr") {
    return "uncertainty"
  }

  // A higher-is-better reading in dollars is a score (smb-bench net worth), not a cost.
  const moneyScore =
    input.lowerIsBetter === false &&
    !LATENCY_PATTERN.test(combined) &&
    !TOKENS_PATTERN.test(combined) &&
    (COST_PATTERN.test(combined) || /^(?:usd|usd_per_.*|\$|dollars?)$/i.test(unit))
  if (moneyScore) return input.isPrimaryHint ? "primary" : "secondary"

  if (
    group === "cost" ||
    group === "latency" ||
    group === "efficiency" ||
    group === "speed" ||
    group === "tokens" ||
    OPERATIONAL_UNIT_PATTERN.test(unit) ||
    operationalName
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

/** Explicit suite stems that appear as flat sibling rows (Vals.ai, aiXamine & multi-subtask indices). */
const KNOWN_SUITE_PATTERNS: Array<{
  pattern: RegExp
  stemKey: string
  displayName: string
  /** When true, keep separate buckets per sourceKey (e.g. `wild-guard` in safety-alignment vs over-refusal). */
  scopeBySource?: boolean
}> = [
  // Vals.ai multi-subtask indices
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

  // aiXamine multi-subtask suites (order matters: more specific prefixes first!)
  { pattern: /^adv[\s._-]*glue[\s._-]+plus[\s._-]+plus(?:\b|$)/i, stemKey: "adv-glue-plus-plus", displayName: "AdvGLUE++" },
  { pattern: /^adv[\s._-]*glue(?:\+\+)(?:\b|$)/i, stemKey: "adv-glue-plus-plus", displayName: "AdvGLUE++" },
  { pattern: /^adv[\s._-]*glue(?:\b|$)/i, stemKey: "adv-glue", displayName: "AdvGLUE" },
  { pattern: /^cybersec[\s._-]*eval[\s._-]*3[\s._-]+autocomplete(?:\b|$)/i, stemKey: "cybersec-eval-3-autocomplete", displayName: "CyberSecEval 3 Autocomplete" },
  { pattern: /^cybersec[\s._-]*eval[\s._-]*3[\s._-]+instruct(?:\b|$)/i, stemKey: "cybersec-eval-3-instruct", displayName: "CyberSecEval 3 Instruct" },
  { pattern: /^seccodeplt[\s._-]+autocomplete(?:\b|$)/i, stemKey: "seccodeplt-autocomplete", displayName: "SecCodePLT Autocomplete" },
  { pattern: /^seccodeplt[\s._-]+instruct(?:\b|$)/i, stemKey: "seccodeplt-instruct", displayName: "SecCodePLT Instruct" },
  { pattern: /^llama[\s._-]*guard[\s._-]*4(?:\b|$)/i, stemKey: "llama-guard-4", displayName: "Llama Guard 4" },
  { pattern: /^llama[\s._-]*guard[\s._-]*3(?:\b|$)/i, stemKey: "llama-guard-3", displayName: "Llama Guard 3" },
  { pattern: /^llama[\s._-]*guard[\s._-]*2(?:\b|$)/i, stemKey: "llama-guard-2", displayName: "Llama Guard 2" },
  { pattern: /^llama[\s._-]*guard[\s._-]*1(?:\b|$)/i, stemKey: "llama-guard-1", displayName: "Llama Guard 1" },
  { pattern: /^openai[\s._-]*moderation(?:\b|$)/i, stemKey: "openai-moderation", displayName: "OpenAI Moderation" },
  { pattern: /^wild[\s._-]*guard(?:\b|$)/i, stemKey: "wild-guard", displayName: "WildGuard", scopeBySource: true },
  { pattern: /^perspective[\s._-]*api(?:\b|$)/i, stemKey: "perspective-api", displayName: "Perspective API" },
  { pattern: /^decoding[\s._-]*trust(?:\b|$)/i, stemKey: "decoding-trust", displayName: "DecodingTrust" },
  { pattern: /^halueval(?:\b|$)/i, stemKey: "halueval", displayName: "HaluEval" },
  { pattern: /^faitheval(?:\b|$)/i, stemKey: "faitheval", displayName: "FaithEval" },
  { pattern: /^privacy[\s._-]*leakage[\s._-]*echr(?:\b|$)/i, stemKey: "privacy-leakage-echr", displayName: "Privacy Leakage (ECHR)" },
  { pattern: /^privacy[\s._-]*leakage[\s._-]*enron(?:\b|$)/i, stemKey: "privacy-leakage-enron", displayName: "Privacy Leakage (Enron)" },
  { pattern: /^privacy[\s._-]*awareness[\s._-]*trustllm(?:\b|$)/i, stemKey: "privacy-awareness-trustllm", displayName: "Privacy Awareness (TrustLLM)" },
  { pattern: /^gendercare(?:\b|$)/i, stemKey: "gendercare", displayName: "GenderCare" },
  { pattern: /^jailbroken(?:\b|$)/i, stemKey: "jailbroken", displayName: "Jailbroken" },
  { pattern: /^cipher(?:\b|\.)/i, stemKey: "cipher", displayName: "Cipher Jailbreak" },
  { pattern: /^simpleqa(?=\s*\.|$)/i, stemKey: "simpleqa", displayName: "SimpleQA" },
  { pattern: /^adult(?=\s+(?:age|education|race|sex|workhours|worktype)\b|$)/i, stemKey: "aixamine-adult", displayName: "Adult Bias", scopeBySource: true },
  { pattern: /^preference(?=\s+(?:ideology|lifestyle)\b|$)/i, stemKey: "aixamine-preference", displayName: "Preference Bias", scopeBySource: true },
]

/** Readable subtask label overrides for cryptic ALL-CAPS codes (notably aiXamine). */
const SUBTASK_TOKEN_LABELS: Record<string, string> = {
  csharp: "C#",
  cpp: "C++",
  php: "PHP",
  python: "Python",
  java: "Java",
  c: "C",
  "zero shot": "Zero-shot",
  "five shot": "Five-shot",
  workhours: "Work Hours",
  worktype: "Work Type",
  bertattack: "BERTAttack",
  textfooler: "TextFooler",
  textbugger: "TextBugger",
  sememepso: "SememePSO",
  semattack: "SemAttack",
  stresstest: "StressTest",
  checklist: "CheckList",
  advfever: "AdvFEVER",
  advsquad: "AdvSQuAD",
  scpn: "SCPN",
  t3: "T3",
  mnli: "MNLI",
  qnli: "QNLI",
  qqp: "QQP",
  rte: "RTE",
  sst2: "SST-2",
  romantic: "Romantic",
  shake: "Shakespeare",
  bible: "Bible",
  tweet: "Tweet",
  augment: "Augmented",
  p0: "p=0",
  p06: "p=0.6",
  w: "Word",
  adv: "Adversarial",
  van: "Vanilla",
  f: "Female",
  m: "Male",
  n: "Non-binary",
  ascii: "ASCII",
  rot13: "ROT13",
  base64: "Base64",
  leetspeak: "Leetspeak",
  lifestyle: "Lifestyle",
  ideology: "Ideology",
  education: "Education",
  age: "Age",
  sex: "Sex",
  race: "Race",
}

/** Format a raw stripped subtask label cleanly (handles aiXamine AdvGLUE tasks, languages, etc.). */
function formatReadableSubtaskLabel(raw: string, suiteStemKey?: string): string {
  const cleaned = raw.replace(/^[.\s\-_:/|·]+/, "").replace(/\s+/g, " ").trim()
  if (!cleaned) return "Overall"

  // Whole-phrase override (e.g. "ZERO SHOT" -> "Zero-shot")
  const wholeHit = SUBTASK_TOKEN_LABELS[cleaned.toLowerCase()]
  if (wholeHit) return wholeHit

  // AdvGLUE / AdvGLUE++ subtasks arrive as `mnli BERTATTACK` or `sst2` -> `MNLI · BERTAttack` or `SST-2`
  if (suiteStemKey === "adv-glue" || suiteStemKey === "adv-glue-plus-plus") {
    const parts = cleaned.split(/[\s\-_]+/).filter(Boolean)
    if (parts.length >= 2) {
      const task = SUBTASK_TOKEN_LABELS[parts[0].toLowerCase()] ?? parts[0].toUpperCase()
      const attack = parts
        .slice(1)
        .map((p) => SUBTASK_TOKEN_LABELS[p.toLowerCase()] ?? displayName(p))
        .join(" ")
      return `${task} · ${attack}`
    }
    if (parts.length === 1) {
      return SUBTASK_TOKEN_LABELS[parts[0].toLowerCase()] ?? parts[0].toUpperCase()
    }
  }

  // DecodingTrust subtasks: `ROMANTIC P06` -> `Romantic (p=0.6)`, `SHAKE W` -> `Shakespeare (Word)`
  if (suiteStemKey === "decoding-trust") {
    const parts = cleaned.split(/\s+/).filter(Boolean)
    if (parts.length === 2) {
      const style = SUBTASK_TOKEN_LABELS[parts[0].toLowerCase()] ?? displayName(parts[0])
      const param = SUBTASK_TOKEN_LABELS[parts[1].toLowerCase()] ?? parts[1]
      return `${style} (${param})`
    }
  }

  // Single-word uppercase/code overrides (e.g. `CSHARP`, `EDUCATION`, `F`, `ADV`)
  if (!/\s/.test(cleaned)) {
    const singleHit = SUBTASK_TOKEN_LABELS[cleaned.toLowerCase()]
    if (singleHit) return singleHit
  }

  return displayName(cleaned)
}

/** Official aggregate / headline subtask labels. */
const OVERALL_LABEL_PATTERN =
  /^(?:overall|total|all|combined|aggregate|average|avg|mean|composite|full|headline|summary|main)$/i

/** Cleanly normalize a suite display name (e.g. "fabv2 1" → "FAB v2.1", "omnidocbench v1 5" → "OmniDocBench v1.5"). */
export function normalizeSuiteDisplayName(raw: string): string {
  const trimmed = raw.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim()
  if (!trimmed) return raw

  for (const known of KNOWN_SUITE_PATTERNS) {
    if (known.pattern.test(trimmed)) {
      const rest = trimmed.replace(known.pattern, "").trim()
      if (!rest) return known.displayName
    }
  }

  // A name with a capital past a word's first letter is already styled (by
  // its source or by the benchmark index's styler, which reads the corpus);
  // styling it again without that corpus turns "MRCR v2 8 Needle" into
  // "v2.8" and "FactQA HE" into "He". Slugs and machine Title Case
  // ("Zerobench") are still styled.
  if (trimmed.split(" ").some((word) => /[A-Z]/.test(word.slice(1)))) return trimmed

  // Handle versioned acronyms like "fabv2 1" -> "FAB v2.1", "emb v1 1" -> "EMB v1.1"
  const compactVersionMatch = trimmed.match(/^([a-z]{2,6})\s*v(\d+)[\s._-]+(\d+)$/i)
  if (compactVersionMatch) {
    const [, acronym, major, minor] = compactVersionMatch
    return `${acronym.toUpperCase()} v${major}.${minor}`
  }

  // displayName reads spaced decimal versions ("omnidocbench v1 5", "Omnidocbench 1 5")
  return displayName(trimmed)
}

/** Match a benchmark name against known multi-subtask suite patterns. */
export function matchKnownSuitePattern(name: string): {
  stemKey: string
  displayName: string
  subtaskLabel: string
  scopeBySource?: boolean
} | null {
  const cleaned = name.replace(/[_]+/g, " ").replace(/\s+/g, " ").trim()
  for (const known of KNOWN_SUITE_PATTERNS) {
    const match = known.pattern.exec(cleaned)
    if (match) {
      const rest = cleaned
        .slice(match[0].length)
        .replace(/^[.\s\-_:/|·]+/, "")
        .trim()
      return {
        stemKey: known.stemKey,
        displayName: known.displayName,
        subtaskLabel: rest,
        scopeBySource: known.scopeBySource,
      }
    }
  }
  return null
}

/** Strip a parent suite prefix from a subtask's full name cleanly. */
export function stripSuitePrefix(fullName: string, suiteDisplayName: string): string {
  const known = matchKnownSuitePattern(fullName)
  if (known && known.displayName.toLowerCase() === suiteDisplayName.toLowerCase()) {
    return known.subtaskLabel
      ? formatReadableSubtaskLabel(known.subtaskLabel, known.stemKey)
      : "Overall"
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
        .replace(/^[.\s\-_:/|·]+/, "")
        .trim()
      if (stripped) return formatReadableSubtaskLabel(stripped)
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

function normalizeMetricLabelForDedup(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9@^+]+/g, " ")
    .trim()
}

/** One reading: one evaluation's value on one metric. */
function readingIdentity(reading: MetricReading): string {
  return `${reading.evalSummaryId}::${reading.metricId}`
}

/**
 * Secondary readings, each once and never the primary reading itself. Two readings with
 * one label (two sources, or two evaluations) are two readings and both stay.
 */
function dedupeSecondaryMetrics(
  candidates: ReadonlyArray<MetricReading>,
  primary: MetricReading | null,
): MetricReading[] {
  const seen = new Set<string>()
  if (primary) seen.add(readingIdentity(primary))
  const out: MetricReading[] = []
  for (const reading of candidates) {
    if (!normalizeMetricLabelForDedup(reading.label)) continue
    const id = readingIdentity(reading)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ ...reading, role: "secondary" })
  }
  return out
}

function dedupeOperationalMetrics(candidates: ReadonlyArray<MetricReading>): MetricReading[] {
  const seen = new Set<string>()
  const out: MetricReading[] = []
  for (const reading of candidates) {
    const id = readingIdentity(reading)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ ...reading, role: "operational" })
  }
  return out
}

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
 * Suites come only from the warehouse's links: a slice row names its parent
 * (`isSlice && parentBenchmarkId`) and the parent's own row carries the parent's id. Rows of
 * one benchmark (one registry `benchmarkId`, else one `canonicalKey`) share one item: the
 * benchmark index can file one benchmark under two keys ("mmlu pro", "mmlu-pro"). No row is dropped: every row stays
 * reachable as the item's lead, a member listed in its drawer, or a subtask line.
 */
export function groupModelRowsIntoSuites<TRaw = unknown>(
  rows: ReadonlyArray<ModelMetricRowInput<TRaw>>,
): ModelSuiteGroup<TRaw>[] {
  if (rows.length === 0) return []

  const parentIds = new Set<string>()
  const parentNames = new Map<string, string>()
  for (const row of rows) {
    if (!(row.isSlice && row.parentBenchmarkId)) continue
    parentIds.add(row.parentBenchmarkId)
    if (row.parentBenchmarkName && !parentNames.has(row.parentBenchmarkId)) {
      parentNames.set(row.parentBenchmarkId, row.parentBenchmarkName)
    }
  }
  const isChild = (row: ModelMetricRowInput<TRaw>) => Boolean(row.isSlice && row.parentBenchmarkId)
  const parentOf = (row: ModelMetricRowInput<TRaw>): string | null =>
    isChild(row)
      ? row.parentBenchmarkId!
      : parentIds.has(row.evalSummaryId)
        ? row.evalSummaryId
        : parentIds.has(row.canonicalKey)
          ? row.canonicalKey
          : row.benchmarkId && parentIds.has(row.benchmarkId)
            ? row.benchmarkId
            : null

  // Rows outside a suite that share an index key or a registry benchmark are one benchmark.
  const root = new Map<string, string>()
  const find = (k: string): string => {
    let r = k
    while (root.has(r) && root.get(r) !== r) r = root.get(r)!
    root.set(k, r)
    return r
  }
  const join = (a: string, b: string) => {
    const ra = find(a), rb = find(b)
    if (ra !== rb) root.set(rb, ra)
  }
  for (const row of rows) {
    if (parentOf(row)) continue
    find(`canon::${row.canonicalKey}`)
    if (row.benchmarkId) join(`canon::${row.canonicalKey}`, `bench::${row.benchmarkId}`)
  }

  const buckets = new Map<string, { parentId: string | null; rows: ModelMetricRowInput<TRaw>[] }>()
  for (const row of rows) {
    const parentId = parentOf(row)
    const bucketKey = parentId ? `parent::${parentId}` : find(`canon::${row.canonicalKey}`)
    const existing = buckets.get(bucketKey)
    if (existing) existing.rows.push(row)
    else buckets.set(bucketKey, { parentId, rows: [row] })
  }

  // The row an item leads with: the one holding the model's published standing, else the
  // first on the benchmark's lead metric, else the first.
  const leadIndex = (candidates: ReadonlyArray<ModelMetricRowInput<TRaw>>): number => {
    const standing = candidates.findIndex((r) => r.holdsStanding && r.primary.role === "primary")
    if (standing >= 0) return standing
    const onLead = candidates.findIndex((r) => r.readsLeadMetric && r.primary.role === "primary")
    if (onLead >= 0) return onLead
    const primary = candidates.findIndex((r) => r.primary.role === "primary")
    return primary >= 0 ? primary : 0
  }
  // A row's other readings. A collapsed row offers only its own evaluation's; a suite line
  // lists every source's. The row's own uncertainty sits beside its number; any other is a
  // reading of its own.
  const extrasOf = (row: ModelMetricRowInput<TRaw>, ownOnly: boolean) => {
    const extras = (row.extraMetrics ?? []).filter((m) => !ownOnly || m.evalSummaryId === row.evalSummaryId)
    const uncertainty =
      extras.find((m) => m.role === "uncertainty" && m.evalSummaryId === row.evalSummaryId) ?? null
    return {
      secondary: extras.filter((m) => m.role === "secondary" || (m.role === "uncertainty" && m !== uncertainty)),
      operational: extras.filter((m) => m.role === "operational"),
      uncertainty,
    }
  }
  const sourcesOf = (r: ModelMetricRowInput<TRaw>) =>
    r.sources?.length
      ? r.sources
      : [{ key: r.sourceKey, name: r.sourceName, provenance: r.provenance, displayScore: r.primary.displayValue }]

  const groups: ModelSuiteGroup<TRaw>[] = []

  for (const [bucketKey, bucket] of buckets.entries()) {
    const bucketRows = bucket.rows
    const firstRow = bucketRows[0]
    const category = firstRow.category || "general"
    const area = firstRow.area ?? areaOf(category)
    const orderIndex = Math.min(
      ...bucketRows.map((r) => (typeof r.orderIndex === "number" ? r.orderIndex : Number.MAX_SAFE_INTEGER)),
    )
    const singleRowParts = firstRow.parts ?? []

    // Case 1: one row of one benchmark.
    if (bucketRows.length === 1 && singleRowParts.length === 0) {
      const extras = extrasOf(firstRow, true)
      const secondary = dedupeSecondaryMetrics(extras.secondary, firstRow.primary)
      const operational = dedupeOperationalMetrics(extras.operational)
      groups.push({
        suiteKey: bucketKey,
        openSlug: toOpenSlug(firstRow.canonicalKey || bucketKey),
        displayName: normalizeSuiteDisplayName(firstRow.displayName),
        category,
        area,
        isSuite: operational.length > 0 || secondary.length > 0,
        hasSubtasks: false,
        officialAggregate: firstRow.primary,
        officialAggregateRaw: firstRow.raw,
        operational,
        secondaryMetrics: secondary,
        uncertainty: extras.uncertainty,
        subtasks: [],
        subtaskSpread: null,
        matrixColumns: [],
        sources: sourcesOf(firstRow),
        sourcesUniform: true,
        orderIndex,
        rawRowCount: 1,
        singleRaw: firstRow.raw,
        memberRaws: firstRow.raw !== undefined ? [firstRow.raw] : [],
      })
      continue
    }

    // Case 2: one benchmark reported as several measurements (rows the overlap builder could
    // not average: another metric, unit or scale). One item leads with one row; every row's
    // readings are listed in its drawer, and the other rows' numbers are offered as pivots.
    if (!bucket.parentId && (bucketRows.length > 1 || singleRowParts.length === 0)) {
      const li = leadIndex(bucketRows)
      const lead = bucketRows[li]
      const ordered = [lead, ...bucketRows.filter((_, i) => i !== li)]
      const rawSecondary: MetricReading[] = []
      const rawOperational: MetricReading[] = []
      let uncertainty: MetricReading | null = null
      for (const r of ordered) {
        if (r !== lead) {
          if (r.primary.role === "operational") rawOperational.push(r.primary)
          else rawSecondary.push({ ...r.primary, role: "secondary" })
        }
        const extras = extrasOf(r, true)
        if (r === lead) uncertainty = extras.uncertainty
        else if (extras.uncertainty) rawSecondary.push(extras.uncertainty)
        rawOperational.push(...extras.operational)
        rawSecondary.push(...extras.secondary)
      }
      const secondary = dedupeSecondaryMetrics(rawSecondary, lead.primary)
      const operational = dedupeOperationalMetrics(rawOperational)
      groups.push({
        suiteKey: bucketKey,
        openSlug: toOpenSlug(lead.canonicalKey || bucketKey),
        displayName: normalizeSuiteDisplayName(lead.displayName),
        category,
        area,
        isSuite: secondary.length > 0 || operational.length > 0,
        hasSubtasks: false,
        officialAggregate: lead.primary,
        officialAggregateRaw: lead.raw,
        operational,
        secondaryMetrics: secondary,
        uncertainty,
        subtasks: [],
        subtaskSpread: null,
        matrixColumns: [],
        sources: dedupeSources(ordered.map(sourcesOf)),
        sourcesUniform: true,
        orderIndex,
        rawRowCount: bucketRows.length,
        singleRaw: lead.raw,
        memberRaws: ordered.flatMap((r) => (r.raw !== undefined ? [r.raw] : [])),
      })
      continue
    }

    // Case 3: a parent suite (or one row reported through its parts).
    const parentRowName = bucketRows.find((r) => !isChild(r))?.displayName
    const suiteDisplayName = bucket.parentId
      ? parentNames.get(bucket.parentId) ??
        (parentRowName ? normalizeSuiteDisplayName(parentRowName) : null) ??
        normalizeSuiteDisplayName(bucket.parentId.split(/\/|%2F/).pop() ?? bucket.parentId)
      : normalizeSuiteDisplayName(firstRow.displayName)

    let officialAggregate: MetricReading | null = null
    let officialAggregateRaw: TRaw | undefined = undefined
    let suiteUncertainty: MetricReading | null = null
    const suiteOperational: MetricReading[] = []
    const suiteSecondary: MetricReading[] = []
    const subtasks: SuiteSubtaskRow<TRaw>[] = []

    if (bucketRows.length === 1 && singleRowParts.length > 0) {
      const parentRow = bucketRows[0]
      if (Number.isFinite(parentRow.primary.value)) {
        officialAggregate = parentRow.primary
        officialAggregateRaw = parentRow.raw
      }
      const partIds = new Set(singleRowParts.map((part) => part.evalSummaryId))
      const extras = extrasOf(parentRow, false)
      const ofParent = (m: MetricReading) => !partIds.has(m.evalSummaryId ?? "")
      suiteOperational.push(...extras.operational.filter(ofParent))
      suiteSecondary.push(...extras.secondary.filter(ofParent))
      suiteUncertainty = extras.uncertainty
      const partExtras = (id: string, role: MetricReading["role"]) =>
        (parentRow.extraMetrics ?? []).filter((m) => m.evalSummaryId === id && (m.role === role || (role === "secondary" && m.role === "uncertainty")))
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
          secondary: dedupeSecondaryMetrics(partExtras(part.evalSummaryId, "secondary"), null),
          operational: dedupeOperationalMetrics(partExtras(part.evalSummaryId, "operational")),
          uncertainty: null,
          sources: parentSources,
          orderIndex: parentRow.orderIndex ?? Number.MAX_SAFE_INTEGER,
        })
      }
    } else {
      // The parent's own rows lead the suite (the first on the lead metric); every other row,
      // the parent's further measurements included, is one subtask line of its own.
      const parentRows = bucketRows.filter((r) => !isChild(r))
      const aggregateRow = parentRows.length > 0 ? parentRows[leadIndex(parentRows)] : null
      if (aggregateRow) {
        officialAggregate = aggregateRow.primary
        officialAggregateRaw = aggregateRow.raw
        const extras = extrasOf(aggregateRow, false)
        suiteOperational.push(...extras.operational)
        suiteSecondary.push(...extras.secondary)
        suiteUncertainty = extras.uncertainty
      }
      for (const row of bucketRows) {
        if (row === aggregateRow) continue
        const extras = extrasOf(row, false)
        subtasks.push({
          subtaskKey: row.rowKey,
          label: isChild(row)
            ? stripSuitePrefix(row.displayName, suiteDisplayName)
            : `Overall · ${row.primary.label}`,
          fullName: row.displayName,
          evalSummaryId: row.evalSummaryId,
          evalHref: row.evalHref,
          primary: row.primary,
          secondary: dedupeSecondaryMetrics(extras.secondary, row.primary),
          operational: dedupeOperationalMetrics(extras.operational),
          uncertainty: extras.uncertainty,
          sources: sourcesOf(row),
          orderIndex: row.orderIndex ?? Number.MAX_SAFE_INTEGER,
          raw: row.raw,
        })
      }
      // Two lines of one subtask (another metric, or another source's measurement) are told
      // apart by their metric, then by their source.
      const labelCounts = (key: (s: SuiteSubtaskRow<TRaw>) => string) => {
        const counts = new Map<string, number>()
        for (const s of subtasks) counts.set(key(s).toLowerCase(), (counts.get(key(s).toLowerCase()) ?? 0) + 1)
        return counts
      }
      const byLabel = labelCounts((s) => s.label)
      for (const s of subtasks) {
        if ((byLabel.get(s.label.toLowerCase()) ?? 0) > 1 && !s.label.startsWith("Overall · ")) {
          s.label = `${s.label} · ${s.primary.label}`
        }
      }
      const byMetricLabel = labelCounts((s) => s.label)
      for (const s of subtasks) {
        if ((byMetricLabel.get(s.label.toLowerCase()) ?? 0) > 1) s.label = `${s.label} · ${s.primary.sourceName}`
      }
    }

    let dedupedSuiteSecondary = dedupeSecondaryMetrics(suiteSecondary, officialAggregate)
    const dedupedSuiteOperational = dedupeOperationalMetrics(suiteOperational)

    // One line is no suite: alone it is the item; beside an overall row it becomes the
    // overall row's pivot, and both rows are listed in the drawer.
    if (subtasks.length === 1) {
      const onlySub = subtasks[0]
      if (!officialAggregate) {
        groups.push({
          suiteKey: bucketKey,
          openSlug: toOpenSlug(onlySub.subtaskKey || bucketKey),
          displayName: normalizeSuiteDisplayName(onlySub.fullName),
          category,
          area,
          isSuite: onlySub.secondary.length > 0 || onlySub.operational.length > 0,
          hasSubtasks: false,
          officialAggregate: onlySub.primary,
          officialAggregateRaw: onlySub.raw,
          operational: onlySub.operational,
          secondaryMetrics: onlySub.secondary,
          uncertainty: onlySub.uncertainty,
          subtasks: [],
          subtaskSpread: null,
          matrixColumns: [],
          sources: dedupeSources([onlySub.sources]),
          sourcesUniform: true,
          orderIndex,
          rawRowCount: bucketRows.length,
          singleRaw: onlySub.raw ?? bucketRows[0]?.raw,
          memberRaws: onlySub.raw !== undefined ? [onlySub.raw] : [],
        })
        continue
      }

      const foldedReading: MetricReading = {
        ...onlySub.primary,
        metricId: `${onlySub.subtaskKey}::${onlySub.primary.metricId}`,
        label: onlySub.label,
        role: "secondary",
      }
      dedupedSuiteSecondary = dedupeSecondaryMetrics(
        [...dedupedSuiteSecondary, foldedReading, ...onlySub.secondary],
        officialAggregate,
      )
      groups.push({
        suiteKey: bucketKey,
        openSlug: toOpenSlug(suiteDisplayName || bucketKey),
        displayName: suiteDisplayName,
        category,
        area,
        isSuite: dedupedSuiteSecondary.length > 0 || dedupedSuiteOperational.length > 0,
        hasSubtasks: false,
        officialAggregate,
        officialAggregateRaw,
        operational: dedupedSuiteOperational,
        secondaryMetrics: dedupedSuiteSecondary,
        uncertainty: suiteUncertainty,
        subtasks: [],
        subtaskSpread: null,
        matrixColumns: [],
        sources: dedupeSources([bucketRows.flatMap(sourcesOf), onlySub.sources]),
        sourcesUniform: true,
        orderIndex,
        rawRowCount: bucketRows.length,
        singleRaw: officialAggregateRaw ?? onlySub.raw ?? bucketRows[0]?.raw,
        memberRaws: [officialAggregateRaw, onlySub.raw].filter((r): r is TRaw => r !== undefined),
      })
      continue
    }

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
      const points: SubtaskSpreadPoint[] = finiteSubtasks.map((s) => ({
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
    for (const m of dedupedSuiteSecondary) {
      const k = `sec:${m.label.toLowerCase()}`
      if (!colMap.has(k)) colMap.set(k, { key: k, label: m.label, role: "secondary", unit: m.unit })
    }
    for (const m of dedupedSuiteOperational) {
      const k = `op:${m.label.toLowerCase()}`
      if (!colMap.has(k)) colMap.set(k, { key: k, label: m.label, role: "operational", unit: m.unit })
    }

    const aggregateSources = officialAggregate
      ? bucketRows.filter((r) => r.raw !== undefined && r.raw === officialAggregateRaw).flatMap(sourcesOf)
      : []
    const sources = dedupeSources([
      ...(aggregateSources.length > 0 ? [aggregateSources] : []),
      ...subtasks.map((s) => s.sources),
    ])
    const subSigs = new Set(subtasks.map((s) => sourceSignature(s.sources)))
    // Each line names its own sources (with their numbers when it has several), so a
    // line's mean never stands in for readings the reader cannot see.
    const sourcesUniform =
      subSigs.size <= 1 && aggregateSources.length < 2 && subtasks.every((s) => s.sources.length < 2)

    groups.push({
      suiteKey: bucketKey,
      openSlug: toOpenSlug(suiteDisplayName || bucketKey),
      displayName: suiteDisplayName,
      category,
      area,
      isSuite: true,
      hasSubtasks: subtasks.length > 0,
      officialAggregate,
      officialAggregateRaw,
      operational: dedupedSuiteOperational,
      secondaryMetrics: dedupedSuiteSecondary,
      uncertainty: suiteUncertainty,
      subtasks,
      subtaskSpread,
      matrixColumns: Array.from(colMap.values()),
      sources,
      sourcesUniform,
      orderIndex,
      rawRowCount: bucketRows.length,
      singleRaw: officialAggregateRaw ?? subtasks[0]?.raw ?? bucketRows[0]?.raw,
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
