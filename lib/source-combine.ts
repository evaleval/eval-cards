// How a merged leaderboard turns several sources' readings of one model
// into the one number its row reports.
//
// A merged page pools every source that reports a benchmark. A model that
// three sources measured has three readings, and a leaderboard needs one
// row for it. This module is the whole rule for producing that row, kept
// out of the component so it can be read and tested on its own.

export type SourceCombine = "mean" | "best" | "separate"

/** The default is the backend's readings as published: one row per model
 *  and source, each ranked on its own number. The backend publishes no
 *  per-model combined value. Its merged leader (`best_result`) compares raw
 *  scores, so on a board mixing units (OSWorld, IPhO 2025) it can differ
 *  from this view's first row, which ranks on the registry scale. */
export const DEFAULT_SOURCE_COMBINE: SourceCombine = "separate"

export const SOURCE_COMBINE_OPTIONS: Array<{ id: SourceCombine; label: string; hint: string }> = [
  {
    id: "separate",
    label: "Every source separately",
    hint: "One row per model and source, nothing combined",
  },
  {
    id: "best",
    label: "Best reported",
    hint: "One row per model: the best score any selected source reports",
  },
  {
    id: "mean",
    label: "Mean of sources",
    hint: "One row per model: the average of the selected sources' scores",
  },
]

/** Query parameters that carry the merged page's source set and combine
 *  rule, so a shared link opens on the same table. */
export const SOURCE_COMBINE_PARAM = "combine"
export const SOURCE_SELECTION_PARAM = "sources"

export function parseSourceCombine(value: string | null | undefined): SourceCombine {
  return value === "mean" || value === "best" || value === "separate" ? value : DEFAULT_SOURCE_COMBINE
}

/** The URL value for a combine rule; null (no parameter) for the default. */
export function formatSourceCombine(mode: SourceCombine): string | null {
  return mode === DEFAULT_SOURCE_COMBINE ? null : mode
}

/** Source slugs from `?sources=a,b`, keeping only sources the page has.
 *  Empty means all of them, as does naming every one. */
export function parseSourceSelection(
  value: string | null | undefined,
  knownSlugs: readonly string[],
): string[] {
  if (!value) return []
  const known = new Set(knownSlugs)
  const picked = Array.from(new Set(value.split(",").map((s) => s.trim()).filter((s) => known.has(s))))
  return picked.length >= known.size ? [] : picked
}

export function formatSourceSelection(selection: readonly string[]): string | null {
  return selection.length > 0 ? selection.join(",") : null
}

/**
 * Whether a reading sits on the metric's registry scale, the one scale on
 * which readings from different sources are the same quantity in the same
 * unit. Only the conversions listed here say so; any other or missing
 * marker keeps the reading out of a combined row. `no_bounds` readings are the source's raw number (the registry
 * states no bounds, so the backend converts nothing), and two of them can
 * be a fraction and a percent, or a fraction and a points total, of the
 * same result. `flagged` readings have no canonical value at all.
 */
export function isOnCanonicalScale(scaleConversion: string | null | undefined): boolean {
  return (
    scaleConversion === "none" ||
    scaleConversion === "div100" ||
    scaleConversion === "mul100" ||
    scaleConversion === "curated" ||
    scaleConversion === "mixed"
  )
}

export interface CombinedScore {
  score: number
  min: number
  max: number
  /** How many readings went into `score`. */
  n: number
}

/**
 * Combine one model's readings. `best` needs the metric's direction; when
 * the sources do not agree on one (`lowerIsBetter` null) there is no
 * "best" to pick, so the mean is reported instead and the caller says so.
 */
export function combineScores(
  scores: readonly number[],
  mode: Exclude<SourceCombine, "separate">,
  lowerIsBetter: boolean | null | undefined,
): CombinedScore | null {
  const finite = scores.filter((value) => Number.isFinite(value))
  if (finite.length === 0) return null
  const min = Math.min(...finite)
  const max = Math.max(...finite)
  const mean = finite.reduce((total, value) => total + value, 0) / finite.length
  const score =
    mode === "best" && lowerIsBetter != null ? (lowerIsBetter ? min : max) : mean
  return { score, min, max, n: finite.length }
}

/** The mode actually applied: `best` degrades to `mean` without a direction. */
export function effectiveCombine(
  mode: SourceCombine,
  lowerIsBetter: boolean | null | undefined,
): SourceCombine {
  return mode === "best" && lowerIsBetter == null ? "mean" : mode
}

/** "Mean of 3 sources" / "Best of 3 sources" / null for a single reading. */
export function combineLabel(mode: SourceCombine, n: number): string | null {
  if (mode === "separate" || n < 2) return null
  return `${mode === "best" ? "Best" : "Mean"} of ${n} sources`
}
