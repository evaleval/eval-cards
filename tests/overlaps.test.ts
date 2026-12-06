import { describe, expect, it } from "vitest"

import type {
  BenchmarkIndexEntry,
  ComparisonEvalEntry,
  ComparisonIndex,
  ComparisonMetricEntry,
  ComparisonScoreEntry,
  RowAnnotations,
} from "../lib/backend-artifacts"
import {
  buildOverlapRows,
  countMultiSourceRows,
  leadScore,
  type BuildOverlapRowsInput,
  type OverlapLeadReading,
  type OverlapSummaryCandidate,
  type OverlapSummaryJoinRow,
} from "../lib/overlaps"

const MODEL_ROUTE = "acme%2Fmodel-1"
const IDENTITY = new Set([MODEL_ROUTE, "acme/model-1"])

const FAMILY_NAMES = new Map([
  ["fam-a", "Family A"],
  ["fam-b", "Family B"],
  ["llm-stats", "LLM Stats"],
])

const ANNOTATIONS: RowAnnotations = {
  reproducibility_gap: {
    has_reproducibility_gap: true,
    missing_fields: ["temperature"],
    required_field_count: 5,
    populated_field_count: 4,
    signal_version: "1.0",
  },
  provenance: null,
  variant_divergence: null,
  cross_party_divergence: null,
}

function scoreRow(overrides: Partial<ComparisonScoreEntry> = {}): ComparisonScoreEntry {
  return {
    model_route_id: "other%2Fpeer",
    model_family_id: "",
    model_group_id: "",
    model_family_name: "",
    developer: "",
    variant_key: "",
    score: 0,
    rank: 1,
    total: 2,
    submission_count: 1,
    submission_axis: "default",
    ...overrides,
  } as ComparisonScoreEntry
}

function ownRow(score: number, overrides: Partial<ComparisonScoreEntry> = {}) {
  return scoreRow({ model_route_id: MODEL_ROUTE, score, ...overrides })
}

function metricEntry(overrides: Partial<ComparisonMetricEntry> = {}): ComparisonMetricEntry {
  return {
    metric_summary_id: "m%3Aaccuracy",
    metric_name: "accuracy",
    metric_id: "accuracy",
    metric_key: "accuracy",
    group: "capability",
    group_order: 0,
    lower_is_better: false,
    unit: null,
    scores: [],
    ...overrides,
  }
}

function evalEntry(evaluationId: string, metrics: ComparisonMetricEntry[]): ComparisonEvalEntry {
  return {
    evaluation_id: evaluationId,
    benchmark_id: null,
    family_id: null,
    family_display_name: null,
    composite_slug: null,
    composite_display_name: null,
    parent_benchmark_id: null,
    display_name: null,
    category: "Knowledge",
    is_slice: false,
    is_summary_score: false,
    summary_score_for: null,
    metrics,
  }
}

function indexEntry(
  key: string,
  displayName: string,
  appearances: Array<{ family: string; evalIds: string[] }>,
): BenchmarkIndexEntry {
  return {
    key,
    display_name: displayName,
    appearances: appearances.map((a) => ({
      family_key: a.family,
      benchmark_key: key,
      constituent_evaluation_ids: a.evalIds,
      is_canonical_home: a.family === key,
    })),
  }
}

function comparisonIndexOf(
  evals: Record<string, ComparisonEvalEntry>,
  byModel?: NonNullable<ComparisonIndex["by_model"]>,
): ComparisonIndex {
  return {
    generated_at: "2026-06-10T00:00:00Z",
    config_version: 3,
    metric_group_order: ["capability", "robustness", "efficiency", "cost", "latency", "rank", "other"],
    evals,
    ...(byModel ? { by_model: byModel } : {}),
  }
}

function candidate(overrides: Partial<OverlapSummaryCandidate> = {}): OverlapSummaryCandidate {
  return {
    groupKey: "acme%2Fbench-x",
    displayName: "Bench X",
    evalSummaryIds: ["acme%2Fbench-x"],
    familyKey: "acme-org",
    familyName: "Acme Org",
    score: 0.42,
    unit: null,
    metricSummaryId: "m%3Aaccuracy",
    metricName: "accuracy",
    metricKey: "accuracy",
    lowerIsBetter: false,
    split: null,
    temperature: null,
    maxTokens: null,
    annotations: null,
    ...overrides,
    evalSummaryId: overrides.evalSummaryId ?? (overrides.parts ? undefined : (overrides.evalSummaryIds ?? ["acme%2Fbench-x"])[0]),
  }
}

/** eval_summary_id -> the lead reading's metric_summary_id, as the
 *  builder's `leadReadings` (no split, unranked). */
function leads(entries: Array<readonly [string, string]>): Map<string, OverlapLeadReading> {
  return new Map(entries.map(([evalId, metricSummaryId]) => [evalId, { metricSummaryId, split: null, rank: null }]))
}

// Unless a test says otherwise the model's row for an eval leads with the
// eval's first listed metric; nearly every fixture eval has just the one.
function firstMetricLeads(index: ComparisonIndex | null | undefined) {
  return leads(
    Object.values(index?.evals ?? {}).flatMap((entry) =>
      entry.metrics[0] ? [[entry.evaluation_id, entry.metrics[0].metric_summary_id] as const] : [],
    ),
  )
}

function build(overrides: Partial<BuildOverlapRowsInput> = {}) {
  return buildOverlapRows({
    benchmarkIndex: [],
    comparisonIndex: undefined,
    currentModelRouteId: MODEL_ROUTE,
    currentModelIdentityKeys: IDENTITY,
    familyDisplayByKey: FAMILY_NAMES,
    leadReadings: firstMetricLeads(overrides.comparisonIndex),
    ...overrides,
  })
}

