import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", async () => ({
  ...(await import("./next-navigation-stub")),
  useParams: () => ({ id: ["bfcl", "bfcl"] }),
  useSearchParams: () => new URLSearchParams(),
}))

describe("Flagship visualization declared-absence fallbacks", () => {
  it("renders explicit declared-absence messages (never blank) when data is empty", async () => {
    const { CoverageBlindSpotMatrix } = await import(
      "@/components/charts/coverage-blindspot-matrix"
    )
    const { ReproducibilityGapStrip } = await import(
      "@/components/charts/reproducibility-gap-strip"
    )
    const { CostAdjustedFrontierChart } = await import(
      "@/components/charts/cost-adjusted-frontier"
    )
    const { TradeoffScatterChart } = await import("@/components/charts/tradeoff-scatter-chart")

    const covHtml = renderToStaticMarkup(createElement(CoverageBlindSpotMatrix, { data: null }))
    expect(covHtml).toContain("Coverage matrix data is unavailable")

    const reproHtml = renderToStaticMarkup(createElement(ReproducibilityGapStrip, { data: null }))
    expect(reproHtml).toContain("Setup-item disclosure counts are not available")

    const cfHtml = renderToStaticMarkup(createElement(CostAdjustedFrontierChart, { data: null }))
    expect(cfHtml).toContain("No priced frontier trajectory is available")

    const emptySummary = {
      evaluation_id: "empty-eval",
      evaluation_name: "Empty Eval",
      composite_benchmark_key: "test",
      composite_benchmark_name: "Test",
      metric_config: {
        evaluation_description: "Accuracy",
        lower_is_better: false,
        score_type: "continuous" as const,
      },
      model_results: [],
      models_count: 0,
      evaluator_names: [],
      source_types: [],
      third_party_ratio: 0,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 0,
      avg_score_norm: null,
    }
    const tdHtml = renderToStaticMarkup(
      createElement(TradeoffScatterChart, { summary: emptySummary, embedded: true }),
    )
    expect(tdHtml).toContain("Insufficient paired observations")
  })
})
