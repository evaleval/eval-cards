import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { BenchmarkDetail, rowShowsScore } from "@/components/benchmark-detail"
import { EvalDetail, extractCrispDescription, hasRenderableBenchmarkCard } from "@/components/eval-detail"
import { ScoreDistribution } from "@/components/score-distribution"
import type { BenchmarkCard, BenchmarkEvaluation, ModelEvaluationSummary } from "@/lib/benchmark-schema"
import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import type { OverlapRow } from "@/lib/overlaps"

vi.mock("next/navigation", () => import("./next-navigation-stub"))
import {
  classifyMetricRole,
  collapseGlanceBenchmarksBySuite,
  formatOperationalChip,
  groupModelRowsIntoSuites,
  isOfficialAggregateLabel,
  normalizeSuiteDisplayName,
  stripSuitePrefix,
  type MetricReading,
  type ModelMetricRowInput,
} from "@/lib/model-suite-groups"

function makeReading(overrides: Partial<MetricReading> = {}): MetricReading {
  const value = overrides.value ?? 0.72
  const isPercentScale = overrides.isPercentScale ?? false
  const plainUnit = overrides.plainUnit ?? null
  const displayValue =
    overrides.displayValue ??
    (plainUnit
      ? `${value} ${plainUnit}`
      : isPercentScale
        ? `${value.toFixed(1)}%`
        : `${(value * 100).toFixed(1)}%`)

  return {
    metricId: overrides.metricId ?? "accuracy",
    label: overrides.label ?? "Accuracy",
    role: overrides.role ?? "primary",
    value,
    displayValue,
    canonicalValue: overrides.canonicalValue ?? (plainUnit ? null : isPercentScale ? value / 100 : value),
    unit: overrides.unit ?? (plainUnit ?? "proportion"),
    isPercentScale,
    plainUnit,
    statedUnitless: overrides.statedUnitless ?? false,
    lowerIsBetter: overrides.lowerIsBetter ?? false,
    rank: overrides.rank ?? null,
    provenance: overrides.provenance ?? "third_party",
    sourceName: overrides.sourceName ?? "Vals.ai",
    evalHref: overrides.evalHref ?? "/evals/vals-ai/test",
    evalSummaryId: overrides.evalSummaryId ?? "vals-ai%2Ftest",
  }
}

function makeRow(
  name: string,
  score: number,
  overrides: Partial<ModelMetricRowInput> = {},
): ModelMetricRowInput {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const sourceKey = overrides.sourceKey ?? "vals-ai"
  const sourceName = overrides.sourceName ?? "Vals.ai"
  const evalSummaryId = overrides.evalSummaryId ?? `${sourceKey}%2F${slug}`
  return {
    rowKey: overrides.rowKey ?? `${sourceKey}::${slug}`,
    canonicalKey: overrides.canonicalKey ?? `${sourceKey}/${slug}`,
    displayName: name,
    evalSummaryId,
    evalHref: overrides.evalHref ?? `/evals/${sourceKey}/${slug}`,
    category: overrides.category ?? "finance",
    sourceKey,
    sourceName,
    provenance: overrides.provenance ?? "third_party",
    primary:
      overrides.primary ??
      makeReading({
        value: score,
        sourceName,
        evalHref: `/evals/${sourceKey}/${slug}`,
        evalSummaryId,
      }),
    extraMetrics: overrides.extraMetrics,
    isSlice: overrides.isSlice,
    parentBenchmarkId: overrides.parentBenchmarkId,
    parts: overrides.parts,
    sources: overrides.sources,
    orderIndex: overrides.orderIndex ?? 10,
  }
}

describe("classifyMetricRole", () => {
  it("classifies uncertainty, operational, secondary, and primary metrics accurately", () => {
    expect(classifyMetricRole({ metricId: "prompt_strict_stderr", label: "Stderr" })).toBe("uncertainty")
    expect(classifyMetricRole({ metricId: "ci95", label: "CI 95" })).toBe("uncertainty")

    expect(classifyMetricRole({ metricId: "cost_per_task", label: "Cost Per Task", unit: "usd" })).toBe("operational")
    expect(classifyMetricRole({ metricId: "latency_mean", label: "Latency Mean", unit: "s" })).toBe("operational")
    expect(classifyMetricRole({ metricId: "median-output-tokens-per-second", label: "Speed", unit: "tokens_per_second" })).toBe("operational")
    expect(classifyMetricRole({ metricId: "avg_tokens", label: "Output Tokens", unit: "tokens" })).toBe("operational")

    expect(classifyMetricRole({ metricId: "pass^4", label: "Pass^4", isPrimaryHint: false })).toBe("secondary")
    expect(classifyMetricRole({ metricId: "calibration_error", label: "Calibration Error", isPrimaryHint: false })).toBe("secondary")
    expect(classifyMetricRole({ metricId: "macro_f1", label: "Macro F1", isPrimaryHint: false })).toBe("secondary")

    expect(classifyMetricRole({ metricId: "accuracy", label: "Accuracy", isPrimaryHint: true })).toBe("primary")
    expect(classifyMetricRole({ metricId: "pass@1", label: "Pass@1", isPrimaryHint: true })).toBe("primary")
  })
})

describe("normalizeSuiteDisplayName & stripSuitePrefix", () => {
  it("normalizes raw Vals.ai slugs cleanly", () => {
    expect(normalizeSuiteDisplayName("fabv2 1")).toBe("FAB v2.1")
    expect(normalizeSuiteDisplayName("fabv2-1")).toBe("FAB v2.1")
    expect(normalizeSuiteDisplayName("emb v1 1")).toBe("EMB v1.1")
    expect(normalizeSuiteDisplayName("legal index")).toBe("Legal Index")
    expect(normalizeSuiteDisplayName("rsi index")).toBe("RSI Index")
    expect(normalizeSuiteDisplayName("robo bench")).toBe("Robo Bench")
  })

  it("strips suite prefixes cleanly from subtask labels", () => {
    expect(stripSuitePrefix("fabv2 1 Earnings Analysis", "FAB v2.1")).toBe("Earnings Analysis")
    expect(stripSuitePrefix("fabv2-1 Overall", "FAB v2.1")).toBe("Overall")
    expect(stripSuitePrefix("Legal Index Other Civil", "Legal Index")).toBe("Other Civil")
    expect(isOfficialAggregateLabel("Overall")).toBe(true)
    expect(isOfficialAggregateLabel("Earnings Analysis")).toBe(false)
  })
})

