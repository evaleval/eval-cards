// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from "react"
import { createRoot } from "react-dom/client"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import type { ComparisonIndex, EvalHierarchy } from "@/lib/backend-artifacts"
import type { BenchmarkEvalSummary, ModelEvaluationSummary } from "@/lib/eval-processing"

import { fixtureIndex, fixtureRawHierarchy, useSnapshot } from "./comparison-fixture"

vi.mock("next/navigation", () => import("./next-navigation-stub"))
vi.mock("@/lib/dashboard-data-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dashboard-data-client")>()),
  fetchPeerRanks: () => Promise.resolve({}),
}))

// While no comparison data is available (still loading, failed, or a snapshot
// without the tables) the surfaces get `comparisonIndex = null`. They must
// still render, with every control, and show only what needs no peer scores:
// no histograms or ranks, overlaps ungrouped, the signals strip from the
// summary alone. Each case also renders the whole index, so every null-state
// marker is one the loaded state does not show.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const MODEL = "openai%2Fgpt-5.5"
const HISTOGRAM_EVAL = "llm-stats%2Fterminal-bench-2"
const ADD_MODEL = 'button[aria-label="Add a model to this histogram"]'

let restore: () => void
let full: ComparisonIndex
let hierarchy: EvalHierarchy
let model: ModelEvaluationSummary
let evalSummary: BenchmarkEvalSummary

beforeAll(async () => {
  restore = useSnapshot()
  full = fixtureIndex()
  const { cleanHierarchy } = await import("@/lib/clean-hierarchy")
  const { decorateHierarchyDerivedTags } = await import("@/lib/benchmark-tags")
  hierarchy = decorateHierarchyDerivedTags(cleanHierarchy(fixtureRawHierarchy(), full))
  const backend = await import("@/lib/data-backend")
  model = (await backend.getModelSummaryById(MODEL)) as ModelEvaluationSummary
  evalSummary = (await backend.getEvalSummaryById("llm-stats%2Fwmdp"))!
})

afterAll(() => restore?.())

interface View {
  text: string
  addModelButtons: number
  /** Each source line in the opened row drawers: label, provenance and evaluation link. */
  sources: Array<{ name: string; provenance: string | null; href: string | null }>
}

/** Mount `element`, click each labelled control in turn (each must exist),
 *  and return what is on the page after mounting and after every click.
 *  With `expandRows`, every benchmark row of the single list is opened
 *  first, so each row's sources are on the page. */
async function views(element: ReactElement, labels: string[] = [], expandRows = false): Promise<View[]> {
  const { AudienceModeProvider } = await import("@/components/audience-mode-provider")
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  const seen: View[] = []
  const look = () =>
    seen.push({
      text: document.body.textContent ?? "",
      addModelButtons: document.querySelectorAll(ADD_MODEL).length,
      sources: Array.from(document.querySelectorAll(".model-drawer-source-line")).map((line) => {
        const link = line.querySelector<HTMLAnchorElement>("a.model-drawer-source-link")
        return {
          name: (link ?? line.querySelector(".model-drawer-source-name"))?.textContent?.trim() ?? "",
          provenance: line.querySelector(".model-drawer-prov")?.textContent?.trim() ?? null,
          href: link?.getAttribute("href")?.split("?")[0] ?? null,
        }
      }),
    })
  try {
    await act(async () => {
      root.render(createElement(AudienceModeProvider, null, element))
    })
    if (expandRows) {
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[role="button"].grid[aria-expanded="false"]'))
      expect(rows.length, "benchmark rows").toBeGreaterThan(0)
      for (const row of rows) await act(async () => row.click())
    }
    look()
    for (const label of labels) {
      const button =
        document.querySelector<HTMLElement>(`button[aria-label="${label}"]`) ??
        Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === label) ??
        null
      expect(button, `control "${label}"`).not.toBeNull()
      await act(async () => button!.click())
      look()
    }
  } finally {
    await act(async () => root.unmount())
    container.remove()
    document.body.innerHTML = ""
  }
  return seen
}

