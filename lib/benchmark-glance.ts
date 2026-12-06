// Headline selection for benchmark "At a glance" payloads. Neutral module
// (no `server-only`) so both `lib/glance.ts` and `components/glance.tsx`
// can use it. Model names are shown as the snapshot publishes them.

export interface GlanceHeadlineEntry {
  /** The model's route id: one entry per model. */
  key: string
  model: string
  developer?: string | null
  score: number
}

/**
 * Pick the leader and runner-up for the `At a glance` hero headline
 * (`"<leader> leads with X%, ahead of <runnerUp> (Y%)."`): the best entry,
 * then the best entry of another model. Entries arrive best first.
 */
export function selectGlanceHeadline<T extends GlanceHeadlineEntry>(
  entries: readonly T[],
): { leader: T | null; runnerUp: T | null } {
  if (entries.length === 0) return { leader: null, runnerUp: null }
  const leader = entries[0]
  const runnerUp = entries.slice(1).find((e) => e.key !== leader.key) ?? null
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
