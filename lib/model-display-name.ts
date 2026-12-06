/**
 * Pure display-name normalization for model catalog rows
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
 *  - Keeps every number as the name writes it. A spaced pair such as
 *    `"Lfm2 1 2B"` is not rejoined: the name alone cannot tell `LFM2 1.2B`
 *    from `Lfm2.1 2B`, so the registry's display name is where it is fixed.
 *  - Strips leading `"unknown/"` placeholder org prefixes.
 */

const VENDOR_COLON_PREFIX_RE = /^([A-Za-z0-9._\- ]{2,28}):\s+(\S.+)$/

const PRICING_TAG_RE = /\s+\((?:free|\$+|\d+%\s*off)\)$/i

const OLLAMA_PARAM_TAG_RE = /:(\d+(?:\.\d+)?[bmkt])\b/gi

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
      prefix.toLowerCase() === developer!.trim().toLowerCase()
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

  return out || trimmed
}
