// Pure, deterministic parser separating canonical base model identity from
// inference/scaffold/thinking/effort/budget/snapshot/precision overlays.
//
// Neutral module (no `server-only`) so both server loaders and client tables
// (`/models`, `/evals/[id]`) can parse and group model variants consistently
// without changing or breaking any existing `/models/<route_id>` URL.

import { OFFICIAL_DEVELOPER_NAMES } from "@/lib/known-developers"

const DEV_GROUP_ALIASES: Readonly<Record<string, string>> = {
  "google deepmind": "Google DeepMind",
  "google-deepmind": "Google DeepMind",
  deepmind: "Google DeepMind",
  "google research": "Google Research",
  "google-research": "Google Research",
  "google cloud": "Google",
  "meta llama": "Meta",
  "mistral": "Mistral AI",
  "moonshot": "Moonshot AI",
  "qwen": "Alibaba",
  "qwenlm": "Alibaba",
  "alibaba cloud": "Alibaba",
  "zhipu": "Z.AI",
  "zhipu ai": "Z.AI",
  "zai": "Z.AI",
  "z ai": "Z.AI",
  "deepseek ai": "DeepSeek",
  "x.ai": "xAI",
  "x-ai": "xAI",
  "openai": "OpenAI",
  "anthropic": "Anthropic",
}

function normalizeDeveloperName(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  const key = trimmed.toLowerCase().replace(/[\s_]+/g, " ")
  return DEV_GROUP_ALIASES[key] ?? trimmed
}

export type ThinkingModifier =
  | "thinking"
  | "non-thinking"
  | "reasoning"
  | "non-reasoning"

export type EffortModifier =
  | "none"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max"

export interface ModelVariantModifiers {
  scaffold?: string
  thinking?: ThinkingModifier
  effort?: EffortModifier
  budget?: string
  snapshot?: string
  precision?: string
}

export interface ParsedModelVariant {
  /** Normalized canonical base model key (lowercase kebab-case, e.g. `claude-sonnet-4.5`). */
  baseModelKey: string
  /** Human-readable base model display name (e.g. `Claude Sonnet 4.5`). */
  baseDisplayName: string
  /** Structured inference/scaffold/snapshot/precision overlays extracted from the model string. */
  modifiers: ModelVariantModifiers
  /** True when at least one variant modifier was extracted. */
  isVariant: boolean
}

export interface ModelVariantGroup<T> {
  groupKey: string
  baseModelKey: string
  baseDisplayName: string
  developer: string | null
  primary: T
  primaryParsed: ParsedModelVariant
  items: Array<{ item: T; parsed: ParsedModelVariant }>
  variants: Array<{ item: T; parsed: ParsedModelVariant }>
  hasVariants: boolean
}

export interface GroupModelVariantsOptions<T> {
  getModelName: (item: T) => string
  getDeveloper?: (item: T) => string | null | undefined
  getModelId?: (item: T) => string | null | undefined
  /** Optional priority score for choosing the primary row (higher wins). */
  getPriorityScore?: (item: T) => number
  /** When true (default), scope groups by normalized developer so unrelated orgs never collide. */
  scopeByDeveloper?: boolean
  /** When true (default), prefer a non-variant base row as primary over variant rows. */
  preferBaseAsPrimary?: boolean
}

// ---------------------------------------------------------------------------
// Guard allowlists (distinct weights / model-tier names that must NEVER strip)
// ---------------------------------------------------------------------------

/** Models where `Reasoning` or `Thinking` denotes a distinct published weight checkpoint. */
const DISTINCT_THINKING_WEIGHT_PATTERNS: RegExp[] = [
  // Microsoft Phi-4 Reasoning / Phi-4 Mini Reasoning (separate HF weights)
  /\bphi[\s._-]*4(?:[\s._-]*mini)?[\s._-]*reasoning\b/i,
  // Moonshot Kimi K2 Thinking (distinct HF checkpoint `moonshotai/Kimi-K2-Thinking`, not K2.5+)
  /\bkimi[\s._-]*k2[\s._-]*thinking\b/i,
]

/** Models where `Medium` is a model size/tier, NOT an inference effort level. */
const MEDIUM_TIER_MODEL_PATTERNS: RegExp[] = [
  /\bmistral[\s._-]*medium\b/i,
  /\bphi[\s._-]*\d+(?:\.\d+)?[\s._-]*medium\b/i,
  /\bpixtral[\s._-]*medium\b/i,
  /\bgranite[\s._-]*medium\b/i,
  /\bcommand[\s._-]*medium\b/i,
  /\bnemotron[\s._-]*medium\b/i,
]

/** Models where `Max` is a model tier/brand name, NOT an inference effort level. */
const MAX_TIER_MODEL_PATTERNS: RegExp[] = [
  /\bqwen[\s._-]*\d*(?:\.\d+)?[\s._-]*max\b/i,
  /\bcodex[\s._-]*max\b/i,
  /\bpro[\s._-]*max\b/i,
  /\bminimax\b/i,
  /\bernie[\s._-]*[\d.x-]*[\s._-]*max\b/i,
  /\bstep[\s._-]*[\d.]+[\s._-]*max\b/i,
  /\bhunyuan[\s._-]*max\b/i,
  /\bspark[\s._-]*max\b/i,
  /\bglm[\s._-]*[\d.]+[\s._-]*max\b/i,
]

/** Known baked org prefixes that occasionally leak into raw model display names. */
const BAKED_ORG_PREFIX_PATTERNS: RegExp[] = [
  /^(?:openai|anthropic|google|google\s+deepmind|meta|mistral(?:\s+ai)?|deepseek|xai|alibaba|qwen|cohere|amazon|microsoft|nvidia|z\.ai|zai|moonshot(?:\s+ai)?|bytedance|tencent|baidu|ibm|ai21(?:\s+labs)?|writer|reka(?:\s+ai)?|upstage|minimax|stepfun)\s*:\s+/i,
  /^(?:z[\s._-]*ai|zai[\s._-]*org)[\s._-]+(?=(?:glm|chatglm|codegeex)\b)/i,
  /^c4ai[\s._-]+(?=(?:command|aya)\b)/i,
]

function normOrgSpace(value: string): string {
  return value.trim().toLowerCase().replace(/[\s._-]+/g, " ").trim()
}

function normOrgCompact(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "")
}

const KNOWN_ORG_PREFIX_KEYS: ReadonlySet<string> = (() => {
  const keys = new Set<string>()
  const add = (raw: string) => {
    const spaced = normOrgSpace(raw)
    const compact = normOrgCompact(raw)
    if (spaced) keys.add(spaced)
    if (compact) keys.add(compact)
  }
  for (const official of OFFICIAL_DEVELOPER_NAMES) {
    add(official)
  }
  for (const extra of [
    "mistral",
    "z ai",
    "zai",
    "zhipu",
    "zhipu ai",
    "alibaba cloud",
    "google cloud",
    "meta llama",
    "deepseek ai",
    "qwenlm",
    "ai2",
    "ai21",
    "aws",
    "amazon web services",
    "amazon science",
    "ibm research",
    "microsoft research",
    "microsoft ai",
    "bytedance research",
    "tencent hunyuan",
    "inception",
    "nous",
    "sarvam",
    "samsung",
  ]) {
    add(extra)
  }
  return keys
})()

