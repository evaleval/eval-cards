import { readFileSync } from "fs"
import path from "path"
import { fileURLToPath } from "url"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import { ModelCompareContent } from "@/components/model-compare-dialog"
import type { ComparisonIndex } from "@/lib/backend-artifacts"
import type {
  BenchmarkEvaluation,
  EvaluationResult,
  ModelEvaluationSummary,
} from "@/lib/benchmark-schema"
import {
  clearClientDataCache,
  fetchModelSummary,
} from "@/lib/dashboard-data-client"
import {
  buildModelComparisonData,
  formatCompareScore,
  resolveModelSummaryLookupId,
} from "@/lib/model-compare"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

/**
 * Construct a `/api/model-cards-lite` row (`top_scores: []`,
 * `benchmark_names: undefined`, `score_summary: undefined`, matching `getModelCardsLite`).
 */
function makeLiteModelCard(
  overrides: Partial<BenchmarkEvaluationCardData> & {
    id: string
    route_id: string
    model_name: string
    developer: string
  },
): BenchmarkEvaluationCardData {
  return {
    model_id: overrides.id,
    model_key: overrides.id,
    canonical_model_name: overrides.model_name,
    evaluations_count: 18,
    benchmarks_count: 6,
    variant_count: 1,
    tags: ["applied_reasoning", "software_engineering"],
    tag_stats: { applied_reasoning: 3, software_engineering: 2 },
    latest_timestamp: "2026-11-28T00:00:00Z",
    evaluator_count: 2,
    evaluator_names: [],
    source_type_count: 1,
    source_types: ["leaderboard"],
    evidence_count: 18,
    missing_generation_config_count: 2,
    third_party_eval_count: 12,
    independent_verification_ratio: 0.67,
    reproducibility_status: "partial",
    eval_libraries: [],
    latest_source_name: "Artificial Analysis",
    params_billions: null,
    open_weights: false,
    reproducibility_summary: {
      results_total: 18,
      has_reproducibility_gap_count: 2,
      populated_ratio_avg: 0.84,
    },
    top_scores: [],
    source_urls: [],
    detail_urls: [],
    ...overrides,
  }
}

function makeEval(opts: {
  evaluationId: string
  benchmarkId: string
  benchmark: string
  tags: string[]
  primaryCategory?: string
  metricKey: string
  metricLabel: string
  score: number
  unit?: string
  minScore?: number
  maxScore?: number
  lowerIsBetter?: boolean
  isSlice?: boolean
  isLeadMetric?: boolean
  sourceOrg?: string
  sourceUrl?: string
  extraResults?: EvaluationResult[]
}): BenchmarkEvaluation {
  const leadResult: EvaluationResult = {
    evaluation_name: opts.metricLabel,
    display_name: opts.metricLabel,
    canonical_display_name: opts.metricLabel,
    metric_key: opts.metricKey,
    metric_summary_id: `${opts.benchmarkId}%3A${opts.metricKey}`,
    evaluation_timestamp: "2026-11-28T00:00:00Z",
    is_lead_metric: opts.isLeadMetric ?? true,
    is_verified_evaluator: true,
    metric_config: {
      evaluation_description: opts.metricLabel,
      lower_is_better: opts.lowerIsBetter ?? false,
      score_type: "continuous",
      min_score: opts.minScore,
      max_score: opts.maxScore,
      unit: opts.unit,
    },
    score_details: {
      score: opts.score,
    },
  }

  return {
    schema_version: "1.0",
    evaluation_id: opts.evaluationId,
    eval_summary_id: opts.evaluationId,
    retrieved_timestamp: "2026-11-28T00:00:00Z",
    benchmark: opts.benchmark,
    display_name: opts.benchmark,
    canonical_display_name: opts.benchmark,
    derived_tags: opts.tags,
    primary_category: opts.primaryCategory,
    benchmark_id: opts.benchmarkId,
    primary_metric_id: opts.metricKey,
    is_slice: opts.isSlice ?? false,
    source_data: { dataset_name: opts.benchmark },
    source_metadata: {
      source_type: "leaderboard",
      source_organization_name: opts.sourceOrg ?? "Artificial Analysis",
      evaluator_relationship: "third_party",
    },
    source_record_url: opts.sourceUrl ?? "https://example.test/source-record",
    model_info: { name: "Model", id: "org/model" },
    evaluation_results: [leadResult, ...(opts.extraResults ?? [])],
  }
}

