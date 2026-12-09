/**
 * The name each source of a benchmark is listed under.
 *
 * A source is normally named by its composite: the leaderboard or
 * aggregator the rows were published on. A curated collection is a study,
 * not a source, so a source whose rows all belong to one is named by the
 * organisations that ran those rows; the study itself is listed on the
 * Collections tab of /evals.
 */

export interface SourceNaming {
  key: string
  /** The composite's display name, or its slug when it has none. */
  compositeName: string
  /** The organisations that ran the source's rows when all of them belong
   *  to a curated collection; null for any other source. */
  studyEvaluators: string[] | null
}

export function sourceDisplayNames(sources: SourceNaming[]): Map<string, string> {
  const evaluatorName = (source: SourceNaming): string | null => {
    const names = [
      ...new Set((source.studyEvaluators ?? []).map((name) => name.trim()).filter(Boolean)),
    ].sort((a, b) => a.localeCompare(b))
    return names.length > 0 ? names.join(", ") : null
  }
  const names = new Map<string, string>()
  for (const source of sources) {
    names.set(source.key, evaluatorName(source) ?? source.compositeName)
  }
  // Two sources must stay tellable apart in a picker: when an evaluator's
  // name is already taken, the study's name is added to it.
  const taken = new Map<string, number>()
  for (const name of names.values()) taken.set(name, (taken.get(name) ?? 0) + 1)
  for (const source of sources) {
    const name = names.get(source.key)!
    if ((taken.get(name) ?? 0) > 1 && evaluatorName(source) != null) {
      names.set(source.key, `${name} (${source.compositeName})`)
    }
  }
  return names
}

interface MergedSource {
  composite_slug: string
  composite_display_name?: string | null
}

interface MergedSourceRow {
  composite_slug?: string | null
  collection_id?: string | null
  evaluator_display_name?: string | null
}

/** Source names for a merged page, read from the rows it shows. */
export function mergedSourceNames(
  sources: MergedSource[],
  rows: MergedSourceRow[],
  collections: Record<string, { curated?: boolean } | undefined> | null | undefined,
): Map<string, string> {
  return sourceDisplayNames(
    sources.map((source) => {
      const own = rows.filter((row) => row.composite_slug === source.composite_slug)
      const inStudy =
        own.length > 0 &&
        own.every((row) => Boolean(row.collection_id && collections?.[row.collection_id]?.curated))
      return {
        key: source.composite_slug,
        compositeName: source.composite_display_name?.trim() || source.composite_slug,
        studyEvaluators: inStudy ? own.map((row) => row.evaluator_display_name ?? "") : null,
      }
    }),
  )
}
