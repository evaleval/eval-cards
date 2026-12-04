/**
 * Conservative parameter-count (in billions) fallback for open-weight models
 * when the warehouse snapshot's `params_billions` column is NULL.
 *
 * Rules:
 * 1. Never overrides a real positive warehouse `params_billions` value.
 * 2. Only activates for explicitly open-weight models (`openWeights === true`);
 *    never fabricates parameter counts for closed or unknown-openness models.
 * 3. Uses a strictly curated HF-verified lookup table (grounded in Hugging Face
 *    safetensors totals / official model cards) plus an unambiguous model-name
 *    size parser that rejects active-only MoE tags (`A3B`), quantization tags
 *    (`FP8`, `BF16`, `INT4`), context lengths (`128K`, `1M`), and versions.
 */

const KNOWN_MOE_PATTERNS: ReadonlyArray<readonly [RegExp, number]> = [
  [/(?<![a-z0-9])(?:8x22b|22bx8)(?![a-z0-9])/i, 140.62],
  [/(?<![a-z0-9])(?:8x7b|7bx8)(?![a-z0-9])/i, 46.7],
]

// Underscore-decimal shorthand (`internlm2-1_8b` -> 1.8B) requires a non-underscore
// left delimiter so versioned names (`v9_2_14B`) parse as `14B` instead.
const UNDERSCORE_DECIMAL_B_RE = /(?:^|[\s\-/:(])(\d)_(\d)b(?=$|[\s\-_/:),.])/i

// Delimited size token: excludes active-only `A3B`, quant `FP8`/`BF16`, dates, versions.
const PARAM_SIZE_RE = /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*([tmb])(?![a-z0-9])/gi

/**
 * Curated verified-from-HF total parameter counts (in billions) for prominent
 * open-weight models whose size is absent from their display name / model ID
 * or whose hub-stats safetensors metadata has not yet landed in the snapshot.
 * Keys are lowercase canonical model IDs (`org/slug`).
 */
export const CURATED_OPEN_MODEL_PARAMS_BILLIONS: Readonly<Record<string, number>> = {
  // Alibaba
  "alibaba/qwen3-next": 80,
  // Arcee AI
  "arcee-ai/trinity-large-preview": 398.64,
  // BAAI
  "baai/bge-m3": 0.56,
  // Baidu (in canonical_models post-snapshot)
  "baidu/ernie-5.5-flash-preview": 299.56,
  // Cognitive Computations (HF dphn/Dolphin-Mistral-24B-Venice-Edition safetensors)
  "cognitivecomputations/dolphin-mistral-24b-venice-edition": 24.01,
  // Cohere
  "cohere/cohere-command-r-plus-08-2024": 103.81,
  "cohere/command-a": 111.06,
  "cohere/command-a-reasoning": 111.06,
  "cohere/command-a-translate": 111.06,
  "cohere/command-a-vision": 111.87,
  "cohere/command-r": 34.98,
  "cohere/command-r7b": 8.03,
  // Deep Cogito
  "deepcogito/cogito-v2.1": 671,
  // DeepSeek
  "deepseek/deepseek-chat-v3-0324": 684.49,
  "deepseek/deepseek-chat-v3.1": 671,
  "deepseek-ai/deepseek-v4-flash": 284,
  "deepseek-ai/deepseek-v4-flash-0731": 284,
  "deepseek-ai/deepseek-v4-pro-0813": 1598.84,
  "deepseek-ai/deepseek-v4.1-flash-1017": 763.21,
  // Google (PyTorch-only legacy open repos)
  "google/flan-ul2": 20,
  "google/mt5-base": 0.58,
  "google/mt5-small": 0.3,
  "google/mt5-xl": 3.7,
  "google/mt5-xxl": 13,
  "google/switch-base-8": 1,
  "google/umt5-base": 0.58,
  // inclusionAI (in canonical_models post-snapshot)
  "inclusionai/ling-3.2-air": 127.92,
  // InternLM / Shanghai AI Laboratory
  "internlm/intern-s1": 241,
  "internlm/internlm2-1_8b": 1.8,
  // LLM360
  "llm360/k2-chat": 65,
  "llm360/k2-v2-instruct": 70,
  // Meituan
  "meituan/longcat-2-5": 1600,
  // Meta (HF meta-models)
  "meta/muse-glimmer-30b": 30,
  "meta/muse-spark-open": 816,
  "meta-models/muse-spark-open-816b-a42b": 816,
  // Microsoft
  "microsoft/dialogpt-medium": 0.355,
  "microsoft/phi-3-mini-4k-instruct": 3.82,
  "microsoft/phi-4": 14.66,
  "microsoft/wizardlm-2-8x22b": 140.62,
  "unsloth/phi-3-mini-4k-instruct": 3.82,
  "unsloth/phi-4": 14.66,
  // MiniMax
  "minimax/minimax-m2-5-lightning": 228.69,
  "minimax/minimax-m2.7-highspeed": 228.69,
  "minimax/minimax-m2p7": 228.69,
  // Mistral AI
  "mistral-community/mixtral-8x22b-v0.1": 140.62,
  "mistralai/devstral-2": 125.03,
  "mistralai/devstral-2512": 125.03,
  "mistralai/devstral-small": 23.57,
  "mistralai/devstral-small-2": 24,
  "mistralai/magistral-small": 24.01,
  "mistralai/mistral-large": 123,
  "mistralai/mistral-large-3": 675,
  "mistralai/mistral-large-4": 1050,
  "mistralai/mistral-large-4-0": 1050,
  "mistralai/mistral-nemo": 12.25,
  "mistralai/mistral-small-4": 119,
  "mistralai/mixtral-8x22b": 140.62,
  "mistralai/mixtral-8x22b-instruct": 140.62,
  "mistralai/mixtral-8x22b-v0.1": 140.62,
  "mistralai/mixtral-8x7b": 46.7,
  "mistralai/mixtral-8x7b-instruct": 46.7,
  "mistralai/open-mistral-nemo": 12.25,
  "mistralai/pixtral-large": 124,
  // Moonshot AI
  "moonshotai/kimi-k2": 1026.41,
  "moonshotai/kimi-k2-thinking-turbo": 1026.41,
  "moonshotai/kimi-vl-a3b": 16,
  "moonshotai/kimi-vl-a3b-instruct": 16,
  // NVIDIA
  "nvidia/nemotron-3-super": 123.61,
  "nvidia/nemotron-3-ultra": 550,
  // OpenAI open-weight legacy models
  "openai/clip-vit-base-patch32": 0.15,
  "openai/gpt-2": 0.14,
  // OpenChat
  "openchat/openchat_3.5": 7.24,
  // Prime Intellect
  "primeintellect/intellect-3": 106.85,
  // Stability AI
  "stabilityai/stablebeluga2": 70,
  // TinyLlama
  "tinyllama/tinyllama_v1.1": 1.1,
  // xAI
  "xai-org/grok-1": 314,
  // Xiaomi MiMo
  "xiaomi/mimo-v2.6-flash": 310.76,
  "xiaomi/mimo-v2.6-pro": 1024.22,
  "xiaomimimo/mimo-v2.5-pro": 1020,
  // Z.AI
  "zai-org/glm-5.2": 744,
  "zai-org/glm-5.3": 744,
  "zai-org/glm-5.3-flash": 320,
  "zai/z-ai-glm-5-3-flash": 320,
  "zai/zai-org-glm-5-2": 744,
  // Community Mixtral-8x22B
  "alpindale/wizardlm-2-8x22b": 140.62,
}

