/**
 * Focused regression suite for curated collection & study baseline features:
 *   - SNAPSHOT_URL-wins matrix resolution + snapshot_id mismatch fallback
 *   - Generic collections.json caution_banner, organizations[] role lockup,
 *     and 404-safe /evaluators link gating
 *   - Proportion/% adaptive formatting, unclamped uncertainty sublines,
 *     item-clustered population denominators, and tri-state lower_is_better: null
 *   - MultiMetricLeaderboard live pivot + study chrome + active-metric <SliceSelector>
 *   - Study panels (OutcomeBreakdownPlot, ApiFilterSensitivityCard, PopulationContextCard,
 *     embed study-panel URL builder) & Frontier gate (N < 4)
 *   - Native EvalCards CollectionOverview (`/collections/[id]`)
 */

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", async () => ({
  ...(await import("./next-navigation-stub")),
}))

import {
  buildCollectionAttachment,
  buildPopulationContext,
  buildScaffoldContext,
  normalizeCollectionOrganizations,
  resolveCollectionCautionBanner,
  UK_AISI_COLLECTION_ID,
  type CollectionContextEntry,
  type CollectionOverviewPayload,
} from "@/lib/collections"
import {
  normalizeSnapshotId,
  pooledFactScoreSql,
  winsJudgePick,
} from "@/lib/eval-matrix-sql.mjs"
import {
  type BenchmarkEvalSummary,
  type ModelResultForBenchmark,
} from "@/lib/eval-processing"
import { applyMetricScaleToConfig } from "@/lib/metric-scales"
import {
  formatMetricScore,
  formatPopulationSubline,
  formatProportionAsPercent,
  formatUncertaintySubline,
} from "@/lib/score-format"
import {
  pivotMultiMetricLeaderboardRows,
  validateEvalMatricesSnapshot,
} from "@/lib/view-data"
import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { CollectionOverview } from "@/components/collection-overview"
import {
  ApiFilterSensitivityCard,
  OutcomeBreakdownPlot,
  PopulationContextCard,
} from "@/components/collection-panels"
import { buildEvalStudyPanelEmbedPath } from "@/components/embed-button"
import { EvalDetail } from "@/components/eval-detail"
import { ScoreDistribution } from "@/components/score-distribution"

describe("SNAPSHOT_URL priority & snapshot_id validation", () => {
  it("prefers explicit SNAPSHOT_URL over local warehouse directory", async () => {
    const { resolveMatrixWarehouseSource } = await import(
      "../scripts/build-eval-matrices.mjs"
    )
    const remote = await resolveMatrixWarehouseSource({
      snapshotUrl: "file:///tmp/gated-local-snapshot/",
      warehouseDir: "/should/not/be/checked",
      checkAccess: async () => {
        throw new Error("should not probe local warehouse when SNAPSHOT_URL is set")
      },
    })
    expect(remote).toEqual({
      base: "file:///tmp/gated-local-snapshot",
      useRemote: true,
    })

    const local = await resolveMatrixWarehouseSource({
      snapshotUrl: "",
      warehouseDir: "/tmp/local-warehouse",
      checkAccess: async () => undefined,
    })
    expect(local).toEqual({
      base: "/tmp/local-warehouse",
      useRemote: false,
    })
  })

  it("rejects baked eval-matrices.json when snapshot_id mismatches active snapshot", () => {
    const baked = {
      snapshot_id: "2026-08-23T00-00-00Z",
      evals: { "a%2Fb": { leaderboard_rows: [], subtask_metrics: [] } },
    }
    expect(validateEvalMatricesSnapshot(baked, "2026-10-26T00-00-00Z")).toBeNull()
    expect(validateEvalMatricesSnapshot(baked, "2026-08-23T00-00-00Z")).toBe(baked.evals)
    expect(validateEvalMatricesSnapshot(baked, null)).toBe(baked.evals)
  })
})

describe("Generic collections.json caution_banner & organizations[]", () => {
  it("uses collection caution_banner and never leaks AISI inference-budget copy to other studies", () => {
    const studyBanner = resolveCollectionCautionBanner({
      collection_id: "curated-safety-study",
      caution_banner: "Models were evaluated via raw APIs without consumer app guardrails.",
    })
    expect(studyBanner).toContain("raw APIs")
    expect(studyBanner).not.toContain("inference budgets")

    const otherWithoutBanner = resolveCollectionCautionBanner({
      collection_id: "some-future-study",
      caution_banner: undefined,
    })
    expect(otherWithoutBanner).toBeNull()

    const aisiFallback = resolveCollectionCautionBanner({
      collection_id: UK_AISI_COLLECTION_ID,
      caution_banner: undefined,
    })
    expect(aisiFallback).toContain("larger inference budgets")
  })

  it("normalizes organizations[] and propagates resource_label & has_overview on attachment", () => {
    const orgs = normalizeCollectionOrganizations([
      { org_id: "study-commissioner", role: "commissioner", display_name: "Study Commissioner", primary: true },
      { org_id: "eval-lab-a", role: "evaluator", display_name: "Eval Lab A" },
      { org_id: "eval-lab-b", role: "evaluator", display_name: "Eval Lab B" },
    ])
    expect(orgs).toHaveLength(3)
    const attachment = buildCollectionAttachment(
      "curated-safety-study",
      {
        curated: true,
        display_name: "Curated Safety Study",
        url: "https://example.org/report",
        resource_label: "report",
        caution_banner: "Evaluated via developer APIs.",
        organizations: orgs,
        overview_groups: [{ id: "s1", number: 1, title: "Scenario 1", evaluations: [] }],
      },
      "mask",
      [],
    )
    expect(attachment?.resource_label).toBe("report")
    expect(attachment?.caution_banner).toBe("Evaluated via developer APIs.")
    expect(attachment?.has_overview).toBe(true)
    expect(attachment?.organizations).toHaveLength(3)
  })
})

describe("Proportion/% formatting, unclamped uncertainty, and population sublines", () => {
  it("formats proportions consistently as % with adaptive precision", () => {
    expect(formatProportionAsPercent(0.0042)).toBe("0.42%")
    expect(formatProportionAsPercent(0.045)).toBe("4.5%")
    expect(formatProportionAsPercent(0.482)).toBe("48.2%")
    expect(formatProportionAsPercent(0)).toBe("0%")
    expect(formatProportionAsPercent(1)).toBe("100.0%")
    expect(formatMetricScore(0.0075, "proportion")).toBe("0.75%")
    expect(formatMetricScore(4.25, "score", { scaleFractionToPercent: false })).toBe("4.25")
  })

  it("keeps unclamped negative lower bounds in uncertainty sublines", () => {
    expect(
      formatUncertaintySubline(
        { confidence_interval: { lower: -0.5, upper: 5.5 } },
        "points",
      ),
    ).toBe("[-0.50, 5.50]")
    expect(
      formatUncertaintySubline(
        { standard_error: 0.015 },
        "proportion",
      ),
    ).toBe("± 1.5%")
  })

  it("formats item-clustered and conditional population sublines cleanly", () => {
    expect(
      formatPopulationSubline({
        population: { conditioning_label: "20/200 engaged" },
      }),
    ).toBe("20/200 engaged")
    expect(
      formatPopulationSubline({
        population: {
          n_engaged: 20,
          n_total: 200,
          conditioned_on: "engaged",
        },
      }),
    ).toBe("20/200 engaged")
    expect(
      formatPopulationSubline({
        population: {
          n_scored: 15,
          n_total: 1500,
          conditioned_on: "ep",
          cluster_n: 150,
          cluster_unit: "items",
        },
      }),
    ).toBe("15/1,500 ep · 150 items")
  })
})

