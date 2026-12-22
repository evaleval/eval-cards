// @vitest-environment happy-dom

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { EvalDetail } from "@/components/eval-detail"
import type { ScaffoldContextPayload } from "@/lib/collections"
import type {
  BenchmarkEvalSummary,
  BenchmarkLeaderboardRow,
  ModelResultForBenchmark,
} from "@/lib/eval-processing"

vi.mock("next/navigation", async () => await import("./next-navigation-stub"))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A curated Context payload is built on one metric. On a page with two root
// metrics (INESIA's HLE: accuracy, and calibration error where lower is
// better) the panel must not offer the accuracy strip while the page shows
// calibration error.

const METRICS = [
  {
    column_key: "accuracy",
    metric_id: "accuracy",
    metric_summary_id: "hle%3Aaccuracy",
    metric_name: "Accuracy",
    display_name: "Accuracy",
    lower_is_better: false,
    unit: "proportion",
    scope: "root" as const,
  },
  {
    column_key: "all-bins-calibration-error",
    metric_id: "all-bins-calibration-error",
    metric_summary_id: "hle%3Aall-bins-calibration-error",
    metric_name: "All-Bins Calibration Error",
    display_name: "All-Bins Calibration Error",
    lower_is_better: true,
    unit: "proportion",
    scope: "root" as const,
  },
]

const SOURCE = {
  source_name: "INESIA",
  source_type: "evaluation_run",
  source_organization_name: "INESIA",
  evaluator_relationship: "third_party",
}

const LETTERS = ["A", "B", "C", "D"]

const ROWS = LETTERS.map((letter, i) => ({
  model_info: { name: `Model ${letter}`, id: `org/model-${letter.toLowerCase()}` },
  model_route_id: `org%2Fmodel-${letter.toLowerCase()}`,
  evaluation_timestamp: "2026-01-01T00:00:00Z",
  source_metadata: SOURCE,
  source_data: { dataset_name: "HLE" },
  values: { accuracy: 0.1 + i * 0.1, "all-bins-calibration-error": 0.6 - i * 0.1 },
  metrics_present: 2,
})) as unknown as BenchmarkLeaderboardRow[]

const RESULTS = LETTERS.map((letter, i) => ({
  model_info: { name: `Model ${letter}`, id: `org/model-${letter.toLowerCase()}` },
  model_route_id: `org%2Fmodel-${letter.toLowerCase()}`,
  score: 0.1 + i * 0.1,
  score_details: { score: 0.1 + i * 0.1 },
  evaluation_timestamp: "2026-01-01T00:00:00Z",
  source_metadata: SOURCE,
  source_data: { dataset_name: "HLE" },
  result: {
    evaluation_name: "Accuracy",
    evaluation_timestamp: "2026-01-01T00:00:00Z",
    metric_config: { evaluation_description: "Accuracy", lower_is_better: false },
    score_details: { score: 0.1 + i * 0.1 },
  },
})) as unknown as ModelResultForBenchmark[]

function context(metricId: string | null): ScaffoldContextPayload {
  return {
    harvestedAt: "2026-12-22T04:54:18Z",
    metricId,
    officialTaskCount: 2500,
    contextSources: [{ id: "llm-stats", display_name: "LLM Stats" }],
    contextSourceDisplay: "LLM Stats",
    modelsWithoutContext: [],
    modelsWithoutAssisted: [],
    benchmarkLabel: "Humanity's Last Exam",
    collectionLabel: "INESIA evaluations",
    models: [
      {
        key: "org/model-a",
        displayName: "Model A",
        score: 0.1,
        scoreSe: 0.03,
        nTasks: 100,
        attemptsMin: 1,
        attemptsMax: 1,
        assisted: null,
        points: [{ scaffold: null, source: "LLM Stats", score: 0.2 }],
        hiddenCount: 0,
        conditionDiffersFromBestScoring: false,
      },
    ],
    hiddenTotal: 0,
  }
}

