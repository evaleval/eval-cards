import { describe, expect, it } from "vitest"

import { assignGroups, buildLexicon, displayName, parseVersion } from "@/lib/benchmark-names"
import {
  buildBenchmarkIndex,
  collapseRelated,
  compareBenchmarks,
  type BenchmarkIndexEntry,
  type BenchmarkIndexEvalRow,
} from "@/lib/benchmark-index"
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
    const lexicon = buildLexicon(["Eurosat ZERO SHOT", "OR-Bench", "GigaSpeechBench LAW-EN", "Moments IN Time"])
    expect(displayName("cifar zero shot", lexicon)).toBe("Cifar Zero Shot")
    expect(displayName("Case Law v2", lexicon)).toBe("Case Law v2")
    expect(displayName("Corp Fin v2", lexicon)).toBe("Corp Fin v2")
    expect(displayName("Finance Agent v1 Beat Or Miss", lexicon)).toBe("Finance Agent v1 Beat Or Miss")
    expect(displayName("Moments In Time", lexicon)).toBe("Moments In Time")
  })

  it("keeps a benchmark's own capitals, joining words and counts", () => {
    const lexicon = buildLexicon(["OpenAI MRCR v2 8-needle @ 1M", "V*Bench", "MATH", "APEX Agents"])
    expect(displayName("MATH")).toBe("MATH")
    expect(displayName("math-level-5", lexicon)).toBe("MATH Level 5")
    expect(displayName("DROP")).toBe("DROP")
    expect(displayName("apex-agents", lexicon)).toBe("APEX Agents")
    expect(displayName("MRQA / SQuAD / SPARK (ours) / Token-level")).toBe("MRQA / SQuAD / SPARK (ours) / Token-Level")
    expect(displayName("theory-of-mind")).toBe("Theory of Mind")
    expect(displayName("vbench", lexicon)).not.toBe("V*Bench")
    expect(displayName("OpenAI MRCR v2 8-needle @ 1M", lexicon)).toBe("OpenAI MRCR v2 8 Needle @ 1M")
    expect(displayName("Mrcr v2 8 Needle", lexicon)).toBe("MRCR v2 8 Needle")
    expect(displayName("livecodebench-v5-24-12-25-2", lexicon)).toBe("LiveCodeBench v5 24 12 25 2")
    expect(displayName("omnidocbench v1 5", lexicon)).toBe("OmniDocBench v1.5")
    expect(displayName("emb-v1-1 comps", lexicon)).toBe("EMB v1.1 Comps")
  })

  it("keeps split codes, joined names and lost apostrophes", () => {
    expect(displayName("factqa HE")).toBe("FactQA HE")
    expect(displayName("sspbench-safety OR")).toBe("SspBench Safety OR")
    expect(displayName("wild-guard VAN")).toBe("WildGuard VAN")
    expect(displayName("adv-glue-mnli TEXTFOOLER")).toBe("AdvGLUE MNLI TEXTFOOLER")
    expect(displayName("cybersec-eval-3-instruct CSHARP")).toBe("CyberSecEval 3 Instruct C#")
    expect(displayName("privacy-leakage-enron ZERO SHOT")).toBe("Privacy Leakage Enron Zero Shot")
    expect(displayName("humanity-s-last-exam-with-tools")).toBe("Humanity's Last Exam with Tools")
    expect(displayName("science s last exam sle")).toMatch(/^Science's Last Exam /)
    expect(displayName("ijb s")).not.toContain("'")
    expect(displayName("radiology s last exam 2 0 radle 2 0")).toBe("Radiology's Last Exam 2.0 Radle 2.0")
    expect(displayName("epoch-ai frontiermath-tiers-1-3-v2-private")).toContain("1 3")
  })

  it("styles machine-title-cased hyphenated tokens while preserving hyphens", () => {
    expect(displayName("Pii-Bench")).toBe("PII-Bench")
    expect(displayName("Osworld-2.0")).toBe("OSWorld-2.0")
    expect(displayName("Webarena-Verified")).toBe("WebArena-Verified")
    expect(displayName("Longmemeval Llm-Judge")).toBe("LongMemEval LLM-Judge")
    expect(displayName("Fabv2-1 Adjustments")).toBe("FABv2-1 Adjustments")
    expect(displayName("Hlab-v1 Antitrust Competition")).toBe("HLAB-v1 Antitrust Competition")
    expect(displayName("Emb-v1-1 Dcf")).toBe("EMB-v1.1 DCF")
    expect(displayName("Gdpval-Elo")).toBe("GDPval-Elo")
    expect(displayName("Cyberseceval-4")).toBe("CyberSecEval-4")
    expect(displayName("Swebench-Multimodal Prism")).toBe("SWE-bench-Multimodal Prism")
    expect(displayName("Terminal-Bench")).toBe("Terminal-Bench")
  })

  it("normalizes spaced decimal versions and aiXamine benchmark names cleanly", () => {
    expect(displayName("omnidocbench v1 5")).toBe("OmniDocBench v1.5")
    expect(displayName("Omnidocbench 1 5")).toBe("OmniDocBench 1.5")
    expect(displayName("halueval")).toBe("HaluEval")
    expect(displayName("faitheval")).toBe("FaithEval")
    expect(displayName("xstest")).toBe("XSTest")
    expect(displayName("zerobench")).toBe("ZEROBench")
    expect(displayName("babyvision")).toBe("BabyVision")
  })
})