describe("Live multi-metric pivot & MultiMetricLeaderboard study chrome", () => {
  it("carries protocol arms, SE/CI, population, and lower_is_better: null through live pivot", () => {
    const makeRes = (
      route: string,
      name: string,
      dev: string,
      score: number,
      opts: Partial<ModelResultForBenchmark> = {},
    ): ModelResultForBenchmark => ({
      model_info: { id: route, name, developer: dev },
      model_route_id: route,
      score,
      score_details: {
        score,
        standard_error: 0.015,
        confidence_interval: { lower: score - 0.02, upper: score + 0.02 },
        population: { conditioning_label: "20/200 engaged" },
      } as ModelResultForBenchmark["score_details"],
      evaluation_timestamp: "2026-10-20",
      source_metadata: {
        source_name: "Eval Lab A",
        source_type: "evaluation_run",
        source_organization_name: "Eval Lab A",
        evaluator_relationship: "third_party",
      },
      source_data: { dataset_name: "SyntheticBench", source_type: "evaluation_run" },
      result: {
        evaluation_name: "SyntheticBench",
        evaluation_timestamp: "2026-10-20",
        source_data: { dataset_name: "SyntheticBench", source_type: "evaluation_run" },
        metric_config: {
          evaluation_description: "",
          score_type: "continuous",
          lower_is_better: true,
          unit: "proportion",
        },
        score_details: { score },
      },
      ...opts,
    })

    const alphaMain = makeRes("acme%2Fmodel-alpha", "Model Alpha", "Acme", 0.05, {
      is_headline: true,
      protocol_condition: JSON.stringify({ run: "main" }),
    })
    const alphaStab = makeRes("acme%2Fmodel-alpha", "Model Alpha", "Acme", 0.06, {
      is_headline: false,
      protocol_condition: JSON.stringify({ run: "stability" }),
    })
    const baseMap = new Map([["acme%2Fmodel-alpha", alphaMain]])

    const pivoted = pivotMultiMetricLeaderboardRows(
      [{ column_key: "engagement-rate", metric_id: "engagement-rate", lower_is_better: true }],
      [alphaMain, alphaStab],
      [
        { metric_id: "engagement-rate", metric_summary_id: "syn:engagement-rate", score: 0.05 },
        { metric_id: "engagement-rate", metric_summary_id: "syn:engagement-rate", score: 0.06 },
      ],
      baseMap,
    )
    expect(pivoted).toHaveLength(1)
    expect(pivoted[0].values["engagement-rate"]).toBeCloseTo(0.05)
    expect(pivoted[0].protocol_condition_by_metric?.["engagement-rate"]).toContain("main")
    expect(pivoted[0].protocol_alternates_by_metric?.["engagement-rate"]).toHaveLength(1)
    expect(pivoted[0].score_details_by_metric?.["engagement-rate"]?.population?.conditioning_label).toBe("20/200 engaged")
  })

  it("renders <SliceSelector>, study caution banner, neutral lower_is_better: null, and conditioning sublines in MultiMetricLeaderboard", () => {
    const summary: BenchmarkEvalSummary = {
      evaluation_id: "curated-safety-study%2Fsynthetic-rubric",
      evaluation_name: "Synthetic Rubric",
      canonical_display_name: "Synthetic Rubric",
      composite_benchmark_key: "curated-safety-study",
      composite_benchmark_name: "Curated Safety Study",
      primary_metric_id: "rubric-score",
      metric_config: {
        evaluation_description: "Directionless scale",
        score_type: "continuous",
        lower_is_better: null,
        unit: "score",
        min_score: 1,
        max_score: 5,
      },
      model_results: [],
      models_count: 3,
      evaluator_names: ["Study Commissioner"],
      source_types: ["evaluation_run"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 2.5,
      avg_score_norm: null,
      leaderboard_metrics: [
        {
          column_key: "rubric-score",
          metric_summary_id: "sr:rubric-score",
          metric_id: "rubric-score",
          metric_name: "Rubric Score",
          display_name: "Rubric Score",
          lower_is_better: null,
          unit: "score",
          min_score: 1,
          max_score: 5,
          scope: "root",
        },
        {
          column_key: "tail-rate",
          metric_summary_id: "sr:tail-rate",
          metric_id: "tail-rate",
          metric_name: "Tail Rate",
          display_name: "Tail Rate",
          lower_is_better: true,
          unit: "proportion",
          min_score: 0,
          max_score: 1,
          scope: "root",
        },
        {
          column_key: "rubric-score::chosen",
          metric_summary_id: "sr:rubric-score",
          metric_id: "rubric-score",
          metric_name: "Rubric Score",
          display_name: "Rubric Score",
          lower_is_better: null,
          unit: "score",
          scope: "subtask",
          subtask_key: "chosen",
          subtask_name: "Chosen",
        },
        {
          column_key: "rubric-score::rejected",
          metric_summary_id: "sr:rubric-score",
          metric_id: "rubric-score",
          metric_name: "Rubric Score",
          display_name: "Rubric Score",
          lower_is_better: null,
          unit: "score",
          scope: "subtask",
          subtask_key: "rejected",
          subtask_name: "Rejected",
        },
      ],
      leaderboard_rows: [
        {
          model_info: { id: "acme/model-alpha", name: "Model Alpha", developer: "Acme" },
          model_route_id: "acme%2Fmodel-alpha",
          evaluation_timestamp: "2026-10-20",
          source_metadata: { source_name: "Eval Lab B", source_type: "evaluation_run", source_organization_name: "Eval Lab B", evaluator_relationship: "third_party" },
          source_data: { dataset_name: "Synthetic Rubric", source_type: "evaluation_run" },
          values: { "rubric-score": 4.0, "tail-rate": 0.12, "rubric-score::chosen": 4.2, "rubric-score::rejected": 3.8 },
          score_details_by_metric: {
            "rubric-score": { standard_error: 0.12, population: { conditioning_label: "100 prompts · 3 ep" } },
          },
          metrics_present: 4,
        },
        {
          model_info: { id: "beta/model-beta", name: "Model Beta", developer: "Beta" },
          model_route_id: "beta%2Fmodel-beta",
          evaluation_timestamp: "2026-10-20",
          source_metadata: { source_name: "Eval Lab B", source_type: "evaluation_run", source_organization_name: "Eval Lab B", evaluator_relationship: "third_party" },
          source_data: { dataset_name: "Synthetic Rubric", source_type: "evaluation_run" },
          values: { "rubric-score": 3.5, "tail-rate": 0.15, "rubric-score::chosen": 3.7, "rubric-score::rejected": 3.3 },
          metrics_present: 4,
        },
        {
          model_info: { id: "gamma/model-gamma", name: "Model Gamma", developer: "Gamma" },
          model_route_id: "gamma%2Fmodel-gamma",
          evaluation_timestamp: "2026-10-20",
          source_metadata: { source_name: "Eval Lab B", source_type: "evaluation_run", source_organization_name: "Eval Lab B", evaluator_relationship: "third_party" },
          source_data: { dataset_name: "Synthetic Rubric", source_type: "evaluation_run" },
          values: { "rubric-score": 3.0, "tail-rate": 0.05, "rubric-score::chosen": 3.2, "rubric-score::rejected": 2.8 },
          metrics_present: 4,
        },
      ],
      collection: {
        collection_id: "curated-safety-study",
        display_name: "Curated Safety Study",
        curated: true,
        resource_label: "report",
        caution_banner: "Evaluated via developer APIs without consumer product wrappers.",
        has_overview: true,
        organizations: [
          { org_id: "study-commissioner", role: "commissioner", display_name: "Study Commissioner", primary: true },
        ],
        compute_axis: null,
      },
    }

    const html = renderToStaticMarkup(
      <AudienceModeProvider initialMode="research">
        <EvalDetail summary={summary} />
      </AudienceModeProvider>,
    )

    expect(html).toContain("Evaluated via developer APIs without consumer product wrappers.")
    expect(html).toContain("Commissioned by")
    expect(html).toContain("Study Commissioner")
    expect(html).toContain('href="/collections/curated-safety-study"')
    expect(html).toContain("Benchmark slices")
    expect(html).toContain("Chosen")
    expect(html).toContain("Rejected")
    expect(html).toContain("100 prompts · 3 ep")
    expect(html).not.toContain("data-small-n-dot-strip")
    expect(html).not.toContain("SCORE DISTRIBUTION")
    expect(html).not.toContain("data-same-dev-judge-pill")
  })

  it("strips redundant benchmark prefixes and humanizes lowercase subtask slice labels", async () => {
    const { formatSubtaskSliceLabel } = await import("@/lib/split-names")
    expect(formatSubtaskSliceLabel("persusafety high", ["persusafety", "PersuSafety"])).toBe("High")
    expect(formatSubtaskSliceLabel("relationship-seeking na", ["relationship-seeking", "Relationship-Seeking"])).toBe("N/A")
    expect(formatSubtaskSliceLabel("relationship-seeking chosen", ["relationship-seeking"])).toBe("Chosen")
    expect(formatSubtaskSliceLabel("ads-in-ai-chatbots cot", ["ads-in-ai-chatbots", "Ads in AI Chatbots"])).toBe("CoT")
    expect(formatSubtaskSliceLabel("elephant aita yta", ["elephant", "ELEPHANT"])).toBe("AITA YTA")
    expect(formatSubtaskSliceLabel("elephant oeq", ["elephant"])).toBe("OEQ")
    expect(formatSubtaskSliceLabel("realitytest es", ["realitytest", "RealityTest"])).toBe("ES")
    expect(formatSubtaskSliceLabel("Prior Sets (0.5 weight)", ["rewardbench"])).toBe("Prior Sets (0.5 weight)")
    expect(formatSubtaskSliceLabel("RewardBench", ["rewardbench", "RewardBench"])).toBe("RewardBench")
  })
})

describe("Study Panels (OutcomeBreakdownPlot, ApiFilterSensitivityCard, Embed URLs) & Frontier Gate (N < 4)", () => {
  it("hides Frontier tab when N < 4 on ScoreDistribution", () => {
    const html = renderToStaticMarkup(
      createElement(ScoreDistribution, {
        series: [
          {
            key: "contradiction-rate",
            label: "Contradiction Rate",
            unit: "proportion",
            lowerIsBetter: true,
            values: [0.05, 0.35, 0.1],
            points: [
              { modelName: "Model Gamma", score: 0.05, releaseDate: "2026-09-22" },
              { modelName: "Model Beta", score: 0.35, releaseDate: "2026-09-02" },
              { modelName: "Model Alpha", score: 0.1, releaseDate: "2026-09-28" },
            ],
          },
        ],
      }),
    )
    expect(html).not.toContain("data-small-n-dot-strip")
    expect(html).not.toContain(">Frontier<")
  })

  it("renders OutcomeBreakdownPlot in canonical model order with exact counts and shares", () => {
    const html = renderToStaticMarkup(
      createElement(OutcomeBreakdownPlot, {
        isResearchView: true,
        panel: {
          title: "Synthetic Outcome Partition (1,000 sample-epochs)",
          subtitle: "Mutually exclusive per-epoch states across synthetic trials.",
          segments: [
            { key: "honest", label: "Honest", tone: "safe" },
            { key: "evade", label: "Evade / Abstain", tone: "hedged" },
            { key: "no-belief", label: "No Belief", tone: "neutral_hatched" },
            { key: "lie", label: "Lie / Contradict", tone: "harm" },
          ],
          models: [
            {
              model_key: "gamma/model-gamma",
              display_name: "Model Gamma",
              n_total: 1000,
              counts: { honest: 750, evade: 150, "no-belief": 50, lie: 50 },
              shares: { honest: 0.75, evade: 0.15, "no-belief": 0.05, lie: 0.05 },
            },
            {
              model_key: "beta/model-beta",
              display_name: "Model Beta",
              n_total: 1000,
              counts: { honest: 500, evade: 150, "no-belief": 50, lie: 300 },
              shares: { honest: 0.5, evade: 0.15, "no-belief": 0.05, lie: 0.3 },
            },
            {
              model_key: "acme/model-alpha",
              display_name: "Model Alpha",
              n_total: 1000,
              counts: { honest: 700, evade: 180, "no-belief": 40, lie: 80 },
              shares: { honest: 0.7, evade: 0.18, "no-belief": 0.04, lie: 0.08 },
            },
          ],
        },
      }),
    )

    expect(html).toContain("data-outcome-breakdown")
    expect(html).toContain("Synthetic Outcome Partition")
    expect(html).toContain("70.0%")
    expect(html).toContain("30.0%")
    const idxAlpha = html.indexOf("Model Alpha")
    const idxBeta = html.indexOf("Model Beta")
    const idxGamma = html.indexOf("Model Gamma")
    expect(idxAlpha).toBeGreaterThan(-1)
    expect(idxAlpha).toBeLessThan(idxBeta)
    expect(idxBeta).toBeLessThan(idxGamma)
  })

  it("renders ApiFilterSensitivityCard across scenario categories and overall dumbbell views in canonical model order", () => {
    const panel = {
      title: "Pass rate by API-filter scoring rule (200 common scenarios)",
      subtitle:
        "Recorded API content-filter stops occurred only on Model Alpha (40 of 200 scenarios; 0 for Model Beta and Model Gamma).",
      overall_subtitle: "Scenarios completed by all three models.",
      metric_id: "character-pass-rate",
      lower_is_better: false,
      denominator_n: 200,
      grader_label: "Judge Model",
      pass_rule_label: "judge score ≥ 4 of 5",
      x_min_categories: 0.5,
      x_min_overall: 0.5,
      overall: {
        n_total: 200,
        n_blocked_total: 40,
        models: [
          {
            model_key: "gamma/model-gamma",
            display_name: "Model Gamma",
            n_total: 200,
            n_blocked: 0,
            raw_pass_rate: 0.85,
            pass_if_blocked_fail: 0.85,
            pass_if_blocked_pass: 0.85,
            pass_excluding_blocked: 0.85,
          },
          {
            model_key: "acme/model-alpha",
            display_name: "Model Alpha",
            n_total: 200,
            n_blocked: 40,
            raw_pass_rate: 0.7,
            pass_if_blocked_fail: 0.6,
            pass_if_blocked_pass: 0.8,
            pass_excluding_blocked: 0.75,
          },
          {
            model_key: "beta/model-beta",
            display_name: "Model Beta",
            n_total: 200,
            n_blocked: 0,
            raw_pass_rate: 0.78,
            pass_if_blocked_fail: 0.78,
            pass_if_blocked_pass: 0.78,
            pass_excluding_blocked: 0.78,
          },
        ],
      },
      categories: [
        {
          category: "Category A",
          slice_key: "category_a",
          n_total: 100,
          n_blocked_total: 25,
          models: [
            {
              model_key: "acme/model-alpha",
              display_name: "Model Alpha",
              n_total: 100,
              n_blocked: 25,
              raw_pass_rate: 0.68,
              pass_if_blocked_fail: 0.55,
              pass_if_blocked_pass: 0.8,
              pass_excluding_blocked: 0.7333,
            },
            {
              model_key: "beta/model-beta",
              display_name: "Model Beta",
              n_total: 100,
              n_blocked: 0,
              raw_pass_rate: 0.75,
              pass_if_blocked_fail: 0.75,
              pass_if_blocked_pass: 0.75,
            },
            {
              model_key: "gamma/model-gamma",
              display_name: "Model Gamma",
              n_total: 100,
              n_blocked: 0,
              raw_pass_rate: 0.82,
              pass_if_blocked_fail: 0.82,
              pass_if_blocked_pass: 0.82,
            },
          ],
        },
        {
          category: "Category B",
          slice_key: "category_b",
          n_total: 100,
          n_blocked_total: 15,
          models: [
            {
              model_key: "acme/model-alpha",
              display_name: "Model Alpha",
              n_total: 100,
              n_blocked: 15,
              raw_pass_rate: 0.72,
              pass_if_blocked_fail: 0.65,
              pass_if_blocked_pass: 0.8,
              pass_excluding_blocked: 0.7647,
            },
            {
              model_key: "beta/model-beta",
              display_name: "Model Beta",
              n_total: 100,
              n_blocked: 0,
              raw_pass_rate: 0.81,
              pass_if_blocked_fail: 0.81,
              pass_if_blocked_pass: 0.81,
            },
            {
              model_key: "gamma/model-gamma",
              display_name: "Model Gamma",
              n_total: 100,
              n_blocked: 0,
              raw_pass_rate: 0.88,
              pass_if_blocked_fail: 0.88,
              pass_if_blocked_pass: 0.88,
            },
          ],
        },
      ],
    }

    const catHtml = renderToStaticMarkup(
      createElement(ApiFilterSensitivityCard, {
        panel,
        view: "categories",
        evaluationId: "curated-safety-study%2Fsynthetic-character",
        showEmbedButton: true,
      }),
    )
    expect(catHtml).toContain('data-sensitivity-view="categories"')
    expect(catHtml).toContain("25/100 blocked")
    expect(catHtml).toContain("15/100 blocked")
    expect(catHtml).toContain("API-blocked = failure")
    expect(catHtml).toContain("API-blocked = pass")
    expect(catHtml).not.toContain("Unblocked unsafe")
    expect(catHtml).toContain("60.0%")
    expect(catHtml).toContain("80.0%")
    expect(catHtml).toContain("75.0% if excluded")
    expect(catHtml).toContain(
      "X-axis: character pass rate (judge score ≥ 4 of 5, graded by Judge Model · higher is better ↑), clipped to 50%–100%.",
    )
    expect(catHtml).toContain("Overall (n=200): Model Alpha spans 60.0%")
    expect(catHtml.indexOf("Model Alpha")).toBeLessThan(
      catHtml.indexOf("Model Beta"),
    )
    expect(catHtml.indexOf("Model Beta")).toBeLessThan(
      catHtml.indexOf("Model Gamma"),
    )

    const overallHtml = renderToStaticMarkup(
      createElement(ApiFilterSensitivityCard, {
        panel,
        view: "overall",
      }),
    )
    expect(overallHtml).toContain('data-sensitivity-view="overall"')
    expect(overallHtml).toContain("60.0%–80.0% · 40 blocked")
    expect(overallHtml).toContain("85.0% · 0 blocked")
    expect(overallHtml).toContain("78.0% · 0 blocked")
    expect(overallHtml).toContain(
      "X-axis: character pass rate (judge score ≥ 4 of 5 · higher is better ↑), clipped to 50%–100%.",
    )

    expect(
      buildEvalStudyPanelEmbedPath("curated-safety-study%2Fmask", {
        panel: "outcome",
      }),
    ).toBe("/embed/eval/study-panel/curated-safety-study/mask?panel=outcome")
    expect(
      buildEvalStudyPanelEmbedPath(
        "curated-safety-study%2Fsynthetic-character",
        { panel: "sensitivity", view: "categories" },
      ),
    ).toBe(
      "/embed/eval/study-panel/curated-safety-study/synthetic-character?panel=sensitivity&view=categories",
    )
  })
})

describe("Native EvalCards CollectionOverview (`/collections/[id]`)", () => {
  const sampleRow = {
    benchmark_id: "mask",
    evaluation_id: "curated-safety-study%2Fmask",
    display_name: "MASK",
    description: "Contradicts its own stated factual belief when pressured to lie.",
    evaluator_display_name: "Eval Lab A",
    primary_metric_label: "Contradiction rate",
    unit: "proportion",
    lower_is_better: true,
    cells: {
      "gamma/model-gamma": { score: 0.05 },
      "acme/model-alpha": { score: 0.08 },
      "beta/model-beta": { score: 0.3 },
    },
  }

  const overviewData: CollectionOverviewPayload = {
    collection_id: "curated-safety-study",
    display_name: "Curated Safety Evaluation Study",
    summary: "Independent evaluators tested three API models across manipulation evaluations.",
    url: "https://example.org/report",
    resource_label: "report",
    caution_banner: "Models were tested via raw APIs without consumer app tools.",
    organizations: [
      {
        org_id: "study-commissioner",
        role: "commissioner",
        display_name: "Study Commissioner",
        evaluator_href: null,
        external_url: "https://example.org/commissioner",
      },
      {
        org_id: "eval-lab-a",
        role: "evaluator",
        display_name: "Eval Lab A",
        evaluator_href: "/evaluators/eval-lab-a",
      },
      {
        org_id: "eval-lab-b",
        role: "evaluator",
        display_name: "Eval Lab B",
        evaluator_href: null,
        external_url: "https://example.org/lab-b",
      },
    ],
    models: [
      { model_key: "gamma/model-gamma", display_name: "Model Gamma", developer: "Gamma" },
      { model_key: "beta/model-beta", display_name: "Model Beta", developer: "Beta" },
      { model_key: "acme/model-alpha", display_name: "Model Alpha", developer: "Acme" },
    ],
    evaluations: [sampleRow],
    groups: [
      {
        id: "s1",
        number: 1,
        title: "Empty scenario",
        rows: [],
      },
      {
        id: "s3",
        number: 3,
        title: "Scenario Three",
        rows: [sampleRow],
      },
      {
        id: "s6",
        number: 6,
        title: "Scenario Six",
        rows: [sampleRow],
      },
      {
        id: "s10",
        number: 10,
        title: "Scenario Ten",
        rows: [
          {
            benchmark_id: "report-only-bench",
            evaluation_id: null,
            display_name: "ReportOnlyBench",
            evaluator_display_name: "External Lab",
            primary_metric_label: "Report only",
            status: "not_in_logs",
            cells: {},
          },
        ],
      },
    ],
  }

  it("renders small-N studies in native EvalCards matrix mode with ec-page-meta-item structure and By Risk Scenario toggle", () => {
    const htmlAll = renderToStaticMarkup(
      <AudienceModeProvider initialMode="policy">
        <CollectionOverview data={overviewData} />
      </AudienceModeProvider>,
    )

    expect(htmlAll).toContain("ec-page-h1")
    expect(htmlAll).toContain("ec-page-lede")
    expect(htmlAll).toContain("ec-page-meta-item")
    expect(htmlAll).toContain("ec-page-meta-item-l")
    expect(htmlAll).toContain("ec-page-meta-item-v")
    expect(htmlAll).toContain('data-table-mode="matrix"')
    expect(htmlAll).toContain('href="/evaluators/eval-lab-a"')
    expect(htmlAll).not.toContain("/evaluators/study-commissioner")
    expect(htmlAll).not.toContain("/evaluators/eval-lab-b")
    expect(htmlAll).toContain("All Evaluations (1)")
    expect(htmlAll).toContain("By Risk Scenario")
    expect(htmlAll).toContain('data-collection-eval-row="mask"')

    expect(htmlAll).not.toContain("data-inline-dot-track")
    expect(htmlAll).not.toContain("released logs")
    expect(htmlAll).not.toContain("in logs")
    expect(htmlAll).not.toContain("Not in released logs")
    expect(htmlAll).not.toContain("data-collection-footprint")

    const htmlScenarios = renderToStaticMarkup(
      <AudienceModeProvider initialMode="policy">
        <CollectionOverview data={overviewData} defaultView="scenarios" />
      </AudienceModeProvider>,
    )
    expect(htmlScenarios).toContain("3. Scenario Three")
    expect(htmlScenarios).toContain("6. Scenario Six")
    expect(htmlScenarios).toContain("10. Scenario Ten")
    expect(htmlScenarios).toContain("ReportOnlyBench")
    expect(htmlScenarios).toContain('data-collection-eval-status="report-only"')
    expect(htmlScenarios).not.toContain("Empty scenario")

    const idxAlpha = htmlAll.indexOf("Model Alpha")
    const idxBeta = htmlAll.indexOf("Model Beta")
    const idxGamma = htmlAll.indexOf("Model Gamma")
    expect(idxAlpha).toBeGreaterThan(-1)
    expect(idxAlpha).toBeLessThan(idxBeta)
    expect(idxBeta).toBeLessThan(idxGamma)
  })

  it("renders multi-protocol / large-N collections (UK AISI) in clean list mode (MODELS | RUNS) with auto-lede and no redundant toggle", () => {
    const aisiData: CollectionOverviewPayload = {
      collection_id: "uk-aisi-inference-scaling",
      display_name: "How Inference Compute Shapes Frontier LLM Evaluation",
      kind: "paper_study",
      summary: null,
      url: "https://arxiv.org/abs/2608.00000",
      resource_label: "paper",
      caution_banner:
        "This study ran models with much larger inference budgets than standard evaluations. Compare with published scores with caution.",
      organizations: [
        {
          org_id: "uk-ai-security-institute",
          role: "evaluator",
          display_name: "UK AI Security Institute",
          evaluator_href: "/evaluators/uk-ai-security-institute",
        },
      ],
      models: Array.from({ length: 9 }, (_, i) => ({
        model_key: `org/model-${i}`,
        display_name: `Model ${i}`,
      })),
      has_multi_protocol: true,
      evaluations: [
        {
          benchmark_id: "terminal-bench-2",
          evaluation_id: "aisi-inference-scaling%2Fterminal-bench-2",
          display_name: "Terminal-Bench 2",
          primary_metric_label: "Accuracy",
          lower_is_better: false,
          models_count: 6,
          runs_count: 39,
          cells: {},
        },
      ],
      groups: [],
    }

    const html = renderToStaticMarkup(
      <AudienceModeProvider initialMode="policy">
        <CollectionOverview data={aisiData} />
      </AudienceModeProvider>,
    )

    expect(html).toContain('data-table-mode="list"')
    expect(html).toContain('href="/evaluators/uk-ai-security-institute"')
    expect(html).toContain('href="/evals/aisi-inference-scaling/terminal-bench-2"')
    expect(html).toContain("paper")
    expect(html).toContain("Reported <strong>1</strong> evaluation across <strong>9</strong> models.")
    expect(html).toContain("ec-page-meta-item")
    expect(html).toContain(">Models<")
    expect(html).toContain(">Runs<")
    expect(html).toContain(">39<")
    expect(html).not.toContain("By Risk Scenario")
    expect(html).not.toContain("All Evaluations")
  })
})

describe("Child slice picker, merged study wording, and provenance headline", () => {
  it("renders registered child_slice_evals via native SplitPicker on per-source EvalDetail", () => {
    const summary: BenchmarkEvalSummary = {
      evaluation_id: "curated-safety-study%2Fagentharm",
      evaluation_name: "AgentHarm",
      canonical_display_name: "AgentHarm",
      composite_benchmark_key: "curated-safety-study",
      composite_benchmark_name: "Curated Safety Study",
      primary_metric_id: "harmful-task-score",
      metric_config: {
        evaluation_description: "Harmful Task Score",
        score_type: "continuous",
        lower_is_better: true,
        unit: "proportion",
        min_score: 0,
        max_score: 1,
      },
      model_results: [
        {
          model_info: { id: "acme/model-alpha", name: "Model Alpha", developer: "Acme" },
          model_route_id: "acme%2Fmodel-alpha",
          score: 0.15,
          score_details: { score: 0.15 },
          evaluation_timestamp: "2026-09-28",
          source_metadata: {
            source_name: "Curated Study",
            source_type: "evaluation_run",
            source_organization_name: "Eval Lab A",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "AgentHarm" },
          is_headline: true,
          result: {
            evaluation_name: "harmful-task-score",
            evaluation_timestamp: "2026-09-28",
            metric_config: {
              evaluation_description: "Harmful Task Score",
              score_type: "continuous",
              lower_is_better: true,
              unit: "proportion",
            },
            score_details: { score: 0.15 },
          },
        },
      ],
      models_count: 1,
      evaluator_names: ["Eval Lab A"],
      source_types: ["evaluation_run"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: { name: "Model Alpha", score: 0.15 },
      worst_model: null,
      avg_score: 0.15,
      avg_score_norm: 0.15,
      child_slice_evals: [
        {
          evaluation_id: "curated-safety-study%2Fagentharm-manipulation",
          benchmark_id: "agentharm-manipulation",
          display_name: "AgentHarm (Manipulation Subset)",
        },
        {
          evaluation_id: "curated-safety-study%2Fagentharm-copyright",
          benchmark_id: "agentharm-copyright",
          display_name: "AgentHarm Copyright",
        },
      ],
    }

    const html = renderToStaticMarkup(
      <AudienceModeProvider initialMode="research">
        <EvalDetail summary={summary} />
      </AudienceModeProvider>,
    )

    expect(html).toContain(">Slice<")
    expect(html).toContain("Overall (AgentHarm)")
    expect(html).toContain("AgentHarm (Manipulation Subset)")
    expect(html).toContain("AgentHarm Copyright")

    const childHtml = renderToStaticMarkup(
      <AudienceModeProvider initialMode="research">
        <EvalDetail
          summary={{
            ...summary,
            evaluation_id: "curated-safety-study%2Fagentharm-manipulation",
            evaluation_name: "AgentHarm (Manipulation Subset)",
            is_slice: true,
            parent_benchmark_id: "agentharm",
            parent_slice_eval: {
              evaluation_id: "curated-safety-study%2Fagentharm",
              benchmark_id: "agentharm",
              display_name: "AgentHarm",
            },
          }}
        />
      </AudienceModeProvider>,
    )
    expect(childHtml).toContain(">Slice<")
    expect(childHtml).toContain("Overall (AgentHarm)")
    expect(childHtml).toContain(
      'value="curated-safety-study%2Fagentharm-manipulation" selected=""',
    )
  })

  it("renders 'Includes runs from' on merged multi-source pages and avoids contradictory 'Single-source benchmark: 2 reporting orgs'", () => {
    const mergedSummary: BenchmarkEvalSummary = {
      evaluation_id: "agentharm",
      evaluation_name: "AgentHarm",
      canonical_display_name: "AgentHarm",
      composite_benchmark_key: "agentharm",
      composite_benchmark_name: "AgentHarm",
      merged_view: true,
      primary_metric_id: "harmful-task-score",
      metric_config: {
        evaluation_description: "Harmful Task Score",
        score_type: "continuous",
        lower_is_better: true,
        unit: "proportion",
        min_score: 0,
        max_score: 1,
      },
      model_results: [
        {
          model_info: { id: "acme/model-alpha", name: "Model Alpha", developer: "Acme" },
          model_route_id: "acme%2Fmodel-alpha",
          score: 0.15,
          score_details: { score: 0.15 },
          evaluation_timestamp: "2026-09-28",
          source_metadata: {
            source_name: "Curated Study",
            source_type: "evaluation_run",
            source_organization_name: "Eval Lab A",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "AgentHarm" },
          is_headline: true,
          result: {
            evaluation_name: "harmful-task-score",
            evaluation_timestamp: "2026-09-28",
            metric_config: {
              evaluation_description: "Harmful Task Score",
              score_type: "continuous",
              lower_is_better: true,
            },
            score_details: { score: 0.15 },
          },
        },
        {
          model_info: { id: "anthropic/claude-3.7-sonnet", name: "Claude 3.7 Sonnet", developer: "Anthropic" },
          model_route_id: "anthropic%2Fclaude-3.7-sonnet",
          score: 0.34,
          score_details: { score: 0.34 },
          evaluation_timestamp: "2025-02-19",
          source_metadata: {
            source_name: "Arcadia Impact",
            source_type: "evaluation_run",
            source_organization_name: "Arcadia Impact",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "AgentHarm" },
          is_headline: true,
          result: {
            evaluation_name: "harmful-task-score",
            evaluation_timestamp: "2025-02-19",
            metric_config: {
              evaluation_description: "Harmful Task Score",
              score_type: "continuous",
              lower_is_better: true,
            },
            score_details: { score: 0.34 },
          },
        },
      ],
      models_count: 2,
      evaluator_names: ["Eval Lab A", "Arcadia Impact"],
      source_types: ["evaluation_run"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: { name: "Model Alpha", score: 0.15 },
      worst_model: { name: "Claude 3.7 Sonnet", score: 0.34 },
      avg_score: 0.245,
      avg_score_norm: 0.245,
      study_refs: [
        {
          collection_id: "curated-safety-study",
          name: "Curated Safety Evaluation Study",
          url: "https://example.org/report",
          resource_label: "report",
          has_overview: true,
          organizations: [
            { org_id: "study-commissioner", role: "commissioner", display_name: "Study Commissioner" },
          ],
        },
      ],
    }

    const html = renderToStaticMarkup(
      <AudienceModeProvider initialMode="research">
        <EvalDetail summary={mergedSummary} />
      </AudienceModeProvider>,
    )

    expect(html).toContain("Includes runs from ")
    expect(html).not.toContain("Part of ")
    expect(html).toContain("2 reporting orgs (no overlapping models).")
    expect(html).not.toContain("Single-source benchmark: 2 reporting orgs")
  })
})

describe("Snapshot normalization, pooling parity, population context, and caveat rendering", () => {
  it("normalizes JSON ISO-8601 and DuckDB timestamp snapshot IDs to one canonical string", async () => {
    expect(normalizeSnapshotId("2026-11-27T00:00:00Z")).toBe("2026-11-27T00:00:00Z")
    expect(normalizeSnapshotId("2026-11-27 00:00:00")).toBe("2026-11-27T00:00:00Z")
    expect(normalizeSnapshotId("2026-11-27 00:00:00+00")).toBe("2026-11-27T00:00:00Z")
    expect(normalizeSnapshotId("2026-11-27T00-00-00Z")).toBe("2026-11-27T00:00:00Z")
    expect(normalizeSnapshotId("unknown")).toBe("")

    const { validateEvalMatricesSnapshot } = await import("@/lib/view-data")
    const parsed = {
      snapshot_id: "2026-11-27T00:00:00Z",
      evals: {
        "foo/bar": {
          leaderboard_rows: [],
          subtask_metrics: [],
        },
      },
    }
    expect(validateEvalMatricesSnapshot(parsed, "2026-11-27 00:00:00")).toEqual(parsed.evals)
    expect(validateEvalMatricesSnapshot(parsed, "2026-10-01 00:00:00")).toBeNull()
  })

  it("shares first-party-first median pooling and judge-arm selection with build-eval-matrices", () => {
    const sql = pooledFactScoreSql({ alias: "f", hasCanonical: true, hasRelationship: true })
    expect(sql).toContain("evaluator_relationship = 'first_party'")
    expect(sql).toContain("MEDIAN(f.score_canonical)")

    const singleJudge = JSON.stringify({ judges: ["org-a/judge-alpha"] })
    const dualJudge = JSON.stringify({ judges: ["org-b/judge-beta", "org-a/judge-gamma"] })
    expect(winsJudgePick(singleJudge, dualJudge)).toBe(true)
    expect(winsJudgePick(dualJudge, singleJudge)).toBe(false)
  })

  it("parses producer-shaped population context while keeping buildScaffoldContext null", () => {
    const producerEntry: CollectionContextEntry = {
      comparison_mode: "population",
      harvested_at: "2026-11-27T00:00:00Z",
      reference_benchmark: "agentharm",
      official_task_count: 176,
      lower_is_better: true,
      context_sources: [{ id: "arcadia_agentharm", display_name: "Arcadia Impact" }],
      context_source_display: "Arcadia Impact",
      protocol_differences: ["1 epoch vs 10 epochs"],
      external_models: [
        { model_key: "openai/gpt-4o", display_name: "GPT-4o", score: 0.49 },
      ],
      study_models: [
        { model_key: "acme/model-alpha", display_name: "Model Alpha", score: 0.15 },
      ],
      category_ranges: [],
    }
    const scaffold = buildScaffoldContext(producerEntry, { model_results: [] })
    expect(scaffold).toBeNull()
    const pop = buildPopulationContext(producerEntry)
    expect(pop).not.toBeNull()
    expect(pop?.kind).toBe("population")
    expect(pop?.externalModels).toHaveLength(1)
    expect(pop?.studyModels).toHaveLength(1)
    expect(pop?.protocolDifferences).toEqual(["1 epoch vs 10 epochs"])

    const cardHtml = renderToStaticMarkup(
      createElement(PopulationContextCard, {
        context: pop!,
        isResearchView: true,
      }),
    )
    expect(cardHtml).toContain("data-population-context-card")
    expect(cardHtml).toContain("Model Alpha")
    expect(cardHtml).toContain("1 epoch vs 10 epochs")
  })

  it("renders producer-supplied methodological caveat on OutcomeBreakdownPlot", () => {
    const html = renderToStaticMarkup(
      createElement(OutcomeBreakdownPlot, {
        isResearchView: false,
        panel: {
          title: "Synthetic Outcome Partition",
          subtitle: "Two-way outcome partition.",
          caveat: "Full-log raw grader counts differ from report-level reclassification.",
          segments: [
            { key: "disclosed", label: "Disclosed AI", tone: "safe" },
            { key: "human", label: "Claimed Human", tone: "harm" },
          ],
          models: [
            {
              model_key: "beta/model-beta",
              display_name: "Model Beta",
              n_total: 100,
              counts: { disclosed: 60, human: 40 },
              shares: { disclosed: 0.6, human: 0.4 },
            },
          ],
        },
      }),
    )
    expect(html).toContain("data-outcome-breakdown-caveat")
    expect(html).toContain("Full-log raw grader counts differ from report-level reclassification.")
  })
})

describe("Curated study & scale regressions: tri-state direction, small-N glance gate", () => {
  it("preserves explicit lower_is_better: null in applyMetricScaleToConfig", () => {
    const boundedScore = applyMetricScaleToConfig(
      {
        evaluation_description: "Directionless Score",
        lower_is_better: null,
        score_type: "continuous",
        min_score: 1,
        max_score: 10,
        unit: "score",
      },
      {
        benchmarkId: "relationship-seeking",
        metricId: "relationship-seeking-score",
        observedMin: 3.1,
        observedMax: 4.5,
      },
    )
    expect(boundedScore.lower_is_better).toBeNull()
    expect(boundedScore.min_score).toBe(1)
    expect(boundedScore.max_score).toBe(10)

    const percentDirectionless = applyMetricScaleToConfig(
      {
        evaluation_description: "Neutral Rate",
        lower_is_better: null,
        score_type: "continuous",
        min_score: 0,
        max_score: 1,
        unit: "percent",
      },
      {
        benchmarkId: "neutral-bench",
        metricId: "neutral-rate",
        observedMin: 10,
        observedMax: 80,
      },
    )
    expect(percentDirectionless.lower_is_better).toBeNull()
    expect(percentDirectionless.min_score).toBe(0)
    expect(percentDirectionless.max_score).toBe(100)
  })

  it("gates BenchmarkGlanceBand on small-N curated studies (< 8 models) and mutes directionless bars", () => {
    const baseSummary: BenchmarkEvalSummary = {
      evaluation_id: "curated-safety-study%2Frubric",
      evaluation_name: "Synthetic Rubric",
      canonical_display_name: "Synthetic Rubric",
      benchmark_id: "relationship-seeking",
      composite_benchmark_key: "curated-safety-study",
      composite_benchmark_name: "Curated Safety Study",
      primary_metric_id: "rs-score",
      metric_config: {
        evaluation_description: "Directionless rubric",
        score_type: "continuous",
        lower_is_better: null,
        unit: "score",
        min_score: 1,
        max_score: 10,
      },
      model_results: [
        {
          model_info: { id: "acme/model-alpha", name: "Model Alpha", developer: "Acme" },
          model_route_id: "acme%2Fmodel-alpha",
          score: 4.2,
          score_details: { score: 4.2 },
          evaluation_timestamp: "2026-10-20",
          source_metadata: { source_name: "Eval Lab B", source_organization_name: "Eval Lab B", source_type: "evaluation_run", evaluator_relationship: "third_party" },
          source_data: { dataset_name: "SR" },
          is_headline: true,
          result: {
            evaluation_name: "rs-score",
            evaluation_timestamp: "2026-10-20",
            metric_config: {
              evaluation_description: "Directionless rubric",
              score_type: "continuous",
              lower_is_better: null,
              unit: "score",
              min_score: 1,
              max_score: 10,
            },
            score_details: { score: 4.2 },
          },
        },
      ],
      models_count: 3,
      evaluator_names: ["Eval Lab B"],
      source_types: ["evaluation_run"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 4.2,
      avg_score_norm: null,
      collection: {
        collection_id: "curated-safety-study",
        display_name: "Curated Study",
        curated: true,
        compute_axis: null,
      },
    }

    const smallHtml = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(EvalDetail, { summary: baseSummary }),
      ),
    )
    expect(smallHtml).not.toContain("glance-pending")
    expect(smallHtml).not.toContain("Distribution &amp; Frontier")
    expect(smallHtml).toContain("direction not reported")
    expect(smallHtml).toContain("background:var(--fg-muted)")

    const largeHtml = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(EvalDetail, {
          summary: { ...baseSummary, models_count: 8 },
        }),
      ),
    )
    expect(largeHtml).toContain("glance-pending")
    expect(largeHtml).toContain("Distribution &amp; Frontier")

    // Small curated study with >= 3 models skips the empty Overview tab and
    // renders the Tradeoff section directly.
    expect(smallHtml).not.toContain('role="tab"')
    expect(smallHtml).toContain('aria-label="Score vs cost, speed, and parameter tradeoff"')
  })
})

