// Areas: the seven colour families category tags fold into.
//
// The taxonomy has far more tags than colour can tell apart, so
// colour encodes the AREA a tag belongs to and the tag's own name is
// always printed beside it. The slot order is fixed (colour follows the
// area, never its rank) and was validated for colour-vision deficiency
// on both themes; see the --area-* tokens in app/globals.css.

export const AREAS = [
  { id: "knowledge", label: "Knowledge & language" },
  { id: "safety", label: "Safety & reliability" },
  { id: "reasoning", label: "Reasoning & maths" },
  { id: "code", label: "Code" },
  { id: "agents", label: "Agents" },
  { id: "multimodal", label: "Multimodal" },
  { id: "work", label: "Professional domains" },
] as const

export type AreaId = (typeof AREAS)[number]["id"] | "other"

const TAG_AREA: Record<string, AreaId> = {
  knowledge: "knowledge",
  natural_sciences: "knowledge",
  humanities_and_social_sciences: "knowledge",
  linguistic_core: "knowledge",
  safety: "safety",
  robustness: "safety",
  hallucination: "safety",
  mathematics: "reasoning",
  logical_reasoning: "reasoning",
  commonsense_reasoning: "reasoning",
  applied_reasoning: "reasoning",
  cognition: "reasoning",
  software_engineering: "code",
  agentic: "agents",
  multimodal: "multimodal",
  law: "work",
  finance: "work",
}

export function areaOf(tag: string): AreaId {
  return TAG_AREA[tag] ?? "other"
}

export function areaColor(area: AreaId): string {
  return `var(--area-${area})`
}

export function areaLabel(area: AreaId): string {
  return AREAS.find((a) => a.id === area)?.label ?? "Uncategorised"
}