/**
 * Strip a baked upstream `"<Developer>: <Model>"` prefix (e.g. from OpenRouter /
 * models.dev / HF strings like `"inclusionAI: Ling 3.2 Air"`, `"OpenAI: GPT-4 Turbo"`,
 * `"Z Ai: GLM-5v"`) whenever `<prefix>` matches the raw `developer`, its canonical
 * `normalizeDeveloperName(developer)`, or any known developer/org alias.
 *
 * Non-org colons (e.g. `"DeepSeek-R1: 14B"`, `"Qwen3: 32B"`) are left untouched.
 */
export function stripDeveloperPrefix(
  modelName: string,
  developer?: string | null,
): string {
  if (!modelName || typeof modelName !== "string") return ""
  const trimmed = modelName.trim()
  const match = trimmed.match(/^([^:/]{1,48}?)\s*:\s+(.+)$/)
  if (!match) return trimmed

  const prefix = match[1].trim()
  const remainder = match[2].trim()
  if (!prefix || !remainder) return trimmed

  const prefixSpace = normOrgSpace(prefix)
  const prefixCompact = normOrgCompact(prefix)

  if (KNOWN_ORG_PREFIX_KEYS.has(prefixSpace) || KNOWN_ORG_PREFIX_KEYS.has(prefixCompact)) {
    return remainder
  }

  if (developer && typeof developer === "string") {
    const rawDev = developer.trim()
    if (rawDev && rawDev.toLowerCase() !== "unknown") {
      const devNorm = normalizeDeveloperName(rawDev)
      for (const candidate of [rawDev, devNorm]) {
        if (!candidate) continue
        if (
          normOrgSpace(candidate) === prefixSpace ||
          (prefixCompact.length >= 2 && normOrgCompact(candidate) === prefixCompact)
        ) {
          return remainder
        }
      }
    }
  }

  return trimmed
}

/** Non-date 4-digit numbers (context lengths / round powers) never treated as MMDD/YYMM snapshots. */
const NON_DATE_4DIGIT = new Set([
  "1000",
  "1024",
  "2000",
  "2048",
  "3000",
  "4000",
  "4096",
  "8000",
  "8192",
])

