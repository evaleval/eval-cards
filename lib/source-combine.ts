// How a merged leaderboard turns several sources' readings of one model
// into the one number its row reports.
//
// A merged page pools every source that reports a benchmark. A model that
// three sources measured has three readings, and a leaderboard needs one
// row for it. This module is the whole rule for producing that row, kept
// out of the component so it can be read and tested on its own.

export type SourceCombine = "mean" | "best" | "separate"

export const SOURCE_COMBINE_OPTIONS: Array<{ id: SourceCombine; label: string; hint: string }> = [
  {
    id: "mean",
    label: "Mean of sources",
    hint: "One row per model: the average of the selected sources' scores",
  },
  {
    id: "best",
    label: "Best reported",
    hint: "One row per model: the best score any selected source reports",
  },
  {
    id: "separate",
    label: "Every source separately",
    hint: "One row per model and source, nothing combined",
  },
]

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
