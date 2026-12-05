import { describe, expect, it } from "vitest"

import type { MetricConfig, SourceMetadata } from "@/lib/benchmark-schema"
import type {
  BenchmarkEvalSummary,
  MergedBenchmarkSummary,
  MergedObservationRow,
} from "@/lib/eval-processing"
import { mergedSummaryToEvalSummary } from "@/lib/merged-adapter"
import { formatCompareScore } from "@/lib/model-compare"
import {
  applyMetricScaleToConfig,
  formatBoundedScaleScore,
  formatScaleBounds,
  normalizeScaleKey,
  normalizeScoreToUnit,
  resolveMetricScale,
} from "@/lib/metric-scales"
import { buildOverlapRows } from "@/lib/overlaps"
import { buildTradeoffDataset } from "@/lib/tradeoff-data"

function sourceMeta(name = "Artificial Analysis"): SourceMetadata {
  return {
    source_name: name,
    source_type: "leaderboard",
    source_organization_name: name,
    evaluator_relationship: "third_party",
  }
}

function makeMergedRow(overrides: Partial<MergedObservationRow>): MergedObservationRow {
  return {
    model_info: { name: "Model A", id: "org/model-a" },
    model_route_id: "org%2Fmodel-a",
    evaluation_id: "artificial-analysis-llms%2Fartificial-analysis-intelligence-index",
    composite_slug: "artificial-analysis-llms",
    composite_display_name: "Artificial Analysis",
    score: 53,
    score_canonical: 53,
    scale_conversion: "no_bounds",
    evaluation_timestamp: "2026-12-01T00:00:00Z",
    source_metadata: sourceMeta(),
    ...overrides,
  }
}

function makeMergedSummary(
  overrides: Partial<MergedBenchmarkSummary>,
  results: MergedObservationRow[],
): MergedBenchmarkSummary {
  return {
    merged: true,
    evaluation_id: "artificial-analysis-intelligence-index",
    benchmark_id: "artificial-analysis-intelligence-index",
    display_name: "Artificial Analysis Intelligence Index",
    grain: "benchmark",
    preferred_metric_id: "score",
    preferred_metric_display_name: "Score",
    preferred_from_registry: false,
    lower_is_better: false,
    sources_count: 1,
    all_sources_count: 1,
    results_count: results.length,
    models_count: results.length,
    best_result: null,
    aggregate_sources: [
      {
        evaluation_id: "artificial-analysis-llms%2Fartificial-analysis-intelligence-index",
        composite_slug: "artificial-analysis-llms",
        composite_display_name: "Artificial Analysis",
        models_count: results.length,
        results_count: results.length,
        reports_preferred: true,
        slice_only: false,
      },
    ],
    metrics: [
      {
        metric_id: "score",
        display_name: "Score",
        results_count: results.length,
        models_count: results.length,
        sources_count: 1,
        lower_is_better: false,
      },
    ],
    slices: null,
    selected_metric_id: "score",
    selected_lower_is_better: false,
    selected_slice_id: null,
    results,
    ...overrides,
  }
}

describe("normalizeScaleKey", () => {
  it("normalizes canonical slugs, encoded eval ids, prefixed keys, and display names", () => {
    expect(normalizeScaleKey("artificial-analysis-intelligence-index")).toBe(
      "artificial-analysis-intelligence-index",
    )
    expect(
      normalizeScaleKey(
        "artificial-analysis-llms%2Fartificial-analysis-intelligence-index",
      ),
    ).toBe("artificial-analysis-intelligence-index")
    expect(
      normalizeScaleKey("artificial_analysis.artificial_analysis_coding_index"),
    ).toBe("artificial-analysis-coding-index")
    expect(normalizeScaleKey("artificial analysis agentic index")).toBe(
      "artificial-analysis-agentic-index",
    )
    expect(normalizeScaleKey("Artificial Analysis Math Index")).toBe(
      "artificial-analysis-math-index",
    )
  })
})

