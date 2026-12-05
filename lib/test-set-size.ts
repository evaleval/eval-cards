// Test-set size for the saturation signal.
//
// Saturation needs to know how many items a score was measured on. The
// first choice is what the results themselves record (`sample_size`).
// Where no result does, a benchmark card that states an exact count is
// used instead, and the signal says so. Only an exact count followed by a
// unit counts: "2,700 questions" or "500 prompts" qualify; ranges ("1K to
// 10K examples"), "Not specified" and descriptions do not.

const CARD_SIZE = /^\s*(\d{1,3}(?:,\d{3})+|\d+)\s+(?:test\s+)?(examples?|questions?|problems?|tasks?|items?|samples?|instances?|prompts?)\b/i

export function testSetSizeFromCard(size: string | null | undefined): number | null {
  const match = size?.match(CARD_SIZE)
  if (!match) return null
  const n = Number(match[1].replace(/,/g, ""))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** SQL twin of `testSetSizeFromCard`, for DuckDB. */
export const CARD_SIZE_SQL = (column: string) =>
  `TRY_CAST(replace(regexp_extract(${column}, '^\\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\\s+(?:test\\s+)?(?:examples?|questions?|problems?|tasks?|items?|samples?|instances?|prompts?)\\b', 1, 'i'), ',', '') AS DOUBLE)`