describe("surfaces with no comparison data", () => {
  it("model page: every view renders, with no plots, ranks or grouped overlaps", async () => {
    const { BenchmarkDetail } = await import("@/components/benchmark-detail")
    // The model page is one list; its view toggle is List / Bar grid.
    const render = (index: ComparisonIndex | null) =>
      views(createElement(BenchmarkDetail, { summary: model, evalHierarchy: hierarchy, comparisonIndex: index }), [
        "Bar grid",
      ])
    const [mount, barGrid] = await render(null)
    const loaded = await render(full)

    for (const view of [mount, barGrid]) {
      expect(view.text).toContain("Terminal-Bench 2.0")
      expect(view.text).not.toContain("%2F")
      expect(view.addModelButtons).toBe(0)
      expect(view.text).not.toMatch(/Rank \d+ of \d+/)
      // Overlaps ungrouped: no row merges sources without peer scores.
      expect(view.text).not.toMatch(/\(\d+ src\)/)
    }
    expect(loaded[0].text).toMatch(/\(2 src\)/)
    expect(loaded[0].text).not.toContain("%2F")
  })

  it("histogram embed: says there is no histogram for the pair", async () => {
    const { BenchmarkDetail } = await import("@/components/benchmark-detail")
    expect(full.by_model?.[MODEL]?.[HISTOGRAM_EVAL]).toBeDefined()
    const render = (index: ComparisonIndex | null) =>
      views(
        createElement(BenchmarkDetail, {
          summary: model,
          evalHierarchy: hierarchy,
          comparisonIndex: index,
          embedSurface: "histogram",
          embedTargetEvalId: HISTOGRAM_EVAL,
        }),
      )
    const [empty] = await render(null)
    expect(empty.text).toContain("No histogram available for this model/benchmark pair.")
    expect(empty.addModelButtons).toBe(0)
    const [loaded] = await render(full)
    expect(loaded.text).not.toContain("No histogram available")
    expect(loaded.text).toMatch(/Rank \d+ of \d+/)
  })

  it("reported-metrics embed: lists the model's own results, overlaps ungrouped", async () => {
    const { BenchmarkDetail } = await import("@/components/benchmark-detail")
    const render = (index: ComparisonIndex | null) =>
      views(
        createElement(BenchmarkDetail, {
          summary: model,
          evalHierarchy: hierarchy,
          comparisonIndex: index,
          embedSurface: "reported-metrics",
        }),
        [],
        true,
      )
    const [empty] = await render(null)
    expect(empty.text).toContain("4 shown")
    // Overlaps ungrouped: no row merges sources without peer scores.
    expect(empty.text).not.toMatch(/\(\d+ src\)/)
    // Every source reading stays, under its source's name, provenance and evaluation link.
    expect(empty.sources).toEqual(
      expect.arrayContaining([
        { name: "Papers with Code", provenance: "Third-party", href: "/evals/paperswithcode/terminal-bench-2" },
        { name: "LLM Stats", provenance: "Lab-reported", href: "/evals/llm-stats/terminal-bench-2" },
      ]),
    )
    expect(empty.sources).toHaveLength(4)
    expect(empty.text).not.toContain("%2F")
    expect(empty.addModelButtons).toBe(0)
    const [loaded] = await render(full)
    expect(loaded.text).toMatch(/\(2 src\)/)
  })

  it("signals strip: all four tiles, cross-source signals from the summary alone", async () => {
    const { BenchmarkSignalsStrip } = await import("@/components/signals/benchmark-signals-strip")
    const render = async (index: ComparisonIndex | null) => {
      const [view] = await views(
        createElement(BenchmarkSignalsStrip, { summary: evalSummary, evalHierarchy: hierarchy, comparisonIndex: index }),
      )
      return view.text
    }
    const empty = await render(null)
    for (const tile of ["Reproducibility", "Completeness", "Provenance", "Comparability"]) expect(empty).toContain(tile)
    expect(empty).toContain("Single-source benchmark: 1 reporting org.")
    expect(empty).toContain("Only one source reports this benchmark.")
    const loaded = await render(full)
    expect(loaded).toContain("2 sources report this benchmark, but no model is reported by more than one.")
    expect(loaded).not.toContain("Only one source reports this benchmark.")
  })
})
