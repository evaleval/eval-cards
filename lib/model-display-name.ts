/**
 * Pure display-name and missing-developer normalization for model catalog rows
 * (`models_view`) aligned with upstream `eval-entity-registry` (`cli.py` +
 * `display.py`).
 *
 * Cleans catalog-feed leaks on the current warehouse snapshot without altering
 * canonical model IDs, route IDs, or evaluation grouping keys:
 *  - Strips OpenRouter/catalog vendor colon prefixes (`"OpenAI: GPT-4 Turbo"`,
 *    `"inclusionAI: Ling 3.2 Air"`, `"KT: Mi:dm K 3.0 Pro"` -> `"Mi:dm K 3.0 Pro"`)
 *    while preserving non-vendor internal colons (`"DeepSeek-R1: 14B"`).
 *  - Strips OpenRouter pricing tags (`" (free)"`, `" ($)"`).
 *  - Normalizes Ollama parameter tags (`"Gemma3:12b"` -> `"Gemma3 12B"`).
 *  - Rejoins hyphen-split spaced decimal versions (`"Mistral Large 4 0"` ->
 *    `"Mistral Large 4.0"`, `"Gemini 2 5 Flash"` -> `"Gemini 2.5 Flash"`,
 *    `"Muse Wonder 1 0"` -> `"Muse Wonder 1.0"`) without ever merging
 *    `<version> <size>` pairs like `"Llama 3 8B"` or `"Gemma 2 9B It"`.
 *  - Strips leading `"unknown/"` placeholder org prefixes.
 */

import { normalizeDeveloperName } from "@/lib/known-developers"

const VENDOR_COLON_PREFIX_RE = /^([A-Za-z0-9._\- ]{2,28}):\s+(\S.+)$/

const PRICING_TAG_RE = /\s+\((?:free|\$+|\d+%\s*off)\)$/i

const OLLAMA_PARAM_TAG_RE = /:(\d+(?:\.\d+)?[bmkt])\b/gi

// Prefixed single-digit model-version stems that split across spaces
// (`V1 5` -> `V1.5`, `Qwen3 5` -> `Qwen3.5`).
const VERSION_STEM_RE = /^(?:v|qwen|llama|gemma|phi|mistral|glm|ernie|jamba|exaone|lfm|seed|step|kimi|grok|claude|gpt|gemini)\d$/i

function rejoinSpacedDecimals(label: string): string {
  const tokens = label.split(" ")
  if (tokens.length < 2) return label
  const merged: string[] = []
  let i = 0
  while (i < tokens.length) {
    const cur = tokens[i]
    if (i + 1 < tokens.length) {
      const nxt = tokens[i + 1]
      // Bare single-digit major + bare single-digit minor (`2`, `5` -> `2.5`).
      // Never touches 2-digit date codes (`04`, `17`) or `<version> <size>` (`3`, `8B`).
      if (/^\d$/.test(cur) && /^\d$/.test(nxt)) {
        merged.push(`${cur}.${nxt}`)
        i += 2
        continue
      }
      // Decimal parameter size (`0`, `8B` -> `0.8B`), or `1`, `2B` strictly
      // after an already-merged decimal version (`Exaone 4.0 1.2B`).
      if (/^\d$/.test(cur) && /^\d[bmkt]$/i.test(nxt)) {
        const prevIsDecimalVer =
          merged.length > 0 && /\d\.\d$/.test(merged[merged.length - 1])
        if (cur === "0" || prevIsDecimalVer) {
          merged.push(`${cur}.${nxt.slice(0, -1)}${nxt.slice(-1).toUpperCase()}`)
          i += 2
          continue
        }
      }
      // Prefixed version token (`V1`, `5` -> `V1.5`; `Qwen3`, `5` -> `Qwen3.5`).
      if (VERSION_STEM_RE.test(cur) && /^\d$/.test(nxt)) {
        merged.push(`${cur}.${nxt}`)
        i += 2
        continue
      }
    }
    merged.push(cur)
    i += 1
  }
  return merged.join(" ")
}

export function cleanModelDisplayName(
  name: string,
  developer?: string | null,
): string {
  const trimmed = name.trim()
  if (!trimmed) return trimmed

  let out = trimmed
  if (out.toLowerCase().startsWith("unknown/")) {
    out = out.slice("unknown/".length).trim()
  }

  const colonMatch = VENDOR_COLON_PREFIX_RE.exec(out)
  if (colonMatch) {
    const prefix = colonMatch[1].trim()
    const rest = colonMatch[2].trim()
    const matchesDeveloper =
      Boolean(developer) &&
      normalizeDeveloperName(prefix).toLowerCase() ===
        normalizeDeveloperName(developer).toLowerCase()
    // Strip vendor colon prefix unless the left side is a versioned model name
    // (e.g. "DeepSeek-R1: 14B", "Qwen3: 32B") or the right side is a bare size.
    if (
      (matchesDeveloper || !/\d/.test(prefix)) &&
      !/^\d+(?:\.\d+)?[bmkt]$/i.test(rest)
    ) {
      out = rest
    }
  }

  out = out.replace(PRICING_TAG_RE, "").trim()
  out = out.replace(OLLAMA_PARAM_TAG_RE, (_m, size: string) => ` ${size.toUpperCase()}`)
  out = rejoinSpacedDecimals(out)

  return out || trimmed
}

/**
 * Backfill known missing developers (`developer: null` or `"unknown"`) for
 * high-confidence first-party model IDs until the next warehouse rebuild picks
 * up upstream `eval-entity-registry` enrichments.
 */
export function inferMissingDeveloper(
  developer: string | null | undefined,
  modelIdOrKey: string | null | undefined,
): string | undefined {
  const trimmedDev = typeof developer === "string" ? developer.trim() : ""
  if (trimmedDev && trimmedDev.toLowerCase() !== "unknown") {
    return trimmedDev
  }
  const raw = typeof modelIdOrKey === "string" ? modelIdOrKey.trim().toLowerCase() : ""
  if (!raw) return trimmedDev || undefined

  const body = raw.includes("/") ? raw.slice(raw.indexOf("/") + 1) : raw
  if (body.startsWith("voxtral-")) return "Mistral AI"
  if (/^o[134](?:-|$)/.test(body) || /^gpt-[23456](?:-|\.|o|$)/.test(body)) return "OpenAI"
  if (body.startsWith("claude-")) return "Anthropic"
  if (body.startsWith("gemini-") || body.startsWith("gemma-")) return "Google"
  if (body.startsWith("grok-")) return "xAI"
  if (body.startsWith("nemotron-")) return "NVIDIA"
  if (body.startsWith("seed2.0-") || body.startsWith("seed-2.0-")) return "ByteDance"
  if (body.startsWith("hunyuan")) return "Tencent"
  if (body.startsWith("longcat-")) return "Meituan"

  return trimmedDev || undefined
}