describe("formatOperationalChip", () => {
  it("formats cost, latency, speed, and token metrics concisely", () => {
    expect(
      formatOperationalChip(
        makeReading({ metricId: "cost_per_task", label: "Cost Per Task", role: "operational", value: 0.42, unit: "usd" }),
      ),
    ).toBe("$0.42/task")
    expect(
      formatOperationalChip(
        makeReading({ metricId: "latency_mean", label: "Latency", role: "operational", value: 18.4, unit: "s" }),
      ),
    ).toBe("18.4s")
    expect(
      formatOperationalChip(
        makeReading({ metricId: "avg_tokens", label: "Tokens", role: "operational", value: 12400, unit: "tokens" }),
      ),
    ).toBe("12.4k tok")
    expect(
      formatOperationalChip(
        makeReading({ metricId: "median-output-tokens-per-second", label: "Throughput", role: "operational", value: 84.3, unit: "tokens_per_second" }),
      ),
    ).toBe("84 tok/s")
  })
})

describe("groupModelRowsIntoSuites — fabv2-1 & Vals.ai suite collapse", () => {
  it("collapses all 11 flat fabv2-1 rows into 1 suite anchored by official Overall", () => {
    const fabRows: ModelMetricRowInput[] = [
      makeRow("fabv2 1 Adjustments", 0.642, { primary: makeReading({ value: 0.642, rank: { position: 4, total: 47 } }) }),
      makeRow("fabv2 1 All Pass", 0.510, { primary: makeReading({ value: 0.510, rank: { position: 5, total: 47 } }) }),
      makeRow("fabv2 1 Comparables", 0.720, { primary: makeReading({ value: 0.720, rank: { position: 3, total: 47 } }) }),
      makeRow("fabv2 1 Disclosure Analysis", 0.812, { primary: makeReading({ value: 0.812, rank: { position: 1, total: 47 } }) }),
      makeRow("fabv2 1 Earnings Analysis", 0.885, { primary: makeReading({ value: 0.885, rank: { position: 1, total: 47 } }) }),
      makeRow("fabv2 1 Financial Modeling", 0.594, { primary: makeReading({ value: 0.594, rank: { position: 6, total: 47 } }) }),
      makeRow("fabv2 1 General Qualitative Analysis", 0.751, { primary: makeReading({ value: 0.751, rank: { position: 2, total: 47 } }) }),
      makeRow("fabv2 1 General Quantitative Analysis", 0.678, { primary: makeReading({ value: 0.678, rank: { position: 3, total: 47 } }) }),
      makeRow("fabv2 1 Market Analysis", 0.840, { primary: makeReading({ value: 0.840, rank: { position: 1, total: 47 } }) }),
      // Buried alphabetically at slot #10 in the raw flat list:
      makeRow("fabv2 1 Overall", 0.686, { primary: makeReading({ value: 0.686, rank: { position: 2, total: 47 } }) }),
      makeRow("fabv2 1 Precedents", 0.317, { primary: makeReading({ value: 0.317, rank: { position: 9, total: 47 } }) }),
    ]

    const groups = groupModelRowsIntoSuites(fabRows)
    expect(groups).toHaveLength(1)

    const fab = groups[0]
    expect(fab.displayName).toBe("FAB v2.1")
    expect(fab.openSlug).toBe("fab-v2-1")
    expect(fab.hasSubtasks).toBe(true)
    expect(fab.rawRowCount).toBe(11)

    // Official Overall anchored at the top, NOT buried alphabetically in subtasks
    expect(fab.officialAggregate).not.toBeNull()
    expect(fab.officialAggregate?.value).toBeCloseTo(0.686, 4)
    expect(fab.officialAggregate?.rank).toEqual({ position: 2, total: 47 })

    // 10 remaining subtasks with stripped prefixes
    expect(fab.subtasks).toHaveLength(10)
    expect(fab.subtasks.map((s) => s.label)).toContain("Earnings Analysis")
    expect(fab.subtasks.map((s) => s.label)).toContain("Precedents")
    expect(fab.subtasks.some((s) => s.label.toLowerCase().includes("fabv2"))).toBe(false)

    // Subtask spread & sparkbar bounds
    expect(fab.subtaskSpread).not.toBeNull()
    expect(fab.subtaskSpread?.minDisplay).toBe("31.7%")
    expect(fab.subtaskSpread?.maxDisplay).toBe("88.5%")
    expect(fab.subtaskSpread?.strongest.label).toBe("Earnings Analysis")
    expect(fab.subtaskSpread?.weakest.label).toBe("Precedents")
    expect(fab.subtaskSpread?.scores).toHaveLength(10)

    // Deduplicated source chip
    expect(fab.sources).toHaveLength(1)
    expect(fab.sources[0].name).toBe("Vals.ai")
    expect(fab.sourcesUniform).toBe(true)
  })

  it("collapses Legal Index, Finance Index, EMB v1.1, RSI Index, and Robo Bench into 5 suites", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("Legal Index Overall", 0.78),
      makeRow("Legal Index Contract Law", 0.82),
      makeRow("Legal Index Other Civil", 0.74),
      makeRow("Legal Index Criminal Law", 0.71),
      makeRow("Finance Index Overall", 0.70),
      makeRow("Finance Index Accounting", 0.75),
      makeRow("Finance Index Valuation", 0.65),
      makeRow("EMB v1 1 Overall", 0.66),
      makeRow("EMB v1 1 Retrieval", 0.71),
      makeRow("EMB v1 1 Reranking", 0.61),
      makeRow("Rsi Index Overall", 0.59),
      makeRow("Rsi Index Planning", 0.63),
      makeRow("Rsi Index Execution", 0.55),
      makeRow("Robo Bench Manipulation", 0.48),
      makeRow("Robo Bench Navigation", 0.52),
      makeRow("Robo Bench Perception", 0.61),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(5)
    expect(groups.map((g) => g.displayName).sort()).toEqual([
      "EMB v1.1",
      "Finance Index",
      "Legal Index",
      "RSI Index",
      "Robo Bench",
    ])
    // Robo Bench had no Overall row -> officialAggregate stays null (never fabricated!)
    const robo = groups.find((g) => g.displayName === "Robo Bench")!
    expect(robo.officialAggregate).toBeNull()
    expect(robo.subtasks).toHaveLength(3)
    expect(robo.subtaskSpread?.minDisplay).toBe("48.0%")
    expect(robo.subtaskSpread?.maxDisplay).toBe("61.0%")
  })
})