/** Token-level brand casing for clean human-readable `baseDisplayName`. */
const CANONICAL_TOKEN_CASE: Record<string, string> = {
  gpt: "GPT",
  oss: "OSS",
  o1: "o1",
  o3: "o3",
  o4: "o4",
  claude: "Claude",
  opus: "Opus",
  sonnet: "Sonnet",
  haiku: "Haiku",
  fable: "Fable",
  mythos: "Mythos",
  gemini: "Gemini",
  gemma: "Gemma",
  flash: "Flash",
  pro: "Pro",
  ultra: "Ultra",
  nano: "Nano",
  mini: "Mini",
  lite: "Lite",
  turbo: "Turbo",
  air: "Air",
  preview: "Preview",
  codex: "Codex",
  grok: "Grok",
  fast: "Fast",
  deepseek: "DeepSeek",
  r1: "R1",
  v2: "V2",
  v3: "V3",
  v4: "V4",
  qwen: "Qwen",
  qwen2: "Qwen2",
  qwen3: "Qwen3",
  qwq: "QwQ",
  glm: "GLM",
  kimi: "Kimi",
  llama: "Llama",
  mistral: "Mistral",
  mixtral: "Mixtral",
  pixtral: "Pixtral",
  devstral: "Devstral",
  codestral: "Codestral",
  ministral: "Ministral",
  phi: "Phi",
  nova: "Nova",
  command: "Command",
  palmyra: "Palmyra",
  nemotron: "Nemotron",
  granite: "Granite",
  jamba: "Jamba",
  mercury: "Mercury",
  ernie: "ERNIE",
  hunyuan: "Hunyuan",
  minimax: "MiniMax",
  step: "Step",
  yi: "Yi",
  olmo: "OLMo",
  molmo: "Molmo",
  apertus: "Apertus",
  eurollm: "EuroLLM",
  jais: "Jais",
  fanar: "Fanar",
  falcon: "Falcon",
  solar: "Solar",
  reka: "Reka",
  seed: "Seed",
  doubao: "Doubao",
  ling: "Ling",
  longcat: "LongCat",
  vl: "VL",
  ai: "AI",
  llm: "LLM",
  xl: "XL",
  xxl: "XXL",
  it: "IT",
  instruct: "Instruct",
  chat: "Chat",
  coder: "Coder",
  code: "Code",
  base: "Base",
  distill: "Distill",
  medium: "Medium",
  max: "Max",
  large: "Large",
  small: "Small",
  astra: "Astra",
  luna: "Luna",
  sol: "Sol",
  argon: "Argon",
  carbon: "Carbon",
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function appendField(existing: string | undefined, next: string, sep = " + "): string {
  if (!existing) return next
  const parts = existing.split(sep)
  if (parts.includes(next)) return existing
  return `${existing}${sep}${next}`
}

function isPlausibleCompactYyyymmdd(s: string): boolean {
  if (!/^202[0-9](0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$/.test(s)) return false
  return true
}

function isPlausible4DigitSnapshot(s: string): boolean {
  if (s.length !== 4 || NON_DATE_4DIGIT.has(s)) return false
  // YYMM (e.g. 2411, 2507, 2512, 2603)
  if (/^2[3-7](0[1-9]|1[0-2])$/.test(s)) return true
  // MMDD (e.g. 0417, 0514, 0528, 0613, 1106, 0125, 0929)
  if (/^(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])$/.test(s)) return true
  return false
}

function cleanupSeparators(s: string): string {
  return s
    .replace(/\(\s*\)/g, " ")
    .replace(/\[\s*\]/g, " ")
    .replace(/[\s/_,-]+$/g, "")
    .replace(/^[\s/_,-]+/g, "")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function stripBakedOrgPrefixes(raw: string, developer?: string | null): string {
  let s = raw.trim()

  // Strip HF-style `org/model` prefix when present in the model name string
  const slashIdx = s.indexOf("/")
  if (slashIdx > 0 && slashIdx < s.length - 1 && !/\s/.test(s.slice(0, slashIdx))) {
    s = s.slice(slashIdx + 1).trim()
  }

  s = stripDeveloperPrefix(s, developer)

  for (const rx of BAKED_ORG_PREFIX_PATTERNS) {
    const stripped = s.replace(rx, "").trim()
    if (stripped.length > 0) s = stripped
  }

  return s
}

function isDistinctThinkingWeight(text: string, modelId?: string | null): boolean {
  const combined = modelId ? `${text} ${modelId}` : text
  return DISTINCT_THINKING_WEIGHT_PATTERNS.some((rx) => rx.test(combined))
}

function isMediumTierModel(text: string): boolean {
  return MEDIUM_TIER_MODEL_PATTERNS.some((rx) => rx.test(text))
}

function isMaxTierModel(text: string): boolean {
  return MAX_TIER_MODEL_PATTERNS.some((rx) => rx.test(text))
}

function normalizeEffort(raw: string): EffortModifier {
  const lower = raw.toLowerCase()
  if (lower === "none") return "none"
  if (lower === "minimal") return "minimal"
  if (lower === "low") return "low"
  if (lower === "medium") return "medium"
  if (lower === "high") return "high"
  if (lower === "xhigh") return "xhigh"
  return "max"
}

/**
 * Normalize version separators like `4-5` / `4_5` / `4 5` -> `4.5`,
 * `v3-2` -> `v3.2`, `k2-5` -> `k2.5`, `3_1` -> `3.1`.
 * Carefully avoids touching parameter counts (`3 8B`), context sizes (`4 32K`),
 * or multi-digit numbers.
 */
function normalizeVersionSeparators(s: string): string {
  // Replace `<prefix?><single-digit>[-_ ]<single-digit>` when followed by end or non-alnum
  // (e.g. `claude-sonnet-4-5` -> `claude-sonnet-4.5`, `gpt-5-5` -> `gpt-5.5`,
  // `Grok 4 1 Fast` -> `Grok 4.1 Fast`, `gemini-3_1-flash` -> `gemini-3.1-flash`,
  // `nova-2-0-lite` -> `nova-2.0-lite`, `GLM-4 6` -> `GLM-4.6`).
  return s.replace(
    /(^|[\s_-]|(?:gpt|glm|qwen|phi|v|k|r|m|l))(\d)[\s_-](\d)(?=$|[\s_-]|[^\da-zA-Z])/gi,
    "$1$2.$3",
  )
}

/**
 * Normalize Claude version/tier ordering drift:
 *   `Claude 4.5 Sonnet` <-> `Claude Sonnet 4.5`
 *   `claude-4-1-opus`   <-> `Claude Opus 4.1`
 * Returns canonical tokens where Claude key is always `claude-<tier>-<ver>`.
 */
function canonicalizeClaudeOrdering(tokens: string[]): {
  keyTokens: string[]
  displayTokens: string[]
} {
  if (tokens.length >= 3 && tokens[0].toLowerCase() === "claude") {
    const tiers = new Set(["haiku", "sonnet", "opus", "fable", "mythos"])
    const t1 = tokens[1].toLowerCase()
    const t2 = tokens[2].toLowerCase()
    const isVer = (t: string) => /^\d+(?:\.\d+)?$/.test(t)

    // Case 1: `Claude <ver> <tier> ...` (e.g. `Claude 4.5 Sonnet`, `Claude 4.1 Opus`)
    if (isVer(t1) && tiers.has(t2)) {
      const rest = tokens.slice(3)
      const major = Number.parseFloat(t1)
      const tierFirst = [tokens[0], tokens[2], tokens[1], ...rest]
      const verFirst = [tokens[0], tokens[1], tokens[2], ...rest]
      return {
        keyTokens: tierFirst,
        // Anthropic convention: Claude 3.5 Sonnet (v<4) vs Claude Sonnet 4.5 (v>=4)
        displayTokens: major >= 4 ? tierFirst : verFirst,
      }
    }

    // Case 2: `Claude <tier> <ver> ...` (e.g. `Claude Sonnet 4.5`)
    if (tiers.has(t1) && isVer(t2)) {
      const rest = tokens.slice(3)
      const major = Number.parseFloat(t2)
      const tierFirst = [tokens[0], tokens[1], tokens[2], ...rest]
      const verFirst = [tokens[0], tokens[2], tokens[1], ...rest]
      return {
        keyTokens: tierFirst,
        displayTokens: major >= 4 ? tierFirst : verFirst,
      }
    }
  }

  return { keyTokens: tokens, displayTokens: tokens }
}

function formatDisplayToken(tok: string): string {
  const lower = tok.toLowerCase()
  if (CANONICAL_TOKEN_CASE[lower]) return CANONICAL_TOKEN_CASE[lower]

  // Parameter sizes / MoE active sizes like `35b`, `a3b`, `120b`, `70b`, `405b`, `1.5b`
  if (/^a?\d+(?:\.\d+)?[bm]$/i.test(tok)) {
    return tok.toUpperCase()
  }

  // `gpt-4o`, `gpt-5.5`, `glm-4.7`, `glm-5v`, `o4-mini` style hyphenated prefixes handled at token join
  if (/^qwen\d/i.test(tok)) {
    return "Qwen" + tok.slice(4)
  }
  if (/^k\d/i.test(tok)) {
    return "K" + tok.slice(1)
  }
  if (/^v\d/i.test(tok)) {
    return "V" + tok.slice(1)
  }
  if (/^r\d/i.test(tok)) {
    return "R" + tok.slice(1)
  }
  if (/^x\d/i.test(tok)) {
    return "X" + tok.slice(1)
  }
  if (/^4o$/i.test(tok)) {
    return "4o"
  }
  if (/^\d+(?:\.\d+)?v$/i.test(tok)) {
    return tok.toLowerCase()
  }

  // Pure numeric / version token
  if (/^\d+(?:\.\d+)*$/.test(tok)) return tok

  // Preserve mixed-case tokens (e.g., `MiniCPM`, `InternVL`, `LongCat`, `DeepSeek`)
  if (tok !== tok.toLowerCase() && tok !== tok.toUpperCase()) {
    return tok
  }

  // Title-case all-lowercase or short words
  if (tok === tok.toLowerCase() && /^[a-z]/.test(tok)) {
    return tok.charAt(0).toUpperCase() + tok.slice(1)
  }

  return tok
}

function buildDisplayName(tokens: string[]): string {
  if (tokens.length === 0) return ""
  const formatted = tokens.map(formatDisplayToken)

  // Re-join canonical hyphenated model families (`GPT-5.5`, `GLM-4.7`, `GPT-OSS`, `o4-mini`, `o3-mini`)
  const out: string[] = []
  for (let i = 0; i < formatted.length; i++) {
    const cur = formatted[i]
    const next = formatted[i + 1]
    if (
      (cur === "GPT" || cur === "GLM") &&
      next &&
      (/^\d/.test(next) || next === "OSS")
    ) {
      if (cur === "GPT" && next === "OSS" && formatted[i + 2] && /^\d/.test(formatted[i + 2])) {
        out.push(`GPT-OSS-${formatted[i + 2]}`)
        i += 2
      } else {
        out.push(`${cur}-${next}`)
        i += 1
      }
      continue
    }
    if (/^o[134]$/.test(cur) && next && /^(Mini|Pro)$/i.test(next)) {
      out.push(`${cur}-${next.toLowerCase()}`)
      i += 1
      continue
    }
    out.push(cur)
  }

  return out.join(" ")
}

function buildBaseKey(tokens: string[]): string {
  return tokens
    .map((t) => t.toLowerCase().replace(/[^a-z0-9.+]+/g, ""))
    .filter(Boolean)
    .join("-")
}

// ---------------------------------------------------------------------------
// Public parser
// ---------------------------------------------------------------------------

/**
 * Decompose a raw model name into canonical base model identity + structured
 * inference/scaffold/thinking/effort/budget/snapshot/precision modifiers.
 */
export function parseModelVariant(
  modelName: string,
  developer?: string | null,
  modelId?: string | null,
): ParsedModelVariant {
  const original = (modelName || modelId || "").trim()
  if (!original) {
    return {
      baseModelKey: "",
      baseDisplayName: "",
      modifiers: {},
      isVariant: false,
    }
  }

  const modifiers: ModelVariantModifiers = {}
  const preserveThinking = isDistinctThinkingWeight(original, modelId)

  // Step 1: Strip baked org prefixes (`OpenAI: `, `Z Ai `, `Zai Org `, `C4ai `, `org/`)
  let work = stripBakedOrgPrefixes(original, developer)
  const afterPrefix = work

  // Step 2: Handle parenthesized modifier blocks first, e.g.:
  //   `(16K thinking)`, `(24K thinking)`, `(Reasoning)`, `(Non-Reasoning)`,
  //   `(2025-04-16)`, `(high)`, `(high effort)`, `(with tools)`
  // Compute candidate modifiers into a local buffer and ONLY commit them to
  // `modifiers` when the entire parenthesized block is consumed (`remaining === ""`),
  // so non-modifier parens like `(32K context)` never leak partial modifiers.
  work = work.replace(/\(([^()]+)\)/g, (full, inner: string) => {
    const trimmed = inner.trim()
    let remaining = trimmed
    const pending: Partial<ModelVariantModifiers> = {}

    const commitPending = () => {
      if (pending.snapshot) modifiers.snapshot = appendField(modifiers.snapshot, pending.snapshot, ", ")
      if (pending.budget) modifiers.budget = pending.budget
      if (pending.thinking) modifiers.thinking = pending.thinking
      if (pending.effort) modifiers.effort = pending.effort
      if (pending.scaffold) modifiers.scaffold = appendField(modifiers.scaffold, pending.scaffold)
      if (pending.precision) modifiers.precision = pending.precision
    }

    // ISO date in parens: `(2025-04-16)`
    if (/^202[0-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/.test(remaining)) {
      pending.snapshot = remaining
      commitPending()
      return " "
    }
    // Compact date in parens: `(20250929)`
    if (isPlausibleCompactYyyymmdd(remaining)) {
      pending.snapshot = remaining
      commitPending()
      return " "
    }

    // Token budget + thinking in parens: `(16K thinking)`, `(24K thinking)`, `(32K)`
    const budgetMatch = remaining.match(/\b(\d+\s*[kK])\b/)
    if (budgetMatch) {
      pending.budget = budgetMatch[1].replace(/\s+/g, "").toUpperCase()
      remaining = remaining.replace(budgetMatch[0], " ").trim()
    }

    // Non-thinking / non-reasoning / thinking / reasoning in parens
    if (!preserveThinking) {
      if (/\b(?:non[\s_-]*thinking|no[\s_-]*thinking)\b/i.test(remaining)) {
        pending.thinking = "non-thinking"
        remaining = remaining.replace(/\b(?:non[\s_-]*thinking|no[\s_-]*thinking)\b/gi, " ").trim()
      } else if (/\b(?:non[\s_-]*reasoning|no[\s_-]*reasoning|hide[\s_-]*reasoning)\b/i.test(remaining)) {
        pending.thinking = "non-reasoning"
        remaining = remaining
          .replace(/\b(?:non[\s_-]*reasoning|no[\s_-]*reasoning|hide[\s_-]*reasoning)\b/gi, " ")
          .trim()
      } else if (/\bthinking\b/i.test(remaining)) {
        pending.thinking = "thinking"
        remaining = remaining.replace(/\bthinking\b/gi, " ").trim()
      } else if (/\breasoning\b/i.test(remaining)) {
        pending.thinking = "reasoning"
        remaining = remaining.replace(/\breasoning\b/gi, " ").trim()
      }
    }

    // Effort in parens: `(high)`, `(high effort)`, `(medium)`, `(xhigh)`, `(minimal)`, `(max)`
    const effortParenMatch = remaining.match(
      /^(none|minimal|low|medium|high|xhigh|max)(?:[\s_-]+effort)?$/i,
    )
    if (effortParenMatch) {
      pending.effort = normalizeEffort(effortParenMatch[1])
      remaining = ""
    }

    // Tools/scaffold in parens: `(with tools)`, `(no tools)`
    if (/^(?:with|w)[\s_-]+tools$/i.test(remaining)) {
      pending.scaffold = appendField(pending.scaffold, "with tools")
      remaining = ""
    } else if (/^no[\s_-]+tools$/i.test(remaining)) {
      pending.scaffold = appendField(pending.scaffold, "no tools")
      remaining = ""
    }

    // Precision in parens: `(FP8)`, `(BF16)`
    if (/^(?:fp4|fp8|fp16|bf16|int4|int8|nvfp4|gguf|awq|gptq)$/i.test(remaining)) {
      pending.precision = remaining.toUpperCase()
      remaining = ""
    }

    // Only commit buffered modifiers when everything inside parens was consumed
    if (remaining === "") {
      commitPending()
      return " "
    }
    return full
  })
  work = cleanupSeparators(work)

  // Step 3: Leading snapshot & harness prefixes (e.g. `20251127_openhands_claude Opus 4 5`,
  //         `claude-code-opus-4.8`)
  const leadingDateMatch = work.match(/^(202[0-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))[\s_-]+(.+)$/)
  if (leadingDateMatch) {
    modifiers.snapshot = appendField(modifiers.snapshot, leadingDateMatch[1], ", ")
    work = leadingDateMatch[2].trim()
  }

  const leadingOpenhandsMatch = work.match(/^openhands[\s_-]+(.+)$/i)
  if (leadingOpenhandsMatch) {
    modifiers.scaffold = appendField(modifiers.scaffold, "openhands")
    work = leadingOpenhandsMatch[1].trim()
  }

  // `claude-code-opus-4.8` -> `claude-opus-4.8` + scaffold `claude-code`
  const leadingClaudeCodeMatch = work.match(/^claude[\s_-]+code[\s_-]+((?:opus|sonnet|haiku|fable|mythos|\d).+)$/i)
  if (leadingClaudeCodeMatch) {
    modifiers.scaffold = appendField(modifiers.scaffold, "claude-code")
    work = `claude-${leadingClaudeCodeMatch[1].trim()}`
  }

  // Step 4: Paired `<effort>-provider-adapter` & standalone `provider-adapter`
  work = work.replace(
    /[\s_-]+(none|minimal|low|medium|high|xhigh|max)[\s_-]+provider[\s_-]+adapter(?=$|[\s_-])/gi,
    (_m, eff: string) => {
      modifiers.effort = normalizeEffort(eff)
      modifiers.scaffold = appendField(modifiers.scaffold, "provider-adapter")
      return ""
    },
  )
  work = work.replace(/[\s_-]+provider[\s_-]+adapter(?=$|[\s_-])/gi, () => {
    modifiers.scaffold = appendField(modifiers.scaffold, "provider-adapter")
    return ""
  })

  // Step 5: Explicit `<effort>-effort` (e.g. `-max-effort`, `-high-effort`)
  work = work.replace(
    /[\s_-]+(none|minimal|low|medium|high|xhigh|max)[\s_-]+effort(?=$|[\s_-])/gi,
    (_m, eff: string) => {
      modifiers.effort = normalizeEffort(eff)
      return ""
    },
  )

  // Step 6: Tools, Python, Search, Context-Management, Agent/Harness & FC scaffolds
  const scaffoldRules: Array<[RegExp, string]> = [
    [/[\s_-]+(?:with|w)[\s_-]+tools(?=$|[\s_-])/gi, "with tools"],
    [/[\s_-]+no[\s_-]+tools(?=$|[\s_-])/gi, "no tools"],
    [/[\s_-]+(?:with|w)[\s_-]+python(?=$|[\s_-])/gi, "with python"],
    [/[\s_-]+(?:with|w)[\s_-]+ctx[\s_-]+manage(?=$|[\s_-])/gi, "with ctx manage"],
    [/[\s_-]+web[\s_-]+search(?=$|[\s_-])/gi, "web search"],
    [/[\s_-]+(?:with|w)[\s_-]+sam(?=$|[\s_-])/gi, "with sam"],
    [/[\s_-]+claude[\s_-]+code(?=$|[\s_-])/gi, "claude-code"],
    [/[\s_-]+openhands(?=$|[\s_-])/gi, "openhands"],
    [/[\s_-]+agent[\s_-]+swarm(?=$|[\s_-])/gi, "agent-swarm"],
    [/[\s_-]+atria[\s_-]+evaluation(?=$|[\s_-])/gi, "atria-evaluation"],
    [/[\s_-]+fc(?=$|[\s_-])/gi, "fc"],
  ]

  for (const [rx, label] of scaffoldRules) {
    if (rx.test(work)) {
      const candidate = cleanupSeparators(work.replace(rx, ""))
      // Guard: never strip if it would leave the model name empty (e.g. standalone `Claude Code`)
      if (candidate.length > 0) {
        modifiers.scaffold = appendField(modifiers.scaffold, label)
        work = candidate
      }
    }
  }

  // Step 7: Thinking / Reasoning paired with token budget or effort
  //   e.g. `thinking-32k`, `thinking-high`, `thinking-minimal`, `reasoning-low`, `reasoning-medium`
  if (!preserveThinking) {
    work = work.replace(
      /[\s_-]+(thinking|reasoning)[\s_-]+(\d+k)(?=$|[\s_-])/gi,
      (_m, mode: string, budget: string) => {
        modifiers.thinking = mode.toLowerCase() === "thinking" ? "thinking" : "reasoning"
        modifiers.budget = budget.toUpperCase()
        return ""
      },
    )

    work = work.replace(
      /[\s_-]+(thinking|reasoning)[\s_-]+(none|minimal|low|medium|high|xhigh|max)(?=$|[\s_-])/gi,
      (_m, mode: string, eff: string) => {
        modifiers.thinking = mode.toLowerCase() === "thinking" ? "thinking" : "reasoning"
        modifiers.effort = normalizeEffort(eff)
        return ""
      },
    )

    // Non-thinking / non-reasoning / hide-reasoning MUST run before positive thinking/reasoning
    const thinkingRules: Array<[RegExp, ThinkingModifier]> = [
      [/[\s_-]+(?:non[\s_-]+thinking|no[\s_-]+thinking)(?=$|[\s_-])/gi, "non-thinking"],
      [
        /[\s_-]+(?:non[\s_-]+reasoning|no[\s_-]+reasoning|hide[\s_-]+reasoning)(?=$|[\s_-])/gi,
        "non-reasoning",
      ],
      [/[\s_-]+thinking(?=$|[\s_-])/gi, "thinking"],
      [/[\s_-]+reasoning(?=$|[\s_-])/gi, "reasoning"],
    ]

    for (const [rx, value] of thinkingRules) {
      if (rx.test(work)) {
        const candidate = cleanupSeparators(work.replace(rx, ""))
        if (candidate.length > 0) {
          modifiers.thinking = value
          work = candidate
        }
      }
    }
  }

  // Step 8: Standalone trailing token budget (e.g. `-16k`, `-24k`, `-32k` when thinking already set)
  if (modifiers.thinking && !modifiers.budget) {
    work = work.replace(/[\s_-]+((?:8|16|24|32|64)k)(?=$|[\s_-])/gi, (_m, budget: string) => {
      modifiers.budget = budget.toUpperCase()
      return ""
    })
  }

  // Step 9: Precision / quantization suffixes (`FP8`, `BF16`, `GGUF`, `AWQ`, `GPTQ`, `NVFP4`, `INT4`, `INT8`, `FP16`, `FP4`)
  work = work.replace(
    /[\s_-]+(nvfp4|fp16|fp8|fp4|bf16|int8|int4|gguf|awq|gptq|exl2|q[2-8]_[0k](?:_[sml])?)(?=$|[\s_-])/gi,
    (_m, prec: string) => {
      modifiers.precision = prec.toUpperCase()
      return ""
    },
  )

  // Step 10: Date snapshots & release stages (`YYYY-MM-DD`, `YYYYMMDD`, `preview-MM-DD`, `exp-MMDD`, `preview`, `exp`, 4-digit snapshots)
  // 10a: `preview-MM-DD` / `preview-MMDD` / `exp-MM-DD` / `exp-MMDD`
  work = work.replace(
    /[\s_-]+((?:preview|exp)[\s_-]+(?:(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])))(?=$|[\s_-])/gi,
    (_m, snap: string) => {
      modifiers.snapshot = appendField(modifiers.snapshot, snap.toLowerCase().replace(/[\s_]+/g, "-"), ", ")
      return ""
    },
  )

  // 10b: ISO `YYYY-MM-DD`
  work = work.replace(
    /[\s_-]+(202[0-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01]))(?=$|[\s_-])/g,
    (_m, snap: string) => {
      modifiers.snapshot = appendField(modifiers.snapshot, snap, ", ")
      return ""
    },
  )

  // 10c: Compact `YYYYMMDD`
  work = work.replace(
    /[\s_-]+(202[0-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))(?=$|[\s_-])/g,
    (_m, snap: string) => {
      modifiers.snapshot = appendField(modifiers.snapshot, snap, ", ")
      return ""
    },
  )

  // 10d: `-api-MMDD` (e.g. `gemini-1.5-pro-api-0514`)
  work = work.replace(
    /[\s_-]+api[\s_-]+(\d{4})(?=$|[\s_-])/gi,
    (full, digits: string) => {
      if (!isPlausible4DigitSnapshot(digits)) return full
      modifiers.snapshot = appendField(modifiers.snapshot, digits, ", ")
      return ""
    },
  )

  // 10e: Standalone 4-digit `MMDD` / `YYMM` snapshot (e.g. `deepseek-r1-0528`, `qwen2.5-2512`)
  work = work.replace(/[\s_-]+(\d{4})(?=$|[\s_-])/g, (full, digits: string) => {
    if (!isPlausible4DigitSnapshot(digits)) return full
    modifiers.snapshot = appendField(modifiers.snapshot, digits, ", ")
    return ""
  })

  // 10f: Release stage tokens (`preview`, `exp`)
  work = work.replace(/[\s_-]+(preview|exp)(?=$|[\s_-])/gi, (_m, stage: string) => {
    modifiers.snapshot = appendField(modifiers.snapshot, stage.toLowerCase(), ", ")
    return ""
  })

  work = cleanupSeparators(work)

  // Step 11: Standalone trailing effort token (`minimal`, `xhigh`, `low`, `medium`, `high`, `max`)
  // Strictly guarded by model-tier allowlists so `Mistral Medium 3.5`, `Phi 3 Medium`,
  // `Qwen3 Max`, `Qwen3.8 Max`, `GPT-5.1 Codex Max`, `Kimi K3.1 Pro Max` are NEVER stripped.
  if (!modifiers.effort) {
    const trailingEffort = work.match(/^(.*?)[\s_-]+(minimal|xhigh|low|medium|high|max)$/i)
    if (trailingEffort) {
      const prefix = cleanupSeparators(trailingEffort[1])
      const effRaw = trailingEffort[2].toLowerCase()
      const blockedMedium = effRaw === "medium" && isMediumTierModel(work)
      const blockedMax = effRaw === "max" && isMaxTierModel(work)
      if (prefix.length > 0 && !blockedMedium && !blockedMax) {
        modifiers.effort = normalizeEffort(effRaw)
        work = prefix
      }
    }
  }

  work = cleanupSeparators(work)

  // Safety fallback: if stripping ever emptied the string, fall back to the prefix-stripped input
  if (!work) {
    work = afterPrefix || original
  }

  // Step 12: Normalize version separators (`4-5` -> `4.5`, `3_1` -> `3.1`, `4 1` -> `4.1`)
  const versionNormalized = normalizeVersionSeparators(work)

  // Step 13: Tokenize and canonicalize Claude version/tier ordering (`Claude 4.5 Sonnet` <-> `Claude Sonnet 4.5`)
  const rawTokens = versionNormalized
    .split(/[\s_-]+/)
    .map((t) => t.trim())
    .filter(Boolean)

  const { keyTokens, displayTokens } = canonicalizeClaudeOrdering(rawTokens)
  const baseModelKey = buildBaseKey(keyTokens)
  const baseDisplayName = buildDisplayName(displayTokens) || work
  const isVariant = Object.keys(modifiers).length > 0

  return {
    baseModelKey,
    baseDisplayName,
    modifiers,
    isVariant,
  }
}

// ---------------------------------------------------------------------------
// Variant grouping helper for `/models` and `/evals/[id]` tables
// ---------------------------------------------------------------------------

function modifierCount(m: ModelVariantModifiers): number {
  let count = 0
  if (m.scaffold) count++
  if (m.thinking) count++
  if (m.effort) count++
  if (m.budget) count++
  if (m.snapshot) count++
  if (m.precision) count++
  return count
}

/**
 * Group model rows by canonical base model identity while keeping every row's
 * original data and route intact.
 *
 * Developers are normalized via `normalizeDeveloperName` so aliases like
 * `xAI` and `x-ai` group together.
 */
export function groupModelVariants<T>(
  items: readonly T[],
  options: GroupModelVariantsOptions<T>,
): ModelVariantGroup<T>[] {
  const {
    getModelName,
    getDeveloper,
    getModelId,
    getPriorityScore,
    scopeByDeveloper = true,
    preferBaseAsPrimary = true,
  } = options

  interface Bucket {
    groupKey: string
    baseModelKey: string
    developer: string | null
    entries: Array<{ item: T; parsed: ParsedModelVariant; index: number }>
  }

  const buckets = new Map<string, Bucket>()

  items.forEach((item, index) => {
    const rawName = getModelName(item)
    const rawDev = getDeveloper?.(item)?.trim() ?? null
    const canonicalDev =
      rawDev && rawDev.toLowerCase() !== "unknown"
        ? normalizeDeveloperName(rawDev)
        : null
    const modelId = getModelId?.(item) ?? null
    const parsed = parseModelVariant(rawName, canonicalDev ?? rawDev, modelId)

    const fallbackKey = (modelId || rawName || String(index)).toLowerCase()
    const baseKey = parsed.baseModelKey || fallbackKey
    const groupKey =
      scopeByDeveloper && canonicalDev
        ? `${canonicalDev.toLowerCase()}::${baseKey}`
        : baseKey

    let bucket = buckets.get(groupKey)
    if (!bucket) {
      bucket = {
        groupKey,
        baseModelKey: baseKey,
        developer: canonicalDev,
        entries: [],
      }
      buckets.set(groupKey, bucket)
    } else if (!bucket.developer && canonicalDev) {
      bucket.developer = canonicalDev
    }

    bucket.entries.push({ item, parsed, index })
  })

  const groups: ModelVariantGroup<T>[] = []
  for (const bucket of buckets.values()) {
    const sorted = [...bucket.entries].sort((a, b) => {
      if (preferBaseAsPrimary && a.parsed.isVariant !== b.parsed.isVariant) {
        return a.parsed.isVariant ? 1 : -1
      }
      if (getPriorityScore) {
        const diff = getPriorityScore(b.item) - getPriorityScore(a.item)
        if (diff !== 0) return diff
      }
      const modDiff = modifierCount(a.parsed.modifiers) - modifierCount(b.parsed.modifiers)
      if (modDiff !== 0) return modDiff
      return a.index - b.index
    })

    const [primaryEntry, ...variantEntries] = sorted
    groups.push({
      groupKey: bucket.groupKey,
      baseModelKey: bucket.baseModelKey,
      baseDisplayName: primaryEntry.parsed.baseDisplayName,
      developer: bucket.developer,
      primary: primaryEntry.item,
      primaryParsed: primaryEntry.parsed,
      items: sorted.map(({ item, parsed }) => ({ item, parsed })),
      variants: variantEntries.map(({ item, parsed }) => ({ item, parsed })),
      hasVariants: sorted.length > 1,
    })
  }

  return groups
}

// ---------------------------------------------------------------------------
// Leaderboard model-name normalization & protocol metadata extraction
// ---------------------------------------------------------------------------

export interface NormalizedLeaderboardRowInfo {
  /** Clean canonical display name (curated sibling match > humanized slug > prefix-stripped clean name). */
  displayName: string
  /** True when `displayName` differs from the raw input name. */
  wasNormalized: boolean
  /** Parsed variant identity and extracted modifiers. */
  parsed: ParsedModelVariant
  /** Operational/protocol fields inferred from stripped model-slug qualifiers, or null when none. */
  inferredProtocolFields: Record<string, string | number> | null
  /** Canonical sorted-key JSON of `inferredProtocolFields`, or null when none. */
  inferredProtocolCondition: string | null
  /** Sorted keys present in `inferredProtocolFields`. */
  inferredProtocolKeys: string[]
}

/**
 * True when `name` looks like an unnormalized raw model slug rather than a
 * curated human display name (e.g. `claude-fable-5.2-w-tools`, `kimi-k3.1-pro-max`,
 * `anthropic/claude-opus-5.5`, `Qwen3.6-35B-A3B_no_thinking`).
 *
 * Already-clean display names (`DeepSeek V4 Pro 0813`, `GPT-6.2 Astra`,
 * `Claude Mythos Preview`, `GPT-5.4`, `Llama-3.3-70B-Instruct`) return `false`.
 */
export function isRawModelSlug(name: string): boolean {
  const s = (name || "").trim()
  if (!s) return false

  // HF-style `org/model` slug
  const slashIdx = s.indexOf("/")
  if (slashIdx > 0 && slashIdx < s.length - 1 && !/\s/.test(s.slice(0, slashIdx))) {
    return true
  }

  // Underscore-delimited raw identifiers without spaces (e.g. `gemini-3_1-flash`, `Qwen3.6-35B-A3B_no_thinking`)
  if (!/\s/.test(s) && s.includes("_")) {
    return true
  }

  // All-lowercase hyphenated slugs without spaces (e.g. `claude-fable-5.2-w-tools`, `gpt-5.2`, `kimi-k3.1-pro-max`)
  if (!/\s/.test(s) && s.includes("-") && !/[A-Z]/.test(s)) {
    return true
  }

  return false
}

/**
 * True when parsed modifiers contain operational/inference/scaffold/precision
 * qualifiers (as opposed to checkpoint date/stage snapshots like `0813` or `Preview`).
 */
export function hasProtocolModifiers(modifiers: ModelVariantModifiers): boolean {
  return Boolean(
    modifiers.scaffold ||
      modifiers.effort ||
      modifiers.thinking ||
      modifiers.budget ||
      modifiers.precision,
  )
}

function parseBudgetTokens(budget: string | undefined): number | null {
  if (!budget) return null
  const match = budget.trim().match(/^(\d+(?:\.\d+)?)\s*k$/i)
  if (!match) return null
  const tokens = Math.round(Number.parseFloat(match[1]) * 1000)
  return Number.isFinite(tokens) && tokens > 0 ? tokens : null
}

/**
 * Convert parsed runtime/scaffold/effort/thinking/precision modifiers into
 * canonical `protocol_condition` key-value fields.
 */
export function modifiersToProtocolFields(
  modifiers: ModelVariantModifiers,
): Record<string, string | number> | null {
  const fields: Record<string, string | number> = {}
  if (modifiers.scaffold) fields.scaffold = modifiers.scaffold
  if (modifiers.effort) fields.reasoning_effort = modifiers.effort
  if (modifiers.thinking) fields.thinking = modifiers.thinking
  const budgetTokens = parseBudgetTokens(modifiers.budget)
  if (budgetTokens != null) fields.reasoning_tokens = budgetTokens
  if (modifiers.precision) fields.precision = modifiers.precision
  return Object.keys(fields).length > 0 ? fields : null
}

function serializeSortedProtocolFields(fields: Record<string, unknown>): string {
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(fields).sort()) {
    sorted[key] = fields[key]
  }
  return JSON.stringify(sorted)
}

