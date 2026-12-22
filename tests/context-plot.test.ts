// @vitest-environment happy-dom

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { ContextPlot } from "@/components/score-distribution"
import type { ScaffoldContextPayload } from "@/lib/collections"

// The strip's wording describes how its payload was built: trajectory runs
// (UK AISI), a collection's published scores (INESIA), or the derived
// per-source comparison. Renders are compared with each other part by
// part, so the test does not restate the copy.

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

/** The caption lines (first is the axis line) and the study mark's name. */
function parts(context: ScaffoldContextPayload) {
  const host = document.createElement("div")
  host.innerHTML = render(context)
  const plot = host.firstElementChild!
  const captions = Array.from(plot.lastElementChild!.children, (line) => line.textContent ?? "")
  // The study's own mark is drawn last on its strip.
  const strip = plot.querySelector('[role="img"]')!
  const marks = Array.from(strip.children).filter((child) => child.tagName === "BUTTON")
  return {
    axisLine: captions[0],
    otherCaptionLines: captions.slice(1),
    studyMarkName: marks[marks.length - 1].getAttribute("aria-label"),
  }
}

describe("ContextPlot wording by how the payload was built", () => {
  it("keeps a trajectory payload as it rendered before the flag existed", () => {
    expect(render(payload({ fromTrajectories: true }))).toBe(render(payload()))
  })

  it("words a published-scores payload's axis line and study mark apart from a trajectory one", () => {
    const published = parts(payload({ fromTrajectories: false }))
    const trajectory = parts(payload({ fromTrajectories: true }))
    expect(published.axisLine).not.toBe(trajectory.axisLine)
    expect(published.studyMarkName).not.toBe(trajectory.studyMarkName)
    expect(published.otherCaptionLines).toEqual(trajectory.otherCaptionLines)
    expect(published.otherCaptionLines.length).toBeGreaterThan(0)
  })

  it("leaves the derived per-source payload to its own label", () => {
    const derived = { subjectLabel: "This source", scoreScale: "raw" as const }
    expect(render(payload({ ...derived, fromTrajectories: false }))).toBe(
      render(payload(derived)),
    )
  })
})