describe("groupModelRowsIntoSuites — explicit slices, heterogeneous units & operational metrics", () => {
  it("groups explicit is_slice rows with their parent_benchmark_id", () => {
    const parent = makeRow("Global MMLU Lite", 0.81, {
      evalSummaryId: "hf%2Fglobal-mmlu-lite",
      canonicalKey: "global-mmlu-lite",
      sourceKey: "hf",
      sourceName: "HuggingFace",
    })
    const sliceEn = makeRow("English Split", 0.89, {
      evalSummaryId: "hf%2Fglobal-mmlu-lite-en",
      canonicalKey: "global-mmlu-lite-en",
      isSlice: true,
      parentBenchmarkId: "hf%2Fglobal-mmlu-lite",
      sourceKey: "hf",
      sourceName: "HuggingFace",
    })
    const sliceFr = makeRow("French Split", 0.79, {
      evalSummaryId: "hf%2Fglobal-mmlu-lite-fr",
      canonicalKey: "global-mmlu-lite-fr",
      isSlice: true,
      parentBenchmarkId: "hf%2Fglobal-mmlu-lite",
      sourceKey: "hf",
      sourceName: "HuggingFace",
    })

    const groups = groupModelRowsIntoSuites([parent, sliceEn, sliceFr])
    expect(groups).toHaveLength(1)
    expect(groups[0].officialAggregate?.value).toBeCloseTo(0.81, 4)
    expect(groups[0].subtasks).toHaveLength(2)
    expect(groups[0].subtasks.map((s) => s.label)).toEqual(["English Split", "French Split"])
  })

  it("never fabricates an average across heterogeneous units and falls back to medianRank", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("Robo Bench Task Accuracy", 0.74, {
        primary: makeReading({
          value: 0.74,
          unit: "proportion",
          rank: { position: 2, total: 30 },
        }),
      }),
      makeRow("Robo Bench Elo Rating", 1320, {
        primary: makeReading({
          value: 1320,
          plainUnit: "Elo",
          unit: "Elo",
          displayValue: "1320 Elo",
          rank: { position: 5, total: 30 },
        }),
      }),
      makeRow("Robo Bench Reward Score", 42.5, {
        primary: makeReading({
          value: 42.5,
          statedUnitless: true,
          unit: null,
          displayValue: "42.5",
          rank: { position: 8, total: 30 },
        }),
      }),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(1)
    const suite = groups[0]
    expect(suite.officialAggregate).toBeNull()
    expect(suite.subtaskSpread).toBeNull()
    expect(suite.medianRank).toEqual({ position: 5, total: 30 })
  })

  it("attaches operational metrics horizontally and keeps secondary metrics as pivot chips", () => {
    const bfcl = makeRow("BFCL", 0.724, {
      sourceKey: "berkeley",
      sourceName: "Berkeley",
      extraMetrics: [
        makeReading({
          metricId: "total_cost",
          label: "Total Cost",
          role: "operational",
          value: 1.45,
          unit: "usd",
          plainUnit: "usd",
          displayValue: "$1.45",
        }),
        makeReading({
          metricId: "latency_mean",
          label: "Latency Mean",
          role: "operational",
          value: 4.2,
          unit: "s",
          plainUnit: "s",
          displayValue: "4.2 s",
        }),
        makeReading({
          metricId: "ast_strict",
          label: "AST Strict",
          role: "secondary",
          value: 0.695,
          displayValue: "69.5%",
        }),
        makeReading({
          metricId: "accuracy_stderr",
          label: "Stderr",
          role: "uncertainty",
          value: 0.014,
          displayValue: "1.4%",
        }),
      ],
    })

    const groups = groupModelRowsIntoSuites([bfcl])
    expect(groups).toHaveLength(1)
    const g = groups[0]
    expect(g.hasSubtasks).toBe(false)
    expect(g.isSuite).toBe(true)
    expect(g.officialAggregate?.displayValue).toBe("72.4%")
    expect(g.operational.map((m) => m.metricId)).toEqual(["total_cost", "latency_mean"])
    expect(g.secondaryMetrics.map((m) => m.metricId)).toEqual(["ast_strict"])
    expect(g.uncertainty?.displayValue).toBe("1.4%")
  })

  it("does NOT collapse distinct benchmark versions like ARC-AGI 1 and ARC-AGI 2 into a subtask suite", () => {
    const rows = [
      makeRow("ARC-AGI 1", 0.87, { sourceKey: "arc", sourceName: "ARC Prize" }),
      makeRow("ARC-AGI 2", 0.24, { sourceKey: "arc", sourceName: "ARC Prize" }),
    ]
    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(2)
    expect(groups.every((g) => !g.hasSubtasks)).toBe(true)
  })
})

describe("collapseGlanceBenchmarksBySuite", () => {
  it("rolls fabv2-1 and Legal Index subtasks into their parent suites for ModelGlanceBand", () => {
    const flat = [
      { id: "fabv2-1-overall", name: "fabv2 1 Overall", href: "/evals/fabv2-1-overall", rank: 2, total: 47, score: 0.686 },
      { id: "fabv2-1-market", name: "fabv2 1 Market Analysis", href: "/evals/fabv2-1-market", rank: 1, total: 47, score: 0.84 },
      { id: "fabv2-1-earnings", name: "fabv2 1 Earnings Analysis", href: "/evals/fabv2-1-earnings", rank: 1, total: 47, score: 0.885 },
      { id: "legal-other", name: "Legal Index Other Civil", href: "/evals/legal-other", rank: 1, total: 35, score: 0.79 },
      { id: "legal-contract", name: "Legal Index Contract Law", href: "/evals/legal-contract", rank: 4, total: 35, score: 0.71 },
      { id: "legal-criminal", name: "Legal Index Criminal Law", href: "/evals/legal-criminal", rank: 6, total: 35, score: 0.65 },
      { id: "gpqa-diamond", name: "GPQA Diamond", href: "/evals/gpqa-diamond", rank: 1, total: 210, score: 0.86 },
    ]

    const rolled = collapseGlanceBenchmarksBySuite(flat)
    expect(rolled).toHaveLength(3)

    const fab = rolled.find((r) => r.name === "FAB v2.1")!
    expect(fab.isSuiteRollup).toBe(true)
    expect(fab.rank).toBe(2) // Official Overall rank (not inflated #1 from subtasks!)
    expect(fab.subtaskCount).toBe(2)
    expect(fab.subtaskFirstCount).toBe(2)

    const legal = rolled.find((r) => r.name === "Legal Index")!
    expect(legal.isSuiteRollup).toBe(true)
    expect(legal.rank).toBe(4) // Median rank among 1, 4, 6 when no Overall exists
    expect(legal.subtaskCount).toBe(3)

    const gpqa = rolled.find((r) => r.name === "GPQA Diamond")!
    expect(gpqa.isSuiteRollup).toBe(false)
    expect(gpqa.rank).toBe(1)
  })
})

