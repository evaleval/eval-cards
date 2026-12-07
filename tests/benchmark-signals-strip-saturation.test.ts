import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { BenchmarkSignalsStrip, deriveSaturation } from "@/components/signals/benchmark-signals-strip"
import type { Saturation } from "@/lib/backend-artifacts"
import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import { mergedSummaryToEvalSummary } from "@/lib/merged-adapter"
import type { MergedBenchmarkSummary } from "@/lib/eval-processing"
import { SATURATION_NOT_PUBLISHED } from "@/lib/saturation-display"

const DASH = "—"

function computed(overrides: Partial<Saturation> = {}): Saturation {
  return {
    metric_id: "score",
    slice_id: null,
    index: 0.6763747065348314,
    category: "moderate",
    reason: null,
    models_count: 12,
    top_n: 5,
    s1: 0.95,
    s_n: 0.91,
    s1_reading: 0.95,
    s_n_reading: 0.91,
    mean_top: 0.93,
    score_range: 0.04,
    is_saturated: false,
    scale_min: 0,
    scale_max: 1,
    lower_is_better: false,
    test_set_size: 1000,
    test_set_size_source: "results",
    n_eff: 31.622776601683793,
    se_delta: 0.06418,
    r_norm: 0.6232,
    statistically_similar: true,
    ...overrides,
  }
}

function notComputed(reason: Saturation["reason"], overrides: Partial<Saturation> = {}): Saturation {
  return {
    ...computed(),
    index: null,
    category: null,
    reason,
    s1: null,
    s_n: null,
    s1_reading: null,
    s_n_reading: null,
    mean_top: null,
    score_range: null,
    is_saturated: null,
    scale_min: null,
    scale_max: null,
    lower_is_better: null,
    test_set_size: null,
    test_set_size_source: null,
    n_eff: null,
    se_delta: null,
    r_norm: null,
    statistically_similar: null,
    ...overrides,
  }
}

function summaryWith(
  saturation: Partial<Pick<BenchmarkEvalSummary, "saturation" | "saturation_by_metric">> = {},
): BenchmarkEvalSummary {
  return {
    evaluation_id: "openeval%2Fwildbench",
    evaluation_name: "WildBench",
    composite_benchmark_key: "openeval",
    composite_benchmark_name: "OpenEval",
    primary_metric_id: "score",
    metric_config: {
      evaluation_description: "WildBench score",
      lower_is_better: false,
      score_type: "continuous",
      min_score: 0,
      max_score: 1,
    },
    model_results: [],
    models_count: 0,
    evaluator_names: ["OpenEval"],
    source_types: [],
    third_party_ratio: 1,
    missing_generation_config_count: 0,
    best_model: null,
    worst_model: null,
    avg_score: 0.8,
    avg_score_norm: 0.8,
    ...saturation,
  } as BenchmarkEvalSummary
}

function tileText(summary: BenchmarkEvalSummary): string {
  const html = renderToStaticMarkup(
    createElement(AudienceModeProvider, null, createElement(BenchmarkSignalsStrip, { summary })),
  )
  const tile = html.slice(html.indexOf("sig-saturation"))
  return tile.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'")
}

function breakdownValue(signal: ReturnType<typeof deriveSaturation>, label: string): string | undefined {
  return signal.breakdown.inputs.find((line) => line.label === label)?.value
}

const OTHER_METRIC = {
  metricId: "win-rate",
  columnKey: "win-rate",
  label: "Win rate",
  lowerIsBetter: false,
  unit: "percent",
  isPrimary: false,
}