describe("resolveMetricScale — authoritative official scales", () => {
  it("resolves Artificial Analysis Intelligence, Coding, Math, Agentic, and Decision indices to 0–100", () => {
    const aaIds = [
      "artificial-analysis-intelligence-index",
      "artificial-analysis-coding-index",
      "artificial-analysis-math-index",
      "artificial analysis agentic index",
      "artificial analysis decision index",
    ]
    for (const benchmarkId of aaIds) {
      const scale = resolveMetricScale({
        benchmarkId,
        metricId: "score",
        unit: "points",
        observedScore: 53,
      })
      expect(scale).not.toBeNull()
      expect(scale?.kind).toBe("bounded")
      expect(scale?.min).toBe(0)
      expect(scale?.max).toBe(100)
      expect(scale?.displayStyle).toBe("index")
      expect(normalizeScoreToUnit(53, scale)).toBeCloseTo(0.53, 6)
      expect(formatBoundedScaleScore(53, scale!)).toBe("53.0")
    }
  })

  it("resolves AA-Omniscience Index to -100–100", () => {
    const scale = resolveMetricScale({
      benchmarkId: "aa-omniscience-index",
      metricId: "score",
      unit: "points",
      observedMin: -97.9,
      observedMax: 26.0,
    })
    expect(scale?.kind).toBe("bounded")
    expect(scale?.min).toBe(-100)
    expect(scale?.max).toBe(100)
    expect(normalizeScoreToUnit(0, scale)).toBeCloseTo(0.5, 6)
    expect(normalizeScoreToUnit(26, scale)).toBeCloseTo(0.63, 6)
  })

  it("resolves MT-Bench to 1–10 and MoralBench human-weighted score to 0–5", () => {
    const mt = resolveMetricScale({
      benchmarkId: "mt-bench",
      metricId: "score",
      unit: "points",
      observedMin: 2.6,
      observedMax: 8.99,
    })
    expect(mt?.kind).toBe("bounded")
    expect(mt?.min).toBe(1)
    expect(mt?.max).toBe(10)
    expect(normalizeScoreToUnit(8.99, mt)).toBeCloseTo((8.99 - 1) / 9, 5)

    // Does not force 1–10 when a source reports normalized 0–1 fractions on mt-bench.
    const mtFrac = resolveMetricScale({
      benchmarkId: "mt-bench",
      metricId: "score",
      observedMin: 0.2,
      observedMax: 0.9,
    })
    expect(mtFrac).toBeNull()

    const moral = resolveMetricScale({
      benchmarkId: "moralbench",
      metricId: "moralbench-human-weighted-score",
      unit: "points",
      observedScore: 2.4,
    })
    expect(moral?.kind).toBe("bounded")
    expect(moral?.min).toBe(0)
    expect(moral?.max).toBe(5)
    expect(normalizeScoreToUnit(2.5, moral)).toBeCloseTo(0.5, 6)
  })

  it("resolves Epoch AI LMCA, ParseBench 2, MMEB-V2/V3, FrontierCode, WMT25 chrF++/ESA, CapArena, and MME", () => {
    expect(
      resolveMetricScale({ benchmarkId: "epoch-ai lmca", metricId: "score", unit: "percent" }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100 })

    expect(
      resolveMetricScale({ benchmarkId: "parsebench 2", metricId: "score" }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100 })

    expect(
      resolveMetricScale({ benchmarkId: "mmeb-v2", metricId: "score" }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100 })

    expect(
      resolveMetricScale({ benchmarkId: "frontiercode main", metricId: "score" }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100 })

    expect(
      resolveMetricScale({ benchmarkId: "chrfpp_en-bho-IN", metricId: "score" }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100, displayStyle: "index" })

    expect(
      resolveMetricScale({ benchmarkId: "esa_en-mas-KE", metricId: "score" }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100, displayStyle: "index" })

    expect(
      resolveMetricScale({ benchmarkId: "caparena-auto", metricId: "score" }),
    ).toMatchObject({ kind: "bounded", min: -100, max: 100 })

    // MME raw total > 1 resolves to 0–2800; proportion MME stays 0–1
    expect(
      resolveMetricScale({ benchmarkId: "mme", metricId: "score", observedMax: 2549.8 }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 2800 })
    expect(
      resolveMetricScale({
        benchmarkId: "mme",
        metricId: "score",
        declaredMin: 0,
        declaredMax: 1,
        observedMax: 0.88,
      }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 1 })
  })

  it("keeps genuinely unbounded metrics explicitly unbounded and never invents a fake cap", () => {
    const unboundedCases = [
      { benchmarkId: "lmarena-text", metricId: "elo", unit: "points", declaredMin: -Infinity, declaredMax: Infinity, observedScore: 1450 },
      { benchmarkId: "agent-poker-bench", metricId: "score", unit: "points", observedScore: 1131.8 },
      { benchmarkId: "codeforces", metricId: "score", unit: "points", observedScore: 1766 },
      { benchmarkId: "artificial-analysis-llms", metricId: "price-per-1m-output-tokens", unit: "usd_per_1m_tokens", declaredMin: 0, declaredMax: Infinity, observedScore: 60 },
      { benchmarkId: "artificial-analysis-llms", metricId: "median-output-tokens-per-second", unit: "tokens_per_second", declaredMin: 0, declaredMax: Infinity, observedScore: 185 },
      { benchmarkId: "artificial-analysis-llms", metricId: "median-time-to-first-token", unit: "seconds", declaredMin: 0, declaredMax: Infinity, observedScore: 1.4 },
      { benchmarkId: "vending-bench-2", metricId: "bank-balance", unit: "usd", observedScore: 16843.41 },
      { benchmarkId: "foodtruck bench", metricId: "score", observedScore: 77217.68 },
      { benchmarkId: "frontier-cs-2", metricId: "score", unit: "points", observedScore: 57.58 },
      { benchmarkId: "librispeech clean", metricId: "wer", declaredMin: 0, declaredMax: Infinity, observedScore: 2.1 },
      { benchmarkId: "wikitext 2", metricId: "perplexity", declaredMin: 1, declaredMax: Infinity, observedScore: 12.4 },
    ]
    for (const q of unboundedCases) {
      const scale = resolveMetricScale(q)
      expect(scale, `expected unbounded for ${q.benchmarkId}/${q.metricId}`).not.toBeNull()
      expect(scale?.kind).toBe("unbounded")
      expect(scale?.max).toBeNull()
      expect(normalizeScoreToUnit(q.observedScore, scale)).toBeNull()
    }
  })

  it("does not override secondary metrics on benchmarks with benchmark-level scales", () => {
    const frontierCsSuccess = resolveMetricScale({
      benchmarkId: "frontier-cs-2",
      metricId: "success-rate",
      unit: "proportion",
      declaredMin: 0,
      declaredMax: 1,
      observedMax: 0.667,
    })
    expect(frontierCsSuccess).toMatchObject({ kind: "bounded", min: 0, max: 1 })

    const moralEm = resolveMetricScale({
      benchmarkId: "moralbench",
      metricId: "prefix-exact-match",
      unit: "proportion",
      declaredMin: 0,
      declaredMax: 1,
      observedMax: 0.6136,
    })
    expect(moralEm).toMatchObject({ kind: "bounded", min: 0, max: 1 })
  })

  it("repairs explicit percent-unit benchmarks with missing or bogus [0, 1] bounds (e.g. aiXamine)", () => {
    const aixamineNull = resolveMetricScale({
      benchmarkId: "llama-guard-2",
      metricId: "score",
      unit: "percent",
      declaredMin: null,
      declaredMax: null,
      observedMax: 99.6,
    })
    expect(aixamineNull).toMatchObject({ kind: "bounded", min: 0, max: 100, displayStyle: "percent" })

    const aixamineBogus01 = resolveMetricScale({
      benchmarkId: "llama-guard-2",
      metricId: "score",
      unit: "percent",
      declaredMin: 0,
      declaredMax: 1,
      observedMax: 99.6,
    })
    expect(aixamineBogus01).toMatchObject({ kind: "bounded", min: 0, max: 100, displayStyle: "percent" })
  })
})