function makeSummary(
  card: BenchmarkEvaluationCardData,
  evals: BenchmarkEvaluation[],
): ModelEvaluationSummary {
  const evaluationsByTag: Record<string, BenchmarkEvaluation[]> = {}
  for (const ev of evals) {
    const tags = ev.derived_tags && ev.derived_tags.length > 0 ? ev.derived_tags : ["general"]
    for (const tag of tags) {
      ;(evaluationsByTag[tag] ??= []).push(ev)
    }
  }

  return {
    model_group_id: card.id,
    model_route_id: card.route_id,
    model_family_name: card.model_name,
    raw_model_ids: [card.id],
    model_info: {
      name: card.model_name,
      id: card.id,
      developer: card.developer,
      additional_details: {
        params_billions: card.params_billions ?? undefined,
      },
      model_url: "https://example.test/model-card",
    },
    evaluations_by_tag: evaluationsByTag,
    total_evaluations: evals.length,
    last_updated: card.latest_timestamp,
    tags_covered: Object.keys(evaluationsByTag),
    reproducibility_summary: card.reproducibility_summary,
    variants: [],
  }
}

function buildFourModelFixtures() {
  const gemini = makeLiteModelCard({
    id: "google/gemini-4-neon",
    route_id: "google%2Fgemini-4-neon",
    model_name: "Gemini 4 Neon",
    developer: "Google",
    params_billions: null,
  })
  const astra = makeLiteModelCard({
    id: "openai/gpt-6.2-astra",
    route_id: "openai%2Fgpt-6.2-astra",
    model_name: "GPT-6.2 Astra",
    developer: "OpenAI",
    params_billions: null,
  })
  const sol = makeLiteModelCard({
    id: "openai/gpt-6.2-sol",
    route_id: "openai%2Fgpt-6.2-sol",
    model_name: "GPT-6.2 Sol",
    developer: "OpenAI",
    params_billions: null,
  })
  const hy4 = makeLiteModelCard({
    id: "tencent/hy4-flash",
    route_id: "tencent%2Fhy4-flash",
    model_name: "Hy4 flash",
    developer: "Tencent",
    params_billions: 220,
    open_weights: true,
  })

  const models = [gemini, astra, sol, hy4]

  const summariesByRoute: Record<string, ModelEvaluationSummary> = {
    [gemini.route_id]: makeSummary(gemini, [
      // Shared across all 4 — proportion [0, 1]
      makeEval({
        evaluationId: "aa%2Fgpqa-diamond",
        benchmarkId: "gpqa-diamond",
        benchmark: "GPQA Diamond",
        tags: ["applied_reasoning", "natural_sciences"], // multi-tag to test deduplication
        metricKey: "accuracy",
        metricLabel: "Accuracy",
        score: 0.874,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
      }),
      // Shared across all 4 — AA 0-100 index
      makeEval({
        evaluationId: "aa%2Fartificial-analysis-intelligence-index",
        benchmarkId: "artificial-analysis-intelligence-index",
        benchmark: "Artificial Analysis Intelligence Index",
        tags: ["general"],
        metricKey: "score",
        metricLabel: "Score",
        score: 74.2,
      }),
      // Shared across 2 — MT-Bench 1-10
      makeEval({
        evaluationId: "lmsys%2Fmt-bench",
        benchmarkId: "mt-bench",
        benchmark: "MT-Bench",
        tags: ["general"],
        metricKey: "score",
        metricLabel: "Score",
        score: 9.15,
        minScore: 0,
        maxScore: 1, // bogus EEE default should be overridden to 1–10
      }),
      // Shared across 2 — AA-Omniscience -100..100
      makeEval({
        evaluationId: "aa%2Faa-omniscience-index",
        benchmarkId: "aa-omniscience-index",
        benchmark: "AA-Omniscience Index",
        tags: ["hallucination"],
        metricKey: "score",
        metricLabel: "Score",
        score: 28.5,
      }),
      // Shared across 3 — Unbounded Elo
      makeEval({
        evaluationId: "lmarena%2Fchatbot-arena",
        benchmarkId: "chatbot-arena",
        benchmark: "Chatbot Arena",
        tags: ["general"],
        metricKey: "elo",
        metricLabel: "Elo",
        score: 1452,
        unit: "Elo",
      }),
      // Gemini-only benchmark
      makeEval({
        evaluationId: "swebench%2Fswe-bench-verified",
        benchmarkId: "swe-bench-verified",
        benchmark: "SWE-bench Verified",
        tags: ["agentic", "software_engineering"],
        metricKey: "resolved_rate",
        metricLabel: "Resolved Rate",
        score: 0.728,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
      }),
      // A slice is its own row
      makeEval({
        evaluationId: "aa%2Fgpqa-diamond-physics",
        benchmarkId: "gpqa-diamond-physics",
        benchmark: "GPQA Diamond Physics Slice",
        tags: ["applied_reasoning"],
        metricKey: "accuracy",
        metricLabel: "Accuracy",
        score: 0.91,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
        isSlice: true,
      }),
    ]),
    [astra.route_id]: makeSummary(astra, [
      // Same GPQA Diamond reported by a DIFFERENT source on 0–100 percent scale!
      makeEval({
        evaluationId: "openai%2Fgpqa-diamond",
        benchmarkId: "gpqa-diamond",
        benchmark: "GPQA Diamond",
        tags: ["applied_reasoning"],
        metricKey: "accuracy",
        metricLabel: "Accuracy",
        score: 89.1,
        unit: "percent",
        minScore: 0,
        maxScore: 100,
        sourceOrg: "OpenAI",
      }),
      makeEval({
        evaluationId: "aa%2Fartificial-analysis-intelligence-index",
        benchmarkId: "artificial-analysis-intelligence-index",
        benchmark: "Artificial Analysis Intelligence Index",
        tags: ["general"],
        metricKey: "score",
        metricLabel: "Score",
        score: 76.8,
      }),
      makeEval({
        evaluationId: "lmsys%2Fmt-bench",
        benchmarkId: "mt-bench",
        benchmark: "MT-Bench",
        tags: ["general"],
        metricKey: "score",
        metricLabel: "Score",
        score: 9.3,
      }),
      makeEval({
        evaluationId: "aa%2Faa-omniscience-index",
        benchmarkId: "aa-omniscience-index",
        benchmark: "AA-Omniscience Index",
        tags: ["hallucination"],
        metricKey: "score",
        metricLabel: "Score",
        score: -12.4,
      }),
      makeEval({
        evaluationId: "lmarena%2Fchatbot-arena",
        benchmarkId: "chatbot-arena",
        benchmark: "Chatbot Arena",
        tags: ["general"],
        metricKey: "elo",
        metricLabel: "Elo",
        score: 1468,
        unit: "Elo",
      }),
    ]),
    [sol.route_id]: makeSummary(sol, [
      makeEval({
        evaluationId: "aa%2Fgpqa-diamond",
        benchmarkId: "gpqa-diamond",
        benchmark: "GPQA Diamond",
        tags: ["applied_reasoning"],
        metricKey: "accuracy",
        metricLabel: "Accuracy",
        score: 0.812,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
      }),
      makeEval({
        evaluationId: "aa%2Fartificial-analysis-intelligence-index",
        benchmarkId: "artificial-analysis-intelligence-index",
        benchmark: "Artificial Analysis Intelligence Index",
        tags: ["general"],
        metricKey: "score",
        metricLabel: "Score",
        score: 69.5,
      }),
      makeEval({
        evaluationId: "lmarena%2Fchatbot-arena",
        benchmarkId: "chatbot-arena",
        benchmark: "Chatbot Arena",
        tags: ["general"],
        metricKey: "elo",
        metricLabel: "Elo",
        score: 1410,
        unit: "Elo",
      }),
    ]),
    [hy4.route_id]: makeSummary(hy4, [
      makeEval({
        evaluationId: "aa%2Fgpqa-diamond",
        benchmarkId: "gpqa-diamond",
        benchmark: "GPQA Diamond",
        tags: ["applied_reasoning"],
        metricKey: "accuracy",
        metricLabel: "Accuracy",
        score: 0.785,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
      }),
      makeEval({
        evaluationId: "aa%2Fartificial-analysis-intelligence-index",
        benchmarkId: "artificial-analysis-intelligence-index",
        benchmark: "Artificial Analysis Intelligence Index",
        tags: ["general"],
        metricKey: "score",
        metricLabel: "Score",
        score: 64.0,
      }),
    ]),
  }

  const summariesById: Record<string, ModelEvaluationSummary> = Object.fromEntries(
    models.map((m) => [m.id, summariesByRoute[m.route_id]]),
  )

  return { models, summariesByRoute, summariesById, gemini, astra, sol, hy4 }
}