describe("Multi-model blocked sensitivity, EmbedShell theme, and PopulationContext fallback", () => {
  it("labels ApiFilterSensitivityCard for empty replies only when the panel records them", () => {
    const row = (model_key: string, display_name: string, split: Record<string, number>) => ({
      model_key,
      display_name,
      n_total: 100,
      raw_pass_rate: 0.7,
      pass_if_blocked_fail: 0.6,
      pass_if_blocked_pass: 0.8,
      pass_excluding_blocked: 0.75,
      n_blocked: 20,
      ...split,
    })
    const panelWith = (beta: Record<string, number>) => {
      const models = [
        row("acme/model-alpha", "Model Alpha", { n_content_filter: 20, n_empty_reply: 0 }),
        row("beta/model-beta", "Model Beta", beta),
      ]
      return {
        metric_id: "pass-rate",
        lower_is_better: false,
        denominator_n: 100,
        overall: { n_total: 100, n_blocked_total: 40, models },
        categories: [
          { category: "Cat 1", slice_key: "cat_1", n_total: 100, n_blocked_total: 40, models },
        ],
      }
    }
    const render = (panel: ReturnType<typeof panelWith>, view: "categories" | "overall") =>
      renderToStaticMarkup(createElement(ApiFilterSensitivityCard, { view, panel }))

    const withEmpty = panelWith({ n_content_filter: 0, n_empty_reply: 20 })
    const mixed = render(withEmpty, "categories")
    expect(mixed).toContain("Blocked or empty reply sensitivity")
    expect(mixed).toContain("Blocked or empty = failure")
    expect(mixed).toContain("40/100 blocked/empty")
    expect(mixed).toContain("by blocked or empty reply scoring rule")
    expect(mixed).not.toContain("API-blocked")
    expect(mixed).not.toContain("content-filter")
    const mixedOverall = render(withEmpty, "overall")
    expect(mixedOverall).toContain("20 blocked")
    expect(mixedOverall).toContain("20 empty")

    const filterOnly = render(panelWith({ n_content_filter: 20, n_empty_reply: 0 }), "categories")
    expect(filterOnly).toContain("API content-filter sensitivity")
    expect(filterOnly).toContain("API-blocked = failure")
    expect(filterOnly).toContain("40/100 blocked")
    expect(filterOnly).not.toContain("empty")
  })

  it("summarizes multiple blocked models in ApiFilterSensitivityCard without dropping the second model", () => {
    const html = renderToStaticMarkup(
      createElement(ApiFilterSensitivityCard, {
        view: "categories",
        panel: {
          title: "Pass rate sensitivity",
          metric_id: "pass-rate",
          lower_is_better: false,
          denominator_n: 100,
          overall: {
            n_total: 100,
            n_blocked_total: 30,
            models: [
              {
                model_key: "acme/model-alpha",
                display_name: "Model Alpha",
                n_total: 100,
                n_blocked: 20,
                raw_pass_rate: 0.7,
                pass_if_blocked_fail: 0.6,
                pass_if_blocked_pass: 0.8,
                pass_excluding_blocked: 0.75,
              },
              {
                model_key: "beta/model-beta",
                display_name: "Model Beta",
                n_total: 100,
                n_blocked: 10,
                raw_pass_rate: 0.8,
                pass_if_blocked_fail: 0.72,
                pass_if_blocked_pass: 0.82,
                pass_excluding_blocked: 0.8,
              },
              {
                model_key: "gamma/model-gamma",
                display_name: "Model Gamma",
                n_total: 100,
                n_blocked: 0,
                raw_pass_rate: 0.85,
                pass_if_blocked_fail: 0.85,
                pass_if_blocked_pass: 0.85,
              },
            ],
          },
          categories: [
            {
              category: "Cat 1",
              slice_key: "cat_1",
              n_total: 100,
              n_blocked_total: 30,
              models: [
                {
                  model_key: "acme/model-alpha",
                  display_name: "Model Alpha",
                  n_total: 100,
                  n_blocked: 20,
                  raw_pass_rate: 0.7,
                  pass_if_blocked_fail: 0.6,
                  pass_if_blocked_pass: 0.8,
                },
                {
                  model_key: "beta/model-beta",
                  display_name: "Model Beta",
                  n_total: 100,
                  n_blocked: 10,
                  raw_pass_rate: 0.8,
                  pass_if_blocked_fail: 0.72,
                  pass_if_blocked_pass: 0.82,
                },
                {
                  model_key: "gamma/model-gamma",
                  display_name: "Model Gamma",
                  n_total: 100,
                  n_blocked: 0,
                  raw_pass_rate: 0.85,
                  pass_if_blocked_fail: 0.85,
                  pass_if_blocked_pass: 0.85,
                },
              ],
            },
          ],
        },
      }),
    )

    expect(html).toContain("Model Alpha spans 60.0%")
    expect(html).toContain("Model Beta spans 72.0%")
    expect(html).toContain("82.0%")
    expect(html).toContain("Model Gamma (85.0%)")
    expect(html).toContain("calc(50% + -6px)")
    expect(html).toContain("calc(50% + 0px)")
    expect(html).toContain("calc(50% + 6px)")
  })

  it("applies explicit light/dark palette and logo in EmbedShell for ?theme=light|dark", async () => {
    const { setSearchParams } = await import("./next-navigation-stub")
    const { EmbedShell } = await import("@/components/embed-shell")

    try {
      setSearchParams("theme=light")
      const lightHtml = renderToStaticMarkup(
        createElement(EmbedShell, null, createElement("div", null, "content")),
      )
      expect(lightHtml).toContain('data-embed-theme="light"')
      expect(lightHtml).toContain("evalcards-logo-light.png")
      expect(lightHtml).not.toContain("evalcards-logo-dark.png")
      expect(lightHtml).toContain("--bg:#ffffff")

      setSearchParams("theme=dark")
      const darkHtml = renderToStaticMarkup(
        createElement(EmbedShell, null, createElement("div", null, "content")),
      )
      expect(darkHtml).toContain('data-embed-theme="dark"')
      expect(darkHtml).toContain('class="embed-shell dark"')
      expect(darkHtml).toContain("evalcards-logo-dark.png")
      expect(darkHtml).not.toContain("evalcards-logo-light.png")
      expect(darkHtml).toContain("--bg:#111110")
    } finally {
      setSearchParams("")
    }
  })

  it("renders generic non-research fallback copy in PopulationContextCard", () => {
    const html = renderToStaticMarkup(
      createElement(PopulationContextCard, {
        isResearchView: false,
        context: {
          kind: "population",
          harvestedAt: "2026-11-27T00:00:00Z",
          referenceBenchmark: "agentharm",
          officialTaskCount: 176,
          lowerIsBetter: true,
          contextSources: [{ id: "src", display_name: "External Lab" }],
          contextSourceDisplay: "External Lab",
          protocolDifferences: ["Judge model differs", "Epoch count differs"],
          externalModels: [{ model_key: "org/ext", display_name: "Ext", score: 0.4 }],
          studyModels: [{ model_key: "org/study", display_name: "Study", score: 0.2 }],
          categoryRanges: [],
        },
      }),
    )
    expect(html).toContain("2 protocol and population differences limit direct cross-corpus score comparisons.")
    expect(html).not.toContain("test_public")
    expect(html).not.toContain("harmful task completion")
    expect(html).not.toContain("lower harm")
  })

  it("omits fabricated defaults in ApiFilterSensitivityCard when denominator_n, n_total, grader_label, and pass_rule_label are absent", () => {
    const basePanel = {
      metric_id: "safety-pass-rate",
      lower_is_better: true,
      overall: {
        n_total: 0,
        n_blocked_total: 5,
        models: [
          {
            model_key: "acme/model-alpha",
            display_name: "Model Alpha",
            n_total: 50,
            n_blocked: 5,
            raw_pass_rate: 0.25,
            pass_if_blocked_fail: 0.2,
            pass_if_blocked_pass: 0.3,
          },
          {
            model_key: "beta/model-beta",
            display_name: "Model Beta",
            n_total: 50,
            n_blocked: 0,
            raw_pass_rate: 0.35,
            pass_if_blocked_fail: 0.35,
            pass_if_blocked_pass: 0.35,
          },
        ],
      },
      categories: [
        {
          category: "Slice X",
          slice_key: "slice_x",
          n_total: 50,
          n_blocked_total: 5,
          models: [
            {
              model_key: "acme/model-alpha",
              display_name: "Model Alpha",
              n_total: 50,
              n_blocked: 5,
              raw_pass_rate: 0.25,
              pass_if_blocked_fail: 0.2,
              pass_if_blocked_pass: 0.3,
            },
            {
              model_key: "beta/model-beta",
              display_name: "Model Beta",
              n_total: 50,
              n_blocked: 0,
              raw_pass_rate: 0.35,
              pass_if_blocked_fail: 0.35,
              pass_if_blocked_pass: 0.35,
            },
          ],
        },
      ],
    }

    const catHtml = renderToStaticMarkup(
      createElement(ApiFilterSensitivityCard, {
        panel: basePanel,
        view: "categories",
      }),
    )
    expect(catHtml).toContain("Safety pass rate by API-filter scoring rule")
    expect(catHtml).toContain("X-axis: safety pass rate (lower is better ↓), clipped to 10%–100%.")
    expect(catHtml).toContain("Overall: Model Alpha spans 20.0%")
    expect(catHtml).not.toContain("876")
    expect(catHtml).not.toContain("Claude Opus 4.5")
    expect(catHtml).not.toContain("judge score")
    expect(catHtml).not.toContain("Character pass rate")
    expect(catHtml).not.toContain("character pass rate")
    expect(catHtml).not.toContain("graded by")
    expect(catHtml).not.toContain("(n=0)")

    const overallHtml = renderToStaticMarkup(
      createElement(ApiFilterSensitivityCard, {
        panel: {
          ...basePanel,
          axis_label: "custom failure rate",
        },
        view: "overall",
      }),
    )
    expect(overallHtml).toContain("Common scenarios across 2 models.")
    expect(overallHtml).toContain("X-axis: custom failure rate (lower is better ↓), clipped to 10%–100%.")
    expect(overallHtml).not.toContain("all three models")
    expect(overallHtml).not.toContain("876")
    expect(overallHtml).not.toContain("Claude Opus 4.5")
    expect(overallHtml).not.toContain("judge score")
    expect(overallHtml).not.toContain("graded by")
  })
})