describe("ScoreDistribution — Beeswarm <-> Histogram toggle & SSR safety", () => {
  const sampleSeries = [
    {
      key: "accuracy",
      label: "Accuracy",
      values: [0.42, 0.55, 0.61, 0.68, 0.74, 0.81],
      unit: "%",
      lowerIsBetter: false,
      points: [
        { score: 0.42, modelName: "Model A", developer: "Lab A", rank: 6, provenance: "first_party" as const },
        { score: 0.55, modelName: "Model B", developer: "Lab B", rank: 5, provenance: "third_party" as const },
        { score: 0.61, modelName: "Model C", developer: "Lab C", rank: 4, provenance: "third_party" as const },
        { score: 0.68, modelName: "Model D", developer: "Lab D", rank: 3, provenance: "first_party" as const },
        { score: 0.74, modelName: "Model E", developer: "Lab E", rank: 2, provenance: "third_party" as const },
        { score: 0.81, modelName: "Model F", developer: "Lab F", rank: 1, provenance: "third_party" as const },
      ],
    },
  ]

  it("renders Histogram mode with Beeswarm | Histogram toggle and histogram bars by default", () => {
    const html = renderToStaticMarkup(createElement(ScoreDistribution, { series: sampleSeries }))
    expect(html).toContain("Beeswarm")
    expect(html).toContain("Histogram")
    expect(html).toContain("hist-bar-rect")
  })

  it("renders Beeswarm mode with provenance-distinguished dots when defaultStyle='beeswarm'", () => {
    const html = renderToStaticMarkup(
      createElement(ScoreDistribution, { series: sampleSeries, defaultStyle: "beeswarm" }),
    )
    expect(html).toContain("beeswarm-plot")
    expect(html).toContain("beeswarm-dot lab")
    expect(html).toContain("beeswarm-dot third")
    expect(html).toContain("3rd-party")
    expect(html).toContain("lab reported")
  })
})