describe("lib/model-compare — canonical ID resolution, scale formatting, and data shaping", () => {
  it("resolves canonical lookup IDs for grouped and flat rows in priority order", () => {
    expect(
      resolveModelSummaryLookupId({
        id: "google/gemini-4-neon",
        model_key: "google/gemini-4-neon",
        route_id: "google%2Fgemini-4-neon",
        model_id: "gemini-4-neon",
      }),
    ).toBe("google%2Fgemini-4-neon")

    expect(
      resolveModelSummaryLookupId({
        id: "tencent/hy4-flash",
        model_key: "tencent/hy4-flash",
        route_id: "",
        model_id: "hy4-flash",
      }),
    ).toBe("tencent/hy4-flash")

    expect(
      resolveModelSummaryLookupId({
        id: "fallback-id",
        route_id: "",
        model_id: "",
      }),
    ).toBe("fallback-id")
  })

  it("formats scores accurately across %, 0–100 AA indices, 1–10 rubrics, -100–100 signed indices, and unbounded Elo", () => {
    expect(
      formatCompareScore({
        score: 0.874,
        benchmarkId: "gpqa-diamond",
        metricId: "accuracy",
        unit: "proportion",
        declaredMin: 0,
        declaredMax: 1,
      }).formatted,
    ).toBe("87.4%")

    expect(
      formatCompareScore({
        score: 89.1,
        benchmarkId: "gpqa-diamond",
        metricId: "accuracy",
        unit: "percent",
        declaredMin: 0,
        declaredMax: 100,
      }).formatted,
    ).toBe("89.1%")

    const aaIndex = formatCompareScore({
      score: 74.2,
      benchmarkId: "artificial-analysis-intelligence-index",
      metricId: "score",
    })
    expect(aaIndex.formatted).toBe("74.2")
    expect(aaIndex.scale?.label).toBe("0–100")

    const mtBench = formatCompareScore({
      score: 9.15,
      benchmarkId: "mt-bench",
      metricId: "score",
      declaredMin: 0,
      declaredMax: 1, // bogus default must be overridden
    })
    expect(mtBench.formatted).toBe("9.15")
    expect(mtBench.scale?.label).toBe("1–10")

    const omniscience = formatCompareScore({
      score: -12.4,
      benchmarkId: "aa-omniscience-index",
      metricId: "score",
    })
    expect(omniscience.formatted).toBe("-12.4")
    expect(omniscience.scale?.label).toBe("-100–100")

    const elo = formatCompareScore({
      score: 1468,
      benchmarkId: "chatbot-arena",
      metricId: "elo",
      unit: "Elo",
    })
    expect(elo.formatted).toBe("1468 Elo")
    expect(elo.scale?.kind).toBe("unbounded")

    // Guard against corrupt unit="proportion" on an already 0–100 percentage score
    expect(
      formatCompareScore({
        score: 87.4,
        benchmarkId: "unknown-bench",
        metricId: "accuracy",
        unit: "proportion",
      }).formatted,
    ).toBe("87.4%")
  })

  it("builds populated surfaced & shared benchmarks across 2 and 4 models, harmonizing cross-source scales, slices on their own rows", () => {
    const { models, summariesById, gemini, astra } = buildFourModelFixtures()

    // 2-model comparison
    const twoModelResult = buildModelComparisonData([gemini, astra], summariesById)
    expect(twoModelResult.rows).toHaveLength(7)
    expect(twoModelResult.sharedCount).toBe(5)

    // 4-model comparison (lite rows with empty top_scores -> populated from summaries)
    const result = buildModelComparisonData(models, summariesById)

    // 6 distinct top-level benchmarks and the slice (multi-tag deduplicated)
    expect(result.rows).toHaveLength(7)
    const slice = result.rows.find((r) => r.benchmark === "GPQA Diamond Physics Slice")!
    expect(slice.benchmarkKey).toBe("gpqa-diamond-physics")
    expect(slice.values[gemini.id].formatted).toBe("91.0%")
    // GPQA Diamond + AA Intelligence Index are shared across all 4 models
    expect(result.sharedCount).toBe(2)

    const gpqa = result.rows.find((r) => r.benchmark === "GPQA Diamond")!
    expect(gpqa).toBeDefined()
    expect(gpqa.coverageCount).toBe(4)
    expect(gpqa.values[gemini.id].formatted).toBe("87.4%")
    expect(gpqa.values[astra.id].formatted).toBe("89.1%")
    expect(gpqa.bestModelIds).toEqual([astra.id])

    const aaRow = result.rows.find((r) => r.benchmark === "Artificial Analysis Intelligence Index")!
    expect(aaRow).toBeDefined()
    expect(aaRow.coverageCount).toBe(4)
    expect(aaRow.scaleLabel).toBe("0–100")
    expect(aaRow.values[gemini.id].formatted).toBe("74.2")
    expect(aaRow.values[astra.id].formatted).toBe("76.8")
    expect(aaRow.bestModelIds).toEqual([astra.id])

    const mtRow = result.rows.find((r) => r.benchmark === "MT-Bench")!
    expect(mtRow.scaleLabel).toBe("1–10")
    expect(mtRow.values[gemini.id].formatted).toBe("9.15")

    const omniRow = result.rows.find((r) => r.benchmark === "AA-Omniscience Index")!
    expect(omniRow.scaleLabel).toBe("-100–100")
    expect(omniRow.values[astra.id].formatted).toBe("-12.4")

    const arenaRow = result.rows.find((r) => r.benchmark === "Chatbot Arena")!
    expect(arenaRow.scaleLabel).toBe("unbounded (Elo)")
    expect(arenaRow.values[astra.id].formatted).toBe("1468 Elo")
    expect(arenaRow.bestModelIds).toEqual([astra.id])

    // Dive deeper context never falls back to "Not summarized"
    const geminiCtx = result.contextByModelId[gemini.id]
    expect(geminiCtx.coveredBenchmarkNames).toContain("GPQA Diamond")
    expect(geminiCtx.coveredBenchmarkNames).toContain("SWE-bench Verified")
    // The range includes the physics slice (0.91), now a row of its own.
    expect(geminiCtx.scoreSummaryLabel).toContain("72.8% – 91.0%")
    expect(geminiCtx.scoreSummaryLabel).toContain("index/unbounded")
    expect(geminiCtx.reproducibilityDisclosurePct).toBe(84)

    const hy4Ctx = result.contextByModelId["tencent/hy4-flash"]
    expect(hy4Ctx.paramsLabel).toBe("220B")
  })

  it("files each benchmark under the section of its published primary category", () => {
    const card = makeLiteModelCard({
      id: "org/model",
      route_id: "org%2Fmodel",
      model_name: "Model",
      developer: "Org",
    })
    const reading = (benchmarkId: string, benchmark: string, primaryCategory?: string) =>
      makeEval({
        evaluationId: `src%2F${benchmarkId}`,
        benchmarkId,
        benchmark,
        tags: ["agentic"],
        primaryCategory,
        metricKey: "score",
        metricLabel: "Score",
        score: 0.5,
        minScore: 0,
        maxScore: 1,
      })
    const result = buildModelComparisonData([card], {
      [card.id]: makeSummary(card, [
        // Named like an agent benchmark, published as code.
        reading("swe-agent-bench", "SWE Agent Bench", "software_engineering"),
        reading("tau-bench", "tau-bench", "agentic"),
        reading("legal-eval", "Legal Eval", "law"),
        // A snapshot that publishes no category.
        reading("older-eval", "Agent Arena", undefined),
      ]),
    })
    const sectionOf = (key: string) => result.rows.find((r) => r.benchmarkKey === key)?.section
    expect(sectionOf("swe-agent-bench")).toBe("Code")
    expect(sectionOf("tau-bench")).toBe("Agentic")
    expect(sectionOf("legal-eval")).toBe("Other")
    expect(sectionOf("older-eval")).toBe("General")
  })

  it("highlights the LOWEST score on lower-is-better metrics", () => {
    const m1 = makeLiteModelCard({
      id: "org/m1",
      route_id: "org%2Fm1",
      model_name: "Model A",
      developer: "OpenAI",
    })
    const m2 = makeLiteModelCard({
      id: "org/m2",
      route_id: "org%2Fm2",
      model_name: "Model B",
      developer: "Google",
    })
    const s1 = makeSummary(m1, [
      makeEval({
        evaluationId: "bench%2Fhallucination-rate",
        benchmarkId: "hallucination-rate",
        benchmark: "Hallucination Rate",
        tags: ["hallucination"],
        metricKey: "hallucination_rate",
        metricLabel: "Hallucination Rate",
        score: 0.12,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
        lowerIsBetter: true,
      }),
    ])
    const s2 = makeSummary(m2, [
      makeEval({
        evaluationId: "bench%2Fhallucination-rate",
        benchmarkId: "hallucination-rate",
        benchmark: "Hallucination Rate",
        tags: ["hallucination"],
        metricKey: "hallucination_rate",
        metricLabel: "Hallucination Rate",
        score: 0.04,
        unit: "proportion",
        minScore: 0,
        maxScore: 1,
        lowerIsBetter: true,
      }),
    ])

    const result = buildModelComparisonData([m1, m2], { [m1.id]: s1, [m2.id]: s2 })
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].lowerIsBetter).toBe(true)
    expect(result.rows[0].scaleLabel).toContain("lower is better")
    expect(result.rows[0].bestModelIds).toEqual([m2.id])
  })
})

