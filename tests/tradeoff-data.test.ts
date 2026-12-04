import { describe, expect, it } from "vitest"

import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import {
  buildReproducibilitySlice,
  buildTradeoffDataset,
  canonicalizeScore,
  classifyOperationalMetric,
  computeIsoCostFrontier,
  computeParetoFrontier,
  computeParetoStepPath,
  filterPositiveSentinel,
  resolveMetricLowerIsBetter,
  sanitizeAaMetricsMap,
} from "@/lib/tradeoff-data"

describe("Artificial Analysis zero-sentinel filtering", () => {
  it("filters exact 0.000 sentinels and non-positive values while counting zeros", () => {
    expect(filterPositiveSentinel(0)).toEqual({ value: null, wasZeroSentinel: true })
    expect(filterPositiveSentinel(0.0)).toEqual({ value: null, wasZeroSentinel: true })
    expect(filterPositiveSentinel(-1.5)).toEqual({ value: null, wasZeroSentinel: false })
    expect(filterPositiveSentinel(Number.NaN)).toEqual({ value: null, wasZeroSentinel: false })
    expect(filterPositiveSentinel(null)).toEqual({ value: null, wasZeroSentinel: false })
    expect(filterPositiveSentinel(2.75)).toEqual({ value: 2.75, wasZeroSentinel: false })
  })

  it("sanitizes raw AA map and tracks per-field excluded zero counts", () => {
    const { aaByModel, stats } = sanitizeAaMetricsMap({
      "openai/gpt-5": {
        blendedPrice: 5.0,
        inputPrice: 2.5,
        outputPrice: 10.0,
        tokPerSec: 95.4,
        ttft: 0.62,
      },
      "free/zero-sentinel": {
        blendedPrice: 0,
        inputPrice: 0,
        outputPrice: 0,
        tokPerSec: 0,
        ttft: 0,
      },
      "partial/model": {
        blendedPrice: 1.2,
        tokPerSec: 0,
        ttft: null,
      },
    })

    expect(stats.totalModels).toBe(3)
    expect(stats.blendedPriceZeroExcluded).toBe(1)
    expect(stats.tokPerSecZeroExcluded).toBe(2)
    expect(stats.ttftZeroExcluded).toBe(1)

    expect(aaByModel["openai/gpt-5"].blendedPrice).toBe(5.0)
    expect(aaByModel["free/zero-sentinel"].blendedPrice).toBeNull()
    expect(aaByModel["free/zero-sentinel"].tokPerSec).toBeNull()
    expect(aaByModel["partial/model"].blendedPrice).toBe(1.2)
    expect(aaByModel["partial/model"].tokPerSec).toBeNull()
  })
})

describe("Metric direction and operational classification", () => {
  it("treats median-output-tokens-per-second as higher-is-better speed even when group is latency", () => {
    const metric = {
      metric_id: "median-output-tokens-per-second",
      display_name: "Median Output Tokens Per Second",
      unit: "tokens_per_second",
      group: "latency",
      lower_is_better: false,
    }
    expect(resolveMetricLowerIsBetter(metric)).toBe(false)
    expect(classifyOperationalMetric(metric)).toBe("speed")
  })

  it("never assumes group === 'latency' is lower-is-better when unit indicates throughput", () => {
    const mislabeled = {
      metric_id: "output-throughput",
      unit: "tok/s",
      group: "latency",
      lower_is_better: null,
    }
    expect(resolveMetricLowerIsBetter(mislabeled)).toBe(false)
    expect(classifyOperationalMetric(mislabeled)).toBe("speed")
  })

  it("classifies cost and true latency metrics as lower-is-better", () => {
    expect(
      resolveMetricLowerIsBetter({
        metric_id: "blended-price-per-1m-tokens",
        unit: "usd_per_1m_tokens",
      }),
    ).toBe(true)
    expect(
      classifyOperationalMetric({
        metric_id: "median-time-to-first-token",
        unit: "s",
        group: "latency",
        lower_is_better: true,
      }),
    ).toBe("latency")
  })
})

