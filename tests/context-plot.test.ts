import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ContextPlot } from "@/components/score-distribution"
import type { ScaffoldContextPayload } from "@/lib/collections"

// The strip's wording describes how its payload was built: trajectory runs
// (UK AISI), a collection's published scores (INESIA), or the derived
// per-source comparison. Compared as whole renders, so the test does not
// restate the copy.

function payload(overrides: Partial<ScaffoldContextPayload> = {}): ScaffoldContextPayload {
  return {
    harvestedAt: "2026-12-22T04:54:18Z",
    metricId: "accuracy",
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
        score: 0.2,
        scoreSe: 0.04,
        nTasks: 100,
        attemptsMin: 0,
        attemptsMax: 0,
        assisted: null,
        points: [{ scaffold: null, source: "LLM Stats", score: 0.5 }],
        hiddenCount: 0,
        conditionDiffersFromBestScoring: false,
      },
    ],
    hiddenTotal: 0,
    ...overrides,
  }
}

const render = (context: ScaffoldContextPayload) =>
  renderToStaticMarkup(createElement(ContextPlot, { context }))

describe("ContextPlot wording by how the payload was built", () => {
  it("keeps a trajectory payload as it rendered before the flag existed", () => {
    expect(render(payload({ fromTrajectories: true }))).toBe(render(payload()))
  })

  it("words a published-scores payload differently from a trajectory one", () => {
    expect(render(payload({ fromTrajectories: false }))).not.toBe(
      render(payload({ fromTrajectories: true })),
    )
  })

  it("leaves the derived per-source payload to its own label", () => {
    const derived = { subjectLabel: "This source", scoreScale: "raw" as const }
    expect(render(payload({ ...derived, fromTrajectories: false }))).toBe(
      render(payload(derived)),
    )
  })
})