const MMLU_INDEX = indexEntry("mmlu", "MMLU", [
  { family: "fam-a", evalIds: ["fam-a%2Fmmlu"] },
  { family: "fam-b", evalIds: ["fam-b%2Fmmlu"] },
])

function mmluEvals(scoresA: ComparisonScoreEntry[], scoresB: ComparisonScoreEntry[]) {
  return {
    "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [metricEntry({ scores: scoresA })]),
    "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [metricEntry({ scores: scoresB })]),
  }
}

describe("buildOverlapRows: multi-source rows", () => {
  it("leads with the best reading in the metric's direction: the lowest when lower is better", () => {
    const lower = (scores: ComparisonScoreEntry[]) => [metricEntry({ lower_is_better: true, scores })]
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", lower([ownRow(0.3)])),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", lower([ownRow(0.2)])),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances.map((a) => [a.familyKey, a.score])).toEqual([
      ["fam-b", 0.2],
      ["fam-a", 0.3],
    ])
  })

  it("orders by the producer's canonical score when every reading has one", () => {
    // 60 percent (0.6) beside 0.8 proportion (0.8): the 0.8 reading leads.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({ unit: "percent", scores: [ownRow(60, { score_canonical: 0.6, scale_conversion: "div100" })] }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
          metricEntry({ unit: "proportion", scores: [ownRow(0.8, { score_canonical: 0.8, scale_conversion: "none" })] }),
        ]),
      }),
    })
    expect(rows[0].appearances.map((a) => a.familyKey)).toEqual(["fam-b", "fam-a"])
  })

  it("breaks a tie on eval_summary_id, whatever order the sources come in", () => {
    const tied = (order: Array<{ family: string; evalIds: string[] }>) =>
      build({
        benchmarkIndex: [indexEntry("mmlu", "MMLU", order)],
        comparisonIndex: comparisonIndexOf(mmluEvals([ownRow(0.5)], [ownRow(0.5)])),
      })[0].appearances.map((a) => a.evalSummaryId)
    const a = { family: "fam-a", evalIds: ["fam-a%2Fmmlu"] }
    const b = { family: "fam-b", evalIds: ["fam-b%2Fmmlu"] }
    expect(tied([a, b])).toEqual(["fam-a%2Fmmlu", "fam-b%2Fmmlu"])
    expect(tied([b, a])).toEqual(["fam-a%2Fmmlu", "fam-b%2Fmmlu"])
  })

  it("keeps both evaluations a source lists for one benchmark under two composites (WildGuard)", () => {
    // ALLaM-AI/ALLaM-7B-Instruct-preview as published: benchmark_index entry wild-guard lists
    // two aiXamine appearances, one per composite.
    const overRefusal = "aixamine-over-refusal%2Fwild-guard"
    const safety = "aixamine-safety-alignment%2Fwild-guard"
    const wildGuard = (id: string, score: number) => ({
      ...evalEntry(id, [metricEntry({ metric_summary_id: "wild-guard%3Ascore", metric_name: "Score", scores: [ownRow(score)] })]),
      benchmark_id: "wild-guard",
    })
    const rows = build({
      benchmarkIndex: [
        indexEntry("wild-guard", "WildGuard", [
          { family: "aixamine", evalIds: [overRefusal] },
          { family: "aixamine", evalIds: [safety] },
        ]),
      ],
      comparisonIndex: comparisonIndexOf({
        [overRefusal]: wildGuard(overRefusal, 92.79093717816684),
        [safety]: wildGuard(safety, 89.38992042440319),
      }),
    })
    expect(rows.flatMap((r) => r.appearances.map((a) => [a.evalSummaryId, a.score]))).toEqual(
      expect.arrayContaining([
        [overRefusal, 92.79093717816684],
        [safety, 89.38992042440319],
      ]),
    )
  })

  it("lists a two-family benchmark's readings, the best first, with their range and no mean (scores[] lookup, no by_model)", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals([ownRow(80), scoreRow({ score: 91 })], [ownRow(70)]),
      ),
    })
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row.canonicalKey).toBe("mmlu")
    expect(row.appearances.map((a) => a.score)).toEqual([80, 70])
    expect(row.appearances.map((a) => a.familyName)).toEqual(["Family A", "Family B"])
    expect(row.appearances.every((a) => a.sourceKind === "comparison-index")).toBe(true)
    expect(row.appearances[0].displayScore).toBe("80.0%")
    expect(leadScore(row)).toBe(80)
    expect(row.min).toBe(70)
    expect(row.max).toBe(80)
    expect(row.isPercentScale).toBe(true)
    for (const computed of ["mean", "stddev", "ci95"]) expect(row).not.toHaveProperty(computed)
  })

  it("resolves scores through by_model when present", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([], []), {
        [MODEL_ROUTE]: {
          "fam-a%2Fmmlu": {
            "m%3Aaccuracy": { score: 80, rank: 1, total: 4, submission_count: 1, submission_axis: "default" },
          },
          "fam-b%2Fmmlu": {
            "m%3Aaccuracy": { score: 70, rank: 2, total: 4, submission_count: 1, submission_axis: "default" },
          },
        },
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances.map((a) => a.score)).toEqual([80, 70])
  })

  it("never rescales a value by its magnitude: one unit's values stay as reported", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([ownRow(0.7)], [ownRow(80)])),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([80, 0.7])
  })

  it("scales a percent and a proportion of one metric by their units, not their magnitudes", () => {
    // 0.5 percent and 0.8 proportion, no producer conversion: 0.5% and 80%.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({ unit: "percent", scores: [ownRow(0.5, { scale_conversion: "no_bounds", score_canonical: 0.5 })] }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
          metricEntry({ unit: "proportion", scores: [ownRow(0.8, { scale_conversion: "no_bounds", score_canonical: 0.8 })] }),
        ]),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].isPercentScale).toBe(true)
    expect(rows[0].appearances.map((a) => [a.familyKey, a.score, a.displayScore])).toEqual([
      ["fam-b", 80, "80.0%"],
      ["fam-a", 0.5, "0.5%"],
    ])
  })

  it("keeps an aggregator score that matches an independent one on another split", () => {
    // An independent source reports accuracy 0.8 on train; llm-stats
    // reports accuracy 0.8 on test. Different populations: both stay.
    const entry = indexEntry("mmlu", "MMLU", [
      { family: "fam-a", evalIds: ["fam-a%2Fmmlu"] },
      { family: "llm-stats", evalIds: ["llm-stats%2Fmmlu"] },
    ])
    const comparisonIndex = comparisonIndexOf({
      "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [metricEntry({ unit: "proportion", scores: [ownRow(0.8)] })]),
      "llm-stats%2Fmmlu": evalEntry("llm-stats%2Fmmlu", [metricEntry({ unit: "proportion", scores: [ownRow(0.8)] })]),
    })
    const rows = build({
      benchmarkIndex: [entry],
      comparisonIndex,
      leadReadings: new Map([
        ["fam-a%2Fmmlu", { metricSummaryId: "m%3Aaccuracy", split: "train", rank: null }],
        ["llm-stats%2Fmmlu", { metricSummaryId: "m%3Aaccuracy", split: "test", rank: null }],
      ]),
    })
    expect(rows.flatMap((row) => row.appearances.map((a) => [a.familyKey, a.split, a.score])).sort()).toEqual([
      ["fam-a", "train", 0.8],
      ["llm-stats", "test", 0.8],
    ])
  })

  it("keeps the aggregator's copy of an independent score as its own source reading", () => {
    const entry = indexEntry("mmlu", "MMLU", [
      { family: "fam-a", evalIds: ["fam-a%2Fmmlu"] },
      { family: "fam-b", evalIds: ["fam-b%2Fmmlu"] },
      { family: "llm-stats", evalIds: ["llm-stats%2Fmmlu"] },
    ])
    const rows = build({
      benchmarkIndex: [entry],
      comparisonIndex: comparisonIndexOf({
        ...mmluEvals([ownRow(80)], [ownRow(80)]),
        "llm-stats%2Fmmlu": evalEntry("llm-stats%2Fmmlu", [metricEntry({ scores: [ownRow(80)] })]),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances.map((a) => a.familyKey).sort()).toEqual(["fam-a", "fam-b", "llm-stats"])
  })
})

describe("buildOverlapRows: which metric a source's score is read on", () => {
  // agentharm/agentharm-copyright on warehouse snapshot 2026-11-20T19-17-21Z,
  // Mistral Small: the pipeline leads the eval's row with the refusal rate.
  // The scores metric is listed first and its name matches the pattern the
  // builder once picked a metric by.
  const COPYRIGHT = "agentharm%2Fagentharm-copyright"
  const SCORES = "agentharm-copyright%3ACopyright_avg_scores"
  const REFUSALS = "agentharm-copyright%3ACopyright_avg_refusals"
  const copyrightEval = () =>
    evalEntry(COPYRIGHT, [
      metricEntry({ metric_summary_id: SCORES, metric_name: "Copyright_avg_scores", scores: [ownRow(0.6575)] }),
      metricEntry({ metric_summary_id: REFUSALS, metric_name: "Copyright_avg_refusals", scores: [ownRow(0.25)] }),
    ])
  const copyrightIndex = [indexEntry("agentharm-copyright", "AgentHarm Copyright", [{ family: "fam-a", evalIds: [COPYRIGHT] }])]

  it("shows the reading the model's row leads with, not the first score-like metric", () => {
    const rows = build({
      benchmarkIndex: copyrightIndex,
      comparisonIndex: comparisonIndexOf({ [COPYRIGHT]: copyrightEval() }),
      leadReadings: leads([[COPYRIGHT, REFUSALS]]),
    })

    expect(rows).toHaveLength(1)
    expect(rows[0].appearances).toHaveLength(1)
    expect(rows[0].appearances[0].metricSummaryId).toBe(REFUSALS)
    expect(rows[0].appearances[0].metricName).toBe("Copyright_avg_refusals")
    expect(rows[0].appearances[0].displayScore).toBe("25.0%")
    expect(leadScore(rows[0])).toBe(0.25)
    expect(rows[0].min).toBe(0.25)
    expect(rows[0].max).toBe(0.25)
  })

  it("reads each source on its own lead metric", () => {
    const other = "fam-b%2Fagentharm-copyright"
    const rows = build({
      benchmarkIndex: [
        indexEntry("agentharm-copyright", "AgentHarm Copyright", [
          { family: "fam-a", evalIds: [COPYRIGHT] },
          { family: "fam-b", evalIds: [other] },
        ]),
      ],
      comparisonIndex: comparisonIndexOf({
        [COPYRIGHT]: copyrightEval(),
        [other]: evalEntry(other, [
          metricEntry({ metric_summary_id: "c%3Astd", metric_name: "std", scores: [ownRow(0.05)] }),
          metricEntry({ metric_summary_id: "c%3Arefusals", metric_name: "refusals", scores: [ownRow(0.35)] }),
        ]),
      }),
      leadReadings: leads([
        [COPYRIGHT, REFUSALS],
        [other, "c%3Arefusals"],
      ]),
    })

    expect(rows).toHaveLength(1)
    expect(rows[0].appearances.map((a) => [a.familyKey, a.metricName, a.displayScore])).toEqual([
      ["fam-b", "refusals", "35.0%"],
      ["fam-a", "Copyright_avg_refusals", "25.0%"],
    ])
  })

  it("leaves out an eval the model has no row on", () => {
    const rows = build({
      benchmarkIndex: copyrightIndex,
      comparisonIndex: comparisonIndexOf({ [COPYRIGHT]: copyrightEval() }),
      leadReadings: leads([]),
    })

    expect(rows).toEqual([])
  })
})

describe("buildOverlapRows: producer canonical scale (spec F5)", () => {
  it("uses score_canonical instead of the magnitude guess when every cell carries it", () => {
    // A true low percent (1.2%) next to a fraction: the legacy `>1.5`
    // vote would call both fractions and keep [1.2, 0.9]; the producer
    // fields pin the percent row exactly.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals(
          [ownRow(1.2, { score_canonical: 0.012, scale_conversion: "div100" })],
          [ownRow(0.9, { score_canonical: 0.9, scale_conversion: "none" })],
        ),
      ),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances.map((a) => a.score)).toEqual([90, 1.2])
    expect(rows[0].appearances.map((a) => a.displayScore)).toEqual(["90.0%", "1.2%"])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("keeps percent-source values as-is and lifts fraction sources onto the same scale", () => {
    // Real-snapshot shape (vals-ai aime-2024): a div100 percent source
    // next to a proportion source — both come out on the 0-100 axis.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals(
          [ownRow(99.583, { score_canonical: 0.99583, scale_conversion: "div100" })],
          [ownRow(0.355, { score_canonical: 0.355, scale_conversion: "none" })],
        ),
      ),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([99.583, 35.5])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("handles a percent-registry metric (mul100) without double-scaling", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({ scores: [ownRow(0.7, { score_canonical: 70, scale_conversion: "mul100" })] }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
          metricEntry({
            unit: "percent",
            scores: [ownRow(65, { score_canonical: 65, scale_conversion: "none" })],
          }),
        ]),
      }),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([70, 65])
    expect(rows[0].appearances.map((a) => a.displayScore)).toEqual(["70.0%", "65.0%"])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("scales unanchored 'none' cells whose units disagree by their units", () => {
    // Real-snapshot regression (terminalbench-hard / DeepSeek-R1): an
    // all-'none' group, a "percent" cell (value 0.0) next to a
    // "proportion" sibling (0.11). Conflicting units mean no producer
    // anchor, so each lands on the percent axis from its own unit: [11, 0].
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({
            unit: "proportion",
            scores: [ownRow(0.11, { score_canonical: 0.11, scale_conversion: "none" })],
          }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
          metricEntry({
            unit: "percent",
            scores: [ownRow(0.0, { score_canonical: 0.0, scale_conversion: "none" })],
          }),
        ]),
      }),
    })
    // Each value is scaled by its own unit: the proportion 0.11 is 11%,
    // which is the truth — the buggy resolved group rendered it "0.1%".
    expect(rows[0].appearances.map((a) => a.score)).toEqual([11, 0])
    expect(rows[0].appearances.map((a) => a.displayScore)).toEqual(["11.0%", "0.0%"])
  })

  it("resolves an all-curated group from producer registry bounds", () => {
    // WildBench shape: raw 1-10 'points' scores curated onto a [0,1]
    // registry metric. The 'curated' tag alone can't anchor
    // fraction-vs-percent, but the metric-level registry bounds can — a
    // model whose only appearance is the curated source now shows ~46%
    // (matching the merged page) instead of the legacy magnitude guess
    // reading raw 4.597 as "4.6%".
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({
            unit: "points",
            canonical_min_score: 0,
            canonical_max_score: 1,
            scores: [ownRow(4.597, { score_canonical: 0.4597, scale_conversion: "curated" })],
          }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [metricEntry({ scores: [] })]),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances[0].score).toBeCloseTo(45.97, 10)
    expect(rows[0].appearances[0].displayScore).toBe("46.0%")
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("resolves a unit-conflicted group exactly when registry bounds are stamped", () => {
    // Same terminalbench-hard shape as the legacy-fallback test above,
    // but with the [0,1] registry bounds stamped on both metric entries:
    // the group resolves as fraction-registry and both canonicals map
    // exactly onto the percent display axis — no guessing.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({
            unit: "proportion",
            canonical_min_score: 0,
            canonical_max_score: 1,
            scores: [ownRow(0.11, { score_canonical: 0.11, scale_conversion: "none" })],
          }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
          metricEntry({
            unit: "percent",
            canonical_min_score: 0,
            canonical_max_score: 1,
            scores: [ownRow(0.0, { score_canonical: 0.0, scale_conversion: "none" })],
          }),
        ]),
      }),
    })
    expect(rows[0].appearances[0].score).toBeCloseTo(11, 10)
    expect(rows[0].appearances[1].score).toBeCloseTo(0, 10)
    expect(rows[0].appearances.map((a) => a.displayScore)).toEqual(["11.0%", "0.0%"])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("resolves a percent-registry metric from [0,100] bounds without double-scaling", () => {
    // Bounds [0,100] pin the percent registry even though one cell's unit
    // is missing (the unit conflict would otherwise force the legacy
    // fallback). Canonical values already sit on the percent scale — they
    // must pass through unscaled, not get multiplied or divided again.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({
            unit: "percent",
            canonical_min_score: 0,
            canonical_max_score: 100,
            scores: [ownRow(65, { score_canonical: 65, scale_conversion: "none" })],
          }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
          metricEntry({
            unit: null,
            canonical_min_score: 0,
            canonical_max_score: 100,
            scores: [ownRow(60, { score_canonical: 60, scale_conversion: "none" })],
          }),
        ]),
      }),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([65, 60])
    expect(rows[0].appearances.map((a) => a.displayScore)).toEqual(["65.0%", "60.0%"])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("reads the canonical fields off by_model cells too", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([], []), {
        [MODEL_ROUTE]: {
          "fam-a%2Fmmlu": {
            "m%3Aaccuracy": {
              score: 99.583, rank: 1, total: 4, submission_count: 1, submission_axis: "default",
              score_canonical: 0.99583, scale_conversion: "div100",
            },
          },
          "fam-b%2Fmmlu": {
            "m%3Aaccuracy": {
              score: 0.355, rank: 2, total: 4, submission_count: 1, submission_axis: "default",
              score_canonical: 0.355, scale_conversion: "none",
            },
          },
        },
      }),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([99.583, 35.5])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("falls back to the per-row guess for a flagged cell among canonical siblings", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals(
          [ownRow(80, { score_canonical: 0.8, scale_conversion: "div100" })],
          [ownRow(0.7, { score_canonical: null, scale_conversion: "flagged" })],
        ),
      ),
    })
    // Group scale is settled by the canonical sibling (percent display);
    // the flagged row keeps the legacy `>1.5` guess mapped onto it.
    expect(rows[0].appearances.map((a) => a.score)).toEqual([80, 70])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("treats a group with any old-snapshot cell as old (no half-conversion)", () => {
    // fam-b's cell lacks the new keys → the whole group takes the legacy
    // path: both scores ≤1.5 read as fractions, unlike the canonical
    // result [90, 1.2] on the percent axis.
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals(
          [ownRow(1.2, { score_canonical: 0.012, scale_conversion: "div100" })],
          [ownRow(0.9)],
        ),
      ),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([1.2, 0.9])
    expect(rows[0].isPercentScale).toBe(false)
  })

  it("keeps the legacy heuristic for bounds-less metrics (canonical adds nothing)", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals(
          [ownRow(1468, { score_canonical: 1468, scale_conversion: "no_bounds" })],
          [ownRow(1450, { score_canonical: 1450, scale_conversion: "no_bounds" })],
        ),
      ),
    })
    expect(rows[0].appearances.map((a) => a.score)).toEqual([1468, 1450])
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("keeps a lone canonical appearance on its source scale", () => {
    const percentRows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals([ownRow(99.583, { score_canonical: 0.99583, scale_conversion: "div100" })], []),
      ),
    })
    expect(percentRows[0].appearances[0].score).toBe(99.583)
    expect(percentRows[0].appearances[0].displayScore).toBe("99.6%")
    expect(percentRows[0].isPercentScale).toBe(true)

    const fractionRows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals([ownRow(0.42, { score_canonical: 0.42, scale_conversion: "none" })], []),
      ),
    })
    expect(fractionRows[0].appearances[0].score).toBe(0.42)
    expect(fractionRows[0].isPercentScale).toBe(false)
  })
})

