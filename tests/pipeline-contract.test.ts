import { readFileSync } from "fs"
import path from "path"
import { fileURLToPath } from "url"

import { describe, expect, it } from "vitest"

import { isNotAssessable } from "../components/signals/signal-utils"
import type { ComparabilityStatus, RowAnnotations, Saturation } from "../lib/backend-artifacts"
import { TAGS_BASES } from "../lib/benchmark-tags"
import {
  aggregateComponentLabel,
  groupByHeadlineModel,
  judgeCellSummary,
  judgeConditionSummary,
  namesAggregateComponentModels,
  parseJudgeCondition,
  primaryMetricColumnKey,
} from "../lib/eval-processing"
import type { AggregateComponent, MergedBenchmarkSummary } from "../lib/eval-processing"
import { mergedSummaryToEvalSummary } from "../lib/merged-adapter"
import {
  SATURATION_CATEGORY_LABEL,
  SATURATION_REASON_TEXT,
  saturationForMetric,
} from "../lib/saturation-display"
import { SETUP_ITEMS, setupItemLabel, setupItemState } from "../lib/setup-items"

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures")

// Tier A — judge-condition view-column contracts.
//
// The producer now emits NULLABLE divergence booleans plus a
// comparability_status, and the view's metric_id is the RENAMED (effective)
// identity with the source's own channel name carried separately as
// metric_source_label. These assert the consumer honours both: a NULL flag
// never reads as "checked, no divergence", and a display label never
// becomes the metric identity.
describe("Tier A — pipeline contracts (judge-condition view columns)", () => {
  const divergence = (has: boolean | null) => ({
    has_variant_divergence: has,
    group_id: "g1",
    divergence_magnitude: 0.02,
    threshold_used: 0.05,
    threshold_basis: "fallback_default" as const,
    differing_setup_fields: [],
    scores_in_group: [0.8, 0.82],
    this_triple_score: 0.8,
    triple_count_in_group: 2,
    score_scale_anomaly: false,
    group_variant_breakdown: [],
    signal_version: "1.0",
  })
  const annotations = (has: boolean | null, status?: ComparabilityStatus): RowAnnotations => ({
    reproducibility_gap: null,
    provenance: null,
    variant_divergence: divergence(has),
    cross_party_divergence: null,
    comparability_status: status ?? null,
  })

  it("treats a NULL divergence flag as not assessable, never as false", () => {
    expect(isNotAssessable(annotations(null))).toBe(true)
    expect(isNotAssessable(annotations(false, "mixed_scale"))).toBe(true)
    expect(isNotAssessable(annotations(false, "no_bounds"))).toBe(true)
    // An assessed group with no divergence stays silent, as before.
    expect(isNotAssessable(annotations(false, "ok"))).toBe(false)
    expect(isNotAssessable(annotations(true, "ok"))).toBe(false)
    expect(isNotAssessable(null)).toBe(false)
  })

  it("reads the row's flat comparability_status when the annotation block has none", () => {
    expect(isNotAssessable(annotations(false), "mixed_scale")).toBe(true)
    expect(isNotAssessable(annotations(false), "ok")).toBe(false)
  })

  it("does not call a row not assessable when the snapshot never declared a verdict", () => {
    // The pre-judge warehouse struct has no verdict field at all and the
    // snapshot has no comparability_status. Reading that absence as
    // "not assessable" put the chip on every annotated row of every older
    // snapshot; its flat FALSE means "checked, no divergence".
    const olderShape = {
      reproducibility_gap: null,
      provenance: null,
      variant_divergence: {
        divergence_magnitude: 0.02,
        threshold_used: 0.05,
        differing_setup_fields: [],
      },
      cross_party_divergence: null,
    } as unknown as RowAnnotations
    expect(isNotAssessable(olderShape)).toBe(false)

    const olderShapeWithFlatFalse = {
      ...olderShape,
      variant_divergence: {
        ...(olderShape.variant_divergence as object),
        has_variant_divergence: false,
      },
    } as unknown as RowAnnotations
    expect(isNotAssessable(olderShapeWithFlatFalse)).toBe(false)

    // The status is the producer's own answer and outranks a NULL flag in
    // both directions.
    expect(isNotAssessable(annotations(null), "ok")).toBe(false)
    expect(isNotAssessable(olderShape, "mixed_scale")).toBe(true)
  })

  it("parses judge_condition into judges + source label, tolerating absence", () => {
    expect(parseJudgeCondition('{"judges":["openai/gpt-4o"],"label":"gpt_score"}')).toEqual({
      judges: ["openai/gpt-4o"],
      label: "gpt_score",
    })
    // NULL means the source disclosed no judge — never "no judge".
    expect(parseJudgeCondition(null)).toBeNull()
    expect(parseJudgeCondition("not json")).toBeNull()
  })

  it("trims, drops and dedupes judge ids so the panel size is the real one", () => {
    // A blank id would render "judged by " and a repeat would claim a
    // three-judge panel where two models graded.
    expect(
      parseJudgeCondition(
        '{"judges":[" openai/gpt-4o ","openai/gpt-4o","","   ",null,7],"label":" gpt_score "}',
      ),
    ).toEqual({ judges: ["openai/gpt-4o"], label: "gpt_score" })

    // A null / blank label is not a label.
    expect(parseJudgeCondition('{"judges":["openai/gpt-4o"],"label":null}')).toEqual({
      judges: ["openai/gpt-4o"],
      label: null,
    })
    expect(parseJudgeCondition('{"judges":["openai/gpt-4o"],"label":"   "}')).toEqual({
      judges: ["openai/gpt-4o"],
      label: null,
    })

    // Nothing left after the cleanup, and no label: not a judged row.
    expect(parseJudgeCondition('{"judges":["  ",""],"label":null}')).toBeNull()
    expect(parseJudgeCondition('{"judges":[]}')).toBeNull()
    expect(parseJudgeCondition('{"judges":"openai/gpt-4o"}')).toBeNull()
    expect(parseJudgeCondition('["openai/gpt-4o"]')).toBeNull()
  })

  it("summarises a judge condition with its raw ids alongside the display names", () => {
    const names: Record<string, string> = { "openai/gpt-4o-2024-05-13": "GPT-4o" }
    const displayName = (id: string) => names[id] ?? id

    // Two dated variants that folded into one survivor render the same
    // name, so the raw id has to travel with it.
    expect(
      judgeConditionSummary(
        '{"judges":["openai/gpt-4o-2024-05-13"],"label":"gpt_score"}',
        displayName,
      ),
    ).toEqual({
      label: "judged by GPT-4o",
      names: ["GPT-4o"],
      judges: ["openai/gpt-4o-2024-05-13"],
    })

    expect(
      judgeConditionSummary(
        '{"judges":["openai/gpt-4o-2024-05-13","meta/llama-4","meta/llama-4"],"label":"score"}',
        displayName,
      ),
    ).toMatchObject({ label: "mean of 2 judges" })

    // A label with no judges names nobody.
    expect(judgeConditionSummary('{"judges":[],"label":"score"}', displayName)).toBeNull()
    expect(judgeConditionSummary(null, displayName)).toBeNull()
  })

  it("carries a matrix cell's judge panel and the readings its pick left out", () => {
    const names: Record<string, string> = {
      "openai/gpt-4o-2024-05-13": "GPT-4o",
      "meta/llama-3.1-405b-instruct-turbo": "Llama 3.1 405B",
    }
    const displayName = (id: string) => names[id] ?? id
    const format = (score: number) => score.toFixed(2)
    const gpt = '{"judges":["openai/gpt-4o-2024-05-13"],"label":"safety_gpt_score"}'
    const llama =
      '{"judges":["meta/llama-3.1-405b-instruct-turbo"],"label":"safety_llama_score"}'

    // The cell shows the headline reading; the losing panel and its number
    // have nowhere to go but the tooltip.
    expect(
      judgeCellSummary(gpt, [{ judge_condition: llama, score: 0.21 }], displayName, format),
    ).toEqual({
      label: "judged by GPT-4o",
      tooltip:
        "Judge model id: openai/gpt-4o-2024-05-13\n"
        + "Other judge reports, not ranked:\n"
        + "judged by Llama 3.1 405B: 0.21",
    })

    // An alternate with no number is still named rather than dropped.
    expect(
      judgeCellSummary(gpt, [{ judge_condition: llama, score: null }], displayName, format)
        ?.tooltip,
    ).toContain("judged by Llama 3.1 405B: —")

    // Headline pick with an undisclosed judge, alternates disclosed: say so.
    expect(
      judgeCellSummary(null, [{ judge_condition: llama, score: 0.21 }], displayName, format),
    ).toMatchObject({ label: "1 other judge report" })

    // Nothing named a judge.
    expect(judgeCellSummary(null, [], displayName, format)).toBeNull()
    expect(judgeCellSummary(undefined, undefined, displayName, format)).toBeNull()
  })

  it("picks the matrix's ranking column from the eval's declared primary metric", () => {
    const metrics = [
      { column_key: "attack-success-rate", metric_id: "attack-success-rate", scope: "root" },
      {
        column_key: "harmbench-refusal-score",
        metric_id: "harmbench-refusal-score",
        scope: "root",
      },
      { column_key: "score::gaming", metric_id: "score", scope: "subtask" },
    ]

    expect(primaryMetricColumnKey(metrics, "harmbench-refusal-score")).toBe(
      "harmbench-refusal-score",
    )
    // No declared primary, or one no root column carries: no column stands in.
    expect(primaryMetricColumnKey(metrics, undefined)).toBeUndefined()
    expect(primaryMetricColumnKey(metrics, "not-a-metric")).toBeUndefined()
    expect(primaryMetricColumnKey(metrics, "score")).toBeUndefined()
    expect(primaryMetricColumnKey([], "score")).toBeUndefined()
    expect(primaryMetricColumnKey(undefined, undefined)).toBeUndefined()
  })

  it("groups a model's secondary readings under its headline row", () => {
    const row = (id: string, headline: boolean, tag: string) => ({
      tag,
      result: { model_route_id: id, model_info: { id, name: id }, is_headline: headline },
    })
    const rows = [
      row("a", true, "a-headline"),
      row("a", false, "a-judge-1"),
      row("a", false, "a-judge-2"),
      row("b", true, "b-headline"),
      row("b", false, "b-judge"),
      // Its model has no headline row on this page at all.
      row("c", false, "c-orphan"),
    ]
    const groups = groupByHeadlineModel(rows, (r) => r.result)
    expect(groups.map((g) => g.map((r) => r.tag))).toEqual([
      ["a-headline", "a-judge-1", "a-judge-2"],
      ["b-headline", "b-judge"],
      ["c-orphan"],
    ])
  })

  it("keeps the renamed metric_id as the identity and metric_source_label as display", () => {
    // The page's metric is the view's (renamed) metric_id — wb-score, not
    // the source's own gpt_score channel name.
    const merged: MergedBenchmarkSummary = {
      merged: true,
      evaluation_id: "wildbench",
      benchmark_id: "wildbench",
      display_name: "WildBench",
      grain: "benchmark",
      preferred_metric_id: "wb-score",
      preferred_metric_display_name: "WildBench score",
      preferred_from_registry: true,
      lower_is_better: false,
      sources_count: 1,
      all_sources_count: 1,
      results_count: 1,
      models_count: 1,
      best_result: null,
      aggregate_sources: [],
      metrics: [
        {
          metric_id: "wb-score",
          display_name: "WildBench score",
          results_count: 1,
          models_count: 1,
          sources_count: 1,
          lower_is_better: false,
        },
      ],
      slices: null,
      selected_metric_id: "wb-score",
      selected_lower_is_better: false,
      selected_slice_id: null,
      results: [
        {
          model_info: { name: "Model A", id: "org/model-a" },
          evaluation_id: "openeval%2Fwildbench",
          composite_slug: "openeval",
          score: 0.8,
          score_canonical: 0.8,
          scale_conversion: "curated",
          evaluation_timestamp: "2026-01-01T00:00:00Z",
          source_metadata: {
            source_name: "OpenEval",
            source_type: "leaderboard",
            source_organization_name: "OpenEval",
            evaluator_relationship: "third_party",
          },
          is_headline: true,
          metric_source_label: "gpt_score",
        },
      ],
    }
    const adapted = mergedSummaryToEvalSummary(merged)
    expect(adapted.leaderboard_metrics?.[0].column_key).toBe("wb-score")
    expect(adapted.model_results[0].result.metric_key).toBe("wb-score")
  })
})