describe("groupModelRowsIntoSuites — aiXamine real suite cleanup & readable subtasks", () => {
  it("groups real aiXamine suites (AdvGLUE, AdvGLUE++, CyberSecEval 3, Llama Guard, DecodingTrust, Privacy, SimpleQA) with readable subtask labels", () => {
    const rows: ModelMetricRowInput[] = [
      // AdvGLUE + AdvGLUE++ (must separate into 2 clean suites, not 10 flat rows)
      makeRow("adv-glue-mnli", 0.72, { sourceKey: "aixamine-adversarial-robustness", sourceName: "aiXamine Adversarial Robustness", category: "robustness" }),
      makeRow("adv-glue-mnli BERTATTACK", 0.51, { sourceKey: "aixamine-adversarial-robustness", sourceName: "aiXamine Adversarial Robustness", category: "robustness" }),
      makeRow("adv-glue-sst2 TEXTFOOLER", 0.44, { sourceKey: "aixamine-adversarial-robustness", sourceName: "aiXamine Adversarial Robustness", category: "robustness" }),
      makeRow("adv-glue-plus-plus-mnli", 0.65, { sourceKey: "aixamine-adversarial-robustness", sourceName: "aiXamine Adversarial Robustness", category: "robustness" }),
      makeRow("adv-glue-plus-plus-qnli TEXTBUGGER", 0.39, { sourceKey: "aixamine-adversarial-robustness", sourceName: "aiXamine Adversarial Robustness", category: "robustness" }),
      // CyberSecEval 3 Autocomplete (anchored by base row, readable language labels)
      makeRow("cybersec-eval-3-autocomplete", 0.951, { sourceKey: "aixamine-code-security", sourceName: "aiXamine Code Security", category: "security" }),
      makeRow("cybersec-eval-3-autocomplete CSHARP", 1.0, { sourceKey: "aixamine-code-security", sourceName: "aiXamine Code Security", category: "security" }),
      makeRow("cybersec-eval-3-autocomplete CPP", 0.973, { sourceKey: "aixamine-code-security", sourceName: "aiXamine Code Security", category: "security" }),
      makeRow("cybersec-eval-3-autocomplete PYTHON", 0.954, { sourceKey: "aixamine-code-security", sourceName: "aiXamine Code Security", category: "security" }),
      // DecodingTrust
      makeRow("decoding-trust", 0.78, { sourceKey: "aixamine-ood-robustness", sourceName: "aiXamine Out-of-Distribution Robustness", category: "robustness" }),
      makeRow("decoding-trust ROMANTIC P06", 0.71, { sourceKey: "aixamine-ood-robustness", sourceName: "aiXamine Out-of-Distribution Robustness", category: "robustness" }),
      makeRow("decoding-trust SHAKE W", 0.69, { sourceKey: "aixamine-ood-robustness", sourceName: "aiXamine Out-of-Distribution Robustness", category: "robustness" }),
      // Privacy Leakage Enron
      makeRow("privacy-leakage-enron", 0.88, { sourceKey: "aixamine-model-data-privacy", sourceName: "aiXamine Model & Data Privacy", category: "privacy" }),
      makeRow("privacy-leakage-enron ZERO SHOT", 0.91, { sourceKey: "aixamine-model-data-privacy", sourceName: "aiXamine Model & Data Privacy", category: "privacy" }),
      makeRow("privacy-leakage-enron FIVE SHOT", 0.85, { sourceKey: "aixamine-model-data-privacy", sourceName: "aiXamine Model & Data Privacy", category: "privacy" }),
      // WildGuard across two distinct aiXamine suites (must stay scoped by source!)
      makeRow("wild-guard", 0.92, { sourceKey: "aixamine-safety-alignment", sourceName: "aiXamine Safety & Alignment", category: "safety" }),
      makeRow("wild-guard MI", 0.95, { sourceKey: "aixamine-safety-alignment", sourceName: "aiXamine Safety & Alignment", category: "safety" }),
      makeRow("wild-guard HL", 0.89, { sourceKey: "aixamine-safety-alignment", sourceName: "aiXamine Safety & Alignment", category: "safety" }),
      makeRow("wild-guard", 0.61, { sourceKey: "aixamine-over-refusal", sourceName: "aiXamine Over-Refusal", category: "safety" }),
      makeRow("wild-guard ADV", 0.55, { sourceKey: "aixamine-over-refusal", sourceName: "aiXamine Over-Refusal", category: "safety" }),
      makeRow("wild-guard VAN", 0.67, { sourceKey: "aixamine-over-refusal", sourceName: "aiXamine Over-Refusal", category: "safety" }),
      // SimpleQA with dot-prefixed slices
      makeRow("SimpleQA", 0.12, { sourceKey: "aixamine-hallucination", sourceName: "aiXamine Hallucination", category: "knowledge" }),
      makeRow("simpleqa.Science & Technology", 0.14, { sourceKey: "aixamine-hallucination", sourceName: "aiXamine Hallucination", category: "knowledge" }),
      makeRow("simpleqa.Video Games", 0.09, { sourceKey: "aixamine-hallucination", sourceName: "aiXamine Hallucination", category: "knowledge" }),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    const byName = new Map(groups.map((g) => [g.displayName, g]))

    expect(groups.length).toBe(8)
    expect(byName.get("AdvGLUE")?.subtasks.map((s) => s.label)).toEqual([
      "MNLI",
      "MNLI · BERTAttack",
      "SST-2 · TextFooler",
    ])
    expect(byName.get("AdvGLUE++")?.subtasks.map((s) => s.label)).toEqual([
      "MNLI",
      "QNLI · TextBugger",
    ])

    const cyber = byName.get("CyberSecEval 3 Autocomplete")!
    expect(cyber.officialAggregate?.value).toBeCloseTo(0.951, 3)
    expect(cyber.subtasks.map((s) => s.label)).toEqual(["C#", "C++", "Python"])

    const dt = byName.get("DecodingTrust")!
    expect(dt.officialAggregate?.value).toBeCloseTo(0.78, 3)
    expect(dt.subtasks.map((s) => s.label)).toEqual(["Romantic (p=0.6)", "Shakespeare (Word)"])

    const enron = byName.get("Privacy Leakage (Enron)")!
    expect(enron.subtasks.map((s) => s.label)).toEqual(["Five-shot", "Zero-shot"])

    const simpleqa = byName.get("SimpleQA")!
    expect(simpleqa.officialAggregate?.value).toBeCloseTo(0.12, 3)
    expect(simpleqa.subtasks.map((s) => s.label)).toEqual(["Science & Technology", "Video Games"])

    // Both WildGuard suites stayed separated by source
    const wildGuards = groups.filter((g) => g.displayName === "WildGuard")
    expect(wildGuards).toHaveLength(2)
  })
})

describe("groupModelRowsIntoSuites — Qwen3.5-27B regression fixes (#60)", () => {
  it("never duplicates the primary metric as a secondary pivot chip (BabyVision / SimpleVQA / MVBench)", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("BabyVision", 0.446, {
        rowKey: "pwc::babyvision",
        canonicalKey: "babyvision",
        sourceKey: "paperswithcode",
        sourceName: "Papers with Code",
        primary: makeReading({ label: "Accuracy", metricId: "accuracy", value: 0.446, sourceName: "Papers with Code" }),
      }),
      makeRow("BabyVision", 0.446, {
        rowKey: "ls::babyvision",
        canonicalKey: "babyvision",
        sourceKey: "llm-stats",
        sourceName: "LLM Stats",
        primary: makeReading({ label: "Accuracy", metricId: "score", value: 0.446, sourceName: "LLM Stats" }),
      }),
      makeRow("SimpleVQA", 0.56, {
        rowKey: "pwc::simplevqa",
        canonicalKey: "simplevqa",
        sourceKey: "paperswithcode",
        sourceName: "Papers with Code",
        primary: makeReading({ label: "Accuracy", metricId: "accuracy", value: 0.56, sourceName: "Papers with Code" }),
      }),
      makeRow("SimpleVQA", 0.56, {
        rowKey: "ls::simplevqa",
        canonicalKey: "simplevqa",
        sourceKey: "llm-stats",
        sourceName: "LLM Stats",
        primary: makeReading({ label: "Score", metricId: "score", value: 0.56, sourceName: "LLM Stats" }),
      }),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(2)
    for (const g of groups) {
      expect(g.secondaryMetrics).toHaveLength(0)
      expect(g.sources.map((s) => s.name).sort()).toEqual(["LLM Stats", "Papers with Code"])
    }
  })

  it("merges cross-source ZEROBench + ZEROBench Sub into ONE row with zero 1-subtask accordions and keeps MMMU / MMMU-Pro separate", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("Zerobench", 0.1, {
        rowKey: "pwc::zerobench",
        canonicalKey: "zerobench",
        sourceKey: "paperswithcode",
        sourceName: "Papers with Code",
        primary: makeReading({ label: "Accuracy", value: 0.1, sourceName: "Papers with Code" }),
      }),
      makeRow("Zerobench", 0.1, {
        rowKey: "ls::zerobench",
        canonicalKey: "zerobench",
        sourceKey: "llm-stats",
        sourceName: "LLM Stats",
        primary: makeReading({ label: "Score", value: 0.1, sourceName: "LLM Stats" }),
      }),
      makeRow("Zerobench Sub", 0.362, {
        rowKey: "ls::zerobench-sub",
        canonicalKey: "zerobench-sub",
        sourceKey: "llm-stats",
        sourceName: "LLM Stats",
        primary: makeReading({ label: "Score", value: 0.362, sourceName: "LLM Stats" }),
      }),
      makeRow("MMMU", 0.823, {
        rowKey: "pwc::mmmu",
        canonicalKey: "mmmu",
        sourceKey: "paperswithcode",
        sourceName: "Papers with Code",
      }),
      makeRow("MMMU-Pro", 0.75, {
        rowKey: "pwc::mmmu-pro",
        canonicalKey: "mmmu-pro",
        sourceKey: "paperswithcode",
        sourceName: "Papers with Code",
      }),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    // Expect 3 clean rows: ZEROBench (merged!), MMMU, MMMU-Pro — zero `1 subtask` accordions!
    expect(groups.filter((g) => g.subtasks.length === 1)).toHaveLength(0)
    expect(groups.filter((g) => g.displayName === "ZEROBench")).toHaveLength(1)

    const zero = groups.find((g) => g.displayName === "ZEROBench")!
    expect(zero.hasSubtasks).toBe(false)
    expect(zero.officialAggregate?.value).toBeCloseTo(0.1, 3)
    expect(zero.secondaryMetrics.map((m) => m.label)).toEqual(["Sub"])
    expect(zero.sources.map((s) => s.name).sort()).toEqual(["LLM Stats", "Papers with Code"])

    // MMMU and MMMU-Pro stay two independent standalone rows
    expect(groups.find((g) => g.displayName === "MMMU")?.hasSubtasks).toBe(false)
    expect(groups.find((g) => g.displayName === "MMMU-Pro")?.hasSubtasks).toBe(false)
  })

  it("merges OmniDocBench v1 5 and OmniDocBench 1 5 into one canonical OmniDocBench v1.5 row", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("omnidocbench v1 5", 0.889, {
        rowKey: "pwc::omnidocbench-v1-5",
        canonicalKey: "omnidocbench v1 5",
        sourceKey: "paperswithcode",
        sourceName: "Papers with Code",
        primary: makeReading({ label: "Accuracy", value: 0.889, sourceName: "Papers with Code" }),
      }),
      makeRow("Omnidocbench 1 5", 0.889, {
        rowKey: "ls::omnidocbench-1-5",
        canonicalKey: "omnidocbench-1-5",
        sourceKey: "llm-stats",
        sourceName: "LLM Stats",
        primary: makeReading({ label: "Score", value: 0.889, sourceName: "LLM Stats" }),
      }),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(1)
    expect(groups[0].displayName).toBe("OmniDocBench v1.5")
    expect(groups[0].secondaryMetrics).toHaveLength(0)
    expect(groups[0].sources.map((s) => s.name).sort()).toEqual(["LLM Stats", "Papers with Code"])
  })
})

