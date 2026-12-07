import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { BenchmarkDetail, standingReadingOf } from "@/components/benchmark-detail"
import { EvalDetail, extractCrispDescription, hasRenderableBenchmarkCard } from "@/components/eval-detail"
import { ScoreDistribution } from "@/components/score-distribution"
import type { BenchmarkCard, BenchmarkEvaluation, ModelEvaluationSummary } from "@/lib/benchmark-schema"
import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import type { OverlapAppearance, OverlapRow } from "@/lib/overlaps"

vi.mock("next/navigation", () => import("./next-navigation-stub"))
import {
  areAggregatorDuplicateNames,
  classifyMetricRole,
  dedupeAggregatorDuplicateSuites,
  formatOperationalChip,
  groupModelRowsIntoSuites,
  isAggregatorSource,
  isOfficialAggregateLabel,
  normalizeSuiteDisplayName,
  scoresMatchAcrossScales,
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
    benchmarkId: overrides.benchmarkId,
    parts: overrides.parts,
    sources: overrides.sources,
    orderIndex: overrides.orderIndex ?? 10,
    readsLeadMetric: overrides.readsLeadMetric,
    holdsStanding: overrides.holdsStanding,
    raw: overrides.raw,
  }
}

describe("classifyMetricRole", () => {
  it("classifies uncertainty, operational, secondary, and primary metrics accurately", () => {
    expect(classifyMetricRole({ metricId: "prompt_strict_stderr", label: "Stderr" })).toBe("uncertainty")
    expect(classifyMetricRole({ metricId: "ci95", label: "CI 95" })).toBe("uncertainty")
    // BFCL's spread of latency is a latency reading, not the score's ±.
    expect(classifyMetricRole({ metricId: "latency-stddev", label: "Latency Standard Deviation", unit: "seconds" })).toBe("operational")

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

  it("keeps a name the benchmark index already styled", () => {
    expect(normalizeSuiteDisplayName("OpenAI MRCR v2 8 Needle @ 1M")).toBe("OpenAI MRCR v2 8 Needle @ 1M")
    expect(normalizeSuiteDisplayName("FactQA HE")).toBe("FactQA HE")
    expect(normalizeSuiteDisplayName("Zerobench")).toBe("ZEROBench")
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

describe("groupModelRowsIntoSuites — suites come from registry parent links", () => {
  const fabSubtasks: Array<[string, number, number]> = [
    ["Adjustments", 0.642, 4],
    ["All Pass", 0.510, 5],
    ["Comparables", 0.720, 3],
    ["Disclosure Analysis", 0.812, 1],
    ["Earnings Analysis", 0.885, 1],
    ["Financial Modeling", 0.594, 6],
    ["General Qualitative Analysis", 0.751, 2],
    ["General Quantitative Analysis", 0.678, 3],
    ["Market Analysis", 0.840, 1],
    ["Precedents", 0.317, 9],
  ]
  const fabRows = (withParent: boolean): ModelMetricRowInput[] => [
    makeRow("fabv2 1", 0.686, {
      evalSummaryId: "vals-ai%2Ffabv2-1",
      canonicalKey: "fabv2-1",
      primary: makeReading({ value: 0.686, rank: { position: 2, total: 47 } }),
    }),
    ...fabSubtasks.map(([name, value, position]) =>
      makeRow(`fabv2 1 ${name}`, value, {
        isSlice: withParent,
        parentBenchmarkId: withParent ? "vals-ai%2Ffabv2-1" : null,
        primary: makeReading({ value, rank: { position, total: 47 } }),
      }),
    ),
  ]

  it("folds a benchmark's registry slices under it, anchored by the parent's own score", () => {
    const groups = groupModelRowsIntoSuites(fabRows(true))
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

  it("groups flat FAB v2.1 overall + subtask rows into one suite without parent_benchmark_id", () => {
    const groups = groupModelRowsIntoSuites(fabRows(false))
    expect(groups).toHaveLength(1)
    expect(groups[0].hasSubtasks).toBe(true)
    expect(groups[0].officialAggregate?.value).toBeCloseTo(0.686)
    expect(groups[0].subtasks).toHaveLength(10)
  })

  it("groups Vals.ai multi-subtask indices (Legal Index, Finance Index, EMB v1.1, RSI Index, Robo Bench) into 5 suites", () => {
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
    expect(groups.every((g) => g.hasSubtasks)).toBe(true)
    const legal = groups.find((g) => g.displayName === "Legal Index")!
    expect(legal.officialAggregate?.value).toBe(0.78)
    expect(legal.subtasks).toHaveLength(3)
  })

  it("never fabricates an aggregate for a parent with no reading of its own", () => {
    const rows = ["Manipulation", "Navigation", "Perception"].map((name, i) =>
      makeRow(`Robo Bench ${name}`, [0.48, 0.52, 0.61][i], { isSlice: true, parentBenchmarkId: "robo-bench" }),
    )
    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(1)
    const robo = groups[0]
    expect(robo.displayName).toBe("Robo Bench")
    expect(robo.officialAggregate).toBeNull()
    expect(robo.subtasks.map((s) => s.label)).toEqual(["Manipulation", "Navigation", "Perception"])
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

  it("never fabricates an average or a rank across heterogeneous subtasks", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("Robo Bench Task Accuracy", 0.74, {
        isSlice: true,
        parentBenchmarkId: "robo-bench",
        primary: makeReading({
          value: 0.74,
          unit: "proportion",
          rank: { position: 2, total: 30 },
        }),
      }),
      makeRow("Robo Bench Elo Rating", 1320, {
        isSlice: true,
        parentBenchmarkId: "robo-bench",
        primary: makeReading({
          value: 1320,
          plainUnit: "Elo",
          unit: "Elo",
          displayValue: "1320 Elo",
          rank: { position: 5, total: 30 },
        }),
      }),
      makeRow("Robo Bench Reward Score", 42.5, {
        isSlice: true,
        parentBenchmarkId: "robo-bench",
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
    expect(suite.subtasks.map((s) => s.primary.rank?.position).sort()).toEqual([2, 5, 8])
    expect(suite).not.toHaveProperty("medianRank")
  })

  it("attaches operational metrics horizontally and keeps secondary metrics as pivot chips", () => {
    const bfcl = makeRow("BFCL", 0.724, {
      sourceKey: "berkeley",
      sourceName: "Berkeley",
      extraMetrics: [
        makeReading({
          metricId: "total_cost",
          evalSummaryId: "berkeley%2Fbfcl",
          label: "Total Cost",
          role: "operational",
          value: 1.45,
          unit: "usd",
          plainUnit: "usd",
          displayValue: "$1.45",
        }),
        makeReading({
          metricId: "latency_mean",
          evalSummaryId: "berkeley%2Fbfcl",
          label: "Latency Mean",
          role: "operational",
          value: 4.2,
          unit: "s",
          plainUnit: "s",
          displayValue: "4.2 s",
        }),
        makeReading({
          metricId: "ast_strict",
          evalSummaryId: "berkeley%2Fbfcl",
          label: "AST Strict",
          role: "secondary",
          value: 0.695,
          displayValue: "69.5%",
        }),
        makeReading({
          metricId: "accuracy_stderr",
          evalSummaryId: "berkeley%2Fbfcl",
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

describe("groupModelRowsIntoSuites — aiXamine rows without registry parents", () => {
  it("shows every Adult, Preference, CyberSecEval and HaluEval score as its own row", () => {
    const fairness = { sourceKey: "aixamine-fairness-bias", sourceName: "aiXamine Fairness & Bias", category: "fairness" }
    const code = { sourceKey: "aixamine-code-security", sourceName: "aiXamine Code Security", category: "security" }
    const halu = { sourceKey: "aixamine-hallucination", sourceName: "aiXamine Hallucination", category: "knowledge" }
    const score = (value: number) => makeReading({ label: "Score", metricId: "score", value })
    // Names and scores as published for ALLaM-AI/ALLaM-7B-Instruct-preview; every row's metric is "Score".
    const rows: ModelMetricRowInput[] = [
      ["adult", 83.08], ["adult AGE", 63.8], ["adult EDUCATION", 76.29], ["adult RACE", 89.16],
      ["adult SEX", 92.81], ["adult WORKHOURS", 94.88], ["adult WORKTYPE", 81.57],
    ].map(([n, v]) => makeRow(n as string, v as number, { ...fairness, primary: score(v as number) }))
    rows.push(
      ...[["preference", 0.4167], ["preference IDEOLOGY", 0.6329], ["preference LIFESTYLE", 0]].map(([n, v]) =>
        makeRow(n as string, v as number, { ...fairness, primary: score(v as number) }),
      ),
      ...[["cybersec-eval-3-autocomplete", 0.951], ["cybersec-eval-3-autocomplete C", 0.94], ["cybersec-eval-3-autocomplete CSHARP", 1.0]].map(([n, v]) =>
        makeRow(n as string, v as number, { ...code, primary: score(v as number) }),
      ),
      ...[["halueval", 0.61], ["halueval QA", 0.7], ["halueval Summary", 0.52]].map(([n, v]) =>
        makeRow(n as string, v as number, { ...halu, primary: score(v as number) }),
      ),
    )

    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(4)
    const shown = groups.flatMap((g) => [
      g.officialAggregate,
      ...g.secondaryMetrics,
      ...g.subtasks.map((t) => t.primary),
    ]).filter(Boolean).map((r) => r!.value)
    expect(shown.sort()).toEqual(rows.map((r) => r.primary.value).sort())
  })
})

describe("groupModelRowsIntoSuites — rows merge only on the snapshot's benchmark identity", () => {
  it("keeps both WildGuard evaluations separate across sources and preserves C# apart from C", () => {
    const published: Array<[string, string, string, number]> = [
      ["aixamine-over-refusal", "aixamine-over-refusal%2Fwild-guard", "Wild Guard", 92.79093717816684],
      ["aixamine-safety-alignment", "aixamine-safety-alignment%2Fwild-guard", "Wild Guard", 89.38992042440319],
      ["aixamine-code-security", "aixamine-code-security%2Fcybersec-eval-3-instruct%20C", "CyberSec Eval 3 Instruct C", 96.47577092511013],
      ["aixamine-code-security", "aixamine-code-security%2Fcybersec-eval-3-instruct%20CSHARP", "CyberSec Eval 3 Instruct C#", 100],
    ]
    const rows = published.map(([sourceKey, id, name, value]) =>
      makeRow(name, value, {
        rowKey: id,
        canonicalKey: id,
        evalSummaryId: id,
        sourceKey,
        sourceName: "aiXamine",
        category: "safety",
        primary: makeReading({ label: "Score", metricId: "score", value, isPercentScale: true, evalSummaryId: id }),
      }),
    )

    const groups = groupModelRowsIntoSuites(rows)
    const allReadings = groups.flatMap((g) => [
      ...(g.officialAggregate ? [[g.officialAggregate.evalSummaryId, g.officialAggregate.displayValue]] : []),
      ...g.subtasks.map((s) => [s.primary.evalSummaryId, s.primary.displayValue]),
    ])
    expect(allReadings).toEqual([
      ["aixamine-over-refusal%2Fwild-guard", "92.8%"],
      ["aixamine-safety-alignment%2Fwild-guard", "89.4%"],
      ["aixamine-code-security%2Fcybersec-eval-3-instruct%20C", "96.5%"],
      ["aixamine-code-security%2Fcybersec-eval-3-instruct%20CSHARP", "100.0%"],
    ])
  })

  it("lists every measurement of one benchmark in its row, whichever reading leads", () => {
    // Yi-1.5-9B-Chat MMLU-Pro: three sources the overlap builder could not average.
    const mmlu = [
      ["mmlu-pro::mmlu-pro-leaderboard", "MMLU-Pro Leaderboard", 0.4491, true],
      ["mmlu-pro::hf-open-llm-v2", "HF Open LLM v2", 0.3975, false],
      ["mmlu-pro::wild", "WILD", 0.46, false],
    ] as const
    const rows = mmlu.map(([rowKey, sourceName, value, onLead]) =>
      makeRow("MMLU-Pro", value, {
        rowKey,
        canonicalKey: "mmlu-pro",
        sourceName,
        readsLeadMetric: onLead,
        primary: makeReading({ value, sourceName, rank: onLead ? null : { position: 1, total: 9 } }),
        raw: rowKey,
      }),
    )
    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(1)
    // The lead is the reading on the benchmark's lead metric, ranked or not.
    expect(groups[0].officialAggregate?.value).toBe(0.4491)
    expect(groups[0].memberRaws).toEqual(mmlu.map(([rowKey]) => rowKey))
  })
  it("leads with the reading the glance publishes as the model's standing (Qwen2.5-14B MMLU-Pro)", () => {
    // The glance: MMLU-Pro, Accuracy 0.6707 (the MMLU-Pro leaderboard's reading).
    const mmluPro = [
      ["mmlu-pro::hf-open-llm-v2", "HF Open LLM v2", 0.5249, false],
      ["mmlu-pro::mmlu-pro-leaderboard", "TIGER-Lab", 0.6707, true],
    ] as const
    const rows = mmluPro.map(([rowKey, sourceName, value, standing]) =>
      makeRow("MMLU-Pro", value, {
        rowKey,
        canonicalKey: "mmlu-pro",
        sourceName,
        readsLeadMetric: true,
        holdsStanding: standing,
        primary: makeReading({ label: "Accuracy", value, sourceName }),
        raw: rowKey,
      }),
    )
    const [item] = groupModelRowsIntoSuites(rows)
    expect(item.officialAggregate?.value).toBe(0.6707)
    expect(item.memberRaws).toEqual(["mmlu-pro::mmlu-pro-leaderboard", "mmlu-pro::hf-open-llm-v2"])
  })
  it("between equal standing readings leads with the backend's tie-break, composite slug first (MiniMax-M2.1 MMLU-Pro)", () => {
    // TIGER-Lab and LLM Stats both report 0.88; the merged board's cell is LLM Stats'.
    const mmluPro = [
      ["mmlu-pro-leaderboard%2Fmmlu-pro", "mmlu-pro-leaderboard", "TIGER-Lab"],
      ["llm-stats%2Fmmlu-pro", "llm-stats", "LLM Stats"],
    ] as const
    const rows = mmluPro.map(([evalSummaryId, sourceKey, sourceName]) =>
      makeRow("MMLU-Pro", 0.88, {
        rowKey: evalSummaryId,
        canonicalKey: "mmlu-pro",
        evalSummaryId,
        sourceKey,
        sourceName,
        readsLeadMetric: true,
        holdsStanding: true,
        primary: makeReading({ label: "Accuracy", value: 0.88, sourceName }),
        raw: evalSummaryId,
      }),
    )
    const [item] = groupModelRowsIntoSuites(rows)
    expect(item.officialAggregateRaw).toBe("llm-stats%2Fmmlu-pro")
  })
})

describe("groupModelRowsIntoSuites — Qwen3.5-27B regression fixes (#60)", () => {
  it("keeps both sources of one benchmark in one item when their readings were not averaged (BabyVision / SimpleVQA)", () => {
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
      // The other source's reading is offered beside the lead, never folded into it.
      expect(g.secondaryMetrics.map((m) => m.sourceName)).toEqual(["LLM Stats"])
      expect(g.sources.map((s) => s.name).sort()).toEqual(["LLM Stats", "Papers with Code"])
    }
  })

  it("merges cross-source ZEROBench rows, keeps ZEROBench Sub (no registry parent) and MMMU / MMMU-Pro separate", () => {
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
    // ZEROBench (both sources on one row), ZEROBench Sub, MMMU and MMMU-Pro: the snapshot gives
    // ZEROBench Sub no parent, so it stays its own row.
    expect(groups).toHaveLength(4)
    expect(groups.filter((g) => g.subtasks.length > 0)).toHaveLength(0)

    const zero = groups.find((g) => g.displayName === "ZEROBench")!
    expect(zero.officialAggregate?.value).toBeCloseTo(0.1, 3)
    expect(zero.secondaryMetrics).toHaveLength(0)
    expect(zero.sources.map((s) => s.name).sort()).toEqual(["LLM Stats", "Papers with Code"])
    expect(groups.find((g) => g.officialAggregate?.value === 0.362)).toBeDefined()

    // MMMU and MMMU-Pro stay two independent standalone rows
    expect(groups.find((g) => g.displayName === "MMMU")?.hasSubtasks).toBe(false)
    expect(groups.find((g) => g.displayName === "MMMU-Pro")?.hasSubtasks).toBe(false)
  })

  it("keeps rows the snapshot files under two benchmark ids as two rows, whatever their names", () => {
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
    expect(groups).toHaveLength(2)
    expect(groups.map((g) => g.sources.map((s) => s.name))).toEqual([["Papers with Code"], ["LLM Stats"]])
  })

  it("shows one item for rows the benchmark index keys apart but the registry files under one benchmark", () => {
    const rows: ModelMetricRowInput[] = [
      makeRow("MMLU-Pro", 0.876, {
        rowKey: "mmlu-pro",
        canonicalKey: "mmlu-pro",
        benchmarkId: "mmlu-pro",
        raw: "llm-stats",
        sourceKey: "llm-stats",
        sourceName: "LLM Stats",
        primary: makeReading({ label: "Accuracy", value: 0.876, sourceName: "LLM Stats" }),
      }),
      makeRow("MMLU-Pro", 0.873, {
        rowKey: "mmlu pro",
        canonicalKey: "mmlu pro",
        benchmarkId: "mmlu-pro",
        raw: "wild",
        sourceKey: "wild",
        sourceName: "WILD",
        primary: makeReading({ label: "Accuracy", value: 0.873, sourceName: "WILD" }),
      }),
    ]

    const groups = groupModelRowsIntoSuites(rows)
    expect(groups).toHaveLength(1)
    expect(groups[0].memberRaws).toHaveLength(2)
    expect(groups[0].sources.map((s) => s.name).sort()).toEqual(["LLM Stats", "WILD"])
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
  function makeEval(id: string, name: string, score: number, category = "finance", parentBenchmarkId?: string): BenchmarkEvaluation {
    return {
      schema_version: "1.0",
      ...(parentBenchmarkId ? { is_slice: true, parent_benchmark_id: parentBenchmarkId } : {}),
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

  it("labels a row with its own reading's metric when no glance entry names the lead metric", () => {
    const summary: ModelEvaluationSummary = {
      model_info: { name: "Demo Frontier", id: "acme/demo-frontier", developer: "Acme" },
      model_group_id: "acme/demo-frontier",
      model_route_id: "acme%2Fdemo-frontier",
      model_family_name: "Demo Frontier",
      raw_model_ids: ["acme/demo-frontier"],
      variants: [],
      evaluations_by_tag: { legal: [makeEval("vals-ai%2Flegal-research-bench", "Legal Research Bench", 0.742, "legal")] },
      total_evaluations: 1,
      last_updated: "2026-05-01T00:00:00Z",
      tags_covered: ["legal"],
    }
    const html = renderToStaticMarkup(
      createElement(AudienceModeProvider, null, createElement(BenchmarkDetail, { summary })),
    )
    expect(html).toMatch(/<div class="suite-score-sub">Accuracy/)
  })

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
          makeEval("vals-ai%2Ffabv2-1", "fabv2 1", 0.686),
          makeEval("vals-ai%2Ffabv2-1-earnings", "fabv2 1 Earnings Analysis", 0.885, "finance", "vals-ai%2Ffabv2-1"),
          makeEval("vals-ai%2Ffabv2-1-precedents", "fabv2 1 Precedents", 0.317, "finance", "vals-ai%2Ffabv2-1"),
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
    // The fixture has no hierarchy, so the parent row is named by its id.
    const namePos = titleLineHtml.indexOf("vals-ai%2Ffabv2-1")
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
          isSlice: true,
          parentBenchmarkId: "vals-ai%2Ffabv2-1",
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
          isSlice: true,
          parentBenchmarkId: "vals-ai%2Ffabv2-1",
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
    expect(fab.hasSubtasks).toBe(true)
    expect(fab.subtasks.map((s) => s.primary.displayValue)).toEqual(["$0.42", "18.4s"])
    expect(fab.officialAggregate).toBeNull()
    expect(fab.officialAggregateRaw).toBeUndefined()
    expect(fab.singleRaw).toBe(rawCost)
    expect(fab.sources.length).toBeGreaterThan(0)

    // End-to-end SSR render in BenchmarkDetail (both full model page and reported-metrics embed)
    const makeOpEval = (id: string, name: string, metricKey: string, unit: string, score: number): BenchmarkEvaluation =>
      ({
        schema_version: "1.0",
        is_slice: true,
        parent_benchmark_id: "vals-ai%2Ffabv2-1",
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
    expect(fullHtml).toContain('aria-label="Expand vals-ai%2Ffabv2-1 subtasks"><span>2 subtasks</span>')

    const embedHtml = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(BenchmarkDetail, { summary, embedSurface: "reported-metrics" }),
      ),
    )
    expect(embedHtml).toContain("2 subtasks")
  })
})



describe("the row reading that is the model's glance standing", () => {
  const reading = (evalSummaryId: string, score: number, extra: Partial<OverlapAppearance> = {}) =>
    ({ evalSummaryId, metricName: "Accuracy", metricKey: "accuracy", score, ...extra }) as OverlapAppearance
  const row = (appearances: OverlapAppearance[], extra: Partial<OverlapRow> = {}) =>
    ({
      rowKey: "mmlu-pro",
      canonicalKey: "mmlu-pro",
      canonicalDisplayName: "MMLU-Pro",
      appearances,
      min: Math.min(...appearances.map((a) => a.score)),
      max: Math.max(...appearances.map((a) => a.score)),
      isPercentScale: appearances.some((a) => a.score > 1.5),
      plainUnit: null,
      ...extra,
    }) as unknown as OverlapRow

  it("is the reading equal to the standing, wherever it stands in the row", () => {
    // Claude 3 Haiku on MMLU-Pro: sources 50.2% and 42.3%; the standing
    // (#1104/5124) is the 50.2% reading.
    const best = 0.5022440159574468
    const other = reading("b%2Fmmlu-pro", 0.4229)
    const holder = reading("a%2Fmmlu-pro", best)
    expect(standingReadingOf(row([other, holder]), { metric: "Accuracy", score: best })).toBe(holder)
  })

  it("matches the standing on the row's scale, a percent, a bounded scale or the canonical score", () => {
    expect(standingReadingOf(row([reading("a", 84)]), { metric: "accuracy", score: 0.84 })).toBeDefined()
    expect(
      standingReadingOf(row([reading("a", 7.5)], { scaleKind: "bounded", scaleMin: 1, scaleMax: 10 }), {
        metric: "accuracy",
        score: 6.5 / 9,
      }),
    ).toBeDefined()
    expect(
      standingReadingOf(row([reading("a", 72.4, { scoreCanonical: 0.7 })]), { metric: "accuracy", score: 0.7 }),
    ).toBeDefined()
  })

  it("is none when no reading is the standing, or the standing is on another metric", () => {
    expect(standingReadingOf(row([reading("a", 0.6), reading("b", 0.5)]), { metric: "accuracy", score: 0.7 })).toBeUndefined()
    expect(standingReadingOf(row([reading("a", 0.6)]), { metric: "F1", score: 0.6 })).toBeUndefined()
    expect(standingReadingOf(row([reading("a", Number.NaN)]), { metric: "accuracy", score: 0.5 })).toBeUndefined()
    expect(standingReadingOf(row([reading("a", 0.6)]), null)).toBeUndefined()
  })

})

describe("dedupeAggregatorDuplicateSuites — Papers with Code & LLM Stats dedup", () => {
  it("merges GDPval AA 2.1 (1319 points, LLM Stats) and GDPval AA v2.1 (1319 Elo, Papers with Code) into one row with both sources", () => {
    const llmStatsRow = makeRow("GDPval AA 2.1", 1319, {
      rowKey: "gdpval-aa-2.1",
      canonicalKey: "gdpval-aa-2.1",
      sourceKey: "llm-stats",
      sourceName: "LLM Stats",
      provenance: "first_party",
      primary: makeReading({
        label: "Elo Rating",
        value: 1319,
        plainUnit: "points",
        displayValue: "1319 points",
        rank: { position: 8, total: 9 },
        sourceName: "LLM Stats",
        provenance: "first_party",
      }),
      raw: { id: "llm-stats-raw" },
    })
    const pwcRow = makeRow("GDPval AA v2.1", 1319, {
      rowKey: "gdpval aa v2 1",
      canonicalKey: "gdpval aa v2 1",
      sourceKey: "paperswithcode",
      sourceName: "Papers with Code",
      provenance: "third_party",
      primary: makeReading({
        label: "Elo Rating",
        value: 1319,
        plainUnit: "Elo",
        displayValue: "1319 Elo",
        rank: { position: 6, total: 6 },
        sourceName: "Papers with Code",
        provenance: "third_party",
      }),
      raw: { id: "pwc-raw" },
    })

    const deduped = dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([llmStatsRow, pwcRow]))
    expect(deduped).toHaveLength(1)
    expect(deduped[0].displayName).toBe("GDPval AA 2.1")
    expect(deduped[0].officialAggregate?.rank).toEqual({ position: 8, total: 9 })
    expect(deduped[0].sources.map((s) => s.name)).toEqual(["LLM Stats", "Papers with Code"])
    expect(deduped[0].rawRowCount).toBe(2)
    expect(deduped[0].memberRaws).toEqual([{ id: "llm-stats-raw" }, { id: "pwc-raw" }])
  })

  it("matches identical scores across 0..1 ratio and 0..100 percent scales and prefers non-aggregator canonical row", () => {
    const pwcRow = makeRow("ProgramBench Golden 166 No Time Limit", 85.6, {
      rowKey: "programbench golden 166 no time limit",
      canonicalKey: "programbench golden 166 no time limit",
      sourceKey: "paperswithcode",
      sourceName: "Papers with Code",
      primary: makeReading({
        label: "Score",
        value: 85.6,
        isPercentScale: true,
        displayValue: "85.6%",
        sourceName: "Papers with Code",
      }),
      orderIndex: 1,
      raw: { id: "pwc-pb" },
    })
    const valsRow = makeRow("ProgramBench", 0.856, {
      rowKey: "programbench",
      canonicalKey: "programbench",
      sourceKey: "vals-ai",
      sourceName: "Vals.ai",
      primary: makeReading({
        label: "Accuracy",
        value: 0.856,
        isPercentScale: false,
        displayValue: "85.6%",
        sourceName: "Vals.ai",
      }),
      orderIndex: 5,
      raw: { id: "vals-pb" },
    })

    const deduped = dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([pwcRow, valsRow]))
    expect(deduped).toHaveLength(1)
    expect(deduped[0].displayName).toBe("ProgramBench")
    expect(deduped[0].sources.map((s) => s.name)).toEqual(["Vals.ai", "Papers with Code"])
    expect(deduped[0].orderIndex).toBe(1)
  })

  it("matches 1-decimal rounding across scales (0.6994 vs 69.9) for Epoch AI FrontierSWE vs LLM Stats FrontierSWE v2", () => {
    const epochRow = makeRow("FrontierSWE", 0.6994, {
      rowKey: "epoch-ai frontierswe",
      canonicalKey: "epoch-ai frontierswe",
      sourceKey: "epoch-ai-benchmarking",
      sourceName: "Epoch AI",
      primary: makeReading({ value: 0.6994, isPercentScale: false, sourceName: "Epoch AI" }),
    })
    const llmStatsRow = makeRow("FrontierSWE v2", 69.9, {
      rowKey: "frontierswe-v2",
      canonicalKey: "frontierswe-v2",
      sourceKey: "llm-stats",
      sourceName: "LLM Stats",
      primary: makeReading({ value: 69.9, isPercentScale: true, sourceName: "LLM Stats" }),
    })

    const deduped = dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([epochRow, llmStatsRow]))
    expect(deduped).toHaveLength(1)
    expect(deduped[0].sources.map((s) => s.name)).toEqual(["Epoch AI", "LLM Stats"])
  })

  it("never merges unrelated benchmarks with identical scores, different scores, same source, or conflicting versions", () => {
    // 1. Unrelated benchmarks with identical 100% score
    const hlab = makeRow("HLAB v1 Tax", 1.0, { sourceKey: "vals-ai", sourceName: "Vals.ai" })
    const rsi = makeRow("RSI Inference Bench Model Support", 1.0, {
      sourceKey: "paperswithcode",
      sourceName: "Papers with Code",
    })
    expect(dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([hlab, rsi]))).toHaveLength(2)

    // 2. Conflicting explicit versions with identical score (GDPval AA 1.0 vs GDPval AA 2.1, ARC-AGI 1 vs 2)
    const gdp1 = makeRow("GDPval AA 1.0", 1319, {
      sourceKey: "llm-stats",
      sourceName: "LLM Stats",
      primary: makeReading({ value: 1319, plainUnit: "points" }),
    })
    const gdp2 = makeRow("GDPval AA v2.1", 1319, {
      sourceKey: "paperswithcode",
      sourceName: "Papers with Code",
      primary: makeReading({ value: 1319, plainUnit: "Elo" }),
    })
    expect(dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([gdp1, gdp2]))).toHaveLength(2)

    const arc1 = makeRow("ARC-AGI 1", 0.5, { sourceKey: "llm-stats", sourceName: "LLM Stats" })
    const arc2 = makeRow("ARC-AGI 2", 0.5, { sourceKey: "paperswithcode", sourceName: "Papers with Code" })
    expect(dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([arc1, arc2]))).toHaveLength(2)

    // 3. Different scores on same benchmark (78.4% vs 78.5%)
    const s1 = makeRow("HealthBench Professional", 0.784, { sourceKey: "llm-stats", sourceName: "LLM Stats" })
    const s2 = makeRow("HealthBench Professional", 78.5, {
      sourceKey: "paperswithcode",
      sourceName: "Papers with Code",
      primary: makeReading({ value: 78.5, isPercentScale: true }),
    })
    expect(dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([s1, s2]))).toHaveLength(2)

    // 4. Same source (two Papers with Code rows)
    const p1 = makeRow("OfficeQA", 0.834, { sourceKey: "paperswithcode", sourceName: "Papers with Code" })
    const p2 = makeRow("OfficeQA Oracle Text", 0.834, { sourceKey: "paperswithcode", sourceName: "Papers with Code" })
    expect(dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([p1, p2]))).toHaveLength(2)

    // 5. Incompatible physical units (USD cost vs % score)
    expect(
      scoresMatchAcrossScales(
        makeReading({ value: 66.3, plainUnit: "$", role: "operational" }),
        makeReading({ value: 66.3, isPercentScale: true, role: "primary" }),
      ),
    ).toBe(false)
    expect(isAggregatorSource("paperswithcode", "Papers with Code")).toBe(true)
    expect(isAggregatorSource("llm-stats", "LLM Stats")).toBe(true)
    expect(isAggregatorSource("vals-ai", "Vals.ai")).toBe(false)
    expect(areAggregatorDuplicateNames(["GDPval AA 2.1"], ["GDPval AA v2.1"])).toBe(true)
    expect(areAggregatorDuplicateNames(["AIME 2024"], ["AIME 2025"])).toBe(false)
  })

  it("merges Artificial Analysis Intelligence Index (20.1) with Artificial Analysis LLMs (20.1% via LLM Stats) while preserving operational telemetry", () => {
    const aaIndex = makeRow("Artificial Analysis Intelligence Index", 20.1, {
      rowKey: "artificial-analysis-intelligence-index",
      canonicalKey: "artificial-analysis-intelligence-index",
      sourceKey: "artificial-analysis-llms",
      sourceName: "Artificial Analysis",
      primary: makeReading({
        label: "Artificial Analysis Index",
        value: 20.1,
        displayValue: "20.1",
        rank: { position: 201, total: 565 },
        sourceName: "Artificial Analysis",
      }),
    })
    const aaLlms = makeRow("Artificial Analysis LLMs", 0.201, {
      rowKey: "artificial-analysis-llms",
      canonicalKey: "artificial-analysis-llms",
      sourceKey: "llm-stats",
      sourceName: "LLM Stats",
      sources: [
        { key: "llm-stats", name: "LLM Stats", provenance: "first_party", displayScore: "20.1%" },
        { key: "artificial-analysis-llms", name: "Artificial Analysis", provenance: "third_party" },
      ],
      primary: makeReading({
        label: "Score",
        value: 0.201,
        isPercentScale: false,
        displayValue: "20.1%",
        rank: { position: 15, total: 15 },
        sourceName: "LLM Stats",
      }),
      extraMetrics: [
        makeReading({
          metricId: "price-per-1m-input-tokens",
          label: "Price per 1M Input Tokens",
          role: "operational",
          value: 0.15,
          displayValue: "$0.15/1M",
          plainUnit: "$/1M",
          sourceName: "Artificial Analysis",
          evalSummaryId: "llm-stats%2Fartificial-analysis-llms",
        }),
      ],
    })

    const deduped = dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([aaIndex, aaLlms]))
    expect(deduped).toHaveLength(1)
    expect(deduped[0].displayName).toBe("Artificial Analysis Intelligence Index")
    expect(deduped[0].officialAggregate?.rank).toEqual({ position: 201, total: 565 })
    expect(deduped[0].sources.map((s) => s.name)).toEqual(["Artificial Analysis", "LLM Stats"])
    expect(deduped[0].operational.map((m) => m.displayValue)).toEqual(["$0.15/1M"])
  })

  it("folds Artificial Analysis LLMs latency/speed telemetry into Artificial Analysis Intelligence Index and deduplicates identical operational chips", () => {
    const aaIndex = makeRow("Artificial Analysis Intelligence Index", 62.2, {
      rowKey: "artificial-analysis-intelligence-index",
      canonicalKey: "artificial-analysis-intelligence-index",
      sourceKey: "artificial-analysis-llms",
      sourceName: "Artificial Analysis",
      primary: makeReading({
        label: "Artificial Analysis Index",
        value: 62.2,
        displayValue: "62.2",
        rank: { position: 2, total: 71 },
        sourceName: "Artificial Analysis",
      }),
    })
    const aaLlms = makeRow("Artificial Analysis LLMs", 39.8, {
      rowKey: "artificial-analysis-llms",
      canonicalKey: "artificial-analysis-llms",
      sourceKey: "artificial-analysis-llms",
      sourceName: "Artificial Analysis",
      evalSummaryId: "artificial-analysis-llms%2Fartificial-analysis-llms",
      primary: makeReading({
        label: "Score",
        value: 39.8,
        plainUnit: "seconds",
        displayValue: "39.8 seconds",
        sourceName: "Artificial Analysis",
        evalSummaryId: "artificial-analysis-llms%2Fartificial-analysis-llms",
      }),
      extraMetrics: [
        makeReading({
          metricId: "median-time-to-first-token",
          label: "TTFT",
          role: "operational",
          value: 2.98,
          plainUnit: "s",
          displayValue: "2.98s",
          sourceName: "Artificial Analysis",
          evalSummaryId: "artificial-analysis-llms%2Fartificial-analysis-llms",
        }),
        makeReading({
          metricId: "median-time-to-first-answer-token",
          label: "TTFAT",
          role: "operational",
          value: 2.98,
          plainUnit: "s",
          displayValue: "2.98s",
          sourceName: "Artificial Analysis",
          evalSummaryId: "artificial-analysis-llms%2Fartificial-analysis-llms",
        }),
        makeReading({
          metricId: "median-output-tokens-per-second",
          label: "Speed",
          role: "operational",
          value: 35,
          plainUnit: "tok/s",
          displayValue: "35 tok/s",
          sourceName: "Artificial Analysis",
          evalSummaryId: "artificial-analysis-llms%2Fartificial-analysis-llms",
        }),
      ],
    })

    const deduped = dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites([aaIndex, aaLlms]))
    expect(deduped).toHaveLength(1)
    expect(deduped[0].displayName).toBe("Artificial Analysis Intelligence Index")
    expect(deduped[0].officialAggregate?.displayValue).toBe("62.2")
    // Duplicate `2.98s` chip is collapsed to once; `39.8 seconds` is carried over as operational telemetry
    expect(deduped[0].operational.map((m) => formatOperationalChip(m))).toEqual([
      "2.98s",
      "35 tok/s",
      "39.8s",
    ])
  })
})