/**
 * Merge source-reported `protocol_condition` JSON with slug-inferred protocol
 * fields without ever overwriting a non-null key already set by the source.
 */
export function mergeProtocolConditionFields(
  sourceCondition: string | null | undefined,
  inferredCondition: string | null | undefined,
): string | null {
  if (!inferredCondition) return sourceCondition ?? null
  let inferred: Record<string, unknown> | null = null
  try {
    const parsed = JSON.parse(inferredCondition)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      inferred = parsed as Record<string, unknown>
    }
  } catch {
    return sourceCondition ?? null
  }
  if (!inferred || Object.keys(inferred).length === 0) return sourceCondition ?? null

  if (!sourceCondition) return serializeSortedProtocolFields(inferred)

  let source: Record<string, unknown> | null = null
  try {
    const parsed = JSON.parse(sourceCondition)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      source = parsed as Record<string, unknown>
    }
  } catch {
    source = null
  }
  if (!source) return serializeSortedProtocolFields(inferred)

  const merged: Record<string, unknown> = { ...source }
  let changed = false
  for (const [key, value] of Object.entries(inferred)) {
    if (value == null) continue
    if (merged[key] == null || merged[key] === "") {
      merged[key] = value
      changed = true
    }
  }
  return changed ? serializeSortedProtocolFields(merged) : sourceCondition
}