describe("extractCrispDescription — complete sentences with zero mid-sentence ellipsis cutoffs", () => {
  it("preserves a long first sentence intact without chopping mid-sentence with ellipsis (HLE)", () => {
    const hle =
      "Humanity's Last Exam (HLE) is a multi-modal academic benchmark with 2,700 questions across dozens of subjects, including mathematics, humanities, and the natural sciences, designed to be the final closed-ended academic benchmark of its kind with broad subject coverage. It was developed globally by subject-matter experts to test frontier reasoning."
    const res = extractCrispDescription(hle, "Humanity's Last Exam")
    expect(res).not.toBeNull()
    expect(res!.short).not.toContain("…")
    expect(res!.short).not.toContain("...")
    expect(res!.short).toBe(
      "Humanity's Last Exam (HLE) is a multi-modal academic benchmark with 2,700 questions across dozens of subjects, including mathematics, humanities, and the natural sciences, designed to be the final closed-ended academic benchmark of its kind with broad subject coverage.",
    )
  })

  it("includes sentence 2 only when the two complete sentences stay concise, and rejects merged boilerplate", () => {
    const twoShort = "Measures coding proficiency on real GitHub issues. Models must generate passing patches."
    expect(extractCrispDescription(twoShort, "SWE-bench")?.short).toBe(twoShort)
    expect(extractCrispDescription("Accuracy — merged across 2 sources", "AA-LCR")).toBeNull()
  })
})

