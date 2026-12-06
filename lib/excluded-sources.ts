// Sources withheld from the site even though the pinned snapshot still
// carries them.
//
// This is a serving-side stopgap: the durable fix is a snapshot built
// without the source, at which point its entry here is dead weight and
// should be deleted. Until then, removing the source's rows as the
// snapshot is loaded keeps every page consistent, because nothing
// downstream can read a row that is not there.
//
// Keys are `composite_slug` values. EXCLUDED_SOURCES (comma-separated)
// overrides the list; an empty value withholds nothing, which the
// fixture-fidelity tests use to read snapshots exactly as built.
const DEFAULT_EXCLUDED_SOURCES = [
  // Removed upstream in EEE; still present in snapshots built before that.
  "benchpress",
]

export const EXCLUDED_SOURCES: readonly string[] =
  process.env.EXCLUDED_SOURCES != null
    ? process.env.EXCLUDED_SOURCES.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_EXCLUDED_SOURCES

export function isExcludedSource(slug: string | null | undefined): boolean {
  return slug != null && EXCLUDED_SOURCES.includes(slug)
}
