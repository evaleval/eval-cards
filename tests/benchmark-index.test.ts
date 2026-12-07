import { describe, expect, it } from "vitest"

import { assignGroups, buildLexicon, displayName, parseVersion } from "@/lib/benchmark-names"
import { isExcludedBenchmark } from "@/lib/excluded-sources"
import type { Saturation } from "@/lib/backend-artifacts"
import {
  buildBenchmarkIndex,
  collapseRelated,
  compareBenchmarks,
  DEFAULT_BENCHMARK_SORT,
  DEFAULT_HIDE_LOW_SIGNAL,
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
    expect(displayName("Fabv2-1 Adjustments")).toBe("FAB v2.1 Adjustments")
    expect(displayName("Hlab-v1 Antitrust Competition")).toBe("HLAB v1 Antitrust Competition")
    expect(displayName("Emb-v1-1 Dcf")).toBe("EMB v1.1 DCF")
    expect(displayName("VIBE Code v1 1 1 Overall")).toBe("Vibe Code v1.1.1 Overall")
    expect(displayName("VCB-1-100-v1-1 Overall")).toBe("VCB-1-100 v1.1 Overall")
    expect(displayName("bench2drive v0 0 3")).toBe("Bench2Drive v0.0.3")
    expect(displayName("robotwin 2 0 easy 50 tasks")).toBe("RoboTwin 2.0 Easy 50 Tasks")
    expect(displayName("osworld 2 1 offline")).toBe("OSWorld 2.1 Offline")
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

  it("strips redundant source prefixes (Epoch AI, vals-*) while keeping true creator-named benchmarks", () => {
    expect(displayName("epoch-ai posttrainbench")).toBe("PosttrainBench")
    expect(displayName("Epoch AI PosttrainBench")).toBe("PosttrainBench")
    expect(displayName("Epoch-AI Dtbench")).toBe("DTBench")
    expect(displayName("Epoch-AI Lmca")).toBe("LMCA")
    expect(displayName("Epoch-AI Ebr-Bench")).toBe("EBR-Bench")
    expect(displayName("epoch-ai otis-mock-aime-2024-2025")).toBe("OTIS Mock AIME 2024 2025")
    expect(displayName("vals-finance-agent-v2")).toBe("Finance Agent v2")
    expect(displayName("vals-science-index")).toBe("Science Index")
    expect(displayName("vals-index")).toBe("Vals Index")
    expect(displayName("openai-mrcr-2-needle-128k")).toBe("OpenAI MRCR 2 Needle 128k")
    expect(displayName("artificial-analysis-intelligence-index")).toBe("Artificial Analysis Intelligence Index")
  })

  it("withholds non-benchmark internal evaluations via isExcludedBenchmark", () => {
    expect(isExcludedBenchmark("internal-research-debugging-evaluation")).toBe(true)
    expect(isExcludedBenchmark("llm-stats%2Finternal-research-debugging-evaluation")).toBe(true)
    expect(isExcludedBenchmark("internal-api-instruction-following-hard")).toBe(true)
    expect(isExcludedBenchmark("meta-internal-coding-bench")).toBe(true)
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
    models_count = 10,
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
  const index = (evals: BenchmarkIndexEvalRow[]) =>
    new Map(
      buildBenchmarkIndex({ asOf: "2026-12-04", evals, merged: [], results: [], saturation: {} }).entries.map(
        (e) => [e.id, e],
      ),
    )

  it("shows the tags, category and basis the snapshot publishes, whatever the name says", () => {
    const byId = index([
      row("claw-eval", "Claw-Eval", ["agentic"], { primary_category: "agentic", tags_basis: "curated" }),
      row("finance-agent", "Finance Agent", ["finance", "agentic"], { primary_category: "finance", tags_basis: "name" }),
      row("math-arena", "Math Arena", ["general"], { primary_category: "general", tags_basis: "none" }),
    ])
    expect(byId.get("claw-eval")).toMatchObject({ tags: ["agentic"], category: "agentic", tagsBasis: "curated", agentic: true })
    expect(byId.get("finance-agent")).toMatchObject({ tags: ["finance", "agentic"], category: "finance", tagsBasis: "name" })
    expect(byId.get("math-arena")).toMatchObject({ tags: ["general"], category: "general", tagsBasis: "none" })
  })

  it("files a benchmark under general, with no basis, when the snapshot publishes neither field", () => {
    const entry = index([row("mmlu", "MMLU", ["knowledge"])]).get("mmlu")
    expect(entry).toMatchObject({ tags: ["knowledge"], category: "general", tagsBasis: null })
  })

  it("reads the benchmark's largest source, which carries the same published values as the rest", () => {
    const entry = index([
      row("hle", "HLE", ["knowledge"], { primary_category: "knowledge", tags_basis: "curated" }, 50),
      { ...row("hle", "HLE", ["knowledge"], { primary_category: "knowledge", tags_basis: "curated" }, 5), evaluation_id: "other%2Fhle" },
    ]).get("hle")
    expect(entry).toMatchObject({ tags: ["knowledge"], category: "knowledge", tagsBasis: "curated" })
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

  it("carries the published record onto each entry, null where none is published", () => {
    expect(byId.get("high")?.signals.saturation).toBe(published.high)
    expect(byId.get("refused")?.signals.saturation).toBe(published.refused)
    expect(byId.get("absent")?.signals.saturation).toBeNull()
  })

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

describe("isLowSignal & defaults", () => {
  it("flags single-model or <5 known-developer-model benchmarks as low-signal and defaults to hiding them", () => {
    expect(DEFAULT_HIDE_LOW_SIGNAL).toBe(true)
    expect(DEFAULT_BENCHMARK_SORT).toBe("relevance")
    expect(isLowSignal({ modelsCount: 1, knownDeveloperModelsCount: 1 })).toBe(true)
    expect(isLowSignal({ modelsCount: 12, knownDeveloperModelsCount: 4 })).toBe(true)
    expect(isLowSignal({ modelsCount: 5, knownDeveloperModelsCount: 5 })).toBe(false)
    expect(isLowSignal({ modelsCount: 50, knownDeveloperModelsCount: 25 })).toBe(false)
  })
})