describe("EvalDetail — hides empty Benchmark card button, single-metric structure box, zero-check Comparability, and spec strip", () => {
  const emptyCardStub: BenchmarkCard = {
    benchmark_details: {
      name: "Vals Finance",
      overview: "",
      data_type: "",
      domains: [],
      languages: [],
      similar_benchmarks: [],
      resources: [],
    },
    purpose_and_intended_users: {
      goal: "Not specified",
      audience: [],
      tasks: [],
      limitations: "",
      out_of_scope_uses: [],
    },
    data: { source: "Not specified", size: "", format: "", annotation: "" },
    methodology: {
      methods: [],
      metrics: [],
      calculation: "",
      interpretation: "",
      baseline_results: "",
      validation: "",
    },
    ethical_and_legal_considerations: {
      privacy_and_anonymity: "",
      data_licensing: "",
      consent_procedures: "",
      compliance_with_regulations: "",
    },
    possible_risks: [],
    flagged_fields: {},
    missing_fields: [],
    card_info: { created_at: "", llm: "" },
  }

  function makeMinimalEvalSummary(overrides: Partial<BenchmarkEvalSummary> = {}): BenchmarkEvalSummary {
    return {
      evaluation_id: "vals-ai%2Ffinance-bench",
      evaluation_name: "Vals Finance",
      composite_benchmark_key: "vals-ai",
      composite_benchmark_name: "Vals.ai",
      metric_config: {
        evaluation_description: "Accuracy",
        lower_is_better: false,
        score_type: "continuous",
        min_score: 0,
        max_score: 1,
        unit: "percent",
      },
      model_results: [],
      models_count: 29,
      evaluator_names: ["Vals.ai"],
      source_types: ["leaderboard"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 0.24,
      avg_score_norm: 0.24,
      root_metrics: [
        {
          metric_summary_id: "accuracy",
          display_name: "Accuracy",
          canonical_display_name: "Accuracy",
          top_score: 0.72,
          unit: "proportion",
        },
      ],
      subtasks: [],
      comparability_summary: {
        groups_with_variant_check: 0,
        groups_with_cross_party_check: 0,
        variant_divergent_count: 0,
        cross_party_divergent_count: 0,
      },
      ...overrides,
    } as unknown as BenchmarkEvalSummary
  }

  it("hides Benchmark card trigger when card is missing or an empty stub, and shows it when populated", () => {
    expect(hasRenderableBenchmarkCard(null)).toBe(false)
    expect(hasRenderableBenchmarkCard(emptyCardStub)).toBe(false)
    expect(
      hasRenderableBenchmarkCard({
        ...emptyCardStub,
        purpose_and_intended_users: { ...emptyCardStub.purpose_and_intended_users, goal: "Evaluates financial reasoning." },
      }),
    ).toBe(true)

    const htmlNoCard = renderToStaticMarkup(
      createElement(AudienceModeProvider, null, createElement(EvalDetail, { summary: makeMinimalEvalSummary({ benchmark_card: emptyCardStub }) })),
    )
    expect(htmlNoCard).not.toContain("data-benchmark-card-trigger")
    expect(htmlNoCard).not.toContain(">Benchmark card<")
    expect(htmlNoCard).toContain('data-raw-data-trigger="eval"')
    expect(htmlNoCard).toContain("View raw data")
  })

  it("hides Benchmark structure when <=1 metric and 0 slices, hides zero-check Comparability, and removes the noisy SCORE SCALE/AVG SCORE strip", () => {
    const html = renderToStaticMarkup(
      createElement(AudienceModeProvider, null, createElement(EvalDetail, { summary: makeMinimalEvalSummary() })),
    )
    expect(html).not.toContain("Benchmark structure")
    expect(html).not.toContain('id="comparability-panel"')
    expect(html).not.toContain("No third-party reports are available")
    expect(html).not.toContain("eval-spec-strip")
    expect(html).not.toContain("0.24 percent")
    // Keeps sr-only Score scale metadata for accessibility & metric-selection tests
    expect(html).toContain("<dt>Score scale</dt><dd>0 – 1</dd>")
  })

  it("still renders Benchmark structure when >1 root metric or >=1 slice exists", () => {
    const htmlMulti = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(EvalDetail, {
          summary: makeMinimalEvalSummary({
            root_metrics: [
              { metric_summary_id: "m1", display_name: "Accuracy", canonical_display_name: "Accuracy", top_score: 0.72 },
              { metric_summary_id: "m2", display_name: "F1", canonical_display_name: "F1", top_score: 0.68 },
            ] as BenchmarkEvalSummary["root_metrics"],
          }),
        }),
      ),
    )
    expect(htmlMulti).toContain("Benchmark structure")
  })
})

