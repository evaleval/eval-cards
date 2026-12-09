/**
 * Canonical model ordering helpers so every study surface (CollectionOverview,
 * OutcomeBreakdownPlot, ApiFilterSensitivityCard) locks models to one fixed order.
 */

export interface ModelOrderable {
  display_name?: string | null
  displayName?: string | null
  modelName?: string | null
  model_key?: string | null
}

/** Deterministic canonical sort key locking study models to one fixed order
 *  across every chart, toggle, and table. */
export function canonicalModelSortKey(item: ModelOrderable): string {
  return (
    item.display_name ||
    item.displayName ||
    item.modelName ||
    item.model_key ||
    ""
  )
    .trim()
    .toLowerCase()
}

export function sortModelsConsistently<T extends ModelOrderable>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) =>
    canonicalModelSortKey(a).localeCompare(canonicalModelSortKey(b)),
  )
}