describe("resolveMetricScale — the metric's own declaration wins over the tables", () => {
  it("keeps a proportion on its fraction scale where the benchmark table says 0–100", () => {
    // llm-stats publishes HealthBench Professional and FrontierCode 2.0 as
    // proportions; the Papers with Code spelling of the same benchmark
    // publishes percentages and declares no unit.
    for (const benchmarkId of ["healthbench-professional", "frontiercode-2.0"]) {
      const declared = resolveMetricScale({ benchmarkId, metricId: "score", unit: "proportion", observedScore: 0.66 })
      expect(declared).toBeNull()
      expect(formatCompareScore({ score: 0.66, benchmarkId, metricId: "score", unit: "proportion" }).formatted).toBe(
        "66.0%",
      )
    }
    expect(
      resolveMetricScale({ benchmarkId: "healthbench professional", metricId: "score", observedScore: 71.4 }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100 })
  })

  it("uses declared bounds where they differ from the table, and the table where they agree", () => {
    expect(
      resolveMetricScale({ benchmarkId: "healthbench-professional", metricId: "score", declaredMin: 0, declaredMax: 1 }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 1, displayStyle: "percent" })
    expect(
      resolveMetricScale({ benchmarkId: "artificial-analysis-intelligence-index", metricId: "score", declaredMin: 0, declaredMax: 100 }),
    ).toMatchObject({ kind: "bounded", min: 0, max: 100, displayStyle: "index" })
  })

  it("resolves a config it already resolved to the same scale", () => {
    for (const [benchmarkId, metricId, unit] of [
      ["artificial-analysis-intelligence-index", "score", "points"],
      ["librispeech clean", "wer", undefined],
      ["healthbench professional", "score", undefined],
    ] as const) {
      const config = applyMetricScaleToConfig(
        { evaluation_description: "", lower_is_better: false, score_type: "continuous", unit },
        { benchmarkId, metricId },
      )
      const first = resolveMetricScale({ benchmarkId, metricId, unit })
      const again = resolveMetricScale({
        benchmarkId,
        metricId,
        unit: config.unit,
        declaredMin: config.min_score,
        declaredMax: config.max_score,
      })
      expect(again).toEqual(first)
    }
  })
})