// Readings pinned from a snapshot built from registry and backend main
// (2026-12-05T00-00-00Z): three models on MMLU-Pro,
// OR-Bench and one AIR-Bench 2024 slice, with each model's comparison index
// slice. A cell on a merged board leads with the model's cell on that board,
// and slices are rows of their own.
describe("lib/model-compare — which reading leads a cell, and slices", () => {
  const fixture = JSON.parse(
    readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/compare-lead/readings.json"), "utf8"),
  ) as {
    readings: Record<string, BenchmarkEvaluation[]>
    comparison: Record<string, ComparisonIndex>
    published: Array<{ model_route_id: string; benchmark_id: string; metric_id: string; score: number }>
    comparison_scores: Array<{ model_route_id: string; benchmark_id: string; metric_summary_id: string; score: number }>
  }
  const ids = Object.keys(fixture.readings)
  const cards = ids.map((id) => makeLiteModelCard({ id, route_id: id, model_name: id, developer: "Meta" }))
  const summaries = Object.fromEntries(cards.map((card) => [card.id, makeSummary(card, fixture.readings[card.id])]))
  const compare = (comparison?: Record<string, ComparisonIndex | null>) =>
    buildModelComparisonData(cards, summaries, comparison)
  const cellAt = (result: ReturnType<typeof compare>, id: string, benchmarkId: string, metricId: string) => {
    const rows = result.rows.filter((r) => r.benchmarkKey === benchmarkId && r.metricKey === metricId)
    expect(rows).toHaveLength(1)
    return rows[0].values[id]
  }

  it("leads each merged-board cell with the model's cell on that board, with the comparison index loaded or absent", () => {
    expect(fixture.comparison_scores.length).toBeGreaterThanOrEqual(6)
    const loaded = compare(fixture.comparison)
    const failed = compare(Object.fromEntries(ids.map((id) => [id, null])))
    const absent = compare()
    for (const cell of fixture.comparison_scores) {
      const metricId = decodeURIComponent(cell.metric_summary_id).split(":")[1]
      for (const result of [loaded, failed, absent]) {
        expect(cellAt(result, cell.model_route_id, cell.benchmark_id, metricId).score).toBe(cell.score)
      }
    }
  })

  it("puts each model's reading of a slice on one row that names the parent", () => {
    const slice = "air-bench-2024-17-adult-content"
    const ev = Object.values(fixture.readings).flat().find((e) => e.benchmark_id === slice)!
    expect(ev.is_slice).toBe(true)
    const result = compare(fixture.comparison)
    const rows = result.rows.filter((r) => r.benchmarkKey === slice)
    expect(rows).toHaveLength(1)
    // The label's case comes from the name styler.
    expect(rows[0].benchmark.toLowerCase()).toBe(`${ev.parent_benchmark_display_name} / ${ev.display_name}`.toLowerCase())
    const holders = fixture.published.filter((p) => p.benchmark_id === slice)
    expect(holders.length).toBeGreaterThanOrEqual(2)
    for (const p of holders) expect(rows[0].values[p.model_route_id].score).toBe(p.score)
  })
})

