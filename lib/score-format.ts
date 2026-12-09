/**
 * Unified metric-score and population-denominator formatting helpers.
 *
 * Keeps single-metric leaderboards, multi-metric matrices, distribution
 * strips, and collection overview tables consistent:
 *   - "proportion" (values in [0, 1]) formats as "%" with adaptive precision:
 *     0.0042 -> "0.42%", 0.045 -> "4.5%", 0.482 -> "48.2%", 0 -> "0%".
 *   - "percent" / "%" / "pct" formats as "%" (scaling ×100 when values are
 *     on a fraction scale).
 *   - Other units ("points", "levels", etc.) keep concise numeric precision
 *     without truncating small values to "0.00".
 */

export interface CellPopulationMetadata {
  n_scored?: number | null
  n_engaged?: number | null
  n_total?: number | null
  n_items?: number | null
  n_epochs?: number | null
  cluster_n?: number | null
  n_clusters?: number | null
  cluster_unit?: string | null
  conditioned_on?: string | null
  conditioning_label?: string | null
}

export interface CellScoreMetadata {
  standard_error?: number | null
  confidence_interval?: {
    lower: number
    upper: number
    confidence_level?: number
  } | null
  sample_size?: number | null
  population?: CellPopulationMetadata | null
}

export function isProportionUnit(unit: string | null | undefined): boolean {
  return (unit ?? "").trim().toLowerCase() === "proportion"
}

export function isPercentUnit(unit: string | null | undefined): boolean {
  const u = (unit ?? "").trim().toLowerCase()
  return u === "percent" || u === "%" || u === "pct" || /percent|%|pct/i.test(u)
}

/**
 * Whether a set of scores can be shown as percentages of a proportion: every
 * score is a fraction. Some sources label scores published on 0–100 as
 * "proportion"; multiplying those by 100 would misstate them, so a metric is
 * converted only when all of its scores on the page are fractions, and is
 * otherwise shown as published. A set with no scores is not converted.
 */
export function scoresAreFractions(scores: Iterable<number | null | undefined>): boolean {
  let sawScore = false
  for (const score of scores) {
    if (typeof score !== "number" || !Number.isFinite(score)) continue
    sawScore = true
    if (score < -FRACTION_TOLERANCE || score > 1 + FRACTION_TOLERANCE) return false
  }
  return sawScore
}

const FRACTION_TOLERANCE = 1e-9

/**
 * Whether a metric column is shown ×100 with a percent sign. A proportion
 * column needs every score to be a fraction; a percent column is scaled when
 * its scores are all small enough to be fractions of that percentage.
 */
export function columnShowsAsPercent(
  unit: string | null | undefined,
  scores: Iterable<number | null | undefined>,
): boolean {
  if (isProportionUnit(unit)) return scoresAreFractions(scores)
  if (!isPercentUnit(unit)) return false
  let sawScore = false
  for (const score of scores) {
    if (typeof score !== "number" || !Number.isFinite(score)) continue
    sawScore = true
    if (Math.abs(score) > 1.5) return false
  }
  return sawScore
}

function formatBound(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

/**
 * The score range a page states beside its scores, in the unit the scores
 * are shown in ("0–4", "1–10", "0–100%", "-100 to 100").
 *
 * The published bounds are stated only when the page's own scores agree
 * with them. Many records carry a default 0–1 range next to scores in the
 * tens or thousands; stating that range would misdescribe the metric, so
 * the page says nothing instead.
 */
export function scoreRangeLabel(args: {
  min: number | null | undefined
  max: number | null | undefined
  scores: Iterable<number | null | undefined>
  /** The scores are shown ×100 with a percent sign. */
  asPercent: boolean
  /** The unit is a percentage, so scores carry a percent sign unscaled. */
  unit?: string | null
}): string | null {
  const { min, max } = args
  if (typeof min !== "number" || typeof max !== "number") return null
  if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) return null
  const slack = (max - min) * 1e-6
  for (const score of args.scores) {
    if (typeof score !== "number" || !Number.isFinite(score)) continue
    if (score < min - slack || score > max + slack) return null
  }
  // Scores shown ×100 are fractions, so bounds beyond 1 do not describe them.
  if (args.asPercent && (min < -1 || max > 1)) return null
  const factor = args.asPercent ? 100 : 1
  const suffix = args.asPercent || (!isProportionUnit(args.unit) && isPercentUnit(args.unit)) ? "%" : ""
  const low = formatBound(min * factor)
  const high = formatBound(max * factor)
  return min < 0 ? `${low} to ${high}${suffix}` : `${low}–${high}${suffix}`
}

/**
 * Format a percentage already expressed on a 0–100 scale with adaptive
 * precision:
 *   - exact 0 -> "0%"
 *   - |pct| < 1 -> 2 decimals (e.g. 0.384 -> "0.38%")
 *   - |pct| >= 1 -> 1 decimal (e.g. 3.81 -> "3.8%", 52.84 -> "52.8%")
 */