/**
 * Extract an unambiguous parameter count (in billions) from a model ID or display name.
 * Returns `null` when no unambiguous parameter size token is present.
 */
export function parseParamsBillionsFromName(text: string | null | undefined): number | null {
  if (!text || typeof text !== "string") return null
  const trimmed = text.trim()
  if (!trimmed) return null

  for (const [pattern, totalB] of KNOWN_MOE_PATTERNS) {
    if (pattern.test(trimmed)) return totalB
  }

  const uMatch = UNDERSCORE_DECIMAL_B_RE.exec(trimmed)
  if (uMatch) {
    return Number.parseFloat(`${uMatch[1]}.${uMatch[2]}`)
  }

  const btValues: number[] = []
  const mValues: number[] = []
  PARAM_SIZE_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = PARAM_SIZE_RE.exec(trimmed)) !== null) {
    const value = Number.parseFloat(match[1])
    if (!Number.isFinite(value) || value <= 0) continue
    const unit = match[2].toLowerCase()
    if (unit === "t" && value >= 0.1 && value <= 10) {
      btValues.push(Number((value * 1000).toFixed(4)))
    } else if (unit === "b" && value >= 0.05 && value <= 5000) {
      btValues.push(value)
    } else if (unit === "m" && value >= 10 && value < 1000) {
      mValues.push(Number((value * 0.001).toFixed(4)))
    }
  }

  if (btValues.length > 0) return btValues[btValues.length - 1]
  if (mValues.length > 0) return mValues[mValues.length - 1]
  return null
}

function normalizeLookupKey(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null
  let trimmed = raw.trim()
  if (!trimmed) return null
  try {
    trimmed = decodeURIComponent(trimmed)
  } catch {
    // Keep raw string if not URI-encoded.
  }
  return trimmed.toLowerCase()
}

export interface ResolveOpenModelParamsInput {
  paramsBillions: unknown
  openWeights: unknown
  modelId?: string | null
  modelKey?: string | null
  modelName?: string | null
  canonicalModelName?: string | null
}

/**
 * Resolve `params_billions` for a model row:
 * - Preserves any valid positive warehouse `paramsBillions` untouched.
 * - For explicitly open-weight models (`openWeights === true`) with missing
 *   `paramsBillions`, checks the HF-verified lookup table and unambiguous
 *   name/ID size tokens.
 * - Never fabricates values for closed (`false`) or unknown (`null`) models.
 */
export function resolveOpenModelParamsBillions(
  input: ResolveOpenModelParamsInput,
): number | null {
  const existing =
    typeof input.paramsBillions === "number"
      ? input.paramsBillions
      : typeof input.paramsBillions === "string" && input.paramsBillions.trim() !== ""
        ? Number(input.paramsBillions)
        : null
  if (existing !== null && Number.isFinite(existing) && existing > 0) {
    return existing
  }

  if (input.openWeights !== true) {
    return null
  }

  for (const idCandidate of [input.modelId, input.modelKey]) {
    const key = normalizeLookupKey(idCandidate)
    if (key && key in CURATED_OPEN_MODEL_PARAMS_BILLIONS) {
      return CURATED_OPEN_MODEL_PARAMS_BILLIONS[key]
    }
  }

  for (const textCandidate of [input.modelName, input.canonicalModelName, input.modelId, input.modelKey]) {
    const parsed = parseParamsBillionsFromName(textCandidate)
    if (parsed !== null) return parsed
  }

  return null
}