describe("Scale canonicalization", () => {
  it("always prefers score_canonical when finite and bounds exist", () => {
    const res = canonicalizeScore({
      score: 72.4,
      scoreCanonical: 0.724,
      scaleConversion: "div100",
      minScore: 0,
      maxScore: 1,
      unit: "percent",
    })
    expect(res.value).toBeCloseTo(0.724)
    expect(res.isNormalized01).toBe(true)
    expect(res.wasCanonicalized).toBe(true)
  })

  it("converts div100 when score_canonical is absent and never coerces null to 0", () => {
    const converted = canonicalizeScore({
      score: 85,
      scaleConversion: "div100",
      minScore: 0,
      maxScore: 1,
    })
    expect(converted.value).toBeCloseTo(0.85)
    expect(canonicalizeScore({ score: null, minScore: 0, maxScore: 1 }).value).toBeNull()
    expect(canonicalizeScore({ score: Number.NaN, minScore: 0, maxScore: 1 }).value).toBeNull()
  })
})

describe("Exact Pareto frontier hull computation", () => {
  it("computes upper-left Pareto frontier for Cost (lower better) vs Score (higher better)", () => {
    const pts = [
      { id: "cheap-mid", x: 1, y: 0.7 },
      { id: "dominated", x: 3, y: 0.65 },
      { id: "mid-high", x: 4, y: 0.85 },
      { id: "expensive-dominated", x: 10, y: 0.84 },
      { id: "frontier-top", x: 12, y: 0.92 },
    ]
    const frontier = computeParetoFrontier(pts, {
      xLowerIsBetter: true,
      yLowerIsBetter: false,
    })
    expect(frontier.map((p) => p.id)).toEqual(["cheap-mid", "mid-high", "frontier-top"])

    const steps = computeParetoStepPath(frontier, {
      xLowerIsBetter: true,
      yLowerIsBetter: false,
    })
    expect(steps).toEqual([
      { x: 1, y: 0.7, modelId: "cheap-mid" },
      { x: 4, y: 0.7 },
      { x: 4, y: 0.85, modelId: "mid-high" },
      { x: 12, y: 0.85 },
      { x: 12, y: 0.92, modelId: "frontier-top" },
    ])
  })

  it("computes upper-right Pareto frontier for tok/s (higher better) vs Score (higher better)", () => {
    const pts = [
      { id: "slow-top", x: 30, y: 0.95 },
      { id: "mid-dominated", x: 50, y: 0.7 },
      { id: "fast-good", x: 120, y: 0.82 },
      { id: "fastest-ok", x: 240, y: 0.75 },
    ]
    const frontier = computeParetoFrontier(pts, {
      xLowerIsBetter: false,
      yLowerIsBetter: false,
    })
    expect(frontier.map((p) => p.id)).toEqual(["slow-top", "fast-good", "fastest-ok"])

    const steps = computeParetoStepPath(frontier, {
      xLowerIsBetter: false,
      yLowerIsBetter: false,
    })
    expect(steps[0]).toEqual({ x: 30, y: 0.95, modelId: "slow-top" })
    expect(steps[1]).toEqual({ x: 30, y: 0.82 })
    expect(steps[2]).toEqual({ x: 120, y: 0.82, modelId: "fast-good" })
  })

  it("computes lower-left Pareto frontier when Y is lower-is-better (e.g. WER/ASR vs Cost)", () => {
    const pts = [
      { id: "cheap-ok", x: 1, y: 0.25 },
      { id: "expensive-worse", x: 5, y: 0.3 },
      { id: "mid-better", x: 4, y: 0.12 },
      { id: "best", x: 10, y: 0.05 },
    ]
    const frontier = computeParetoFrontier(pts, {
      xLowerIsBetter: true,
      yLowerIsBetter: true,
    })
    expect(frontier.map((p) => p.id)).toEqual(["cheap-ok", "mid-better", "best"])
  })
})

