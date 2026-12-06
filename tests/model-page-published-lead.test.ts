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
// (SNAPSHOT_URL). Every expected value is read from that snapshot's published
// payloads: a reading's score and rank from the model summary's evaluation
// results, the lead from the model's cell on the merged board in the
// comparison index. Skipped when no snapshot is set.
const SNAPSHOT = (process.env.SNAPSHOT_URL || "").replace(/\/+$/, "")

async function payloads(routeId: string) {
  const backend = await import("@/lib/data-backend")
  const { fetchComparisonSlice } = await import("@/lib/hf-data")
  const summary = (await backend.getModelSummaryById(routeId)) as ModelEvaluationSummary | null
  if (!summary) throw new Error(`model ${routeId} is not in the snapshot`)
  const comparisonIndex = (await fetchComparisonSlice({ model: routeId })) as ComparisonIndex
  const evalHierarchy = (await backend.getEvalHierarchyData()) as EvalHierarchy
  return { summary, comparisonIndex, evalHierarchy }
}

type Rank = { position: number; total: number } | null

/** The model's published readings, by evaluation and metric summary id: each
 *  result's score and its rank (`position`/`total`) as the summary carries them. */
function publishedReadings(summary: ModelEvaluationSummary) {
  const byKey = new Map<string, Array<{ score: number; rank: Rank; benchmarkId: string | null }>>()
  for (const evals of Object.values(summary.evaluations_by_tag)) {
    for (const evaluation of evals) {
      for (const result of evaluation.evaluation_results) {
        const key = `${evaluation.eval_summary_id}|${result.metric_summary_id}`
        const { position, total } = result
        const reading = {
          score: result.score_details.score,
          rank: position != null && total != null && total > 0 ? { position, total } : null,
          benchmarkId: evaluation.benchmark_id ?? null,
        }
        const list = byKey.get(key) ?? byKey.set(key, []).get(key)!
        if (!list.some((r) => r.score === reading.score && r.rank?.position === reading.rank?.position)) list.push(reading)
      }
    }
  }
  return byKey
}

/** The model's cell on a benchmark's merged board, as the comparison index publishes it. */
function mergedCell(comparisonIndex: ComparisonIndex, identityKeys: Set<string>, benchmarkId: string) {
  const board = Object.values(comparisonIndex.evals).find((e) => e.is_merged && e.benchmark_id === benchmarkId)
  if (!board) throw new Error(`no merged board for ${benchmarkId} in the comparison index`)
  for (const metric of board.metrics) {
    const own = metric.scores.find((row) => identityKeys.has(row.model_route_id) && Number.isFinite(row.score))
    if (own) return { metricSummaryId: metric.metric_summary_id, score: own.score, slug: own.source_composite_slug ?? null }
  }
  throw new Error(`the model has no cell on the merged ${benchmarkId} board`)
}

/** Each reading shows the score and rank its evaluation result publishes. A
 *  row puts its readings on one scale, so a published fraction can show as its
 *  percentage (Artificial Analysis 0.814 beside Vals.ai's 82.576 on GPQA). */
function expectPublished(
  published: ReturnType<typeof publishedReadings>,
  reading: { evalSummaryId: string; metricSummaryId?: string; score: number; rank?: Rank },
) {
  const options = published.get(`${reading.evalSummaryId}|${reading.metricSummaryId}`)
  expect(options, `no published reading ${reading.evalSummaryId} ${reading.metricSummaryId}`).toBeDefined()
  const same = (x: number, y: number) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y))
  const match = options!.find(
    (r) => (same(reading.score, r.score) || same(reading.score, r.score * 100)) && JSON.stringify(r.rank) === JSON.stringify(reading.rank ?? null),
  )
  expect(match, `${reading.evalSummaryId} shows ${reading.score} ${JSON.stringify(reading.rank)}; published ${JSON.stringify(options)}`).toBeDefined()
}

function expectLeadIsCell(
  lead: { metricSummaryId?: string; compositeSlug?: string | null; scoreCanonical?: number | null },
  cell: ReturnType<typeof mergedCell>,
) {
  expect(lead.metricSummaryId).toBe(cell.metricSummaryId)
  expect(lead.compositeSlug).toBe(cell.slug)
  expect(lead.scoreCanonical).toBeCloseTo(cell.score, 9)
}

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;| /g, " ")
    .replace(/\s+/g, " ")
    .trim()

async function overlapRowsOf(routeId: string) {
  const { summary, comparisonIndex, evalHierarchy } = await payloads(routeId)
  const { buildBenchmarkGroups, buildOverlapSummaryInputs, comparisonRouteIdOf } = await import("@/components/benchmark-detail")
  const { buildOverlapRows } = await import("@/lib/overlaps")
  const { identityKeysOf } = await import("./comparison-fixture")
  const entries = Object.entries(summary.evaluations_by_tag).flatMap(([category, evals]) =>
    evals.flatMap((evaluation) =>
      evaluation.evaluation_results.map((result) => ({ evaluation, result, category: category.toLowerCase() as EvalTag })),
    ),
  )
  const groups = buildBenchmarkGroups(entries, {})
  const inputs = buildOverlapSummaryInputs(groups)
  const identityKeys = identityKeysOf(summary)
  const rows = buildOverlapRows({
    benchmarkIndex: evalHierarchy.benchmark_index,
    comparisonIndex,
    currentModelRouteId: comparisonRouteIdOf(summary),
    currentModelIdentityKeys: identityKeys,
    familyDisplayByKey: new Map(evalHierarchy.families.map((f) => [f.key, f.display_name])),
    leadReadings: inputs.leadReadings,
    summaryCandidates: inputs.candidates,
    summaryJoinRows: inputs.joinRows,
  })
  return { summary, comparisonIndex, evalHierarchy, identityKeys, groups, rows, published: publishedReadings(summary) }
}

