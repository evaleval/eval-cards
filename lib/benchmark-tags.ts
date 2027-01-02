/**
 * Display helpers for the benchmark tags and categories the snapshot
 * publishes. The backend decides every benchmark's `derived_tags`,
 * `primary_category` and `tags_basis`; nothing here decides or alters
 * them.
 */

/** What a benchmark's published tags rest on (`evals_view.tags_basis`). */
export const TAGS_BASES = [
  "curated",
  "parent",
  "model",
  "name",
  "metric",
  "card",
  "dataset",
  "description",
  "source",
  "tasks",
  "none",
] as const

export type TagsBasis = (typeof TAGS_BASES)[number]

const INFERRED_BASES: ReadonlySet<string> = new Set<TagsBasis>([
  "model",
  "name",
  "metric",
  "card",
  "dataset",
  "description",
  "source",
  "tasks",
])

/** True when the backend inferred the tags rather than taking them from
 *  the curated table or a parent benchmark. */
export function isInferredBasis(basis: string | null | undefined): boolean {
  return basis != null && INFERRED_BASES.has(basis)
}

/**
 * Render a tag for display: snake_case → Sentence case, with a small
 * map of overrides for terms whose default casing would mislead readers.
 * "software_engineering" → "Software engineering";
 * "humanities_and_social_sciences" → "Humanities and social sciences";
 * "multimodal" → "Multimodal (text+image/audio/video)" — "multimodal" alone
 * is too ambiguous (modal what?), so we expand on first appearance.
 */
const TAG_LABEL_OVERRIDES: Record<string, string> = {
  multimodal: "Multimodal input",
  composite_index: "Composite Index",
  cognition: "Cognition and metacognition",
}

export function formatTagLabel(tag: string): string {
  if (!tag) return tag
  const override = TAG_LABEL_OVERRIDES[tag.toLowerCase()]
  if (override) return override
  return tag
    .split("_")
    .filter(Boolean)
    .map((segment, index) =>
      index === 0
        ? segment[0].toUpperCase() + segment.slice(1)
        : segment.toLowerCase(),
    )
    .join(" ")
}

/** Label for a category heading or chip. "general" is the taxonomy's
 *  catch-all, which reads to a visitor as "nobody has categorised this". */
export function categoryLabel(tag: string): string {
  return tag === "general" ? "Uncategorised" : formatTagLabel(tag)
}