describe("X-axis cascade and buildTradeoffDataset", () => {
  function makeSummary(overrides: Partial<BenchmarkEvalSummary> = {}): BenchmarkEvalSummary {
    return {
      evaluation_id: "tau-bench%2Ftau-bench",
      evaluation_name: "Tau-Bench",
      composite_benchmark_key: "tau-bench",
      composite_benchmark_name: "Tau-Bench",
      primary_metric_id: "pass-at-1",
      metric_config: {
        evaluation_description: "Pass@1",
        lower_is_better: false,
        score_type: "continuous",
        min_score: 0,
        max_score: 1,
      },
      leaderboard_metrics: [
        {
          column_key: "pass-at-1",
          metric_id: "pass-at-1",
          metric_summary_id: "pass-at-1",
          metric_name: "Pass@1",
          display_name: "Pass@1",
          lower_is_better: false,
          unit: "percent",
          scope: "root",
        },
        {
          column_key: "pass-pow-4",
          metric_id: "pass-pow-4",
          metric_summary_id: "pass-pow-4",
          metric_name: "Pass^4",
          display_name: "Pass^4",
          lower_is_better: false,
          unit: "percent",
          scope: "root",
        },
      ],
      leaderboard_rows: [
        {
          model_info: {
            id: "openai/gpt-5",
            name: "GPT-5",
            developer: "OpenAI",
            open_weights: false,
            release_date: "2025-08-01",
            additional_details: { params_billions: 400 },
          },
          model_route_id: "openai%2Fgpt-5",
          evaluation_timestamp: "2026-01-01T00:00:00Z",
          source_metadata: {
            source_name: "Tau-Bench",
            source_type: "leaderboard",
            source_organization_name: "Sierra",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "Tau-Bench" },
          values: { "pass-at-1": 84, "pass-pow-4": 62 },
          metrics_present: 2,
        },
        {
          model_info: {
            id: "deepseek/r1",
            name: "DeepSeek-R1",
            developer: "DeepSeek",
            open_weights: true,
            release_date: "2025-01-20",
            additional_details: { params_billions: 671 },
          },
          model_route_id: "deepseek%2Fr1",
          evaluation_timestamp: "2026-01-01T00:00:00Z",
          source_metadata: {
            source_name: "DeepSeek",
            source_type: "paper",
            source_organization_name: "DeepSeek",
            evaluator_relationship: "first_party",
          },
          source_data: { dataset_name: "Tau-Bench" },
          values: { "pass-at-1": 74, "pass-pow-4": 51 },
          metrics_present: 2,
        },
        {
          model_info: {
            id: "meta/llama-zero",
            name: "Llama Zero",
            developer: "Meta",
            open_weights: true,
            release_date: "2025-04-01",
            additional_details: { params_billions: 70 },
          },
          model_route_id: "meta%2Fllama-zero",
          evaluation_timestamp: "2026-01-01T00:00:00Z",
          source_metadata: {
            source_name: "Tau-Bench",
            source_type: "leaderboard",
            source_organization_name: "Sierra",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "Tau-Bench" },
          values: { "pass-at-1": 65, "pass-pow-4": 40 },
          metrics_present: 2,
        },
      ],
      model_results: [],
      models_count: 3,
      evaluator_names: ["Sierra"],
      source_types: ["leaderboard"],
      third_party_ratio: 0.67,
      missing_generation_config_count: 0,
      avg_score: 0.74,
      avg_score_norm: 0.74,
      ...overrides,
    } as BenchmarkEvalSummary
  }

  it("cross-joins AA pricing, excludes zero-sentinels, canonicalizes 0-100 scores, and enables spread overlay", () => {
    const { aaByModel } = sanitizeAaMetricsMap({
      "openai%2Fgpt-5": { blendedPrice: 8.5, tokPerSec: 90, ttft: 0.5 },
      "deepseek%2Fr1": { blendedPrice: 1.4, tokPerSec: 65, ttft: 0.9 },
      "meta%2Fllama-zero": { blendedPrice: 0, tokPerSec: 0, ttft: 0 },
    })

    const ds = buildTradeoffDataset(makeSummary(), { meta: { aaByModel } })
    expect(ds.activeXAxis?.id).toBe("cost")
    expect(ds.activeXAxis?.sourceKind).toBe("artificial_analysis")
    expect(ds.activeXAxis?.excludedZeroCount).toBe(1)
    expect(ds.points).toHaveLength(2)
    expect(ds.points[0].y).toBeCloseTo(0.84)
    expect(ds.supportsSpreadOverlay).toBe(true)
    expect(ds.supportsSmallMultiples).toBe(true)
    expect(ds.paretoFrontier.map((p) => p.modelName)).toEqual(["DeepSeek-R1", "GPT-5"])
  })

  it("falls back to params_billions when no native or AA cost/speed coverage exists", () => {
    const ds = buildTradeoffDataset(makeSummary(), { meta: { aaByModel: {} } })
    expect(ds.activeXAxis?.id).toBe("params")
    expect(ds.activeXAxis?.sourceKind).toBe("model_metadata")
    expect(ds.points).toHaveLength(3)
  })
})

