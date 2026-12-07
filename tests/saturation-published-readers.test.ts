// @vitest-environment happy-dom
// The home strip, the signals embeds and the lifecycle chart show the
// saturation values the producer publishes; nothing here is computed.
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { classifyLifecycleHeadroom, type LifecycleRow } from "@/components/lifecycle-chart"
import { CorpusSignalsStrip } from "@/components/signals/corpus-signals-strip"
import type { CorpusAggregates, Saturation } from "@/lib/backend-artifacts"
import type { BenchmarkIndexEntry, BenchmarkIndexPayload } from "@/lib/benchmark-index"
import type { BenchmarkEvalSummary, MergedBenchmarkSummary } from "@/lib/eval-processing"
import { SATURATION_NOT_PUBLISHED } from "@/lib/saturation-display"

let routeId: string[] = ["src%2Fbench"]
let evalSummary: BenchmarkEvalSummary
let mergedSummary: MergedBenchmarkSummary
let aggregates: CorpusAggregates
let index: BenchmarkIndexPayload

vi.mock("next/navigation", async () => ({
  ...(await import("./next-navigation-stub")),
  useParams: () => ({ id: routeId }),
}))
vi.mock("@/lib/dashboard-data-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dashboard-data-client")>()),
  fetchEvalSummary: () => Promise.resolve(evalSummary),
  fetchMergedBenchmarkSummary: () => Promise.resolve(mergedSummary),
  fetchCorpusAggregates: () => Promise.resolve(aggregates),
  fetchBenchmarkIndex: () => Promise.resolve(index),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function sat(overrides: Partial<Saturation>): Saturation {
  return {
    metric_id: "score",
    slice_id: null,
    index: null,
    category: null,
    reason: null,
    models_count: 12,
    top_n: 5,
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
  } as Saturation
}

async function renderText(load: () => Promise<{ default: () => ReturnType<typeof createElement> }>) {
  const { default: Page } = await load()
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(Page))
  })
  const cards = Array.from(container.querySelectorAll("a")).map((a) => a.textContent ?? "")
  await act(async () => root.unmount())
  container.remove()
  return cards
}

const saturationCard = (cards: string[]) => cards.find((c) => c.includes("Saturation")) ?? ""

describe("home corpus strip: saturation counts from headline.json", () => {
  const base = {
    generated_at: "2026-12-05T00:00:00Z",
    signal_version: "1",
    stratification_dimensions: ["tag"],
  }

  it("shows the published saturated_count of computed_count, with no rate", () => {
    const html = renderToStaticMarkup(
      createElement(CorpusSignalsStrip, {
        aggregates: {
          ...base,
          saturation: {
            benchmarks_count: 2995,
            computed_count: 140,
            saturated_count: 64,
            by_category: { high: 30, very_high: 34 },
            by_reason: {},
          },
        } as unknown as CorpusAggregates,
        saturation: { ceilingCount: 0, ceilingTotal: 0, medianHeadroomPts: null },
      }),
    )
    expect(html).toContain(">64<")
    expect(html).toContain("of 140 benchmarks with a saturation index are saturated.")
    expect(html).toContain("64 of 140 benchmarks with a saturation index are saturated.")
    expect(html).not.toContain("46")
    expect(html).not.toContain("S ≥")
  })

  it("says not available when headline.json publishes no saturation", () => {
    const html = renderToStaticMarkup(
      createElement(CorpusSignalsStrip, {
        aggregates: base as unknown as CorpusAggregates,
        saturation: { ceilingCount: 3, ceilingTotal: 10, medianHeadroomPts: 20 },
      }),
    )
    expect(html).toContain(`3 at ≥85% ceiling · ${SATURATION_NOT_PUBLISHED}`)
  })
})

describe("corpus signals embed: counts published is_saturated flags", () => {
  function entry(id: string, category: string, saturation: Saturation | null): BenchmarkIndexEntry {
    return { id, category, tags: [], signals: { saturation } } as unknown as BenchmarkIndexEntry
  }

  it("counts published is_saturated flags over the category's entries", async () => {
    aggregates = {} as CorpusAggregates
    index = {
      asOf: null,
      entries: [
        // An index of 0.95 the producer does not mark saturated is not: its
        // flag decides, not the index or the category.
        entry("a", "reasoning", sat({ index: 0.95, category: "very_high", is_saturated: false })),
        entry("b", "reasoning", sat({ index: 0.75, category: "high", is_saturated: true })),
        entry("c", "reasoning", sat({ index: 0.99, category: "very_high", is_saturated: true })),
        entry("d", "reasoning", sat({ reason: "too_few_models", models_count: 3 })),
        entry("e", "safety", sat({ index: 0.9, category: "very_high", is_saturated: true })),
        entry("f", "reasoning", null),
      ],
    }
    const { setSearchParams } = await import("./next-navigation-stub")
    setSearchParams("category=reasoning")
    const card = saturationCard(await renderText(() => import("@/app/embed/signals/page")))
    setSearchParams()
    expect(card).toContain("2 of 3")
    expect(card).toContain("2 of 3 benchmarks with a saturation index are saturated")
    expect(card).not.toContain("%")
    expect(card).not.toContain("S ≥")
  })

  it("says not available when no entry carries a published record", async () => {
    aggregates = {} as CorpusAggregates
    index = { asOf: null, entries: [entry("a", "reasoning", null)] }
    const card = saturationCard(await renderText(() => import("@/app/embed/signals/page")))
    expect(card).toContain(SATURATION_NOT_PUBLISHED)
  })
})