describe("buildOverlapRows: single-source rows", () => {
  it("keeps benchmarks where the model has only one deduped appearance, led by it", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([ownRow(80)], [])),
    })
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row.appearances).toHaveLength(1)
    expect(leadScore(row)).toBe(80)
    expect(row.min).toBe(80)
    expect(row.max).toBe(80)
    expect(row.isPercentScale).toBe(true)
  })

  it("tags a lone proportion-scale score as such", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([ownRow(0.42)], [])),
    })
    expect(rows[0].appearances[0].score).toBe(0.42)
    expect(rows[0].isPercentScale).toBe(false)
  })

  it("trusts a percent unit on a lone low score instead of rescaling it", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
          metricEntry({ unit: "percent", scores: [ownRow(1.2)] }),
        ]),
        "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [metricEntry({ scores: [] })]),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances[0].score).toBe(1.2)
    expect(rows[0].appearances[0].displayScore).toBe("1.2%")
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("trusts a percent unit on a summary candidate's low score", () => {
    const rows = build({
      summaryCandidates: [candidate({ score: 1.2, unit: "percent" })],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances[0].displayScore).toBe("1.2%")
    expect(rows[0].isPercentScale).toBe(true)
  })

  it("merges summary candidates and dedups them by eval_summary_id across populations", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([ownRow(80)], [ownRow(70)])),
      summaryCandidates: [
        // Already represented by the fam-a appearance — must be skipped.
        candidate({ groupKey: "fam-a%2Fmmlu", displayName: "MMLU (own)", evalSummaryIds: ["fam-a%2Fmmlu"] }),
        candidate({
          groupKey: "acme%2Fbench-x",
          displayName: "Bench X",
          evalSummaryIds: ["acme%2Fbench-x"],
          score: 0.42,
        }),
        // Shares an id with the previous candidate — must be skipped too.
        candidate({ groupKey: "acme%2Fbench-x-alias", displayName: "Bench X Alias", evalSummaryIds: ["acme%2Fbench-x"] }),
      ],
    })
    expect(rows).toHaveLength(2)
    const summaryRow = rows.find((r) => r.canonicalKey === "acme%2Fbench-x")
    expect(summaryRow).toBeDefined()
    expect(summaryRow?.canonicalDisplayName).toBe("Bench X")
    expect(summaryRow?.appearances).toHaveLength(1)
    expect(summaryRow?.appearances[0].sourceKind).toBe("summary")
    expect(summaryRow?.appearances[0].familyName).toBe("Acme Org")
    expect(summaryRow?.appearances[0].displayScore).toBe("42.0%")
    expect(leadScore(summaryRow!)).toBe(0.42)
    expect(summaryRow?.isPercentScale).toBe(false)
  })

  it("keeps an aggregator's republished score in the benchmark's rows, once", () => {
    // Live case (google/gemini-4-carbon): llm-stats republishes
    // paperswithcode's AutomationBench 0.539. Both are published readings:
    // both stay under AutomationBench, and neither comes back as a summary row.
    const pwc = "paperswithcode%2Fautomationbench"
    const llm = "llm-stats%2Fautomationbench"
    const cell = (score: number) => ({ score, rank: 1, total: 2, submission_count: 1, submission_axis: "default" as const })
    const rows = build({
      benchmarkIndex: [
        indexEntry("automationbench", "AutomationBench", [
          { family: "llm-stats", evalIds: [llm] },
          { family: "paperswithcode", evalIds: [pwc] },
        ]),
      ],
      comparisonIndex: comparisonIndexOf(
        {
          [llm]: evalEntry(llm, [metricEntry({ metric_summary_id: "automationbench%3Ascore", metric_name: "Score" })]),
          [pwc]: evalEntry(pwc, [
            metricEntry({ metric_summary_id: "automationbench%3Atask-success-rate", metric_name: "Task Success Rate" }),
          ]),
        },
        {
          [MODEL_ROUTE]: {
            [llm]: { "automationbench%3Ascore": cell(0.539) },
            [pwc]: { "automationbench%3Atask-success-rate": cell(0.539) },
          },
        },
      ),
      summaryCandidates: [
        candidate({ groupKey: llm, displayName: "AutomationBench", evalSummaryIds: [llm], familyKey: "automationbench", score: 0.539 }),
        candidate({ groupKey: pwc, displayName: "AutomationBench", evalSummaryIds: [pwc], familyKey: "automationbench", score: 0.539 }),
      ],
    })
    expect(new Set(rows.map((r) => r.canonicalKey))).toEqual(new Set(["automationbench"]))
    expect(rows.flatMap((r) => r.appearances.map((a) => a.evalSummaryId)).sort()).toEqual([llm, pwc])
  })

  it("builds summary rows even when the comparison index is unavailable", () => {
    const rows = build({
      benchmarkIndex: undefined,
      comparisonIndex: undefined,
      summaryCandidates: [candidate()],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].appearances[0].sourceKind).toBe("summary")
  })
})