describe("Iso-cost frontier and reproducibility slice builders", () => {
  it("builds cumulative iso-cost frontier series across release dates", () => {
    const res = computeIsoCostFrontier(
      [
        {
          modelId: "m1",
          modelName: "Cheap Early",
          developer: "OrgA",
          releaseDate: "2024-01-15",
          score: 0.55,
          blendedPrice: 0.8,
          openWeights: true,
          provenance: "third_party",
        },
        {
          modelId: "m2",
          modelName: "Expensive Early",
          developer: "OrgB",
          releaseDate: "2024-01-20",
          score: 0.78,
          blendedPrice: 15,
          openWeights: false,
          provenance: "third_party",
        },
        {
          modelId: "m3",
          modelName: "Unpriced Frontier",
          developer: "OrgC",
          releaseDate: "2024-06-10",
          score: 0.88,
          blendedPrice: null,
          openWeights: false,
          provenance: "first_party",
        },
        {
          modelId: "m4",
          modelName: "Cheap Late",
          developer: "OrgA",
          releaseDate: "2024-06-20",
          score: 0.72,
          blendedPrice: 0.6,
          openWeights: true,
          provenance: "third_party",
        },
      ],
      [1, 5, 20],
    )

    expect(res.series).toHaveLength(2)
    expect(res.series[0].scores).toEqual({
      tier_1: 0.55,
      tier_5: 0.55,
      tier_20: 0.78,
      any: 0.78,
    })
    expect(res.series[1].scores).toEqual({
      tier_1: 0.72,
      tier_5: 0.72,
      tier_20: 0.78,
      any: 0.88,
    })
  })

  it("orders reproducibility setup items by descending missingness", () => {
    const slice = buildReproducibilitySlice({
      total_triples: 1000,
      triples_with_reproducibility_gap: 806,
      reproducibility_gap_rate: 0.806,
      per_field_missingness: {
        decoding: { missing_count: 730, missing_rate: 0.73, denominator: "all_triples", denominator_count: 1000 },
        harness: { missing_count: 144, missing_rate: 0.144, denominator: "all_triples", denominator_count: 1000 },
        output_length: { missing_count: 717, missing_rate: 0.717, denominator: "all_triples", denominator_count: 1000 },
      },
    })

    expect(slice.items).toHaveLength(8)
    expect(slice.items[0].id).toBe("decoding")
    expect(slice.items[1].id).toBe("output_length")
    expect(slice.items[2].id).toBe("harness")
  })
})
