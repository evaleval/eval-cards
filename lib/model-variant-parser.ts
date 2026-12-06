// Strips a developer prefix baked into a published model name
// ("OpenAI: GPT-4 Turbo" becomes "GPT-4 Turbo"). Display only: no caller
// decides a model's identity from a name.

import {
  KNOWN_DEVELOPER_NAMES,
  OFFICIAL_DEVELOPER_NAMES,
  normalizeDeveloperName,
} from "@/lib/known-developers"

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
  for (const [alias, canonical] of Object.entries(KNOWN_DEVELOPER_NAMES)) {
    add(alias)
    add(canonical)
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
    "google research",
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