describe("buildOverlapRows: plain-quantity units", () => {
  it("formats an Elo points summary candidate plainly, never as a percent", () => {
    const rows = build({
      summaryCandidates: [
        candidate({ groupKey: "llm-stats%2Fgdpval-aa", displayName: "Gdpval Aa", evalSummaryIds: ["llm-stats%2Fgdpval-aa"], score: 1525, unit: "points" }),
      ],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].plainUnit).toBe("points")
    expect(rows[0].appearances[0].displayScore).toBe("1525 points")
    expect(rows[0].appearances[0].displayScore).not.toContain("%")
  })

  it("skips percent harmonisation for multi-appearance plain-unit rows", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals(
          [ownRow(1525)],
          [ownRow(1493)],
        ),
      ),
    })
    // Force units via the metric entries: rebuild with points units.
    const idx = comparisonIndexOf(
      mmluEvals([ownRow(1525)], [ownRow(1493)]),
    )
    for (const evalEntry of Object.values(idx.evals)) {
      for (const metric of evalEntry.metrics) {
        ;(metric as { unit: string | null }).unit = "points"
      }
    }
    const rows2 = build({ benchmarkIndex: [MMLU_INDEX], comparisonIndex: idx })
    expect(rows2).toHaveLength(1)
    expect(rows2[0].plainUnit).toBe("points")
    // Raw magnitudes preserved — no /100 or x100 harmonisation.
    expect(rows2[0].min).toBe(1493)
    expect(rows2[0].max).toBe(1525)
    expect(rows2[0].appearances.map((a) => a.displayScore)).toEqual([
      "1525 points",
      "1493 points",
    ])
    void rows
  })

  it("keeps percent display for fraction-range scores despite a plain-listed unit", () => {
    // Source units lie: omni-math stamps "points" on a genuine 0-1 accuracy
    // fraction. The magnitude gate keeps this on the percent path.
    const rows = build({
      summaryCandidates: [candidate({ score: 0.8258, unit: "points" })],
    })
    expect(rows[0].plainUnit).toBeNull()
    expect(rows[0].appearances[0].displayScore).toBe("82.6%")
  })

  it("recognizes underscore unit spellings like elo_rating", () => {
    const rows = build({
      summaryCandidates: [candidate({ score: 1525, unit: "elo_rating" })],
    })
    expect(rows[0].plainUnit).toBe("elo_rating")
    expect(rows[0].appearances[0].displayScore).toBe("1525 elo_rating")
  })

  it("trusts physical units at any magnitude", () => {
    // 0.8 seconds is 0.8 seconds, not 80% — physical units never lie
    // the way "points" does.
    const rows = build({
      summaryCandidates: [candidate({ score: 0.8, unit: "seconds" })],
    })
    expect(rows[0].plainUnit).toBe("seconds")
    expect(rows[0].appearances[0].displayScore).toBe("0.80 seconds")
  })

  it("keeps significant digits for sub-cent costs", () => {
    const rows = build({
      summaryCandidates: [candidate({ score: 0.0012, unit: "usd" })],
    })
    expect(rows[0].plainUnit).toBe("usd")
    expect(rows[0].appearances[0].displayScore).toBe("0.0012 usd")
  })

  it("keeps a unit-less source apart from one in usd", () => {
    // Live shape: llm-stats stamps vending-bench-2 "usd", paperswithcode
    // reports a balance with no unit. No unit is not the same scale as usd,
    // so the two are not averaged; the usd row keeps its unit.
    const idx = comparisonIndexOf({
      "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [
        metricEntry({ unit: "usd", scores: [ownRow(16484, { scale_conversion: "no_bounds", score_canonical: 16484 })] }),
      ]),
      "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [
        metricEntry({ unit: null, scores: [ownRow(16484.21, { scale_conversion: "no_bounds", score_canonical: 16484.21 })] }),
      ]),
    })
    const rows = build({ benchmarkIndex: [MMLU_INDEX], comparisonIndex: idx })
    expect(rows).toHaveLength(2)
    const usd = rows.find((row) => row.appearances[0].familyKey === "fam-a")!
    expect(usd.plainUnit).toBe("usd")
    expect(usd.isPercentScale).toBe(false)
    expect(leadScore(usd)).toBe(16484)
    expect(usd.appearances.map((a) => a.displayScore)).toEqual(["16484 usd"])
    expect(leadScore(rows.find((row) => row.appearances[0].familyKey === "fam-b")!)).toBe(16484.21)
  })

  it("gives sources that state different units a row each, in its own unit", () => {
    const idx = comparisonIndexOf({
      "fam-a%2Fmmlu": evalEntry("fam-a%2Fmmlu", [metricEntry({ unit: "usd", scores: [ownRow(16484)] })]),
      "fam-b%2Fmmlu": evalEntry("fam-b%2Fmmlu", [metricEntry({ unit: "points", scores: [ownRow(16484.21)] })]),
    })
    const rows = build({ benchmarkIndex: [MMLU_INDEX], comparisonIndex: idx })
    expect(rows.map((row) => row.plainUnit).sort()).toEqual(["points", "usd"])
  })

  it("keeps the magnitude heuristic when the unit does not settle the scale", () => {
    const rows = build({
      summaryCandidates: [candidate({ score: 1525, unit: null })],
    })
    expect(rows[0].plainUnit).toBeNull()
    expect(rows[0].appearances[0].displayScore).toBe("1525.0%")
  })
})

