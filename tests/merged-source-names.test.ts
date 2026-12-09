import { describe, expect, it } from "vitest"
import { mergedSourceNames, sourceDisplayNames } from "@/lib/merged-source-names"

const COLLECTIONS = {
  "uk-aisi-inference-scaling": { curated: true },
  "auto-stub": { curated: false },
}

describe("mergedSourceNames", () => {
  it("names a study's source by who ran it and leaves other sources alone", () => {
    const names = mergedSourceNames(
      [
        { composite_slug: "aisi-inference-scaling", composite_display_name: "How Inference Compute Shapes Frontier LLM Evaluation" },
        { composite_slug: "vals-ai", composite_display_name: "Vals.ai" },
      ],
      [
        { composite_slug: "aisi-inference-scaling", collection_id: "uk-aisi-inference-scaling", evaluator_display_name: "UK AI Security Institute" },
        { composite_slug: "aisi-inference-scaling", collection_id: "uk-aisi-inference-scaling", evaluator_display_name: "UK AI Security Institute" },
        { composite_slug: "vals-ai", evaluator_display_name: "Vals.ai" },
      ],
      COLLECTIONS,
    )
    expect(names.get("aisi-inference-scaling")).toBe("UK AI Security Institute")
    expect(names.get("vals-ai")).toBe("Vals.ai")
  })

  it("keeps the composite name when only some rows belong to a study", () => {
    const names = mergedSourceNames(
      [{ composite_slug: "mixed", composite_display_name: "Mixed Leaderboard" }],
      [
        { composite_slug: "mixed", collection_id: "uk-aisi-inference-scaling", evaluator_display_name: "UK AI Security Institute" },
        { composite_slug: "mixed", evaluator_display_name: "Someone Else" },
      ],
      COLLECTIONS,
    )
    expect(names.get("mixed")).toBe("Mixed Leaderboard")
  })

  it("keeps the composite name for a collection that is not curated, or has no evaluator", () => {
    const names = mergedSourceNames(
      [
        { composite_slug: "stub", composite_display_name: "Stub Board" },
        { composite_slug: "anon", composite_display_name: "Anonymous Study" },
        { composite_slug: "bare", composite_display_name: null },
      ],
      [
        { composite_slug: "stub", collection_id: "auto-stub", evaluator_display_name: "Stub Org" },
        { composite_slug: "anon", collection_id: "uk-aisi-inference-scaling", evaluator_display_name: "  " },
      ],
      COLLECTIONS,
    )
    expect(names.get("stub")).toBe("Stub Board")
    expect(names.get("anon")).toBe("Anonymous Study")
    expect(names.get("bare")).toBe("bare")
  })
})

describe("sourceDisplayNames", () => {
  it("lists several evaluators once each, in a stable order", () => {
    const names = sourceDisplayNames([
      { key: "s", compositeName: "Study", studyEvaluators: ["Equistamp / CeSIA", "Apart Research", "Apart Research"] },
    ])
    expect(names.get("s")).toBe("Apart Research, Equistamp / CeSIA")
  })

  it("adds the study's name when two sources would otherwise read the same", () => {
    const names = sourceDisplayNames([
      { key: "a", compositeName: "Study A", studyEvaluators: ["UK AI Security Institute"] },
      { key: "b", compositeName: "Study B", studyEvaluators: ["UK AI Security Institute"] },
      { key: "c", compositeName: "Vals.ai", studyEvaluators: null },
    ])
    expect(names.get("a")).toBe("UK AI Security Institute (Study A)")
    expect(names.get("b")).toBe("UK AI Security Institute (Study B)")
    expect(names.get("c")).toBe("Vals.ai")
  })

  it("leaves a leaderboard's own name untouched when a study's evaluator shares it", () => {
    const names = sourceDisplayNames([
      { key: "board", compositeName: "Vals.ai", studyEvaluators: null },
      { key: "study", compositeName: "A Vals Study", studyEvaluators: ["Vals.ai"] },
    ])
    expect(names.get("board")).toBe("Vals.ai")
    expect(names.get("study")).toBe("Vals.ai (A Vals Study)")
  })
})