function rowOf<T extends { canonicalKey?: string | null }>(rows: T[], benchmarkId: string): T {
  const row = rows.find((r) => r.canonicalKey === benchmarkId)
  if (!row) throw new Error(`no model-page row for benchmark ${benchmarkId}`)
  return row
}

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

  // Llama 3.1 8B's MMLU row joins several sources (Apertus, HELM MMLU, Epoch
  // AI, HELM Lite). Before, the page showed their mean, 58.7% on the snapshot
  // the test was written against, under the first source's name. The row must
  // lead with the model's cell on the merged `mmlu` board.
  it("leads Llama 3.1 8B's MMLU with the merged-board reading, its rank and source, and lists the others", async () => {
    const { summary, comparisonIndex, evalHierarchy, identityKeys, rows, published } = await overlapRowsOf(
      "meta-llama%2FLlama-3.1-8B-Instruct",
    )
    const cell = mergedCell(comparisonIndex, identityKeys, "mmlu")
    const mmlu = rowOf(rows, "mmlu")
    const lead = mmlu.appearances[0]
    expectLeadIsCell(lead, cell)
    expect(mmlu.leadIsMergedCell).toBe(true)
    expect(mmlu.appearances.length, "the row lists other readings beside the lead").toBeGreaterThan(1)
    for (const a of mmlu.appearances) expectPublished(published, a)
    // Every published MMLU reading of the lead's metric is listed in the row.
    const listed = new Set(mmlu.appearances.map((a) => `${a.evalSummaryId}|${a.metricSummaryId}`))
    const ofMetric = [...published].filter(([k, v]) => k.endsWith(`|${cell.metricSummaryId}`) && v.some((r) => r.benchmarkId === "mmlu"))
    expect(ofMetric.length).toBeGreaterThan(1)
    for (const [k] of ofMetric) expect(listed, `row lists ${k}`).toContain(k)

    const { BenchmarkDetail } = await import("@/components/benchmark-detail")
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
    expect(item).toContain(`href="/evals/${decodeURIComponent(lead.evalSummaryId)}"`)
    const shown = text(`<${item}`)
    // The readings are accuracies on [0, 1], shown as percentages.
    const scores = mmlu.appearances.map((a) => a.score)
    expect(scores.every((v) => v >= 0 && v <= 1)).toBe(true)
    const pct = (v: number) => `${(v * 100).toFixed(1)}%`
    expect(lead.rank).not.toBeNull()
    expect(shown).toMatch(new RegExp(`^MMLU (\\d+ subtasks )?${pct(lead.score).replace(".", "\\.")} #${lead.rank!.position} /${lead.rank!.total} `))
    const mean = pct(scores.reduce((x, y) => x + y, 0) / scores.length)
    if (mean !== pct(lead.score)) expect(shown).not.toContain(mean)
  }, 120_000)

  // MiMo-V2.5-Pro's GPQA row also lists a GPQA Diamond reading; each is the
  // cell of its own merged board. The GPQA row leads with the GPQA board's
  // cell and the GPQA Diamond row with its own.
  it("leads a row with its own benchmark's merged cell when it also lists a related benchmark's", async () => {
    const { comparisonIndex, identityKeys, rows, published } = await overlapRowsOf("XiaomiMiMo%2FMiMo-V2.5-Pro")
    const gpqa = rowOf(rows, "gpqa")
    expectLeadIsCell(gpqa.appearances[0], mergedCell(comparisonIndex, identityKeys, "gpqa"))
    expect(gpqa.appearances.some((a) => a.benchmarkId === "gpqa-diamond"), "the GPQA row lists a GPQA Diamond reading").toBe(true)
    expect(gpqa.appearances[0].benchmarkId).toBe("gpqa")
    for (const a of gpqa.appearances) expectPublished(published, a)
    const diamond = rowOf(rows, "gpqa-diamond")
    expectLeadIsCell(diamond.appearances[0], mergedCell(comparisonIndex, identityKeys, "gpqa-diamond"))
    for (const a of diamond.appearances) expectPublished(published, a)
  }, 120_000)

  // Hermes 2 Pro Mistral 7B reports MMLU only through open-medical-llm parts.
  // Before, the page showed their mean as "avg of N parts".
  it("shows no number for a benchmark reported only through parts, and each part's own reading", async () => {
    const { rows, groups, published } = await overlapRowsOf("NousResearch%2FHermes-2-Pro-Mistral-7B")
    const anatomy = "open-medical-llm%2Fmmlu-anatomy"
    const partsRow = rows.find((row) => row.appearances[0]?.parts?.some((p) => p.evalSummaryId === anatomy))
    if (!partsRow) throw new Error(`no model-page row made of parts holding ${anatomy}`)
    const lead = partsRow.appearances[0]
    expect(lead.score).toBeNaN()
    expect(lead.displayScore).toBe("")
    expect(lead.rank).toBeNull()
    const parts = lead.parts!
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) {
      const options = [...published].filter(([k]) => k.startsWith(`${p.evalSummaryId}|`)).flatMap(([, v]) => v)
      expect(options.length, `no published reading for part ${p.evalSummaryId}`).toBeGreaterThan(0)
      expect(options.map((r) => [r.score, r.rank])).toContainEqual([p.score, p.rank])
    }

    // The Researcher view's group for the same parts says how many parts, with no number.
    const group = groups.find((g) => g.variants.some((v) => v.evaluation.eval_summary_id === anatomy))
    if (!group) throw new Error(`no benchmark group holding ${anatomy}`)
    expect(group.avgRawScore).toBeNaN()
    expect(group.avgDisplayScore).toBe(`${parts.length} parts`)
  }, 120_000)
})