describe("applyMetricScaleToConfig & formatScaleBounds", () => {
  it("fixes missing or bogus bounds on MetricConfig", () => {
    const aaRaw: MetricConfig = {
      evaluation_description: "Score",
      lower_is_better: false,
      score_type: "continuous",
      unit: "points",
    }
    const aaFixed = applyMetricScaleToConfig(aaRaw, {
      benchmarkId: "artificial-analysis-intelligence-index",
      metricId: "score",
      observedScore: 53,
    })
    expect(aaFixed.min_score).toBe(0)
    expect(aaFixed.max_score).toBe(100)
    expect(aaFixed.scale_kind).toBe("bounded")

    const eloRaw: MetricConfig = {
      evaluation_description: "Elo Rating",
      lower_is_better: false,
      score_type: "continuous",
      min_score: -Infinity,
      max_score: Infinity,
      unit: "points",
    }
    const eloFixed = applyMetricScaleToConfig(eloRaw, {
      benchmarkId: "lmarena-text",
      metricId: "elo",
      observedScore: 1450,
    })
    expect(eloFixed.scale_kind).toBe("unbounded")
    expect(eloFixed.min_score).toBeUndefined()
    expect(eloFixed.max_score).toBeUndefined()
  })

  it("formats bounded, one-sided unbounded, fully unbounded, and missing scales clearly", () => {
    expect(formatScaleBounds({ min_score: 0, max_score: 100, scale_kind: "bounded" })).toBe("0 – 100")
    expect(formatScaleBounds({ min_score: -100, max_score: 100, scale_kind: "bounded" })).toBe("-100 – 100")
    expect(formatScaleBounds({ min_score: 1, max_score: 10, scale_kind: "bounded" })).toBe("1 – 10")
    expect(formatScaleBounds({ min_score: null, max_score: null, scale_kind: "unbounded" })).toBe("unbounded")
    expect(formatScaleBounds({ min_score: 0, max_score: null, scale_kind: "unbounded" })).toBe("≥ 0 (unbounded)")
    expect(formatScaleBounds({ min_score: 1, max_score: Infinity })).toBe("≥ 1 (unbounded)")
    expect(formatScaleBounds({ min_score: -Infinity, max_score: 0 })).toBe("≤ 0 (unbounded below)")
    expect(formatScaleBounds({ min_score: null, max_score: 100, scale_kind: "unbounded" })).toBe("≤ 100 (unbounded below)")
    expect(formatScaleBounds({ min_score: null, max_score: null })).toBe("not reported")
  })
})

