// Pure, client+server model-name normalization and headline selection for
// benchmark "At a glance" payloads, charts, tooltips, and callouts.
//
// Neutral module (no `server-only`) so both `lib/glance.ts` and
// `components/glance.tsx` share the exact same normalization behavior.

import { normalizeDeveloperName } from "@/lib/known-developers"
import { cleanModelDisplayName } from "@/lib/model-display-name"
import {
  formatNormalizedLeaderboardName,
  normalizeLeaderboardModelRows,
  parseModelVariant,
  type ModelVariantModifiers,
} from "@/lib/model-variant-parser"
import type { FieldPoint } from "@/lib/view-data"

/**
 * Format operational/runtime variant modifiers into a concise parenthetical
 * qualifier (e.g. `"with tools"`, `"high effort"`, `"16K thinking"`).
 * Snapshot dates/stages are omitted because `formatNormalizedLeaderboardName`
 * already retains them in the display name.
 */
export function formatModelVariantQualifier(modifiers: ModelVariantModifiers): string | null {
  const parts: string[] = []
  if (modifiers.scaffold) {
    parts.push(modifiers.scaffold)
  }
  if (modifiers.budget && modifiers.thinking) {
    parts.push(`${modifiers.budget} ${modifiers.thinking}`)
  } else {
    if (modifiers.thinking) parts.push(modifiers.thinking)
    if (modifiers.budget) parts.push(modifiers.budget)
  }
  if (modifiers.effort) {
    parts.push(`${modifiers.effort} effort`)
  }
  if (modifiers.precision) {
    parts.push(modifiers.precision)
  }
  return parts.length > 0 ? parts.join(", ") : null
}

/**
 * Normalize a single model display name for glance callouts/tiles when no
 * sibling list context is available: cleans catalog-feed leaks (vendor colon
 * prefixes, pricing tags, Ollama tags, spaced decimals) and humanizes raw
 * model slugs while leaving curated display names intact.
 */
export function normalizeGlanceModelName(
  rawName: string,
  developer?: string | null,
  modelId?: string | null,
): string {
  const cleaned = cleanModelDisplayName(rawName, developer)
  if (!cleaned) return ""
  return formatNormalizedLeaderboardName(cleaned, developer, modelId) || cleaned
}

function canonicalDeveloperKey(developer?: string | null): string | null {
  const raw = developer?.trim()
  if (!raw || raw.toLowerCase() === "unknown") return null
  const norm = normalizeDeveloperName(raw)
  return (norm || raw).toLowerCase()
}

function isSameBaseModel(
  a: { baseKey: string; developerKey: string | null },
  b: { baseKey: string; developerKey: string | null },
): boolean {
  if (!a.baseKey || !b.baseKey) return false
  if (a.baseKey !== b.baseKey) return false
  if (a.developerKey && b.developerKey && a.developerKey !== b.developerKey) {
    return false
  }
  return true
}

export interface GlanceModelLike {
  model: string
  developer?: string | null
  baseKey?: string
}

/**
 * Normalize a list of model entries for benchmark glance summaries/tooltips:
 * 1. Cleans catalog leaks via `cleanModelDisplayName`.
 * 2. Normalizes slugs & variants via `normalizeLeaderboardModelRows` so raw
 *    slugs inherit exact curated sibling display names on the same benchmark.
 * 3. When 2+ entries share the same normalized display name (e.g.
 *    `Claude Fable 5.2` and `claude-fable-5.2-w-tools`), appends each variant's
 *    clean qualifier (`Claude Fable 5.2 (with tools)`) to disambiguate them.
 */
