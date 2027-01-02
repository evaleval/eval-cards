import { describe, expect, it } from "vitest"

import { assignGroups, buildLexicon, displayName, parseVersion } from "@/lib/benchmark-names"
import { isExcludedBenchmark } from "@/lib/excluded-sources"
import type { Saturation } from "@/lib/backend-artifacts"
import {
  buildBenchmarkIndex,
  collapseRelated,
  compareBenchmarks,
  groupByCategory,
  isLowSignal,
  isSaturated,
  signalReadings,
  type BenchmarkIndexEntry,
  type BenchmarkIndexEvalRow,
} from "@/lib/benchmark-index"
import { SATURATION_NOT_PUBLISHED } from "@/lib/saturation-display"
import { combineScores, effectiveCombine } from "@/lib/source-combine"

describe("displayName", () => {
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

  it("preserves curated single-word uppercase acronyms even when the lowercase word is in SHOUTED_WORDS", () => {
    const lexicon = buildLexicon(["magicbrush single turn mask free"], ["MASK", "BLINK", "FRAMES"])
    expect(displayName("MASK")).toBe("MASK")
    expect(displayName("MASK", lexicon)).toBe("MASK")
    expect(displayName("mask", lexicon)).toBe("MASK")
    expect(displayName("BLINK")).toBe("BLINK")
    expect(displayName("BLINK", lexicon)).toBe("BLINK")
    expect(displayName("FRAMES", lexicon)).toBe("FRAMES")
    expect(displayName("Face MASK", lexicon)).toBe("Face Mask")
    expect(displayName("magicbrush single turn mask free", lexicon)).toBe("Magicbrush Single Turn Mask Free")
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
    expect(displayName("epoch-ai frontiermath-tiers-1-3-v2-private")).toContain("1-3")
  })

  it("styles machine-title-cased hyphenated tokens while preserving hyphens", () => {
    expect(displayName("Pii-Bench")).toBe("PII-Bench")
    expect(displayName("Osworld-2.0")).toBe("OSWorld-2.0")
    expect(displayName("Webarena-Verified")).toBe("WebArena-Verified")
    expect(displayName("Longmemeval Llm-Judge")).toBe("LongMemEval LLM-Judge")
    expect(displayName("Fabv2-1 Adjustments")).toBe("FAB v2.1 Adjustments")
    expect(displayName("Hlab-v1 Antitrust Competition")).toBe("HLAB v1 Antitrust Competition")
    expect(displayName("Emb-v1-1 Dcf")).toBe("EMB v1.1 DCF")
    expect(displayName("VIBE Code v1 1 1 Overall")).toBe("Vibe Code v1.1.1 Overall")
    expect(displayName("VCB-1-100-v1-1 Overall")).toBe("VCB-1-100 v1.1 Overall")
    expect(displayName("bench2drive v0 0 3")).toBe("Bench2Drive v0.0.3")
    expect(displayName("robotwin 2 0 easy 50 tasks")).toBe("RoboTwin 2.0 Easy 50 Tasks")
    expect(displayName("osworld 2 1 offline")).toBe("OSWorld 2.1 Offline")
    expect(displayName("Swebench-Multimodal Prism")).toBe("SWE-bench-Multimodal Prism")
    expect(displayName("Terminal-Bench")).toBe("Terminal-Bench")
  })

  it("strips redundant source prefixes (Epoch AI, vals-*) while keeping true creator-named benchmarks", () => {
    expect(displayName("epoch-ai posttrainbench")).toBe("PosttrainBench")
    expect(displayName("Epoch AI PosttrainBench")).toBe("PosttrainBench")
    expect(displayName("Epoch-AI Ebr-Bench")).toBe("EBR-Bench")
    expect(displayName("vals-finance-agent-v2")).toBe("Finance Agent v2")
    expect(displayName("vals-science-index")).toBe("Science Index")
    expect(displayName("vals-index")).toBe("Vals Index")
    expect(displayName("openai-mrcr-2-needle-128k")).toBe("OpenAI MRCR 2 Needle 128k")
    expect(displayName("artificial-analysis-intelligence-index")).toBe("Artificial Analysis Intelligence Index")
  })

  it("withholds non-benchmark internal evaluations via isExcludedBenchmark", () => {
    expect(isExcludedBenchmark("internal-research-debugging-evaluation")).toBe(true)
    expect(isExcludedBenchmark("llm-stats%2Finternal-research-debugging-evaluation")).toBe(true)
    expect(isExcludedBenchmark("emb-v1-1 scratch")).toBe(false)
    expect(isExcludedBenchmark("arc-agi-v2-private-eval")).toBe(false)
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
    const vibeKey = groupOf(["Vibe Code", "Vibe Eval", "Vibe Code v1.1.1"])
    expect(vibeKey("Vibe Eval")).toBeNull()
    expect(vibeKey("Vibe Code")).toBe(vibeKey("Vibe Code v1.1.1"))
  })

  it("does not group on a possessive, which is one word", () => {
    const names = [
      "Humanity's Last Exam",
      "humanity-s-last-exam-with-tools",
      "Humanity's First Exam (HFE)",
    ]
    const groups = assignGroups(names.map((name) => ({ id: name, name })))
    expect(groups.get(names[0])?.label).toBe("Humanity's Last Exam")
    expect(groups.get(names[1])?.key).toBe(groups.get(names[0])?.key)
    expect(groups.has(names[2])).toBe(false)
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
    expect(grouped.get("Epoch-AI Cl-Bench")?.label).toBe("Cl-Bench")
  })

  it("groups a community Kaggle author's pages only with each other", () => {
    const items = [
      { id: "kaggle rithika metacognition-benchmark", name: "Metacognition Benchmark (rithika)" },
      { id: "kaggle yash metacognition-benchmark", name: "Metacognition Benchmark (yash)" },
      { id: "kaggle metaresearch multiloko", name: "MultiLoKo" },
      { id: "kaggle metaresearch multiloko-french", name: "MultiLoKo French" },
      { id: "kaggle metaresearch multiloko-german", name: "MultiLoKo German" },
      { id: "osworld", name: "OSWorld" },
      { id: "kaggle kaggle osworld-2-1", name: "OSWorld 2.1" },
      { id: "kaggle someone osworld-clicks", name: "OSWorld Clicks" },
    ]
    const groups = assignGroups(items)
    const key = (id: string) => groups.get(id)?.key ?? null
    expect(key("kaggle rithika metacognition-benchmark")).toBeNull()
    expect(key("kaggle yash metacognition-benchmark")).toBeNull()
    expect(key("kaggle metaresearch multiloko-french")).not.toBeNull()
    expect(key("kaggle metaresearch multiloko-french")).toBe(key("kaggle metaresearch multiloko-german"))
    // Kaggle's own account publishes the benchmark it names; anyone else may not.
    expect(key("osworld")).toBe("osworld")
    expect(key("kaggle kaggle osworld-2-1")).toBe("osworld")
    expect(key("kaggle someone osworld-clicks")).toBeNull()
  })

  it("keeps two authors' groups apart when their stems are the same", () => {
    const groups = assignGroups(
      ["ann", "ben"].flatMap((author) =>
        ["easy", "hard"].map((level) => ({ id: `kaggle ${author} logic-grid-${level}`, name: `Logic Grid ${level}` })),
      ),
    )
    expect(groups.size).toBe(4)
    expect(new Set([...groups.values()].map((g) => g.key)).size).toBe(2)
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

describe("buildBenchmarkIndex categories", () => {
  const row = (
    id: string,
    name: string,
    derived_tags: string[],
    published?: Pick<BenchmarkIndexEvalRow, "primary_category" | "tags_basis">,
  ): BenchmarkIndexEvalRow => ({
    evaluation_id: `src%2F${id}`,
    composite_slug: "src",
    composite_display_name: "Src",
    benchmark_id: id,
    is_slice: false,
    parent_benchmark_id: null,
    evaluation_name: name,
    canonical_display_name: name,
    derived_tags,
    ...published,
    models_count: 10,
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
  const index = (evals: BenchmarkIndexEvalRow[]) =>
    new Map(
      buildBenchmarkIndex({ asOf: "2026-12-04", evals, merged: [], results: [], saturation: {} }).entries.map(
        (e) => [e.id, e],
      ),
    )

  it("files a benchmark under general, with no basis, when the snapshot publishes neither field", () => {
    const entry = index([row("mmlu", "MMLU", ["knowledge"])]).get("mmlu")
    expect(entry).toMatchObject({ tags: ["knowledge"], category: "general", tagsBasis: null })
  })

  it("files each benchmark by its own published category, whatever its name group carries", () => {
    const byId = index([
      row("zorb-v1", "Zorb v1", ["law"], { primary_category: "law", tags_basis: "curated" }),
      row("zorb-v1-a", "Zorb v1 Alpha", ["general"], { primary_category: "general", tags_basis: "none" }),
      row("zorb-v1-b", "Zorb v1 Beta", ["finance"], { primary_category: "finance", tags_basis: "name" }),
      row("zorb-v1-c", "Zorb v1 Gamma", ["law"], { primary_category: "law", tags_basis: "name" }),
    ])
    expect(byId.get("zorb-v1-a")?.group?.key).toBe(byId.get("zorb-v1")?.group?.key)
    const sections = groupByCategory([...byId.values()])
    expect(Object.fromEntries(sections.map((s) => [s.key, s.entries.map((e) => e.id).sort()]))).toEqual({
      law: ["zorb-v1", "zorb-v1-c"],
      finance: ["zorb-v1-b"],
      general: ["zorb-v1-a"],
    })
  })
})

describe("published saturation on the index", () => {
  const evalRow = (id: string): BenchmarkIndexEvalRow => ({
    evaluation_id: `src%2F${id}`,
    composite_slug: "src",
    composite_display_name: "Src",
    benchmark_id: id,
    is_slice: false,
    parent_benchmark_id: null,
    evaluation_name: id,
    canonical_display_name: id,
    derived_tags: ["math"],
    models_count: 20,
    evaluator_names: [],
    verified_evaluator_names: [],
    metric_name: "Accuracy",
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

  const record = (extra: Partial<Saturation>): Saturation => ({
    metric_id: "accuracy",
    slice_id: null,
    index: null,
    category: null,
    reason: null,
    models_count: 20,
    top_n: 5,
    s1: null,
    s_n: null,
    s1_reading: null,
    s_n_reading: null,
    mean_top: null,
    score_range: null,
    is_saturated: null,
    scale_min: 0,
    scale_max: 1,
    lower_is_better: false,
    test_set_size: null,
    test_set_size_source: null,
    n_eff: null,
    se_delta: null,
    r_norm: null,
    statistically_similar: null,
    ...extra,
  })

  const published: Record<string, Saturation | null> = {
    high: record({ index: 0.82, category: "high", is_saturated: true, test_set_size: 2700, test_set_size_source: "card" }),
    moderate: record({ index: 0.45, category: "moderate", is_saturated: false, test_set_size: 500, test_set_size_source: "results" }),
    low: record({ index: 0.05, category: "very_low", is_saturated: false, test_set_size: 500, test_set_size_source: "results" }),
    refused: record({ reason: "too_few_models", models_count: 3 }),
  }

  const index = buildBenchmarkIndex({
    asOf: "2026-12-04",
    evals: ["high", "moderate", "low", "refused", "absent"].map(evalRow),
    merged: [],
    results: [],
    saturation: published,
  })
  const byId = new Map(index.entries.map((e) => [e.id, e]))
  const sReading = (id: string) => signalReadings(byId.get(id)!).find((r) => r.glyph === "S")!

  it("calls a benchmark saturated exactly when the producer marks it saturated", () => {
    expect(isSaturated(byId.get("high")!)).toBe(true)
    expect(isSaturated(byId.get("moderate")!)).toBe(false)
    expect(isSaturated(byId.get("refused")!)).toBe(false)
    expect(isSaturated(byId.get("absent")!)).toBe(false)
    expect(byId.get("high")!.relevance).toBeCloseTo(byId.get("moderate")!.relevance * 0.5)
  })

  it("shows the published index, category and test-set size on the S square", () => {
    expect(sReading("high")).toMatchObject({ level: "flag" })
    expect(sReading("high").detail).toBe(
      "Index 82% (high) over the top 5 models, n = 2,700 (from the benchmark card). Higher means the top models are harder to tell apart.",
    )
    expect(sReading("moderate")).toMatchObject({ level: "partial" })
    expect(sReading("moderate").detail).not.toContain("benchmark card")
    expect(sReading("low")).toMatchObject({ level: "full" })
  })

  it("shows the published reason, or that the snapshot publishes none", () => {
    expect(sReading("refused")).toEqual({
      glyph: "S",
      name: "Saturation",
      level: "na",
      detail: "3 models have a score on this metric; the index needs 5.",
    })
    expect(sReading("absent")).toMatchObject({ level: "na", detail: SATURATION_NOT_PUBLISHED })
  })
})

describe("isLowSignal", () => {
  it("flags single-model or <5 known-developer-model benchmarks as low-signal", () => {
    expect(isLowSignal({ modelsCount: 1, knownDeveloperModelsCount: 1 })).toBe(true)
    expect(isLowSignal({ modelsCount: 12, knownDeveloperModelsCount: 4 })).toBe(true)
    expect(isLowSignal({ modelsCount: 5, knownDeveloperModelsCount: 5 })).toBe(false)
    expect(isLowSignal({ modelsCount: 50, knownDeveloperModelsCount: 25 })).toBe(false)
  })
})

describe("buildBenchmarkIndex slice-only benchmarks", () => {
  const sliceRow = (id: string, parent: string, modelsCount: number): BenchmarkIndexEvalRow => ({
    evaluation_id: `weatherbench2%2F${id}`,
    composite_slug: "weatherbench2",
    composite_display_name: "WeatherBench 2",
    benchmark_id: id,
    is_slice: true,
    parent_benchmark_id: parent,
    evaluation_name: id,
    canonical_display_name: id,
    derived_tags: ["natural_sciences"],
    primary_category: "natural_sciences",
    tags_basis: "curated",
    models_count: modelsCount,
    evaluator_names: ["Google"],
    verified_evaluator_names: [],
    metric_name: "Score",
    overview: null,
    goal: null,
    dataset_name: id,
    domains: [],
    repro_total: modelsCount,
    repro_gap: 0,
    prov_groups: modelsCount,
    prov_multi: 0,
    prov_results: modelsCount,
    prov_first_party: 0,
    prov_third_party: modelsCount,
    cmp_variant_checks: 0,
    cmp_cross_checks: 0,
    cmp_variant_divergent: 0,
    cmp_cross_divergent: 0,
  })

  it("promotes slice-only benchmarks once under their parent id and deduplicates sources", () => {
    const evals = [
      sliceRow("geopotential_500hpa_lead1d", "weatherbench2", 11),
      sliceRow("geopotential_500hpa_crps_lead1d", "weatherbench2", 4),
    ]
    const index = buildBenchmarkIndex({
      asOf: "2026-12-08",
      evals,
      merged: [],
      results: [
        {
          benchmark_id: "weatherbench2",
          models: 12,
          known_developer_models: 3,
          results: 15,
          newest_model_date: null,
          newest_model_name: null,
          last_run_date: "2026-12-08",
          completeness: 0.7,
        },
      ],
      saturation: {},
    })

    expect(index.entries).toHaveLength(1)
    const entry = index.entries[0]
    expect(entry.id).toBe("weatherbench2")
    expect(entry.href).toBe("/evals/weatherbench2")
    expect(entry.modelsCount).toBe(12)
    expect(entry.slicesCount).toBe(2)
    expect(entry.sources).toHaveLength(1)
    expect(entry.sources[0].evaluationId).toBe("weatherbench2%2Fgeopotential_500hpa_lead1d")
  })
})