function formatSnapshotForDisplay(snapshot: string): string {
  return snapshot
    .split(/\s*,\s*/)
    .map((part) => {
      const trimmed = part.trim()
      if (!trimmed) return ""
      if (/^preview$/i.test(trimmed)) return "Preview"
      if (/^exp$/i.test(trimmed)) return "Exp"
      const stageDate = trimmed.match(/^(preview|exp)-(.+)$/i)
      if (stageDate) {
        const stage = stageDate[1].toLowerCase() === "preview" ? "Preview" : "Exp"
        return `${stage} ${stageDate[2]}`
      }
      return trimmed
    })
    .filter(Boolean)
    .join(" ")
}

function canonicalDevKey(developer?: string | null): string | null {
  const raw = developer?.trim()
  if (!raw || raw.toLowerCase() === "unknown") return null
  const norm = normalizeDeveloperName(raw)
  return (norm || raw).toLowerCase()
}

/**
 * Normalize a single model display name for chart labels/tooltips when no full
 * leaderboard context is available. Preserves already-clean display names
 * untouched (after stripping baked developer prefixes).
 */
export function formatNormalizedLeaderboardName(
  rawName: string,
  developer?: string | null,
  modelId?: string | null,
): string {
  const trimmed = (rawName || "").trim()
  if (!trimmed) return ""
  const stripped = stripDeveloperPrefix(trimmed, developer)
  const parsed = parseModelVariant(trimmed, developer, modelId)
  const rawSlug = isRawModelSlug(stripped)
  const hasProto = hasProtocolModifiers(parsed.modifiers)

  if (!rawSlug && !hasProto) {
    return stripped
  }

  const base = parsed.baseDisplayName || stripped
  if (parsed.modifiers.snapshot) {
    const snap = formatSnapshotForDisplay(parsed.modifiers.snapshot)
    if (snap && !base.toLowerCase().includes(snap.toLowerCase())) {
      return `${base} ${snap}`
    }
  }
  return base
}