describe("Tier A — pipeline contracts (setup-item reproducibility)", () => {
  // The backend scores every result against these item ids, in this order,
  // and the view row's reproducibility_gap carries them in three lists.
  it("names every setup item the backend scores, in its order", () => {
    expect(SETUP_ITEMS.map((item) => item.id)).toEqual([
      "decoding",
      "reasoning_budget",
      "output_length",
      "harness",
      "harness_version",
      "context_handling",
      "test_set",
      "attempts",
    ])
  })

  it("reads each item's state from its character in item_states", () => {
    const gap = {
      missing_fields: ["harness_version", "test_set"],
      populated_count: 1,
      required_count: 3,
      item_states: "nundmumu",
    }
    expect(SETUP_ITEMS.map((item) => setupItemState(gap, item.id))).toEqual([
      "not_applicable",
      "unknown",
      "not_applicable",
      "disclosed",
      "missing",
      "unknown",
      "missing",
      "unknown",
    ])
    expect(gap.missing_fields.map(setupItemLabel)).toEqual(["Harness version", "Test set"])
  })
})

// Pinned from a real snapshot by scripts/build-view-fields-fixture.mjs.
describe("Tier A — pipeline contracts (pooled readings' models)", () => {
  const read = <T,>(name: string): T =>
    JSON.parse(readFileSync(path.join(FIXTURES_DIR, "view-fields", name), "utf8")) as T
  const pooled = read<
    Array<{
      kind: "several_models" | "one_other_model" | "stated_platform" | "row_model_only" | "suite_parts"
      evaluation_id: string
      row_model_id: string
      aggregate_components: AggregateComponent[]
    }>
  >("aggregate-components.json")

  it("labels a cell's readings exactly when they are not all the row's model or one states a platform", () => {
    const expected = {
      several_models: true,
      one_other_model: true,
      stated_platform: true,
      row_model_only: false,
      suite_parts: false,
    }
    expect(new Set(pooled.map((row) => row.kind))).toEqual(new Set(Object.keys(expected)))
    for (const row of pooled) {
      expect(namesAggregateComponentModels(row.aggregate_components, row.row_model_id), row.kind).toBe(
        expected[row.kind],
      )
    }
  })

  it("gives readings of the row's own model no entity label, only a published field that tells them apart", () => {
    const rows = pooled.filter((row) => row.kind === "row_model_only")
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const comps = row.aggregate_components
      for (const c of comps) {
        const label = aggregateComponentLabel(c, "median", false, comps)
        const runs = ["", c.evaluation_timestamp ?? "", decodeURIComponent(c.evaluation_id)]
        const composite = c.composite_display_name ?? ""
        const published = [...runs, ...runs.map((run) => (run ? `${composite} · ${run}` : composite))]
        expect(published, `${row.evaluation_id}: ${label}`).toContain(label)
      }
    }
  })

  it("names a reading's own collection when it is not the page's (LiveBench 2025-05-30 on the 2026-01-08 page)", () => {
    // eval_results_view, evaluation livebench%2Flivebench, model openai/gpt-5 (a snapshot built by the backend #84 branch): the page's
    // composite is "LiveBench 2026-01-08"; these readings were published in the 2025-05-30 release.
    const reading = {
      evaluation_id: "livebench/2025-05-30/gpt-5-high",
      composite_slug: "livebench",
      composite_display_name: "LiveBench 2025-05-30",
      score: 95.833,
      normalized_score: null,
      evaluation_timestamp: null,
      source_name: "LiveBench",
      source_type: "documentation",
      source_organization_name: "LiveBench",
      evaluator_relationship: "third_party",
      model_id: "openai/gpt-5",
      model_display_name: "GPT-5",
      model_raw: "openai/gpt-5-high",
      inference_platform: null,
    } as unknown as AggregateComponent
    const comps = [reading, { ...reading, score: 98.0 }]
    expect(aggregateComponentLabel(reading, "median", false, comps, "LiveBench 2026-01-08")).toBe("LiveBench 2025-05-30")
    expect(aggregateComponentLabel(reading, "median", false, comps, "LiveBench 2025-05-30")).toBe("")
  })
})

