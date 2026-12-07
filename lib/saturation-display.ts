// Display text for the saturation index the producer publishes (see
// `Saturation` in lib/backend-artifacts). Nothing here computes the index
// or decides a category: every value shown comes from the published record.

import type { Saturation, SaturationCategory, SaturationReason } from "@/lib/backend-artifacts"

// Band names are the paper's five bins; the descriptions are the reference's
// own (saturation_utils.py, categorize_saturation).
export const SATURATION_CATEGORY_LABEL: Record<SaturationCategory, string> = {
  very_low: "Very low",
  low: "Low",
  moderate: "Moderate",
  high: "High",
  very_high: "Very high",
}

export const SATURATION_CATEGORY_DESCRIPTION: Record<SaturationCategory, string> = {
  very_low: "strong discriminative power",
  low: "some clustering, meaningful separations remain",
  moderate: "compression observed, sensitivity weakening",
  high: "models largely indistinguishable",
  very_high: "no reliable signal for comparison",
}

/** Why the producer published no index, one sentence per reason code. */
export const SATURATION_REASON_TEXT: Record<SaturationReason, (s: Saturation) => string> = {
  no_scores: () => "No model has a reported score on this metric.",
  diagnostic_metric: () => "This metric is a diagnostic count or rate about how a run went. It does not rank models.",
  too_few_models: (s) =>
    `${s.models_count} ${s.models_count === 1 ? "model has" : "models have"} a score on this metric; the index needs ${s.top_n}.`,
  scale_unknown: () => "The registry states no score range for this metric, so its scores cannot be put on a 0 to 1 scale.",
  direction_unknown: () => "Some scores on this metric do not state whether higher or lower is better.",
  scores_outside_bounds: () => "Some scores on this metric fall outside the metric's declared range.",
  no_test_set_size: () => "No result records a test-set size and the benchmark card states no exact count.",
  test_set_size_not_agreed: () =>
    "Results record different test-set sizes, none shared by enough of them, and the benchmark card states no exact count.",
  zero_standard_error: () =>
    "The top score is 1 and the fifth is 0, so the standard error of their difference is zero.",
}

/** Shown where the snapshot carries no saturation field at all. */
export const SATURATION_NOT_PUBLISHED = "Not available: this snapshot does not publish a saturation index."

/** The producer's own verdict; false when it published none. */
export function isSaturatedRecord(s: Pick<Saturation, "is_saturated"> | null | undefined): boolean {
  return s?.is_saturated === true
}

export function saturationReasonText(s: Saturation): string {
  const sentence = s.reason ? SATURATION_REASON_TEXT[s.reason] : undefined
  return sentence ? sentence(s) : `Not computed (${s.reason}).`
}

/**
 * The published record for one metric (and, on a slice-grain merged page,
 * one slice): the default record when it names them, else the per-metric
 * entry. Undefined when the snapshot publishes none for it.
 */
export function saturationForMetric(
  primary: Saturation | null | undefined,
  byMetric: readonly Saturation[] | null | undefined,
  metricId: string | null | undefined,
  sliceId?: string | null,
): Saturation | undefined {
  if (metricId == null) return primary ?? undefined
  const matches = (s: Saturation | null | undefined) =>
    s != null && s.metric_id === metricId && (sliceId == null || s.slice_id === sliceId)
  if (matches(primary)) return primary ?? undefined
  return byMetric?.find(matches)
}
