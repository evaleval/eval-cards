import { describe, expect, it } from "vitest"

import categories from "@/data/benchmarks/categories.json"
import { EVALUATION_TAGS, inferTagsFromBenchmark } from "@/lib/benchmark-schema"

describe("data/benchmarks/categories.json", () => {
  it("uses only the evaluation tag vocabulary", () => {
    const vocab = new Set<string>(EVALUATION_TAGS)
    const bad = Object.entries(categories as Record<string, string[]>)
      .filter(([, tags]) => tags.length === 0 || tags.some((t) => !vocab.has(t)))
      .map(([name]) => name)
    expect(bad).toEqual([])
  })

  it("keeps regression fixes for previously misclassified curated benchmarks", () => {
    const map = categories as Record<string, string[]>
    expect(map["Claw-Eval"]).toEqual(["agentic"])
    expect(map["ZClawBench"]).toEqual(["agentic"])
    expect(map["Finance Agent"]).toEqual(["finance", "agentic"])
    expect(map["FLEURS"]).toEqual(["multimodal", "linguistic_core"])
    expect(map["Common Voice 15"]).toEqual(["multimodal", "linguistic_core"])
    expect(map["OpenAI-MRCR: 2 needle 128k"]).toEqual(["linguistic_core", "applied_reasoning"])
  })

  it("includes web-grounded domain classifications for opaque and frontier scientific benchmarks", () => {
    const map = categories as Record<string, string[]>
    expect(map["CritPt"]).toEqual(["natural_sciences", "applied_reasoning"])
    expect(map["CMT-Benchmark"]).toEqual(["natural_sciences"])
    expect(map["VPCT"]).toEqual(["natural_sciences", "multimodal"])
    expect(map["VCT"]).toEqual(["natural_sciences", "safety", "multimodal"])
    expect(map["FrontierVEP"]).toEqual(["natural_sciences"])
    expect(map["Autoform Hard Overall"]).toEqual(["mathematics"])
    expect(map["AMO-Bench"]).toEqual(["mathematics"])
    expect(map["VCB-1-100-v1-1 Overall"]).toEqual(["software_engineering", "agentic"])
    expect(map["Time Horizon Index"]).toEqual(["agentic"])
    expect(map["Gray-Swan-IPI"]).toEqual(["safety", "agentic"])
    expect(map["KoraBench"]).toEqual(["safety"])
    expect(map["PLawBench"]).toEqual(["law"])
    expect(map["OfficeQA"]).toEqual(["finance", "knowledge", "multimodal"])
    expect(map["AMBER"]).toEqual(["hallucination", "multimodal"])
    expect(map["Blueprint-Bench 2"]).toEqual(["multimodal", "applied_reasoning"])
  })
})

describe("inferTagsFromBenchmark fallback stems", () => {
  it("matches stems inside compound names and keeps word alternatives anchored", () => {
    expect(inferTagsFromBenchmark("WildHallucinations")).toContain("hallucination")
    expect(inferTagsFromBenchmark("MMRobustness")).toContain("robustness")
    expect(inferTagsFromBenchmark("AgentDojo")).toContain("agentic")
    expect(inferTagsFromBenchmark("Anti-Corruption Law QA")).toEqual(["law"])
    expect(inferTagsFromBenchmark("Reagents Chemistry QA")).not.toContain("agentic")
    expect(inferTagsFromBenchmark("T2I-FactualBench")).toEqual(["hallucination"])
    expect(inferTagsFromBenchmark("corrupted_weather_records")).toEqual(["robustness"])
  })

  it("files names exactly as the producer's _FALLBACK_RULES do", () => {
    expect(inferTagsFromBenchmark("winogrande")).toEqual(["applied_reasoning"])
    expect(inferTagsFromBenchmark("logiqa")).toEqual(["applied_reasoning"])
    // The producer's \b does not split on "_", so these stay general there too.
    expect(inferTagsFromBenchmark("mmlu_clinical_knowledge_am")).toEqual(["general"])
    expect(inferTagsFromBenchmark("winogrande_af")).toEqual(["general"])
  })

  it("takes the first matching rule, like the producer", () => {
    expect(inferTagsFromBenchmark("SWE-bench-Live")).toEqual(["agentic"])
    expect(inferTagsFromBenchmark("civil_comments")).toEqual(["safety"])
  })
})