describe("parseVersion", () => {
  it("reads dotted, v-prefixed, spaced-v and year versions off the end only", () => {
    expect(parseVersion("Terminal-Bench 2.1")?.label).toBe("2.1")
    expect(parseVersion("Livecodebench v6")?.label).toBe("v6")
    expect(parseVersion("AIME 2025")?.label).toBe("2025")
    expect(parseVersion("Dota v1 5")?.label).toBe("v1.5")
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

  it("never over-merges unrelated benchmarks behind an evaluator prefix", () => {
    const key = groupOf([
      "Epoch-AI Arc-Ai2",
      "Epoch-AI Chess-Puzzles",
      "Epoch-AI Cl-Bench",
      "Epoch-AI Cl-Bench-Life",
      "Councilof-AI GSM8K-30",
      "Councilof-AI MMLU-30",
    ])
    expect(key("Epoch-AI Arc-Ai2")).toBeNull()
    expect(key("Epoch-AI Chess-Puzzles")).toBeNull()
    expect(key("Councilof-AI GSM8K-30")).toBeNull()
    expect(key("Councilof-AI MMLU-30")).toBeNull()
    // Deeper genuinely shared stems under the prefix still group.
    const grouped = assignGroups(
      ["Epoch-AI Cl-Bench", "Epoch-AI Cl-Bench-Life"].map((name) => ({ id: name, name })),
    )
    expect(grouped.get("Epoch-AI Cl-Bench")?.key).toBe(grouped.get("Epoch-AI Cl-Bench-Life")?.key)
    expect(grouped.get("Epoch-AI Cl-Bench")?.label).toBe("Epoch-AI Cl-Bench")
  })

  it("unites compound/hyphenated variants, plus suffixes, attached versions, and overall suites", () => {
    const groups = assignGroups(
      [
        "Terminal-Bench 2.0",
        "TerminalBench Hard",
        "SWE-bench Verified",
        "Swebench-Multimodal Overall",
        "Video-MME",
        "Videomme",
        "HumanEval",
        "HumanEval+",
        "ScanNet",
        "ScanNet++",
        "GAIA",
        "Gaia2",
        "HMMT 2025",
        "HMMT November 2025",
        "Hmmt25",
        "Dota v1 0",
        "Dota v1 5",
        "Dota v2 0",
        "Claimbench Overall",
        "Claimbench Direct Support",
        "Claimbench Missing Evidence",
      ].map((name) => ({ id: name, name })),
    )
    expect(groups.get("TerminalBench Hard")?.key).toBe("terminal bench")
    expect(groups.get("TerminalBench Hard")?.memberLabel).toBe("Hard")
    expect(groups.get("Swebench-Multimodal Overall")?.key).toBe("swe bench")
    expect(groups.get("Videomme")?.key).toBe("video mme")
    expect(groups.get("HumanEval+")?.key).toBe("humaneval")
    expect(groups.get("ScanNet++")).toBeUndefined()
    expect(groups.get("Gaia2")?.key).toBe("gaia")
    expect(groups.get("Hmmt25")?.key).toBe("hmmt")
    expect(groups.get("HMMT November 2025")?.key).toBe("hmmt")
    expect(groups.get("Dota v2 0")?.key).toBe("dota")
    expect(groups.get("Claimbench Direct Support")?.key).toBe("claimbench")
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

  it("does not misclassify Pass@1 / Recall metrics as software_engineering or knowledge", () => {
    expect(
      inferCategoriesWithBasis({ names: ["riemann-bench"], sourceSlugs: [], metric: "Pass@1" }).tags,
    ).toEqual(["mathematics"])
    expect(
      inferCategoriesWithBasis({ names: ["foldbench antibody antigen"], sourceSlugs: [], metric: "DockQ Pass Rate" }).tags,
    ).toEqual(["natural_sciences"])
    expect(
      inferCategoriesWithBasis({ names: ["toolathlon verified"], sourceSlugs: [], metric: "Pass@1" }).tags,
    ).toEqual(["agentic"])
    expect(
      inferCategoriesWithBasis({ names: ["pathvqa"], sourceSlugs: [], metric: "Token-level recall" }).tags,
    ).toEqual(["multimodal"])
    expect(
      inferCategoriesWithBasis({ names: ["unknown-xyz"], sourceSlugs: [], metric: "Pass@1" }).tags,
    ).toEqual([])
    // Ambiguous 3-letter acronyms like "emb" or "rsi" must not false-match unrelated benchmarks.
    expect(inferCategoriesWithBasis({ names: ["Text-Emb-v1"], sourceSlugs: [] }).tags).toEqual([])
    expect(inferCategoriesWithBasis({ names: ["RSI-Indicator-Eval"], sourceSlugs: [] }).tags).toEqual([])
  })

  it("uses single-subject source tags for ASR and cybersecurity suites", () => {
    expect(
      inferCategoriesWithBasis({ names: ["TED-LIUM 3 test"], sourceSlugs: ["oruk-asr-evaluations"] }),
    ).toEqual({ tags: ["multimodal"], basis: "source" })
    expect(
      inferCategoriesWithBasis({ names: ["Athenabench"], sourceSlugs: ["aixamine-cybersecurity-knowledge"] }),
    ).toEqual({ tags: ["safety"], basis: "source" })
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
    expect(compoundTags("frontierswe")).toEqual(["software_engineering"])
    expect(compoundTags("gigaspeechbench")).toEqual(["multimodal"])
    expect(compoundTags("longcodebench")).toEqual(["software_engineering"])
    expect(compoundTags("superchem")).toEqual(["natural_sciences"])
  })

  it("does not file a word under a fragment it merely contains", () => {
    expect(compoundTags("reagents")).toEqual([])
    expect(compoundTags("barcode")).toEqual([])
    expect(compoundTags("decode")).toEqual([])
    expect(compoundTags("interval")).toEqual([])
    // Long non-matching string must return fast without backtracking explosion.
    expect(compoundTags("supermultilongautoprominimaxbenchtest")).toEqual([])
  })
})

describe("buildBenchmarkIndex classification and group quorum", () => {
  const row = (id: string, name: string, derived_tags: string[], models_count = 10): BenchmarkIndexEvalRow => ({
    evaluation_id: `src%2F${id}`,
    composite_slug: "src",
    composite_display_name: "Src",
    benchmark_id: id,
    is_slice: false,
    parent_benchmark_id: null,
    evaluation_name: name,
    canonical_display_name: name,
    derived_tags,
    models_count,
    evaluator_names: [],
    verified_evaluator_names: [],
    metric_name: "Score",
    overview: null,
    domains: [],
    dataset_name: null,
    goal: null,
    repro_total: 0,
    repro_gap: 0,
    prov_groups: 0,
    prov_multi: 0,
    prov_first_party: 0,
    prov_third_party: 0,
    prov_results: 0,
    cmp_variant_checks: 0,
    cmp_cross_checks: 0,
    cmp_variant_divergent: 0,
    cmp_cross_divergent: 0,
  })

  it("applies freshly curated categories.json fixes over stale upstream derived_tags", () => {
    const idx = buildBenchmarkIndex({
      asOf: "2026-12-04",
      evals: [
        row("claw-eval", "Claw-Eval", ["law"]),
        row("finance-agent", "Finance Agent", ["agentic"]),
        row("fleurs", "FLEURS", ["linguistic_core"]),
        row("openai-mrcr", "OpenAI-MRCR: 2 needle 128k", ["hallucination"]),
      ],
      merged: [],
      results: [],
      saturation: [],
    })
    const byId = new Map(idx.entries.map((e) => [e.id, e]))
    expect(byId.get("claw-eval")?.category).toBe("agentic")
    expect(byId.get("finance-agent")?.tags).toEqual(["finance", "agentic"])
    expect(byId.get("fleurs")?.tags).toEqual(["multimodal", "linguistic_core"])
    expect(byId.get("openai-mrcr")?.category).toBe("linguistic_core")
  })

  it("prevents a single niche subtask from poisoning an otherwise uncategorised group", () => {
    const idx = buildBenchmarkIndex({
      asOf: "2026-12-04",
      evals: [
        row("zorb-v1-a", "Zorb v1 Alpha", ["general"]),
        row("zorb-v1-b", "Zorb v1 Beta", ["general"]),
        row("zorb-v1-c", "Zorb v1 Gamma", ["general"]),
        row("zorb-v1-d", "Zorb v1 Delta", ["general"]),
        row("zorb-v1-e", "Zorb v1 Epsilon", ["general"]),
        row("zorb-v1-f", "Zorb v1 Zeta", ["general"]),
        row("zorb-v1-g", "Zorb v1 Eta", ["general"]),
        row("zorb-v1-law", "Zorb v1 Law", ["law"]),
      ],
      merged: [],
      results: [],
      saturation: [],
    })
    const byId = new Map(idx.entries.map((e) => [e.id, e]))
    // 1 of 8 (< 25% and not the anchor) must not reclassify the other 7 as law.
    expect(byId.get("zorb-v1-a")?.category).toBe("general")
    expect(byId.get("zorb-v1-law")?.category).toBe("law")
  })
})
