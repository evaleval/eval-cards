import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ScoreDistribution } from "@/components/score-distribution"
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