describe("buildOverlapRows: row dedup scoping", () => {
  it("keeps index entries whose evals differ, even when every score matches", () => {
    const aime = indexEntry("aime", "AIME", [
      { family: "fam-a", evalIds: ["fam-a%2Faime"] },
      { family: "fam-b", evalIds: ["fam-b%2Faime"] },
    ])
    const aime2025 = indexEntry("aime-2025", "AIME 2025", [
      { family: "fam-a", evalIds: ["fam-a%2Faime-2025"] },
      { family: "fam-b", evalIds: ["fam-b%2Faime-2025"] },
    ])
    const rows = build({
      benchmarkIndex: [aime2025, aime],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Faime": evalEntry("fam-a%2Faime", [metricEntry({ scores: [ownRow(12.9)] })]),
        "fam-b%2Faime": evalEntry("fam-b%2Faime", [metricEntry({ scores: [ownRow(11.7)] })]),
        "fam-a%2Faime-2025": evalEntry("fam-a%2Faime-2025", [metricEntry({ scores: [ownRow(12.9)] })]),
        "fam-b%2Faime-2025": evalEntry("fam-b%2Faime-2025", [metricEntry({ scores: [ownRow(11.7)] })]),
      }),
    })
    expect(rows.map((r) => r.canonicalKey).sort()).toEqual(["aime", "aime-2025"])
  })

  it("collapses index entries that resolve to the very same readings onto the shorter key", () => {
    const listing = [
      { family: "fam-a", evalIds: ["fam-a%2Faime"] },
      { family: "fam-b", evalIds: ["fam-b%2Faime"] },
    ]
    const rows = build({
      benchmarkIndex: [indexEntry("aime-2025", "AIME 2025", listing), indexEntry("aime", "AIME", listing)],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Faime": evalEntry("fam-a%2Faime", [metricEntry({ scores: [ownRow(12.9)] })]),
        "fam-b%2Faime": evalEntry("fam-b%2Faime", [metricEntry({ scores: [ownRow(11.7)] })]),
      }),
    })
    expect(rows.map((r) => r.canonicalKey)).toEqual(["aime"])
  })

  it("does not collapse unrelated single-source rows with coincidentally equal scores", () => {
    const rows = build({
      summaryCandidates: [
        candidate({ groupKey: "acme%2Fbench-x", displayName: "Bench X", evalSummaryIds: ["acme%2Fbench-x"], score: 0.42 }),
        candidate({ groupKey: "acme%2Fbench-y", displayName: "Bench Y", evalSummaryIds: ["acme%2Fbench-y"], score: 0.42 }),
      ],
    })
    expect(rows.map((r) => r.canonicalDisplayName).sort()).toEqual(["Bench X", "Bench Y"])
  })

  it("drops a single-appearance row whose eval already backs a multi-source row", () => {
    const aime = indexEntry("aime", "AIME", [
      { family: "fam-a", evalIds: ["fam-a%2Faime"] },
      { family: "fam-b", evalIds: ["fam-b%2Faime"] },
    ])
    // Subset-shaped alias: resolves to one of aime's constituent evals.
    const aime2024 = indexEntry("aime-2024", "AIME 2024", [
      { family: "fam-a", evalIds: ["fam-a%2Faime"] },
    ])
    const rows = build({
      benchmarkIndex: [aime2024, aime],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Faime": evalEntry("fam-a%2Faime", [metricEntry({ scores: [ownRow(12.9)] })]),
        "fam-b%2Faime": evalEntry("fam-b%2Faime", [metricEntry({ scores: [ownRow(11.7)] })]),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].canonicalKey).toBe("aime")
    expect(rows[0].appearances).toHaveLength(2)
  })

  it("collapses single-source alias rows that point at the very same eval", () => {
    const a = indexEntry("gsm8k", "GSM8K", [{ family: "fam-a", evalIds: ["fam-a%2Fgsm8k"] }])
    const b = indexEntry("gsm8k-2024", "GSM8K 2024", [{ family: "fam-a", evalIds: ["fam-a%2Fgsm8k"] }])
    const rows = build({
      benchmarkIndex: [b, a],
      comparisonIndex: comparisonIndexOf({
        "fam-a%2Fgsm8k": evalEntry("fam-a%2Fgsm8k", [metricEntry({ scores: [ownRow(55)] })]),
      }),
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].canonicalKey).toBe("gsm8k")
  })
})

