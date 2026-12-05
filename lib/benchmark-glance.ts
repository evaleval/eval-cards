// Headline selection for benchmark "At a glance" payloads. Neutral module
// (no `server-only`) so both `lib/glance.ts` and `components/glance.tsx`
// can use it. Model names are shown as the snapshot publishes them.

export interface GlanceHeadlineEntry {
  model: string
  developer?: string | null
  score: number
}

/**
 * Pick the leader and runner-up for the `At a glance` hero headline
 * (`"<leader> leads with X%, ahead of <runnerUp> (Y%)."`): the best entry,
 * then the next one whose name differs from the leader's. Entries arrive
 * best first, one per model.
 */
export function selectGlanceHeadline<T extends GlanceHeadlineEntry>(
  entries: readonly T[],
): { leader: T | null; runnerUp: T | null } {
  if (entries.length === 0) return { leader: null, runnerUp: null }
  const leader = entries[0]
  const leaderName = leader.model.trim().toLowerCase()
  const runnerUp = entries.slice(1).find((e) => e.model.trim().toLowerCase() !== leaderName) ?? null
  return { leader, runnerUp }
}