describe("Consumer integration (merged-adapter, overlaps, tradeoff-data)", () => {
  it("mergedSummaryToEvalSummary assigns 0–100 to AA Intelligence Index and unbounded to LMArena Elo", () => {
    const aaAdapted = mergedSummaryToEvalSummary(
      makeMergedSummary({}, [
        makeMergedRow({ score: 64.9, score_canonical: 64.9 }),
        makeMergedRow({
          model_info: { name: "Model B", id: "org/model-b" },
          model_route_id: "org%2Fmodel-b",
          score: 53,
          score_canonical: 53,
        }),
      ]),
    )
    expect(aaAdapted.metric_config.min_score).toBe(0)
    expect(aaAdapted.metric_config.max_score).toBe(100)
    expect(aaAdapted.metric_config.scale_kind).toBe("bounded")

    const eloAdapted = mergedSummaryToEvalSummary(
      makeMergedSummary(
        {
          evaluation_id: "lmarena-text",
          benchmark_id: "lmarena-text",
          display_name: "LMArena Text",
          preferred_metric_id: "elo",
          preferred_metric_display_name: "Elo Rating",
          selected_metric_id: "elo",
          metrics: [
            {
              metric_id: "elo",
              display_name: "Elo Rating",
              results_count: 2,
              models_count: 2,
              sources_count: 1,
              lower_is_better: false,
            },
          ],
        },
        [
          makeMergedRow({ score: 1619.78, score_canonical: 1619.78 }),
          makeMergedRow({
            model_info: { name: "Model B", id: "org/model-b" },
            model_route_id: "org%2Fmodel-b",
            score: 1420.5,
            score_canonical: 1420.5,
          }),
        ],
      ),
    )
    expect(eloAdapted.metric_config.scale_kind).toBe("unbounded")
    expect(eloAdapted.metric_config.max_score).toBeUndefined()
  })

  it("buildOverlapRows exposes bounded 0–100 scale for AA Intelligence Index while keeping Elo unbounded", () => {
    const rows = buildOverlapRows({
      benchmarkIndex: [],
      comparisonIndex: null,
      currentModelRouteId: "org%2Fmodel-a",
      currentModelIdentityKeys: new Set(["org/model-a"]),
      familyDisplayByKey: new Map(),
      leadReadings: new Map(),
      summaryCandidates: [
        {
          groupKey: "artificial-analysis-intelligence-index",
          displayName: "Artificial Analysis Intelligence Index",
          evalSummaryIds: ["artificial-analysis-llms%2Fartificial-analysis-intelligence-index"],
          familyKey: "artificial-analysis-llms",
          familyName: "Artificial Analysis",
          score: 53,
          unit: "points",
          metricSummaryId: "score",
          metricName: "Score",
          metricKey: "score",
          lowerIsBetter: false,
          split: null,
          temperature: null,
          maxTokens: null,
          annotations: null,
        },
        {
          groupKey: "lmarena-text",
          displayName: "LMArena Text",
          evalSummaryIds: ["arena%2Flmarena-text"],
          familyKey: "arena",
          familyName: "LMArena",
          score: 1450,
          unit: "points",
          metricSummaryId: "elo",
          metricName: "Elo Rating",
          metricKey: "elo",
          lowerIsBetter: false,
          split: null,
          temperature: null,
          maxTokens: null,
          annotations: null,
        },
      ],
    })
    const aaRow = rows.find((r) => r.canonicalKey === "artificial-analysis-intelligence-index")
    expect(aaRow).toBeDefined()
    expect(aaRow?.plainUnit).toBeNull()
    expect(aaRow?.scaleKind).toBe("bounded")
    expect(aaRow?.scaleMin).toBe(0)
    expect(aaRow?.scaleMax).toBe(100)
    expect(aaRow?.appearances[0].displayScore).toBe("53.0")

    const eloRow = rows.find((r) => r.canonicalKey === "lmarena-text")
    expect(eloRow).toBeDefined()
    expect(eloRow?.plainUnit).toBe("points")
    expect(eloRow?.scaleKind).toBe("unbounded")
  })

  it("buildTradeoffDataset preserves 0–100 index scale on AA Intelligence Index", () => {
    const summary: BenchmarkEvalSummary = {
      evaluation_id: "artificial-analysis-llms%2Fartificial-analysis-intelligence-index",
      evaluation_name: "Artificial Analysis Intelligence Index",
      benchmark_id: "artificial-analysis-intelligence-index",
      composite_benchmark_key: "artificial-analysis-llms",
      composite_benchmark_name: "Artificial Analysis",
      derived_tags: [],
      primary_metric_id: "score",
      metric_config: {
        evaluation_description: "Score",
        lower_is_better: false,
        score_type: "continuous",
        min_score: 0,
        max_score: 100,
        scale_kind: "bounded",
        unit: "index",
      },
      model_results: [
        {
          model_info: { name: "Model A", id: "org/model-a", developer: "OrgA", release_date: "2026-01-01" },
          model_route_id: "org%2Fmodel-a",
          score: 53,
          score_details: { score: 53 },
          evaluation_timestamp: "2026-06-01T00:00:00Z",
          source_metadata: sourceMeta(),
          source_data: { dataset_name: "Artificial Analysis Intelligence Index" },
          result: {
            evaluation_name: "Score",
            metric_key: "score",
            evaluation_timestamp: "2026-06-01T00:00:00Z",
            metric_config: {
              evaluation_description: "Score",
              lower_is_better: false,
              score_type: "continuous",
              min_score: 0,
              max_score: 100,
              scale_kind: "bounded",
              unit: "index",
            },
            score_details: { score: 53 },
          },
        },
      ],
      models_count: 1,
      evaluator_names: ["Artificial Analysis"],
      source_types: ["leaderboard"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: { name: "Model A", score: 53 },
      worst_model: { name: "Model A", score: 53 },
      avg_score: 53,
      avg_score_norm: 0.53,
      leaderboard_metrics: [
        {
          column_key: "score",
          metric_summary_id: "score",
          metric_id: "score",
          metric_name: "Score",
          display_name: "Score",
          lower_is_better: false,
          unit: "index",
          scope: "root",
        },
      ],
      leaderboard_rows: [
        {
          model_info: { name: "Model A", id: "org/model-a", developer: "OrgA", release_date: "2026-01-01" },
          model_route_id: "org%2Fmodel-a",
          evaluation_timestamp: "2026-06-01T00:00:00Z",
          source_metadata: sourceMeta(),
          source_data: { dataset_name: "Artificial Analysis Intelligence Index" },
          values: { score: 53 },
          metrics_present: 1,
        },
      ],
    }

    const ds = buildTradeoffDataset(summary, {
      meta: null,
      requestedX: "date",
    })
    expect(ds.activeYMetric?.isNormalized01).toBe(false)
    expect(ds.activeYMetric?.scaleKind).toBe("bounded")
    expect(ds.activeYMetric?.scaleMin).toBe(0)
    expect(ds.activeYMetric?.scaleMax).toBe(100)
    expect(ds.points[0]?.y).toBe(53)
  })
})