// Readings pinned from a real snapshot: MBPP and MBPP+ are two benchmarks,
// and LongBench's 2WikiMQA and MuSiQue subsets share a metric name. Each
// must get its own row, holding its own published score.
describe("lib/model-compare — one row per published benchmark and metric", () => {
  const fixture = JSON.parse(
    readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/compare-identity/readings.json"),
      "utf8",
    ),
  ) as {
    readings: Record<string, BenchmarkEvaluation[]>
    published: Array<{ model_route_id: string; benchmark_id: string; metric_id: string; score: number }>
  }
  const llama70 = "meta-llama%2FLlama-3.3-70B-Instruct"
  const llama8 = "meta-llama%2FLlama-3.1-8B-Instruct"
  const qwen = "Qwen%2FQwen2.5-7B-Instruct"
  const wiki = "LongBench / 2WikiMQA / Vanilla LLM / Substring exact match"
  const musique = "LongBench / MuSiQue / Vanilla LLM / Substring exact match"
  const cards = Object.fromEntries(
    [llama70, llama8, qwen].map((id) => [
      id,
      makeLiteModelCard({ id, route_id: id, model_name: id, developer: "Meta" }),
    ]),
  )
  const summaries = Object.fromEntries(
    Object.values(cards).map((card) => [card.id, makeSummary(card, fixture.readings[card.id])]),
  )
  const compare = (...ids: string[]) =>
    buildModelComparisonData(
      ids.map((id) => cards[id]),
      summaries,
    )
  // The expected number for a model, benchmark id and metric id is the
  // one eval_results_view publishes (the fixture's `published`).
  const publishedScore = (id: string, benchmarkId: string, metricId: string) => {
    const scores = fixture.published
      .filter((p) => p.model_route_id === id && p.benchmark_id === benchmarkId && p.metric_id === metricId)
      .map((p) => p.score)
    expect(scores).toHaveLength(1)
    return scores[0]
  }
  // Rows are found the way a reader finds them: by the label shown.
  const rowLabelled = (result: ReturnType<typeof compare>, match: (benchmark: string) => boolean, metric: string) => {
    const rows = result.rows.filter((r) => match(r.benchmark) && r.metric === metric)
    expect(rows).toHaveLength(1)
    return rows[0]
  }

  it("shows each cell's published score under that reading's own benchmark and metric", () => {
    const result = compare(llama70, llama8, qwen)
    for (const row of result.rows) {
      for (const [id, cell] of Object.entries(row.values)) {
        const scores = fixture.published
          .filter((p) => p.model_route_id === id && p.benchmark_id === row.benchmarkKey && p.metric_id === row.metricKey)
          .map((p) => p.score)
        expect(scores).toContain(cell.score)
        expect([cell.benchmark, cell.metric]).toEqual([row.benchmark, row.metric])
      }
    }
    const publishedPairs = new Set(fixture.published.map((p) => JSON.stringify([p.benchmark_id, p.metric_id])))
    expect(new Set(result.rows.map((r) => JSON.stringify([r.benchmarkKey, r.metricKey])))).toEqual(publishedPairs)
  })

  it("shows MBPP+'s own score under MBPP+, and MBPP's under MBPP", () => {
    for (const result of [compare(llama70), compare(llama70, llama8, qwen)]) {
      const plus = rowLabelled(result, (b) => b === "MBPP+", "Accuracy")
      expect(plus.values[llama70].score).toBe(publishedScore(llama70, "mbpp-plus", "accuracy"))
      expect([plus.benchmarkKey, plus.metricKey]).toEqual(["mbpp-plus", "accuracy"])
      const mbpp = rowLabelled(result, (b) => b === "MBPP", "Accuracy")
      expect(mbpp.values[llama70].score).toBe(publishedScore(llama70, "mbpp", "accuracy"))
      expect([mbpp.benchmarkKey, mbpp.metricKey]).toEqual(["mbpp", "accuracy"])
    }
  })

  it("shows each LongBench subset's own score under its own name", () => {
    const subset = (name: string) => (b: string) => b.includes(name) && /substring exact match/i.test(b)
    for (const ids of [[llama8, qwen], [llama8], [qwen]]) {
      const result = compare(...ids)
      const wikiRow = rowLabelled(result, subset("2WikiMQA"), "Score")
      for (const id of ids) expect(wikiRow.values[id].score).toBe(publishedScore(id, wiki, "score"))
      const musiqueRow = rowLabelled(result, subset("MuSiQue"), "Score")
      for (const id of ids) expect(musiqueRow.values[id].score).toBe(publishedScore(id, musique, "score"))
      expect([wikiRow.benchmarkKey, musiqueRow.benchmarkKey]).toEqual([wiki, musique])
    }
  })
})