describe("BenchmarkSignalsStrip, Saturation tile", () => {
  it("shows the published record for the primary metric", () => {
    const summary = summaryWith({ saturation: computed() })
    const signal = deriveSaturation(summary)
    expect(signal.statValue).toBe("68")
    expect(signal.statUnit).toBe("%")
    expect(signal.headline).toBe("Moderate: compression observed, sensitivity weakening.")
    expect(signal.detail).toBe("higher = more saturated · n = 1000")
    expect(tileText(summary)).toContain(
      "Saturation68%Moderate: compression observed, sensitivity weakening. · higher = more saturated · n = 1000",
    )
  })

  it("lists the published fields in the breakdown and no field the record does not carry", () => {
    const signal = deriveSaturation(summaryWith({ saturation: computed() }))
    expect(signal.breakdown.inputs.map((line) => [line.label, line.value])).toEqual([
      ["Category", "moderate"],
      ["Models compared (top N)", "5"],
      ["Scores scaled to 0 to 1 by", "declared bounds 0 to 1"],
      ["Top score (s1)", "0.950"],
      ["#5 score (s5)", "0.910"],
      ["Score range (s1 − s5)", "0.040"],
      ["Mean score (top 5)", "0.930"],
      ["Models with a score", "12"],
      ["Test-set size", "1000 (results)"],
      ["Effective n (n_eff)", "31.623"],
      ["SE of top/#5 difference", "0.064"],
      ["Normalized range (R_norm)", "0.623"],
      ["Statistically similar?", "yes (Δ ≤ 1.96·SE_Δ)"],
    ])
  })

  it("shows the canonical reading beside a scaled score, an inverted scale, and a card-sourced size", () => {
    const signal = deriveSaturation(
      summaryWith({
        saturation: computed({
          s1: 0.88,
          s1_reading: 12,
          s_n: 0.8,
          s_n_reading: 20,
          scale_min: 0,
          scale_max: 100,
          lower_is_better: true,
          test_set_size: 2700,
          test_set_size_source: "card",
          statistically_similar: false,
        }),
      }),
    )
    expect(signal.detail).toBe("higher = more saturated · n = 2700 (benchmark card)")
    expect(breakdownValue(signal, "Top score (s1)")).toBe("0.880 (canonical value 12)")
    expect(breakdownValue(signal, "#5 score (s5)")).toBe("0.800 (canonical value 20)")
    expect(breakdownValue(signal, "Scores scaled to 0 to 1 by")).toBe(
      "declared bounds 0 to 100, inverted (lower is better)",
    )
    expect(breakdownValue(signal, "Test-set size")).toBe("2700 (benchmark card)")
    expect(breakdownValue(signal, "Statistically similar?")).toBe("no")
  })

  it("says the bounds differ across results when the record publishes none", () => {
    const signal = deriveSaturation(
      summaryWith({ saturation: computed({ scale_min: null, scale_max: null }) }),
    )
    expect(breakdownValue(signal, "Scores scaled to 0 to 1 by")).toBe(
      "each result's declared bounds (they differ across results)",
    )
  })

  it("shows the selected non-primary metric's own record, not the primary one", () => {
    const summary = summaryWith({
      saturation: computed(),
      saturation_by_metric: [
        computed(),
        computed({ metric_id: "win-rate", index: 0.95, category: "very_high", test_set_size: 500 }),
      ],
    })
    const signal = deriveSaturation(summary, OTHER_METRIC)
    expect(signal.statValue).toBe("95")
    expect(signal.headline).toBe("Very high: no reliable signal for comparison.")
    expect(signal.detail).toBe("higher = more saturated · n = 500")
  })

  it("reads the primary record when the selected metric is the primary one", () => {
    const summary = summaryWith({
      saturation: computed(),
      saturation_by_metric: [computed(), computed({ metric_id: "win-rate", index: 0.95, category: "very_high" })],
    })
    const signal = deriveSaturation(summary, { ...OTHER_METRIC, metricId: "score", columnKey: "score", isPrimary: true })
    expect(signal.statValue).toBe("68")
  })

  it("shows a dash and the reason sentence when the record says why there is no index", () => {
    const summary = summaryWith({ saturation: notComputed("too_few_models", { models_count: 4 }) })
    const signal = deriveSaturation(summary)
    expect(signal.statValue).toBe(DASH)
    expect(signal.headline).toBe("4 models have a score on this metric; the index needs 5.")
    expect(signal.detail).toBe("")
    expect(signal.breakdown.empty).toBe(signal.headline)
    expect(breakdownValue(signal, "Models with a score")).toBe("4")
    expect(tileText(summary)).not.toContain("n =")
  })

  it("keeps the published N beside a zero-standard-error reason", () => {
    const summary = summaryWith({
      saturation: notComputed("zero_standard_error", { test_set_size: 200, test_set_size_source: "card" }),
    })
    const signal = deriveSaturation(summary)
    expect(signal.statValue).toBe(DASH)
    expect(signal.headline).toBe(
      "The top score is 1 and the fifth is 0, so the standard error of their difference is zero.",
    )
    expect(signal.detail).toBe("n = 200 (benchmark card)")
    expect(breakdownValue(signal, "Test-set size")).toBe("200 (benchmark card)")
  })

  it("shows the non-primary metric's reason, not the primary record's index", () => {
    const summary = summaryWith({
      saturation: computed(),
      saturation_by_metric: [computed(), notComputed("scale_unknown", { metric_id: "win-rate" })],
    })
    const signal = deriveSaturation(summary, OTHER_METRIC)
    expect(signal.statValue).toBe(DASH)
    expect(signal.headline).toBe(
      "The registry states no score range for this metric, so its scores cannot be put on a 0 to 1 scale.",
    )
  })

  it("shows a dash and says the index is not published when the snapshot carries no record", () => {
    for (const summary of [
      summaryWith(),
      summaryWith({ saturation: null, saturation_by_metric: null }),
    ]) {
      const signal = deriveSaturation(summary)
      expect(signal.statValue).toBe(DASH)
      expect(signal.headline).toBe(SATURATION_NOT_PUBLISHED)
      expect(signal.breakdown.empty).toBe(SATURATION_NOT_PUBLISHED)
    }
    const noOtherRecord = summaryWith({ saturation: computed(), saturation_by_metric: [computed()] })
    expect(deriveSaturation(noOtherRecord, OTHER_METRIC).headline).toBe(SATURATION_NOT_PUBLISHED)
  })
})