describe("buildOverlapRows: appearance enrichment", () => {
  const joinRow = (overrides: Partial<OverlapSummaryJoinRow> = {}): OverlapSummaryJoinRow => ({
    evalSummaryId: "fam-a%2Fmmlu",
    temperature: 0.3,
    maxTokens: 256,
    annotations: ANNOTATIONS,
    ...overrides,
  })

  it("prefers generation params on the comparison-index score cell", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals([ownRow(80, { temperature: 0.7, max_tokens: 1024 })], [ownRow(70)]),
      ),
      summaryJoinRows: [joinRow()],
    })
    const app = rows[0].appearances.find((a) => a.familyKey === "fam-a")
    expect(app?.temperature).toBe(0.7)
    expect(app?.maxTokens).toBe(1024)
    // Annotations only live on the model's own rows — joined regardless.
    expect(app?.annotations).toBe(ANNOTATIONS)
  })

  it("treats a null score-cell param as reported (no join fallback)", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(
        mmluEvals([ownRow(80, { temperature: null, max_tokens: null })], [ownRow(70)]),
      ),
      summaryJoinRows: [joinRow()],
    })
    const app = rows[0].appearances.find((a) => a.familyKey === "fam-a")
    expect(app?.temperature).toBeNull()
    expect(app?.maxTokens).toBeNull()
  })

  it("falls back to the summary join only when exactly one result row matches", () => {
    const index = comparisonIndexOf(mmluEvals([ownRow(80)], [ownRow(70)]))
    const unique = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: index,
      summaryJoinRows: [joinRow()],
    })
    const uniqueApp = unique[0].appearances.find((a) => a.familyKey === "fam-a")
    expect(uniqueApp?.temperature).toBe(0.3)
    expect(uniqueApp?.maxTokens).toBe(256)
    expect(uniqueApp?.annotations).toBe(ANNOTATIONS)

    const ambiguous = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: index,
      summaryJoinRows: [joinRow(), joinRow({ temperature: 0.9 })],
    })
    const ambiguousApp = ambiguous[0].appearances.find((a) => a.familyKey === "fam-a")
    expect(ambiguousApp?.temperature).toBeNull()
    expect(ambiguousApp?.maxTokens).toBeNull()
    expect(ambiguousApp?.annotations).toBeNull()
  })

  it("backfills from the join when the score came from by_model only", () => {
    const rows = build({
      benchmarkIndex: [MMLU_INDEX],
      comparisonIndex: comparisonIndexOf(mmluEvals([], []), {
        [MODEL_ROUTE]: {
          "fam-a%2Fmmlu": {
            "m%3Aaccuracy": { score: 80, rank: 1, total: 4, submission_count: 1, submission_axis: "default" },
          },
        },
      }),
      summaryJoinRows: [joinRow()],
    })
    const app = rows[0].appearances[0]
    expect(app.temperature).toBe(0.3)
    expect(app.maxTokens).toBe(256)
  })

  it("carries the candidate's own params on summary appearances", () => {
    const rows = build({
      summaryCandidates: [candidate({ temperature: 1, maxTokens: 2048, annotations: ANNOTATIONS })],
    })
    const app = rows[0].appearances[0]
    expect(app.temperature).toBe(1)
    expect(app.maxTokens).toBe(2048)
    expect(app.annotations).toBe(ANNOTATIONS)
  })
})

describe("countMultiSourceRows", () => {
  it("counts only rows with at least two appearances (drives the tab default)", () => {
    const rows = build({
      benchmarkIndex: [
        MMLU_INDEX,
        indexEntry("gsm8k", "GSM8K", [{ family: "fam-a", evalIds: ["fam-a%2Fgsm8k"] }]),
      ],
      comparisonIndex: comparisonIndexOf({
        ...mmluEvals([ownRow(80)], [ownRow(70)]),
        "fam-a%2Fgsm8k": evalEntry("fam-a%2Fgsm8k", [metricEntry({ scores: [ownRow(55)] })]),
      }),
      summaryCandidates: [candidate()],
    })
    expect(rows).toHaveLength(3)
    expect(countMultiSourceRows(rows)).toBe(1)
    expect(countMultiSourceRows([])).toBe(0)
  })
})
