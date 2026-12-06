import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import type { ComparisonIndex, EvalHierarchy } from "@/lib/backend-artifacts"
import type { EvalTag, ModelEvaluationSummary } from "@/lib/benchmark-schema"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

// A model page leads each benchmark with one published reading: the model's
// cell on the benchmark's merged board, else the backend's rule among the
// row's readings. It computes no number of its own: no mean of sources, no
// mean of parts. These build the page's list from a real warehouse snapshot
// (SNAPSHOT_URL); the expected values are that snapshot's eval_results_view
// and comparison_scores rows (a snapshot built from registry and backend main,
// 2026-12-05T00-00-00Z). Skipped when no snapshot is set.
const SNAPSHOT = (process.env.SNAPSHOT_URL || "").replace(/\/+$/, "")

async function payloads(routeId: string) {
  const backend = await import("@/lib/data-backend")
  const { fetchComparisonSlice } = await import("@/lib/hf-data")
  const summary = (await backend.getModelSummaryById(routeId)) as ModelEvaluationSummary
  const comparisonIndex = (await fetchComparisonSlice({ model: routeId })) as ComparisonIndex
  const evalHierarchy = (await backend.getEvalHierarchyData()) as EvalHierarchy
  return { summary, comparisonIndex, evalHierarchy }
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;| /g, " ")
    .replace(/\s+/g, " ")
    .trim()