// Pinned from a real snapshot by scripts/build-categories-fixture.mjs.
describe("Tier A, pipeline contracts (published benchmark categories)", () => {
  const { evals_view: rows } = JSON.parse(
    readFileSync(path.join(FIXTURES_DIR, "view-fields", "benchmark-categories.json"), "utf8"),
  ) as {
    evals_view: Array<{
      evaluation_id: string
      tags_basis: string
    }>
  }

  it("gives every row a tags_basis the frontend knows", () => {
    const known = new Set<string>(TAGS_BASES)
    const unknown = rows.filter((row) => !known.has(row.tags_basis)).map((row) => row.evaluation_id)
    expect(unknown).toEqual([])
  })
})

// Pinned from a real snapshot by scripts/build-saturation-fixture.mjs.
describe("Tier A — pipeline contracts (published saturation index)", () => {
  const fixture = JSON.parse(readFileSync(path.join(FIXTURES_DIR, "saturation", "saturation.json"), "utf8")) as {
    evals: Array<{
      evaluation_id: string
      primary_metric_id: string
      root_metric_ids: string[]
      saturation: Saturation
      saturation_by_metric: Saturation[]
    }>
    merged: Array<{
      benchmark_id: string
      grain: "benchmark" | "slice"
      preferred_metric_id: string
      metric_ids: string[]
      slice_ids: string[] | null
      saturation: Saturation
      saturation_by_metric: Saturation[]
    }>
    benchmark_index: Array<{ benchmark_id: string; is_slice: boolean; saturation: Saturation }>
    benchmark_index_by_evaluator: Array<{ benchmark_id: string; saturation_by_evaluator: Record<string, Saturation> }>
  }
  const CATEGORIES = Object.keys(SATURATION_CATEGORY_LABEL)
  const REASONS = Object.keys(SATURATION_REASON_TEXT)
  const all: Array<{ at: string; s: Saturation }> = [
    ...fixture.evals.flatMap((e) => [
      { at: `evals_view ${e.evaluation_id}.saturation`, s: e.saturation },
      ...e.saturation_by_metric.map((s, i) => ({ at: `evals_view ${e.evaluation_id}.saturation_by_metric[${i}]`, s })),
    ]),
    ...fixture.merged.flatMap((m) => [
      { at: `merged_evals_view ${m.benchmark_id}.saturation`, s: m.saturation },
      ...m.saturation_by_metric.map((s, i) => ({ at: `merged_evals_view ${m.benchmark_id}.saturation_by_metric[${i}]`, s })),
    ]),
    ...fixture.benchmark_index.map((b) => ({ at: `benchmark_index ${b.benchmark_id}.saturation`, s: b.saturation })),
    ...fixture.benchmark_index_by_evaluator.flatMap((b) =>
      Object.entries(b.saturation_by_evaluator).map(([name, s]) => ({
        at: `benchmark_index ${b.benchmark_id}.saturation_by_evaluator[${name}]`,
        s,
      })),
    ),
  ]

  it("has a label or sentence for every category and reason the producer publishes", () => {
    const seen = new Set<string>(all.flatMap(({ s }) => [s.category, s.reason]).filter((x): x is NonNullable<typeof x> => x != null))
    expect([...seen].filter((x) => !CATEGORIES.includes(x) && !REASONS.includes(x))).toEqual([])
  })

  it("finds the tile's record by metric id on per-source and merged pages", () => {
    for (const e of fixture.evals) {
      for (const metricId of e.saturation_by_metric.map((s) => s.metric_id as string)) {
        expect(saturationForMetric(e.saturation, e.saturation_by_metric, metricId)?.metric_id).toBe(metricId)
      }
    }
    for (const m of fixture.merged) {
      // A slice-grain row has one record per slice and metric.
      const slices = m.grain === "slice" ? (m.slice_ids ?? []) : [null]
      for (const slice of slices) {
        for (const metricId of m.metric_ids) {
          const s = saturationForMetric(m.saturation, m.saturation_by_metric, metricId, slice)
          expect([s?.metric_id, s?.slice_id ?? null], `${m.benchmark_id} ${slice} ${metricId}`).toEqual([metricId, slice])
        }
      }
    }
  })
})