export function formatPercentValue(pct: number): string {
  if (!Number.isFinite(pct)) return "—"
  const abs = Math.abs(pct)
  if (abs === 0) return "0%"
  if (abs < 1) return `${pct.toFixed(2)}%`
  return `${pct.toFixed(1)}%`
}

/**
 * Format a proportion on [0, 1] as a percentage with adaptive precision:
 *   0.0042 -> "0.42%"
 *   0.045  -> "4.5%"
 *   0.482  -> "48.2%"
 */
export function formatProportionAsPercent(fraction: number): string {
  if (!Number.isFinite(fraction)) return "—"
  return formatPercentValue(fraction * 100)
}

/**
 * Format a score value cleanly according to its unit.
 * When `unit` is "proportion", a fraction formats as "%" with adaptive
 * precision unless `scaleFractionToPercent` is false; callers pass false for
 * a metric whose scores are not all fractions (see `scoresAreFractions`).
 */
export function formatMetricScore(
  score: number | null | undefined,
  unit?: string | null,
  options?: {
    /** Percent units: true multiplies a 0–1 value by 100. Proportion units:
     *  false keeps the published number instead of converting it. */
    scaleFractionToPercent?: boolean
    /** Append non-percent unit suffix (e.g. "pts"). Defaults to false for table cells. */
    includeUnitSuffix?: boolean
  },
): string {
  if (score == null || !Number.isFinite(score)) return "—"
  // A proportion is shown as a percentage only when the value is a fraction
  // (an interval bound may dip just below zero). A value outside that range
  // was not published as a fraction, so it keeps its published number.
  if (
    isProportionUnit(unit) &&
    options?.scaleFractionToPercent !== false &&
    Math.abs(score) <= 1 + FRACTION_TOLERANCE
  ) {
    return formatPercentValue(score * 100)
  }
  if (isPercentUnit(unit)) {
    const asPct = options?.scaleFractionToPercent ? score * 100 : score
    return formatPercentValue(asPct)
  }
  const abs = Math.abs(score)
  let formatted: string
  if (abs === 0) formatted = "0"
  else if (abs >= 100) formatted = score.toFixed(1)
  else if (abs >= 10) formatted = score.toFixed(2)
  else if (abs < 0.01) formatted = score.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")
  else formatted = score.toFixed(2)
  if (options?.includeUnitSuffix && unit && unit.trim()) {
    return `${formatted} ${unit.trim()}`
  }
  return formatted
}

/**
 * Format standard error or confidence interval sub-line for a cell.
 * Preserves negative lower CI bounds (never clamps to 0).
 */
export function formatUncertaintySubline(
  meta: CellScoreMetadata | null | undefined,
  unit?: string | null,
  scaleFractionToPercent?: boolean,
): string | null {
  if (!meta) return null
  const fmt = (v: number) =>
    formatMetricScore(v, unit, { scaleFractionToPercent })
  const ci = meta.confidence_interval
  if (ci && Number.isFinite(ci.lower) && Number.isFinite(ci.upper)) {
    return `[${fmt(ci.lower)}, ${fmt(ci.upper)}]`
  }
  if (meta.standard_error != null && Number.isFinite(meta.standard_error) && meta.standard_error >= 0) {
    return `± ${fmt(meta.standard_error)}`
  }
  return null
}

/**
 * Format population / conditioning denominator sub-line for a cell.
 * Examples:
 *   - "12/500 engaged"
 *   - "8/1,000 ep · 4/100 items"
 *   - "n=500"
 */