describe.skipIf(!SNAPSHOT)("model page lead values (vs SNAPSHOT_URL)", () => {
  let previous: string | undefined
  beforeAll(() => {
    previous = process.env.DATA_BACKEND
    process.env.DATA_BACKEND = "v2"
  })
  afterAll(() => {
    if (previous == null) delete process.env.DATA_BACKEND
    else process.env.DATA_BACKEND = previous
  })

  // Llama 3.1 8B on MMLU, Exact Match: Apertus 0.7243631613324625 (#9/16),
  // HELM MMLU 0.561, Epoch AI 0.561, HELM Lite 0.5. The merged `mmlu` board's
  // cell for the model is 0.7243631613324625 from swissai-apertus-evals. The
  // page showed 58.7%, the mean of the four, under the Apertus name.
  it("leads Llama 3.1 8B's MMLU with the merged-board reading, its rank and source, and lists the others", async () => {
    const { summary, comparisonIndex, evalHierarchy } = await payloads("meta-llama%2FLlama-3.1-8B-Instruct")
    const { buildBenchmarkGroups, buildOverlapSummaryInputs, comparisonRouteIdOf, BenchmarkDetail } = await import(
      "@/components/benchmark-detail"
    )
    const { AudienceModeProvider } = await import("@/components/audience-mode-provider")
    const html = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(BenchmarkDetail, { summary, benchmarkCards: {}, evalHierarchy, comparisonIndex }),
      ),
    )
    const start = html.indexOf('data-suite-row="mmlu"')
    expect(start).toBeGreaterThan(0)
    const item = html.slice(start, html.indexOf('role="button"', start + 30))
    expect(item).toContain('href="/evals/swissai-apertus-evals/mmlu"')
    const shown = text(`<${item}`)
    expect(shown).toMatch(/^MMLU 94 subtasks 72\.4% #9 \/16 /)
    expect(shown).not.toContain("58.7%")

    const { buildOverlapRows } = await import("@/lib/overlaps")
    const { identityKeysOf } = await import("./comparison-fixture")
    const entries = Object.entries(summary.evaluations_by_tag).flatMap(([category, evals]) =>
      evals.flatMap((evaluation) =>
        evaluation.evaluation_results.map((result) => ({ evaluation, result, category: category.toLowerCase() as EvalTag })),
      ),
    )
    const inputs = buildOverlapSummaryInputs(buildBenchmarkGroups(entries, {}))
    const rows = buildOverlapRows({
      benchmarkIndex: evalHierarchy.benchmark_index,
      comparisonIndex,
      currentModelRouteId: comparisonRouteIdOf(summary),
      currentModelIdentityKeys: identityKeysOf(summary),
      familyDisplayByKey: new Map(evalHierarchy.families.map((f) => [f.key, f.display_name])),
      leadReadings: inputs.leadReadings,
      summaryCandidates: inputs.candidates,
      summaryJoinRows: inputs.joinRows,
    })
    const mmlu = rows.find((row) => row.appearances.some((a) => a.evalSummaryId === "helm-lite%2Fmmlu"))!
    expect(mmlu.leadIsMergedCell).toBe(true)
    expect(mmlu.appearances.map((a) => [a.evalSummaryId, a.score, a.rank])).toEqual([
      ["swissai-apertus-evals%2Fmmlu", 0.7243631613324625, { position: 9, total: 16 }],
      ["epoch-ai-benchmarking%2Fmmlu", 0.561, { position: 86, total: 112 }],
      ["helm-mmlu%2Fmmlu", 0.561, { position: 68, total: 71 }],
      ["helm-lite%2Fmmlu", 0.5, { position: 75, total: 84 }],
    ])
  }, 120_000)

  // MiMo-V2.5-Pro's GPQA row lists Artificial Analysis on GPQA, 0.814 (#135/538),
  // and Vals.ai on GPQA Diamond, 82.576 (#60/136). Each is its own board's merged
  // cell. The GPQA row leads with the GPQA board's cell; Vals.ai leads the GPQA
  // Diamond row.
  it("leads a row with its own benchmark's merged cell when it also lists a related benchmark's", async () => {
    const { summary, comparisonIndex, evalHierarchy } = await payloads("XiaomiMiMo%2FMiMo-V2.5-Pro")
    const { buildBenchmarkGroups, buildOverlapSummaryInputs, comparisonRouteIdOf } = await import(
      "@/components/benchmark-detail"
    )
    const { buildOverlapRows } = await import("@/lib/overlaps")
    const { identityKeysOf } = await import("./comparison-fixture")
    const entries = Object.entries(summary.evaluations_by_tag).flatMap(([category, evals]) =>
      evals.flatMap((evaluation) =>
        evaluation.evaluation_results.map((result) => ({ evaluation, result, category: category.toLowerCase() as EvalTag })),
      ),
    )
    const inputs = buildOverlapSummaryInputs(buildBenchmarkGroups(entries, {}))
    const rows = buildOverlapRows({
      benchmarkIndex: evalHierarchy.benchmark_index,
      comparisonIndex,
      currentModelRouteId: comparisonRouteIdOf(summary),
      currentModelIdentityKeys: identityKeysOf(summary),
      familyDisplayByKey: new Map(evalHierarchy.families.map((f) => [f.key, f.display_name])),
      leadReadings: inputs.leadReadings,
      summaryCandidates: inputs.candidates,
      summaryJoinRows: inputs.joinRows,
    })
    const gpqa = rows.find((row) => row.canonicalKey === "gpqa")!
    expect(gpqa.appearances.map((a) => [a.evalSummaryId, a.rank])).toEqual([
      ["artificial-analysis-llms%2Fgpqa", { position: 135, total: 538 }],
      ["vals-ai%2Fgpqa-diamond", { position: 60, total: 136 }],
    ])
    expect(gpqa.appearances[0].scoreCanonical).toBeCloseTo(0.814, 9)
    const diamond = rows.find((row) => row.canonicalKey === "gpqa-diamond")!
    expect(diamond.appearances[0].evalSummaryId).toBe("vals-ai%2Fgpqa-diamond")
  }, 120_000)

  // Hermes 2 Pro Mistral 7B reports MMLU only through six open-medical-llm
  // parts, all Accuracy: anatomy 0.5555555555555556 (#119/180), clinical
  // knowledge 0.6754716981132075 (#113/180), college biology
  // 0.7083333333333334 (#111/180), college medicine 0.6184971098265896
  // (#91/180), medical genetics 0.67 (#131/180), professional medicine
  // 0.6801470588235294 (#101/180). The page showed their mean, 65.1%, as
  // "avg of 6 parts".
  it("shows no number for a benchmark reported only through parts, and each part's own reading", async () => {
    const { summary, comparisonIndex, evalHierarchy } = await payloads("NousResearch%2FHermes-2-Pro-Mistral-7B")
    const { buildBenchmarkGroups, buildOverlapSummaryInputs, comparisonRouteIdOf } = await import(
      "@/components/benchmark-detail"
    )
    const { buildOverlapRows } = await import("@/lib/overlaps")
    const { identityKeysOf } = await import("./comparison-fixture")
    const entries = Object.entries(summary.evaluations_by_tag).flatMap(([category, evals]) =>
      evals.flatMap((evaluation) =>
        evaluation.evaluation_results.map((result) => ({ evaluation, result, category: category.toLowerCase() as EvalTag })),
      ),
    )
    const groups = buildBenchmarkGroups(entries, {})
    const inputs = buildOverlapSummaryInputs(groups)
    const rows = buildOverlapRows({
      benchmarkIndex: evalHierarchy.benchmark_index,
      comparisonIndex,
      currentModelRouteId: comparisonRouteIdOf(summary),
      currentModelIdentityKeys: identityKeysOf(summary),
      familyDisplayByKey: new Map(evalHierarchy.families.map((f) => [f.key, f.display_name])),
      leadReadings: inputs.leadReadings,
      summaryCandidates: inputs.candidates,
      summaryJoinRows: inputs.joinRows,
    })
    const partsRow = rows.find((row) =>
      row.appearances[0]?.parts?.some((p) => p.evalSummaryId === "open-medical-llm%2Fmmlu-anatomy"),
    )!
    const lead = partsRow.appearances[0]
    expect(lead.score).toBeNaN()
    expect(lead.displayScore).toBe("")
    expect(lead.rank).toBeNull()
    expect(
      lead.parts!.map((p) => [p.evalSummaryId, p.metricName, p.score, p.rank]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ["open-medical-llm%2Fmmlu-anatomy", "Accuracy", 0.5555555555555556, { position: 119, total: 180 }],
      ["open-medical-llm%2Fmmlu-clinical-knowledge", "Accuracy", 0.6754716981132075, { position: 113, total: 180 }],
      ["open-medical-llm%2Fmmlu-college-biology", "Accuracy", 0.7083333333333334, { position: 111, total: 180 }],
      ["open-medical-llm%2Fmmlu-college-medicine", "Accuracy", 0.6184971098265896, { position: 91, total: 180 }],
      ["open-medical-llm%2Fmmlu-medical-genetics", "Accuracy", 0.67, { position: 131, total: 180 }],
      ["open-medical-llm%2Fmmlu-professional-medicine", "Accuracy", 0.6801470588235294, { position: 101, total: 180 }],
    ])

    // The Researcher view's group for the same parts says how many parts, with no number.
    const group = groups.find((g) => g.variants.some((v) => v.evaluation.eval_summary_id === "open-medical-llm%2Fmmlu-anatomy"))!
    expect(group.avgRawScore).toBeNaN()
    expect(group.avgDisplayScore).toBe("6 parts")
  }, 120_000)
})