describe("Saturation tile on a merged benchmark page", () => {
  function merged(overrides: Partial<MergedBenchmarkSummary>): MergedBenchmarkSummary {
    return {
      merged: true,
      evaluation_id: "realguardrails",
      benchmark_id: "realguardrails",
      display_name: "RealGuardrails",
      grain: "benchmark",
      preferred_metric_id: "success-rate",
      preferred_metric_display_name: "Success rate",
      preferred_from_registry: true,
      lower_is_better: false,
      sources_count: 1,
      all_sources_count: 1,
      results_count: 0,
      models_count: 0,
      best_result: null,
      aggregate_sources: [],
      metrics: [
        { metric_id: "success-rate", display_name: "Success rate", results_count: 0, models_count: 0, sources_count: 1, lower_is_better: false },
        { metric_id: "accuracy", display_name: "Accuracy", results_count: 0, models_count: 0, sources_count: 1, lower_is_better: false },
      ],
      slices: null,
      selected_metric_id: "success-rate",
      selected_lower_is_better: false,
      selected_slice_id: null,
      results: [],
      ...overrides,
    } as MergedBenchmarkSummary
  }

  it("shows the preferred metric's record, and the selected metric's record after ?metric=", () => {
    const records = {
      saturation: computed({ metric_id: "success-rate" }),
      saturation_by_metric: [
        computed({ metric_id: "success-rate" }),
        computed({ metric_id: "accuracy", index: 0.2, category: "low" }),
      ],
    }
    expect(deriveSaturation(mergedSummaryToEvalSummary(merged(records))).statValue).toBe("68")
    const selected = mergedSummaryToEvalSummary(merged({ ...records, selected_metric_id: "accuracy" }))
    expect(deriveSaturation(selected).statValue).toBe("20")
  })

  it("on a slice-grain page shows the selected slice's record for the selected metric", () => {
    const slices = [
      { slice_id: "rg-ifeval", display_name: "IFEval" },
      { slice_id: "rg-rules", display_name: "Rules" },
    ]
    const records = {
      grain: "slice" as const,
      slices,
      saturation: computed({ metric_id: "success-rate", slice_id: "rg-ifeval" }),
      saturation_by_metric: [
        computed({ metric_id: "success-rate", slice_id: "rg-ifeval" }),
        computed({ metric_id: "accuracy", slice_id: "rg-ifeval", index: 0.2, category: "low" }),
        notComputed("no_test_set_size", { metric_id: "success-rate", slice_id: "rg-rules" }),
        computed({ metric_id: "accuracy", slice_id: "rg-rules", index: 0.9, category: "very_high" }),
      ],
    }
    const first = mergedSummaryToEvalSummary(merged({ ...records, selected_slice_id: "rg-ifeval" }))
    expect(deriveSaturation(first).statValue).toBe("68")

    const rules = mergedSummaryToEvalSummary(merged({ ...records, selected_slice_id: "rg-rules" }))
    expect(deriveSaturation(rules).headline).toBe(
      "No result records a test-set size and the benchmark card states no exact count.",
    )

    const rulesAccuracy = mergedSummaryToEvalSummary(
      merged({ ...records, selected_slice_id: "rg-rules", selected_metric_id: "accuracy" }),
    )
    expect(deriveSaturation(rulesAccuracy).statValue).toBe("90")
  })
})
