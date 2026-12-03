import { describe, expect, it } from "vitest"

import { assignGroups, buildLexicon, displayName, parseVersion } from "@/lib/benchmark-names"
import { collapseRelated, compareBenchmarks, type BenchmarkIndexEntry } from "@/lib/benchmark-index"
import { compoundTags, inferCategoriesWithBasis } from "@/lib/category-inference"
import { combineScores, effectiveCombine } from "@/lib/source-combine"
import { testSetSizeFromCard } from "@/lib/test-set-size"

describe("displayName", () => {
  it("leaves a name a person styled exactly as written", () => {
    expect(displayName("MMLU-Pro")).toBe("MMLU-Pro")
    expect(displayName("SWE-bench Verified")).toBe("SWE-bench Verified")
  })

  it("turns slug separators into spaces and title-cases the parts", () => {
    expect(displayName("llama-guard-2")).toBe("Llama Guard 2")
    expect(displayName("llama-guard-2 CSE")).toBe("Llama Guard 2 CSE")
  })

  it("uses a spelling learned from the corpus, word and whole name", () => {
    const lexicon = buildLexicon(["HealthBench", "Terminal-Bench 3.0"])
    expect(displayName("healthbench-professional", lexicon)).toBe("HealthBench Professional")
    expect(displayName("terminal bench 3 0", lexicon)).toBe("Terminal-Bench 3.0")
  })

  it("does not learn ordinary words some source wrote in capitals", () => {
    const lexicon = buildLexicon(["Eurosat ZERO SHOT"])
    expect(displayName("cifar zero shot", lexicon)).toBe("Cifar Zero Shot")
  })
})

describe("parseVersion", () => {
  it("reads dotted, v-prefixed and year versions off the end only", () => {
    expect(parseVersion("Terminal-Bench 2.1")?.label).toBe("2.1")
    expect(parseVersion("Livecodebench v6")?.label).toBe("v6")
    expect(parseVersion("AIME 2025")?.label).toBe("2025")
    expect(parseVersion("kinetics 600")).toBeNull()
  })
})

describe("assignGroups", () => {
  const groupOf = (names: string[]) => {
    const groups = assignGroups(names.map((name) => ({ id: name, name })))
    return (name: string) => groups.get(name)?.key ?? null
  }

  it("groups versions under their shared stem", () => {
    const key = groupOf(["ARC-AGI", "ARC-AGI 2", "ARC-AGI 3", "AIME 2025"])
    expect(key("ARC-AGI")).toBe("arc agi")
    expect(key("ARC-AGI 2")).toBe("arc agi")
    expect(key("ARC-AGI 3")).toBe("arc agi")
    expect(key("AIME 2025")).toBeNull()
  })

  it("groups sub-scores under their parent", () => {
    const key = groupOf(["llama-guard-2", "llama-guard-2 CSE", "llama-guard-2 H"])
    expect(new Set(["llama-guard-2", "llama-guard-2 CSE", "llama-guard-2 H"].map(key)).size).toBe(1)
  })

  it("never groups on a short shared first word alone", () => {
    const key = groupOf(["Arc", "ARC-AGI", "ARC-AGI 2"])
    expect(key("Arc")).toBeNull()
  })
})

describe("inferCategoriesWithBasis", () => {
  it("takes the strongest evidence that yields anything", () => {
    expect(inferCategoriesWithBasis({ names: ["webarena"], sourceSlugs: [] })).toEqual({
      tags: ["agentic"],
      basis: "name",
    })
    expect(
      inferCategoriesWithBasis({ names: ["dnd srgb"], sourceSlugs: [], metric: "PSNR" }).basis,
    ).toBe("metric")
    expect(
      inferCategoriesWithBasis({ names: ["foo"], sourceSlugs: [], domains: ["mathematics"] }),
    ).toEqual({ tags: ["mathematics"], basis: "card" })
  })

  it("needs a description word to recur before it counts", () => {
    expect(
      inferCategoriesWithBasis({ names: ["foo"], sourceSlugs: [], prose: ["unlike code benchmarks"] }).tags,
    ).toEqual([])
  })

  it("leaves a benchmark uncategorised rather than guessing", () => {
    expect(inferCategoriesWithBasis({ names: ["lfw"], sourceSlugs: ["paperswithcode"] })).toEqual({
      tags: [],
      basis: null,
    })
  })
})

describe("combineScores", () => {
  it("reports the mean, or the best in the metric's direction", () => {
    expect(combineScores([0.4, 0.6], "mean", false)?.score).toBeCloseTo(0.5)
    expect(combineScores([0.4, 0.6], "best", false)?.score).toBe(0.6)
    expect(combineScores([0.4, 0.6], "best", true)?.score).toBe(0.4)
  })

  it("falls back to the mean when no direction is stated", () => {
    expect(effectiveCombine("best", null)).toBe("mean")
    expect(combineScores([0.4, 0.6], "best", null)?.score).toBeCloseTo(0.5)
  })
})

describe("testSetSizeFromCard", () => {
  it("accepts only an exact count with a unit", () => {
    expect(testSetSizeFromCard("2,700 questions")).toBe(2700)
    expect(testSetSizeFromCard("500 prompts")).toBe(500)
    expect(testSetSizeFromCard("1K to 10K examples")).toBeNull()
    expect(testSetSizeFromCard("Not specified")).toBeNull()
  })
})

describe("index ordering and folding", () => {
  const entry = (id: string, extra: Partial<BenchmarkIndexEntry> = {}) =>
    ({ id, name: id, modelsCount: 10, newestModelDate: null, relevance: 0, ...extra }) as BenchmarkIndexEntry

  it("breaks a newest-model tie by popularity", () => {
    const a = entry("a", { newestModelDate: "2026-11-01", modelsCount: 5 })
    const b = entry("b", { newestModelDate: "2026-11-01", modelsCount: 50 })
    expect([a, b].sort(compareBenchmarks("recent")).map((e) => e.id)).toEqual(["b", "a"])
  })

  it("folds a group into one row where its first member stood", () => {
    const g = { key: "arc agi", label: "ARC-AGI", memberLabel: "" }
    const rows = collapseRelated([
      entry("x"),
      entry("arc-agi-2", { group: g }),
      entry("y"),
      entry("arc-agi", { group: g }),
    ])
    expect(rows.map((r) => r.entry.id)).toEqual(["x", "arc-agi-2", "y"])
    expect(rows[1].members.map((m) => m.id)).toEqual(["arc-agi-2", "arc-agi"])
  })
})

describe("compoundTags", () => {
  it("reads run-together names that split into known words", () => {
    expect(compoundTags("secureswe")).toEqual(expect.arrayContaining(["safety", "software_engineering"]))
    expect(compoundTags("posttrainbench")).toEqual(["software_engineering"])
    expect(compoundTags("lifeval")).toEqual(["natural_sciences"])
    expect(compoundTags("healthbench")).toEqual(["natural_sciences"])
  })

  it("does not file a word under a fragment it merely contains", () => {
    expect(compoundTags("reagents")).toEqual([])
    expect(compoundTags("barcode")).toEqual([])
    expect(compoundTags("decode")).toEqual([])
    expect(compoundTags("interval")).toEqual([])
  })
})
