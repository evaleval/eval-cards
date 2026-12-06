import type { ModelSummaryCore } from "@/lib/benchmark-schema"

type SummaryIds = Pick<ModelSummaryCore, "model_info"> & {
  model_route_id?: string | null
  variant_key?: string | null
  model_group_id?: string | null
  raw_model_ids?: string[] | null
}

/** The model's route id in the comparison index: the summary's carried-through
 *  `model_route_id`, then `variant_key`, else the encoded plain id (never the
 *  legacy `__` form, which the v2 backend's percent-encoded keys don't use).
 *  Pages request the model's slice under it. */
export function comparisonRouteIdOf(summary: SummaryIds): string {
  const info = summary.model_info as { id?: string; model_route_id?: string | null }
  const explicit = summary.model_route_id || info.model_route_id || summary.variant_key
  if (typeof explicit === "string" && explicit.length > 0) return explicit
  const id = info.id || ""
  return id ? encodeURIComponent(id) : ""
}

/** Every identifier the model may appear under in the comparison index. Score
 *  rows are keyed by the percent-encoded route while the summary exposes the
 *  plain `id`, so both forms are included. */
export function modelIdentityKeysOf(summary: SummaryIds): Set<string> {
  const info = summary.model_info as { id?: string; family_id?: string | null; model_route_id?: string | null }
  const id = info.id || ""
  return new Set<string>(
    [
      id,
      id && encodeURIComponent(id),
      summary.model_route_id,
      summary.variant_key,
      summary.model_group_id,
      summary.model_group_id && encodeURIComponent(summary.model_group_id),
      info.family_id,
      info.model_route_id,
      ...(summary.raw_model_ids ?? []),
    ].filter(Boolean) as string[],
  )
}