describe("ModelCompareContent — rendered benchmark table, Show shared only, Dive deeper, loading, and error states", () => {
  it("renders populated surfaced & shared benchmarks, canonical scales, and lab logos for 4 models", () => {
    const { models, summariesById } = buildFourModelFixtures()

    const html = renderToStaticMarkup(
      createElement(ModelCompareContent, {
        models,
        summariesByModelId: summariesById,
        loadingModelIds: [],
        failedModels: [],
        sharedOnly: false,
        onSharedOnlyChange: () => {},
        diveDeeperOpen: false,
        onDiveDeeperOpenChange: () => {},
        onRetry: () => {},
        standalone: true,
      }),
    )

    expect(html).toContain("Compare Selected Models")
    expect(html).toContain("7 surfaced benchmarks")
    expect(html).toContain("2 shared across all selected models")
    expect(html).not.toContain("0 surfaced benchmarks")
    expect(html).toContain("GPQA Diamond")
    expect(html).toContain("87.4%")
    expect(html).toContain("89.1%")
    expect(html).toContain("Artificial Analysis Intelligence Index")
    expect(html).toContain("74.2")
    expect(html).toContain("76.8")
    expect(html).toContain("MT-Bench")
    expect(html).toContain("9.15")
    expect(html).toContain("AA-Omniscience Index")
    expect(html).toContain("-12.4")
    expect(html).toContain("Chatbot Arena")
    expect(html).toContain("1468 Elo")
    expect(html).toContain("SWE-bench Verified")
    // Lab logos rendered beside developer names
    expect(html.match(/class="lab-logo/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
  })

  it("filters cleanly to shared benchmarks when Show shared only is active", () => {
    const { models, summariesById } = buildFourModelFixtures()

    const html = renderToStaticMarkup(
      createElement(ModelCompareContent, {
        models,
        summariesByModelId: summariesById,
        loadingModelIds: [],
        failedModels: [],
        sharedOnly: true,
        onSharedOnlyChange: () => {},
        diveDeeperOpen: false,
        onDiveDeeperOpenChange: () => {},
        onRetry: () => {},
        standalone: true,
      }),
    )

    expect(html).toContain("Showing shared only (2)")
    expect(html).toContain("GPQA Diamond")
    expect(html).toContain("Artificial Analysis Intelligence Index")
    expect(html).not.toContain("SWE-bench Verified")
    expect(html).not.toContain("Chatbot Arena")
    expect(html).not.toContain("MT-Bench")
  })

  it("renders Dive deeper coverage and score-summary context accurately when expanded", () => {
    const { models, summariesById } = buildFourModelFixtures()

    const html = renderToStaticMarkup(
      createElement(ModelCompareContent, {
        models,
        summariesByModelId: summariesById,
        loadingModelIds: [],
        failedModels: [],
        sharedOnly: false,
        onSharedOnlyChange: () => {},
        diveDeeperOpen: true,
        onDiveDeeperOpenChange: () => {},
        onRetry: () => {},
        standalone: true,
      }),
    )

    expect(html).toContain("Show coverage and score-summary context")
    expect(html).toContain("Parameter range")
    expect(html).toContain("220B")
    expect(html).toContain("Benchmark coverage")
    expect(html).toContain("Score range")
    expect(html).toContain("72.8% – 91.0%")
    expect(html).not.toContain("Not summarized")
    expect(html).toContain("on average 84% of setup items that apply disclosed")
  })

  it("renders loading skeleton while initial summaries are in flight and error banner on partial failure", () => {
    const { models, summariesById, hy4 } = buildFourModelFixtures()

    const loadingHtml = renderToStaticMarkup(
      createElement(ModelCompareContent, {
        models,
        summariesByModelId: {},
        loadingModelIds: models.map((m) => m.id),
        failedModels: [],
        sharedOnly: false,
        onSharedOnlyChange: () => {},
        diveDeeperOpen: false,
        onDiveDeeperOpenChange: () => {},
        onRetry: () => {},
        standalone: true,
      }),
    )
    expect(loadingHtml).toContain("Loading 4 models")
    expect(loadingHtml).toContain("Loading benchmark coverage across 4 selected models")
    expect(loadingHtml).not.toContain("0 surfaced benchmarks")

    const partialSummaries = { ...summariesById }
    delete partialSummaries[hy4.id]
    const errorHtml = renderToStaticMarkup(
      createElement(ModelCompareContent, {
        models,
        summariesByModelId: partialSummaries,
        loadingModelIds: [],
        failedModels: [{ id: hy4.id, name: hy4.model_name, message: "Request failed: 500" }],
        sharedOnly: false,
        onSharedOnlyChange: () => {},
        diveDeeperOpen: false,
        onDiveDeeperOpenChange: () => {},
        onRetry: () => {},
        standalone: true,
      }),
    )
    expect(errorHtml).toContain('role="alert"')
    expect(errorHtml).toContain("Hy4 flash")
    expect(errorHtml).toContain("Retry")
    // Remaining 3 models still render populated benchmarks
    expect(errorHtml).toContain("GPQA Diamond")
    expect(errorHtml).toContain("89.1%")
  })
})

describe("fetchModelSummary — on-demand parallel fetching, client cache reuse, and AbortController cleanup", () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    clearClientDataCache()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it("fetches /api/model-summary?id=<encodedId> in parallel, caches resolved summaries, and supports AbortSignal", async () => {
    const { models, summariesByRoute } = buildFourModelFixtures()
    const requestedUrls: string[] = []

    globalThis.fetch = vi.fn().mockImplementation(async (input: string) => {
      requestedUrls.push(input)
      const url = new URL(input, "http://localhost")
      const id = url.searchParams.get("id") ?? ""
      const payload = summariesByRoute[id]
      if (!payload) {
        return new Response(JSON.stringify({ error: "Not found" }), { status: 404 })
      }
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }) as unknown as typeof fetch

    const controller = new AbortController()
    const fetched = await Promise.all(
      models.map((m) =>
        fetchModelSummary(resolveModelSummaryLookupId(m), { signal: controller.signal }),
      ),
    )

    expect(requestedUrls).toHaveLength(4)
    expect(requestedUrls.every((u) => u.startsWith("/api/model-summary?id="))).toBe(true)
    expect(fetched).toHaveLength(4)

    // Subsequent modal reopen hits client cache with 0 additional network calls
    const cached = await Promise.all(
      models.map((m) =>
        fetchModelSummary(resolveModelSummaryLookupId(m), { signal: new AbortController().signal }),
      ),
    )
    expect(requestedUrls).toHaveLength(4)
    expect(cached[0].model_route_id).toBe("google%2Fgemini-4-neon")
  })

  it("aborts in-flight fetchModelSummary requests cleanly when AbortController aborts", async () => {
    const signals: AbortSignal[] = []
    globalThis.fetch = vi.fn().mockImplementation(
      (_input: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal
          if (signal) {
            signals.push(signal)
            signal.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"))
            })
          }
        }),
    ) as unknown as typeof fetch

    const controller = new AbortController()
    const pending = fetchModelSummary("google%2Fgemini-4-neon", { signal: controller.signal })
    expect(signals).toHaveLength(1)
    expect(signals[0].aborted).toBe(false)

    controller.abort()
    expect(signals[0].aborted).toBe(true)
    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  })
})