export function formatPopulationSubline(
  meta: CellScoreMetadata | null | undefined,
): string | null {
  if (!meta) return null
  const pop = meta.population
  if (pop) {
    if (pop.conditioning_label && pop.conditioning_label.trim()) {
      return pop.conditioning_label.trim()
    }
    const parts: string[] = []
    if (
      pop.n_engaged != null &&
      Number.isFinite(pop.n_engaged) &&
      pop.n_total != null &&
      Number.isFinite(pop.n_total)
    ) {
      parts.push(
        `${pop.n_engaged.toLocaleString("en-US")}/${pop.n_total.toLocaleString("en-US")} ${pop.conditioned_on || "engaged"}`,
      )
    } else if (
      pop.n_scored != null &&
      Number.isFinite(pop.n_scored) &&
      pop.n_total != null &&
      Number.isFinite(pop.n_total)
    ) {
      const unitLabel = pop.conditioned_on || pop.cluster_unit || ""
      parts.push(
        `${pop.n_scored.toLocaleString("en-US")}/${pop.n_total.toLocaleString("en-US")}${unitLabel ? ` ${unitLabel}` : ""}`,
      )
    } else if (pop.n_epochs != null && Number.isFinite(pop.n_epochs)) {
      parts.push(`${pop.n_epochs.toLocaleString("en-US")} ep`)
    } else if (pop.n_total != null && Number.isFinite(pop.n_total)) {
      parts.push(`n=${pop.n_total.toLocaleString("en-US")}`)
    }

    const clusterCount =
      pop.cluster_n != null && Number.isFinite(pop.cluster_n)
        ? pop.cluster_n
        : pop.n_clusters != null && Number.isFinite(pop.n_clusters)
          ? pop.n_clusters
          : null
    if (clusterCount != null) {
      const unit = pop.cluster_unit || "items"
      if (pop.n_items != null && Number.isFinite(pop.n_items)) {
        parts.push(`${pop.n_items.toLocaleString("en-US")}/${clusterCount.toLocaleString("en-US")} ${unit}`)
      } else {
        parts.push(`${clusterCount.toLocaleString("en-US")} ${unit}`)
      }
    } else if (pop.n_items != null && Number.isFinite(pop.n_items)) {
      parts.push(`${pop.n_items.toLocaleString("en-US")} items`)
    }

    if (parts.length > 0) return parts.join(" · ")
  }

  if (meta.sample_size != null && Number.isFinite(meta.sample_size) && meta.sample_size > 0) {
    return `n=${meta.sample_size.toLocaleString("en-US")}`
  }
  return null
}

/**
 * Extract structured CellScoreMetadata from a ScoreDetails object (from
 * eval_results_view.score_details).
 */
export function extractCellScoreMetadata(
  scoreDetails: {
    standard_error?: number | null
    confidence_interval?: { lower?: number; upper?: number; confidence_level?: number } | null
    sample_size?: number | null
    population?: CellPopulationMetadata | null
    details?: Record<string, unknown> | null
  } | null | undefined,
): CellScoreMetadata | undefined {
  if (!scoreDetails) return undefined
  const details = (scoreDetails.details && typeof scoreDetails.details === "object"
    ? scoreDetails.details
    : {}) as Record<string, unknown>

  const se =
    typeof scoreDetails.standard_error === "number" && Number.isFinite(scoreDetails.standard_error)
      ? scoreDetails.standard_error
      : typeof details.standard_error === "number" && Number.isFinite(details.standard_error)
        ? details.standard_error
        : typeof details.se === "number" && Number.isFinite(details.se)
          ? details.se
          : null

  const rawCi = scoreDetails.confidence_interval ?? (details.confidence_interval as typeof scoreDetails.confidence_interval)
  const ci =
    rawCi &&
    typeof rawCi.lower === "number" &&
    Number.isFinite(rawCi.lower) &&
    typeof rawCi.upper === "number" &&
    Number.isFinite(rawCi.upper)
      ? {
          lower: rawCi.lower,
          upper: rawCi.upper,
          confidence_level: rawCi.confidence_level,
        }
      : null

  const sampleSize =
    typeof scoreDetails.sample_size === "number" && Number.isFinite(scoreDetails.sample_size)
      ? scoreDetails.sample_size
      : typeof details.sample_size === "number" && Number.isFinite(details.sample_size)
        ? details.sample_size
        : typeof details.num_samples === "number" && Number.isFinite(details.num_samples)
          ? details.num_samples
          : null

  const rawPop = (scoreDetails.population ?? details.population) as CellPopulationMetadata | null | undefined
  const population: CellPopulationMetadata | null =
    rawPop && typeof rawPop === "object"
      ? {
          n_scored: typeof rawPop.n_scored === "number" ? rawPop.n_scored : null,
          n_engaged: typeof rawPop.n_engaged === "number" ? rawPop.n_engaged : null,
          n_total: typeof rawPop.n_total === "number" ? rawPop.n_total : null,
          n_items: typeof rawPop.n_items === "number" ? rawPop.n_items : null,
          n_epochs: typeof rawPop.n_epochs === "number" ? rawPop.n_epochs : null,
          cluster_n:
            typeof rawPop.cluster_n === "number"
              ? rawPop.cluster_n
              : typeof rawPop.n_clusters === "number"
                ? rawPop.n_clusters
                : null,
          n_clusters: typeof rawPop.n_clusters === "number" ? rawPop.n_clusters : null,
          cluster_unit: typeof rawPop.cluster_unit === "string" ? rawPop.cluster_unit : null,
          conditioned_on: typeof rawPop.conditioned_on === "string" ? rawPop.conditioned_on : null,
          conditioning_label:
            typeof rawPop.conditioning_label === "string" ? rawPop.conditioning_label : null,
        }
      : null

  if (se == null && ci == null && sampleSize == null && population == null) {
    return undefined
  }
  return {
    ...(se != null ? { standard_error: se } : {}),
    ...(ci != null ? { confidence_interval: ci } : {}),
    ...(sampleSize != null ? { sample_size: sampleSize } : {}),
    ...(population != null ? { population } : {}),
  }
}