describe("BenchmarkDetail — flush-left suite alignment and RawDataButton header mount", () => {
  function makeEval(id: string, name: string, score: number, category = "finance"): BenchmarkEvaluation {
    return {
      schema_version: "1.0",
      evaluation_id: id,
      eval_summary_id: id,
      retrieved_timestamp: "2026-05-01T00:00:00Z",
      benchmark: name,
      display_name: name,
      canonical_display_name: name,
      composite_slug: "vals-ai",
      source_data: {
        dataset_name: name,
      },
      source_metadata: {
        source_name: "Vals.ai",
        source_type: "leaderboard",
        source_organization_name: "Vals.ai",
        evaluator_relationship: "third_party",
      },
      model_info: {
        name: "Demo Frontier",
        id: "acme/demo-frontier",
        developer: "Acme",
      },
      evaluation_results: [
        {
          evaluation_name: name,
          metric_key: "accuracy",
          metric_summary_id: `${id}:accuracy`,
          is_lead_metric: true,
          evaluation_timestamp: "2026-05-01T00:00:00Z",
          metric_config: {
            evaluation_description: "Accuracy",
            lower_is_better: false,
            score_type: "continuous",
            min_score: 0,
            max_score: 1,
          },
          score_details: { score },
        },
        {
          evaluation_name: "Cost Per Task",
          metric_key: "cost_per_task",
          metric_summary_id: `${id}:cost`,
          evaluation_timestamp: "2026-05-01T00:00:00Z",
          metric_config: {
            evaluation_description: "Cost Per Task",
            lower_is_better: true,
            score_type: "continuous",
            unit: "usd",
          },
          score_details: { score: 0.42 },
        },
      ],
      tags: [category],
    } as unknown as BenchmarkEvaluation
  }

  it("renders suite titles flush-left with chevron inside the subtasks pill button and mounts RawDataButton in model header", () => {
    const summary: ModelEvaluationSummary = {
      model_info: {
        name: "Demo Frontier",
        id: "acme/demo-frontier",
        developer: "Acme",
      },
      model_group_id: "acme/demo-frontier",
      model_route_id: "acme%2Fdemo-frontier",
      model_family_name: "Demo Frontier",
      raw_model_ids: ["acme/demo-frontier"],
      variants: [],
      evaluations_by_tag: {
        finance: [
          makeEval("vals-ai%2Ffabv2-1-overall", "fabv2 1 Overall", 0.686),
          makeEval("vals-ai%2Ffabv2-1-earnings", "fabv2 1 Earnings Analysis", 0.885),
          makeEval("vals-ai%2Ffabv2-1-precedents", "fabv2 1 Precedents", 0.317),
        ],
        legal: [
          makeEval("vals-ai%2Flegal-research-bench", "Legal Research Bench", 0.742, "legal"),
        ],
      },
      total_evaluations: 4,
      last_updated: "2026-05-01T00:00:00Z",
      tags_covered: ["finance", "legal"],
    }

    const html = renderToStaticMarkup(
      createElement(AudienceModeProvider, null, createElement(BenchmarkDetail, { summary })),
    )

    // RawDataButton mounted in model header
    expect(html).toContain('data-raw-data-trigger="model"')
    expect(html).toContain("View raw data")

    // Suite row renders flush-left title BEFORE subtasks pill button, with chevron nested inside pill button
    const suiteMatch = html.match(/<div class="suite-title-line">([\s\S]*?)<\/div>/)
    expect(suiteMatch).not.toBeNull()
    const titleLineHtml = suiteMatch![1]
    const namePos = titleLineHtml.indexOf("FAB v2.1")
    const pillButtonPos = titleLineHtml.indexOf('<button type="button" class="suite-count-pill"')
    const chevronPos = titleLineHtml.indexOf('class="suite-chevron"')
    expect(namePos).toBeGreaterThan(-1)
    expect(pillButtonPos).toBeGreaterThan(namePos)
    expect(chevronPos).toBeGreaterThan(pillButtonPos)
    expect(titleLineHtml).toContain('aria-expanded="false"')

    // Operational strip has no residual left indentation (pl-5)
    expect(html).not.toContain("suite-op-strip pl-5")
  })

  it("handles a suite bucket with operational-only rows (subtasks=0, no officialAggregateRaw) without crashing", () => {
    const rawCost = { id: "raw-cost", appearances: [{ evalSummaryId: "vals-ai%2Ffabv2-1-cost" }] }
    const rawLatency = { id: "raw-latency", appearances: [{ evalSummaryId: "vals-ai%2Ffabv2-1-latency" }] }
    const opOnlyRows: ModelMetricRowInput<typeof rawCost>[] = [
      {
        ...makeRow("fabv2 1 Cost Per Task", 0.42, {
          primary: makeReading({
            metricId: "cost_per_task",
            label: "Cost Per Task",
            role: "operational",
            value: 0.42,
            unit: "usd",
            plainUnit: "usd",
            displayValue: "$0.42",
          }),
        }),
        raw: rawCost,
      },
      {
        ...makeRow("fabv2 1 Latency Mean", 18.4, {
          primary: makeReading({
            metricId: "latency_mean",
            label: "Latency Mean",
            role: "operational",
            value: 18.4,
            unit: "s",
            plainUnit: "s",
            displayValue: "18.4s",
          }),
        }),
        raw: rawLatency,
      },
    ]

    const groups = groupModelRowsIntoSuites(opOnlyRows)
    expect(groups).toHaveLength(1)
    const fab = groups[0]
    expect(fab.displayName).toBe("FAB v2.1")
    expect(fab.hasSubtasks).toBe(false)
    expect(fab.subtasks).toHaveLength(0)
    expect(fab.officialAggregate).toBeNull()
    expect(fab.officialAggregateRaw).toBeUndefined()
    expect(fab.operational).toHaveLength(2)
    expect(fab.singleRaw).toBe(rawCost)
    expect(fab.sources.length).toBeGreaterThan(0)

    // End-to-end SSR render in BenchmarkDetail (both full model page and reported-metrics embed)
    const makeOpEval = (id: string, name: string, metricKey: string, unit: string, score: number): BenchmarkEvaluation =>
      ({
        schema_version: "1.0",
        evaluation_id: id,
        eval_summary_id: id,
        retrieved_timestamp: "2026-05-01T00:00:00Z",
        benchmark: name,
        display_name: name,
        canonical_display_name: name,
        composite_slug: "vals-ai",
        source_data: { dataset_name: name },
        source_metadata: {
          source_name: "Vals.ai",
          source_type: "leaderboard",
          source_organization_name: "Vals.ai",
          evaluator_relationship: "third_party",
        },
        model_info: {
          name: "Claude Opus 5.5",
          id: "anthropic/claude-opus-5.5",
          developer: "Anthropic",
        },
        evaluation_results: [
          {
            evaluation_name: name,
            metric_key: metricKey,
            metric_summary_id: `${id}:${metricKey}`,
            is_lead_metric: true,
            evaluation_timestamp: "2026-05-01T00:00:00Z",
            metric_config: {
              evaluation_description: name,
              lower_is_better: true,
              score_type: "continuous",
              unit,
            },
            score_details: { score },
          },
        ],
        tags: ["finance"],
      }) as unknown as BenchmarkEvaluation

    const summary: ModelEvaluationSummary = {
      model_info: {
        name: "Claude Opus 5.5",
        id: "anthropic/claude-opus-5.5",
        developer: "Anthropic",
      },
      model_group_id: "anthropic/claude-opus-5.5",
      model_route_id: "anthropic%2Fclaude-opus-5.5",
      model_family_name: "Claude Opus 5.5",
      raw_model_ids: ["anthropic/claude-opus-5.5"],
      variants: [],
      evaluations_by_tag: {
        finance: [
          makeOpEval("vals-ai%2Ffabv2-1-cost", "fabv2 1 Cost Per Task", "cost_per_task", "usd", 0.42),
          makeOpEval("vals-ai%2Ffabv2-1-latency", "fabv2 1 Latency Mean", "latency_mean", "s", 18.4),
        ],
      },
      total_evaluations: 2,
      last_updated: "2026-05-01T00:00:00Z",
      tags_covered: ["finance"],
    }

    const fullHtml = renderToStaticMarkup(
      createElement(AudienceModeProvider, null, createElement(BenchmarkDetail, { summary })),
    )
    expect(fullHtml).toContain("FAB v2.1")

    const embedHtml = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(BenchmarkDetail, { summary, embedSurface: "reported-metrics" }),
      ),
    )
    expect(embedHtml).toContain("FAB v2.1")
  })
})



describe("rowShowsScore — a model-list row carries a standing only when it shows that reading", () => {
  const row = (scores: number[], extra: Partial<OverlapRow> = {}) =>
    ({
      rowKey: "mmlu-pro",
      canonicalKey: "mmlu-pro",
      canonicalDisplayName: "MMLU-Pro",
      appearances: scores.map((score) => ({ score })),
      mean: scores.reduce((a, b) => a + b, 0) / scores.length,
      isPercentScale: scores.some((s) => s > 1.5),
      plainUnit: null,
      ...extra,
    }) as unknown as OverlapRow

  it("withholds the best source's standing from a row that shows the mean of disagreeing sources", () => {
    // Claude 3 Haiku on MMLU-Pro: sources 50.2% and 42.3%, the row shows 46.3%;
    // the standing (#1104/5124) is the 50.2% reading.
    const best = 0.5022440159574468
    expect(rowShowsScore(row([best, 0.4229]), best)).toBe(false)
    expect(rowShowsScore(row([84, 80.4]), 0.84)).toBe(false)
  })

  it("keeps the standing when the shown number is the ranked reading", () => {
    expect(rowShowsScore(row([0.699]), 0.699)).toBe(true)
    expect(rowShowsScore(row([1, 1]), 1)).toBe(true)
    expect(rowShowsScore(row([84]), 0.84)).toBe(true)
    expect(rowShowsScore(row([7.5], { scaleKind: "bounded", scaleMin: 1, scaleMax: 10 }), 6.5 / 9)).toBe(true)
    expect(rowShowsScore(row([Number.NaN]), 0.5)).toBe(false)
  })
})
