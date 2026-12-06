// @vitest-environment happy-dom

import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", async () => await import("./next-navigation-stub"))

import { BenchmarkGlanceBand } from "@/components/glance"
import type { BenchmarkGlance } from "@/lib/glance"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function glance(id: string): BenchmarkGlance {
  return {
    id, embedId: id, name: id, area: "safety", category: "safety", activity: "active",
    saturated: false, saturationIndex: null, modelsCount: 133, sourcesCount: 1,
    newestModelName: null, newestModelDate: null, related: [], relatedLabel: null,
    top: [], frontier: [], recordHolders: 0, claims: null,
  } as BenchmarkGlance
}

async function mount(id: string, respond: () => Promise<unknown>, fieldFallback?: unknown) {
  const fetchMock = vi.fn(respond)
  vi.stubGlobal("fetch", fetchMock)
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(createElement(BenchmarkGlanceBand, { benchmarkId: id, initialGlance: glance(id), fieldFallback } as never))
    await new Promise((r) => setTimeout(r, 10))
  })
  const notes = Array.from(container.querySelectorAll(".glance-note")).map((n) => n.textContent)
  const fallback = container.querySelector(".glance-fallback")?.textContent ?? null
  await act(async () => root.unmount())
  container.remove()
  return { notes, fallback, fetches: fetchMock.mock.calls.length }
}

const ok = (body: unknown) => async () => ({ ok: true, status: 200, json: async () => body })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("glance band field states", () => {
  it("shows Loading only while the field request is pending", async () => {
    const { notes } = await mount("pending-board", () => new Promise(() => {}))
    expect(notes).toEqual(["Loading…", "Loading…"])
  })

  it("draws the board's own chart when the field resolves to null", async () => {
    const chart = createElement("div", null, "BOARD CHART")
    const { notes, fallback } = await mount("lower-is-better-board", ok(null), chart)
    expect(fallback).toBe("BOARD CHART")
    expect(notes).toEqual([])
  })

  it("says there is nothing to chart when the field is null and no chart is given", async () => {
    const { notes } = await mount("unbounded-board", ok(null))
    expect(notes).toHaveLength(2)
    for (const note of notes) expect(note).toMatch(/^Nothing to chart/)
  })

  it("reports a failed request and retries it on the next mount", async () => {
    const failed = await mount("flaky-board", async () => ({ ok: false, status: 500, json: async () => ({}) }))
    expect(failed.notes).toEqual(["Could not load the scores for this chart.", "Could not load the scores for this chart."])
    const retried = await mount("flaky-board", ok(null))
    expect(retried.fetches).toBe(1)
    expect(retried.notes[0]).toMatch(/^Nothing to chart/)
  })
})