export function normalizeGlanceModelEntries<T extends GlanceModelLike>(
  items: readonly T[],
  getModelId?: (item: T) => string | null | undefined,
): Array<T & { model: string; baseKey: string }> {
  if (items.length === 0) return []

  const cleanedNames = items.map((item) => cleanModelDisplayName(item.model, item.developer))
  const normalizedRows = normalizeLeaderboardModelRows(items, {
    getModelName: (item) => cleanModelDisplayName(item.model, item.developer),
    getDeveloper: (item) => item.developer,
    getModelId,
  })

  const displayCounts = new Map<string, number>()
  for (const row of normalizedRows) {
    const key = row.displayName.trim().toLowerCase()
    if (key) displayCounts.set(key, (displayCounts.get(key) ?? 0) + 1)
  }

  return items.map((item, idx) => {
    const row = normalizedRows[idx]
    const baseDisplay = row.displayName || cleanedNames[idx] || item.model
    const count = displayCounts.get(baseDisplay.trim().toLowerCase()) ?? 0
    const qualifier = count > 1 ? formatModelVariantQualifier(row.parsed.modifiers) : null
    const alreadyQualified =
      qualifier != null &&
      baseDisplay.toLowerCase().endsWith(`(${qualifier.toLowerCase()})`)
    const model =
      qualifier && !alreadyQualified ? `${baseDisplay} (${qualifier})` : baseDisplay
    const baseKey =
      item.baseKey ||
      row.parsed.baseModelKey ||
      baseDisplay.trim().toLowerCase()

    return {
      ...item,
      model,
      baseKey,
    }
  })
}

/**
 * Normalize `FieldPoint` display names for benchmark frontier, distribution,
 * and inline field charts without mutating the source array or adding extra
 * fields to the `FieldPoint` shape.
 */
export function normalizeGlanceFieldPoints(points: readonly FieldPoint[]): FieldPoint[] {
  if (points.length === 0) return []
  return normalizeGlanceModelEntries(points, (p) => p.key).map(
    ({ baseKey: _baseKey, ...point }) => point,
  )
}

export interface GlanceHeadlineEntry extends GlanceModelLike {
  score: number
}

/**
 * Pick the leader and runner-up for the `At a glance` hero headline
 * (`"<leader> leads with X%, ahead of <runnerUp> (Y%)."`).
 *
 * - Normalizes every entry cleanly (no raw slugs like `claude-fable-5.2-w-tools`).
 * - Prefers the first runner-up with a *distinct* base model so the headline
 *   compares genuinely different models rather than a model against its own
 *   scaffold/effort variant.
 * - If every available entry shares the leader's base model, falls back to the
 *   first variant whose disambiguated display name differs (e.g.
 *   `Claude Fable 5.2 (with tools)`), and omits the runner-up if no entry can
 *   be distinguished from the leader.
 */
export function selectGlanceHeadline<T extends GlanceHeadlineEntry>(
  entries: readonly T[],
): {
  leader: (T & { model: string; baseKey: string }) | null
  runnerUp: (T & { model: string; baseKey: string }) | null
} {
  if (entries.length === 0) return { leader: null, runnerUp: null }

  const allPreNormalized = entries.every(
    (entry) => typeof entry.baseKey === "string" && entry.baseKey.trim().length > 0,
  )

  const normalized: Array<T & { model: string; baseKey: string }> = allPreNormalized
    ? entries.map((entry) => ({
        ...entry,
        baseKey: entry.baseKey!.trim(),
      }))
    : normalizeGlanceModelEntries(entries)

  const leader = normalized[0]
  const leaderIdentity = {
    baseKey:
      leader.baseKey ||
      parseModelVariant(cleanModelDisplayName(leader.model, leader.developer), leader.developer)
        .baseModelKey,
    developerKey: canonicalDeveloperKey(leader.developer),
  }
  const leaderNameKey = leader.model.trim().toLowerCase()

  // First pass: prefer the highest-scoring distinct base model.
  for (let i = 1; i < normalized.length; i++) {
    const candidate = normalized[i]
    const candidateIdentity = {
      baseKey:
        candidate.baseKey ||
        parseModelVariant(
          cleanModelDisplayName(candidate.model, candidate.developer),
          candidate.developer,
        ).baseModelKey,
      developerKey: canonicalDeveloperKey(candidate.developer),
    }
    if (
      !isSameBaseModel(leaderIdentity, candidateIdentity) &&
      candidate.model.trim().toLowerCase() !== leaderNameKey
    ) {
      return { leader, runnerUp: candidate }
    }
  }

  // Fallback: all entries share the leader's base model — pick the first
  // variant with a genuinely distinct disambiguated display name.
  for (let i = 1; i < normalized.length; i++) {
    const candidate = normalized[i]
    if (candidate.model.trim().toLowerCase() !== leaderNameKey) {
      return { leader, runnerUp: candidate }
    }
  }

  return { leader, runnerUp: null }
}