describe("eval signals embed: the published record for the primary metric", () => {
  const summaryBase = {
    evaluation_id: "src%2Fbench",
    evaluation_name: "Bench",
    composite_benchmark_key: "bench",
    composite_benchmark_name: "Bench",
    metric_config: { evaluation_description: "", lower_is_better: false, score_type: "continuous" },
    model_results: [],
    models_count: 12,
    evaluator_names: [],
    source_types: [],
    third_party_ratio: 0,
    missing_generation_config_count: 0,
    best_model: null,
    worst_model: null,
    avg_score: 0,
    avg_score_norm: null,
    primary_metric_id: "acc",
  }

  async function perSourceCard(fields: Partial<BenchmarkEvalSummary>) {
    routeId = ["src%2Fbench"]
    evalSummary = { ...summaryBase, ...fields } as unknown as BenchmarkEvalSummary
    return saturationCard(await renderText(() => import("@/app/embed/eval/signals/[...id]/page")))
  }

  it("shows the index and category of the primary metric's record", async () => {
    const card = await perSourceCard({
      saturation: sat({ metric_id: "acc", index: 0.812, category: "high" }),
      saturation_by_metric: [sat({ metric_id: "f1", index: 0.1, category: "low" })],
    })
    expect(card).toContain("81%")
    expect(card).toContain("High saturation")
  })

  it("shows a dash and the reason when the record has none", async () => {
    const card = await perSourceCard({
      saturation: sat({ metric_id: "acc", reason: "no_test_set_size" }),
    })
    expect(card).toContain("—")
    expect(card).toContain("No result records a test-set size")
  })

  it("shows not available when the snapshot publishes no record, whatever the scores", async () => {
    const card = await perSourceCard({})
    expect(card).toContain("—")
    expect(card).toContain(SATURATION_NOT_PUBLISHED)
  })

  it("reads merged_evals_view.saturation on a merged id", async () => {
    routeId = ["bench"]
    mergedSummary = {
      merged: true,
      evaluation_id: "bench",
      benchmark_id: "bench",
      display_name: "Bench",
      grain: "benchmark",
      preferred_metric_id: "score",
      preferred_metric_display_name: "Score",
      preferred_from_registry: false,
      lower_is_better: false,
      sources_count: 1,
      all_sources_count: 1,
      results_count: 0,
      models_count: 0,
      best_result: null,
      aggregate_sources: [],
      metrics: [],
      slices: null,
      selected_metric_id: "score",
      selected_lower_is_better: false,
      selected_slice_id: null,
      results: [],
      saturation: sat({ metric_id: "score", index: 0.42, category: "moderate" }),
      saturation_by_metric: [],
    } as unknown as MergedBenchmarkSummary
    const card = saturationCard(await renderText(() => import("@/app/embed/eval/signals/[...id]/page")))
    expect(card).toContain("42%")
    expect(card).toContain("Moderate saturation")
  })
})

describe("lifecycle headroom bucket: from the published category", () => {
  const row: LifecycleRow = {
    id: "b",
    rank: 0,
    name: "B",
    href: "/evals/b",
    area: "reasoning",
    totalModels: 50,
    models: [5, 5, 5],
    best: [0.4, 0.5, 0.6],
    passed85: null,
    passed95: null,
    firstMonth: 0,
    status: "In use",
    latestBest: 0.6,
    activity: "active",
  }

  it("buckets by the published is_saturated flag, never by the index value", () => {
    expect(classifyLifecycleHeadroom({ ...row, saturationIndex: 0.75, saturated: true }).bucket).toBe("saturated")
    expect(classifyLifecycleHeadroom({ ...row, saturationIndex: 0.95, saturated: false }).bucket).toBe("moving")
    expect(classifyLifecycleHeadroom({ ...row, saturationIndex: 0.95, saturated: null }).bucket).toBe("moving")
    expect(classifyLifecycleHeadroom({ ...row, saturationIndex: 0.95 }).bucket).toBe("moving")
  })
})