function summaryWith(
  payload: ScaffoldContextPayload,
  overrides: Record<string, unknown> = {},
): BenchmarkEvalSummary {
  return {
    evaluation_id: "inesia-evaluations%2Fhle",
    evaluation_name: "Humanity's Last Exam",
    benchmark_id: "hle",
    composite_benchmark_key: "inesia-evaluations",
    composite_benchmark_name: "INESIA evaluations",
    primary_metric_id: "accuracy",
    metric_config: {
      evaluation_description: "Accuracy",
      lower_is_better: false,
      min_score: 0,
      max_score: 1,
      unit: "proportion",
    },
    leaderboard_metrics: METRICS,
    leaderboard_rows: ROWS,
    model_results: RESULTS,
    models_count: 4,
    evaluator_names: ["INESIA"],
    source_types: [],
    third_party_ratio: 1,
    missing_generation_config_count: 0,
    best_model: { name: "Model D", score: 0.4 },
    worst_model: { name: "Model A", score: 0.1 },
    avg_score: 0.25,
    avg_score_norm: 0.25,
    collection: {
      collection_id: "inesia-evaluations",
      display_name: "INESIA evaluations",
      context: payload,
    },
    ...overrides,
  } as unknown as BenchmarkEvalSummary
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

async function render(
  payload: ScaffoldContextPayload,
  selectedMetricId?: string,
  options: { overrides?: Record<string, unknown>; activeSummary?: BenchmarkEvalSummary } = {},
) {
  // The panel loads through next/dynamic; load it first so it resolves
  // within the act below.
  await import("@/components/score-distribution")
  await act(async () =>
    root.render(
      createElement(
        AudienceModeProvider,
        null,
        createElement(EvalDetail, {
          summary: summaryWith(payload, options.overrides),
          activeSummary: options.activeSummary,
          selectedMetricId,
        }),
      ),
    ),
  )
}

/** The panel's view tabs, with the selected one marked. */
function viewTabs(): string[] {
  return Array.from(
    container.querySelectorAll('[role="tablist"][aria-label="Chart view"] [role="tab"]'),
    (tab) => `${tab.textContent?.trim()}${tab.getAttribute("aria-selected") === "true" ? "*" : ""}`,
  )
}

/** A control of the distribution panel: a view tab or a metric chip. */
function panelButton(label: string): HTMLButtonElement {
  const anchor =
    container.querySelector('[role="tablist"][aria-label="Chart view"]') ??
    container.querySelector('[aria-label="Distribution plot style"]')
  const panel = anchor?.closest('div[style*="padding"]')
  const button = Array.from(panel?.querySelectorAll("button") ?? []).find((b) => {
    const text = b.textContent?.trim() ?? ""
    return text === label || text.startsWith(`${label}·`)
  })
  if (!button) throw new Error(`no panel button ${label}`)
  return button as HTMLButtonElement
}

async function click(button: HTMLButtonElement) {
  await act(async () => button.click())
}

describe("EvalDetail curated Context view on a two-metric page", () => {
  it("withdraws the view when the panel switches to the other metric, and falls back", async () => {
    await render(context("accuracy"))
    await click(panelButton("Context"))
    expect(viewTabs()).toContain("Context*")

    await click(panelButton("All-Bins Calibration Error"))
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
    // The panel falls back to the distribution it draws for that metric.
    expect(container.querySelector('[aria-label="Distribution plot style"]')).not.toBeNull()

    // Back on the metric the payload was built on, the view is offered again.
    await click(panelButton("Accuracy"))
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(true)
  })

  it("does not offer the view on a page opened on the other metric", async () => {
    await render(context("accuracy"), "all-bins-calibration-error")
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
  })

  it("treats a payload without a metric id as the primary metric's", async () => {
    await render(context(null))
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(true)
    await act(async () => root.unmount())
    root = createRoot(container)
    await render(context(null), "all-bins-calibration-error")
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
  })

  it("offers a payload built on the second metric only under that metric", async () => {
    await render(context("all-bins-calibration-error"))
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
    await click(panelButton("All-Bins Calibration Error"))
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(true)
  })

  it("reads a legacy payload's metric off the page that owns it, not a selected sibling", async () => {
    // The payload predates metric_id and belongs to the accuracy page; the
    // sibling on show ranks on calibration error by default.
    const sibling = summaryWith(context(null), {
      evaluation_id: "inesia-evaluations%2Fhle-sibling",
      primary_metric_id: "all-bins-calibration-error",
      collection: undefined,
    })
    await render(context(null), undefined, { activeSummary: sibling })
    expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
  })

  describe("a column key that is another metric's id", () => {
    // Column "accuracy" holds calibration error; accuracy is column "acc-col".
    const crossed = {
      leaderboard_metrics: [
        { ...METRICS[0], column_key: "acc-col" },
        { ...METRICS[1], column_key: "accuracy" },
      ],
      leaderboard_rows: ROWS.map((row) => ({
        ...row,
        values: {
          "acc-col": row.values.accuracy,
          accuracy: row.values["all-bins-calibration-error"],
        },
      })),
    }

    it("withdraws an accuracy payload when calibration error is selected", async () => {
      await render(context("accuracy"), undefined, { overrides: crossed })
      expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(true)
      await click(panelButton("All-Bins Calibration Error"))
      expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
    })

    it("offers a calibration payload when calibration error is selected", async () => {
      await render(context("all-bins-calibration-error"), undefined, { overrides: crossed })
      expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(false)
      await click(panelButton("All-Bins Calibration Error"))
      expect(viewTabs().some((t) => t.startsWith("Context"))).toBe(true)
    })
  })
})
