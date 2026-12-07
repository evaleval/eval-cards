// Headline selection and model-name normalization for benchmark "At a glance"
// payloads. Neutral module (no `server-only`) so both `lib/glance.ts` and
// `components/glance.tsx` can use it.

import {
  formatNormalizedLeaderboardName,
  normalizeLeaderboardModelRows,
  parseModelVariant,
} from "@/lib/model-variant-parser"

export interface GlanceHeadlineEntry {
  /** The model's route id: one entry per model. */
  key: string
  model: string
  baseKey?: string
  developer?: string | null
  score: number
}

export function normalizeGlanceModelName(
  rawName: string,
  developer?: string | null,
  modelId?: string | null,
): string {
  return formatNormalizedLeaderboardName(rawName, developer, modelId) || rawName
}

export function normalizeGlanceModelEntries<
  T extends { key?: string; model: string; developer?: string | null; score: number },
>(entries: readonly T[]): Array<T & { baseKey: string }> {
  if (entries.length === 0) return []
  const normalized = normalizeLeaderboardModelRows(entries, {
    getModelName: (e) => e.model,
    getDeveloper: (e) => e.developer,
    getModelId: (e) => e.key,
  })
  return entries.map((entry, idx) => {
    const info = normalized[idx]
    const parsed = parseModelVariant(entry.model, entry.developer, entry.key)
    return {
      ...entry,
      model: info.displayName || entry.model,
      baseKey: parsed.baseModelKey || entry.model.toLowerCase(),
    }
  })
}

export function normalizeGlanceFieldPoints<
  T extends { key: string; model: string; developer?: string | null },
>(points: readonly T[]): T[] {
  if (points.length === 0) return []
  const normalized = normalizeLeaderboardModelRows(points, {
    getModelName: (p) => p.model,
    getDeveloper: (p) => p.developer,
    getModelId: (p) => p.key,
  })
  return points.map((p, idx) => ({
    ...p,
    model: normalized[idx].displayName || p.model,
  }))
}

/**
 * Pick the leader and runner-up for the `At a glance` hero headline
 * (`"<leader> leads with X%, ahead of <runnerUp> (Y%)."`): the best entry,
 * then the best entry of another model (distinct key AND distinct base model
 * so a `-w-tools` flavor never appears as runner-up to its own base model).
 */
export function selectGlanceHeadline<T extends GlanceHeadlineEntry>(
  entries: readonly T[],
): { leader: T | null; runnerUp: T | null } {
  if (entries.length === 0) return { leader: null, runnerUp: null }
  const leader = entries[0]
  const normDev = (d: string | null | undefined) => (d ?? "").trim().toLowerCase()
  const leaderBase = leader.baseKey ?? parseModelVariant(leader.model, leader.developer, leader.key).baseModelKey
  const leaderDev = normDev(leader.developer)
  const runnerUp =
    entries.slice(1).find((e) => {
      if (e.key === leader.key) return false
      const dev = normDev(e.developer)
      if (dev && leaderDev && dev !== leaderDev) return true
      const base = e.baseKey ?? parseModelVariant(e.model, e.developer, e.key).baseModelKey
      return base !== leaderBase
    }) ??
    entries.slice(1).find((e) => e.key !== leader.key) ??
    null
  return { leader, runnerUp }
}

/**
 * The name to print for `entry` beside `other`. Two registry models can
 * share a display name; the second then carries its developer, or its id
 * when the developer is the same too, so the reader sees two models.
 */
export function glanceHeadlineName(entry: GlanceHeadlineEntry, other: GlanceHeadlineEntry | null): string {
  const same = (a: string | null | undefined, b: string | null | undefined) =>
    (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase()
  if (!other || !same(entry.model, other.model)) return entry.model
  if (entry.developer && !same(entry.developer, other.developer)) return `${entry.model} (${entry.developer})`
  return `${entry.model} (${decodeURIComponent(entry.key)})`
}