/**
 * Normalize model display names and extract protocol metadata across a whole
 * benchmark leaderboard:
 *
 * 1. Already-clean display names (`DeepSeek V4 Pro 0813`, `GPT-6.2 Astra`,
 *    `Claude Mythos Preview`, `Claude Fable 5.2`) are left completely untouched
 *    (beyond stripping baked `<Developer>: ` prefixes).
 * 2. Raw slugs and runtime-qualified variants (`claude-fable-5.2-w-tools`,
 *    `kimi-k3.1-pro-max-w-tools`, `claude-opus-5.5-w-tools`, etc.) first inherit
 *    the exact curated display name of any matching clean sibling row on the
 *    leaderboard (by normalized base key), and otherwise humanize cleanly.
 * 3. Stripped runtime qualifiers (`scaffold`, `effort`, `thinking`, `budget`,
 *    `precision`) are surfaced in `inferredProtocolFields` /
 *    `inferredProtocolCondition` so `-w-tools` and no-tools runs stay
 *    scientifically distinct and transparent.
 */
export function normalizeLeaderboardModelRows<T>(
  items: readonly T[],
  options: {
    getModelName: (item: T) => string
    getDeveloper?: (item: T) => string | null | undefined
    getModelId?: (item: T) => string | null | undefined
  },
): NormalizedLeaderboardRowInfo[] {
  const { getModelName, getDeveloper, getModelId } = options

  interface PreParsed {
    rawName: string
    stripped: string
    devKey: string | null
    parsed: ParsedModelVariant
    rawSlug: boolean
    hasProto: boolean
  }

  const preParsed: PreParsed[] = items.map((item) => {
    const rawName = (getModelName(item) || "").trim()
    const developer = getDeveloper?.(item) ?? null
    const modelId = getModelId?.(item) ?? null
    const stripped = stripDeveloperPrefix(rawName, developer)
    const parsed = parseModelVariant(rawName, developer, modelId)
    const rawSlug = isRawModelSlug(stripped)
    const hasProto = hasProtocolModifiers(parsed.modifiers)
    return {
      rawName,
      stripped,
      devKey: canonicalDevKey(developer),
      parsed,
      rawSlug,
      hasProto,
    }
  })

  // Pass 1: Index curated clean display names from sibling rows on this leaderboard.
  const curatedBaseScoped = new Map<string, string>()
  const curatedBaseUnscoped = new Map<string, string>()
  const curatedSnapScoped = new Map<string, string>()
  const curatedSnapUnscoped = new Map<string, string>()

  for (const entry of preParsed) {
    if (entry.rawSlug || entry.hasProto || !entry.stripped) continue
    const baseKey = entry.parsed.baseModelKey
    if (!baseKey) continue

    const snap = entry.parsed.modifiers.snapshot?.toLowerCase() ?? null
    if (snap) {
      const snapKey = `${baseKey}::snap=${snap}`
      if (entry.devKey && !curatedSnapScoped.has(`${entry.devKey}::${snapKey}`)) {
        curatedSnapScoped.set(`${entry.devKey}::${snapKey}`, entry.stripped)
      }
      if (!curatedSnapUnscoped.has(snapKey)) {
        curatedSnapUnscoped.set(snapKey, entry.stripped)
      }
    } else {
      if (entry.devKey && !curatedBaseScoped.has(`${entry.devKey}::${baseKey}`)) {
        curatedBaseScoped.set(`${entry.devKey}::${baseKey}`, entry.stripped)
      }
      if (!curatedBaseUnscoped.has(baseKey)) {
        curatedBaseUnscoped.set(baseKey, entry.stripped)
      }
    }
  }

  // Pass 2: Resolve canonical display names and inferred protocol metadata.
  return preParsed.map((entry) => {
    if (!entry.rawSlug && !entry.hasProto) {
      return {
        displayName: entry.stripped || entry.rawName,
        wasNormalized: Boolean(entry.stripped && entry.stripped !== entry.rawName),
        parsed: entry.parsed,
        inferredProtocolFields: null,
        inferredProtocolCondition: null,
        inferredProtocolKeys: [],
      }
    }

    const baseKey = entry.parsed.baseModelKey
    const snap = entry.parsed.modifiers.snapshot?.toLowerCase() ?? null
    let displayName: string | undefined

    if (baseKey) {
      if (snap) {
        const snapKey = `${baseKey}::snap=${snap}`
        displayName =
          (entry.devKey ? curatedSnapScoped.get(`${entry.devKey}::${snapKey}`) : undefined) ??
          curatedSnapUnscoped.get(snapKey)
      } else {
        displayName =
          (entry.devKey ? curatedBaseScoped.get(`${entry.devKey}::${baseKey}`) : undefined) ??
          curatedBaseUnscoped.get(baseKey)
      }
    }

    if (!displayName) {
      const base = entry.parsed.baseDisplayName || entry.stripped || entry.rawName
      if (entry.parsed.modifiers.snapshot) {
        const formattedSnap = formatSnapshotForDisplay(entry.parsed.modifiers.snapshot)
        displayName =
          formattedSnap && !base.toLowerCase().includes(formattedSnap.toLowerCase())
            ? `${base} ${formattedSnap}`
            : base
      } else {
        displayName = base
      }
    }

    const inferredProtocolFields = modifiersToProtocolFields(entry.parsed.modifiers)
    const inferredProtocolKeys = inferredProtocolFields
      ? Object.keys(inferredProtocolFields).sort()
      : []
    const inferredProtocolCondition = inferredProtocolFields
      ? serializeSortedProtocolFields(inferredProtocolFields)
      : null

    return {
      displayName,
      wasNormalized: displayName !== entry.rawName,
      parsed: entry.parsed,
      inferredProtocolFields,
      inferredProtocolCondition,
      inferredProtocolKeys,
    }
  })
}
