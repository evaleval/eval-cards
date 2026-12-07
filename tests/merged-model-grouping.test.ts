// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { MergedBenchmarkSummary, MergedObservationRow } from "@/lib/eval-processing"

import { setSearchParams } from "./next-navigation-stub"

// A merged benchmark page lists every model once. Each source's reading
// of the model, and each other arm a source reports, sits beneath the
// model's row with its own score, standing, source and setup. These mount
// the real page on a merged payload and read what a viewer sees.

let payload: MergedBenchmarkSummary

vi.mock("next/navigation", () => import("./next-navigation-stub"))
vi.mock("@/lib/use-comparison-index", () => ({ useComparisonIndex: () => null }))
vi.mock("@/lib/dashboard-data-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/dashboard-data-client")>()),
  fetchMergedBenchmarkSummary: () => Promise.resolve(payload),
  fetchPeerRanks: () => Promise.resolve({}),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SOURCES: Record<string, string> = {
  "llm-stats": "LLM Stats",
  "artificial-analysis": "Artificial Analysis",
  epoch: "Epoch AI",
}

const MODELS: Record<string, string> = {
  fable: "Claude Fable 5.2",
  opus: "Claude Opus 5",
  gpt: "GPT-6",
  sonnet: "Claude Sonnet 5",
}

function reading(
  source: string,
  model: string,
  score: number,
  condition?: Record<string, string>,
  overrides: Partial<MergedObservationRow> = {},
): MergedObservationRow {
  const developer = model === "gpt" ? "openai" : "anthropic"
  return {
    model_info: { name: MODELS[model], id: `${developer}/${model}`, developer },
    model_route_id: `${developer}%2F${model}`,
    model_key: `${developer}/${model}`,
    evaluation_id: `${source}%2Fhle`,
    composite_slug: source,
    composite_display_name: SOURCES[source],
    score,
    score_canonical: score,
    scale_conversion: "none",
    evaluation_timestamp: "2026-11-01T00:00:00Z",
    source_metadata: {
      source_name: SOURCES[source],
      source_type: "leaderboard",
      source_organization_name: SOURCES[source],
      evaluator_relationship: "third_party",
    },
    is_headline: true,
    protocol_condition: condition ? JSON.stringify(condition) : undefined,
    ...overrides,
  }
}

const arm = (source: string, model: string, score: number, condition: Record<string, string>) =>
  reading(source, model, score, condition, { is_headline: false })

function mergedPayload(results: MergedObservationRow[], lowerIsBetter = false): MergedBenchmarkSummary {
  const slugs = Array.from(new Set(results.map((r) => r.composite_slug)))
  return {
    merged: true,
    evaluation_id: "hle",
    benchmark_id: "hle",
    display_name: "Humanity's Last Exam",
    grain: "benchmark",
    preferred_metric_id: "accuracy",
    preferred_metric_display_name: "Accuracy",
    preferred_from_registry: true,
    lower_is_better: lowerIsBetter,
    sources_count: slugs.length,
    all_sources_count: slugs.length,
    results_count: results.length,
    models_count: 3,
    best_result: null,
    aggregate_sources: slugs.map((slug) => ({
      evaluation_id: `${slug}%2Fhle`,
      composite_slug: slug,
      composite_display_name: SOURCES[slug],
      models_count: 2,
      results_count: 2,
      reports_preferred: true,
      slice_only: false,
    })),
    metrics: [
      {
        metric_id: "accuracy",
        display_name: "Accuracy",
        results_count: results.length,
        models_count: 3,
        sources_count: slugs.length,
        lower_is_better: lowerIsBetter,
      },
    ],
    slices: null,
    selected_metric_id: "accuracy",
    selected_lower_is_better: lowerIsBetter,
    selected_min_score: 0,
    selected_max_score: 1,
    selected_slice_id: null,
    results,
  }
}

interface Page {
  container: HTMLElement
  text: () => string
  /** The desktop table's model rows, in order. */
  modelRows: () => HTMLTableRowElement[]
  /** The text of each cell of one model row's expanded reading list. */
  expand: (route: string) => Promise<string[][]>
  close: () => Promise<void>
}

async function mount(results: MergedObservationRow[], query = "", lowerIsBetter = false): Promise<Page> {
  payload = mergedPayload(results, lowerIsBetter)
  setSearchParams(query)
  const { AudienceModeProvider } = await import("@/components/audience-mode-provider")
  const { MergedBenchmarkView } = await import("@/components/merged-benchmark-view")
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      createElement(AudienceModeProvider, null, createElement(MergedBenchmarkView, { benchmarkId: "hle" })),
    )
  })
  const rowFor = (route: string) =>
    container.querySelector<HTMLTableRowElement>(`tr[id="row-${route}"]`)
  return {
    container,
    text: () => container.textContent ?? "",
    modelRows: () => Array.from(container.querySelectorAll<HTMLTableRowElement>('tr[id^="row-"]')),
    expand: async (route) => {
      const row = rowFor(route)!
      await act(async () => {
        row.querySelector<HTMLButtonElement>('button[aria-label="Expand details"]')!.click()
      })
      const list = rowFor(route)!.nextElementSibling!.querySelector("table.ec-htable")!
      const head = Array.from(list.querySelectorAll("thead th")).map((th) => th.textContent ?? "")
      const body = Array.from(list.querySelectorAll("tbody tr")).map((tr) =>
        Array.from(tr.querySelectorAll("td")).map((td) => td.textContent ?? ""),
      )
      return [head, ...body]
    },
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

const rankOf = (row: HTMLTableRowElement) => row.querySelector("td")?.textContent ?? ""
/** The number the row reports, without its range or setup captions. */
const scoreOf = (row: HTMLTableRowElement) =>
  row.querySelector('span[style*="min-width"]')?.textContent ?? ""
const routeOf = (row: HTMLTableRowElement) => row.id.slice("row-".length)

afterEach(() => setSearchParams())

// Fable: three sources, one of which also reports a low-effort arm that
// beats every headline reading. Opus and GPT: one reading each.
const HLE = [
  reading("llm-stats", "fable", 0.8, { tools: "yes" }),
  reading("artificial-analysis", "opus", 0.75, { reasoning_effort: "max" }),
  reading("artificial-analysis", "fable", 0.7, { reasoning_effort: "max" }),
  arm("artificial-analysis", "fable", 0.95, { reasoning_effort: "low" }),
  reading("epoch", "gpt", 0.65),
  reading("epoch", "fable", 0.4),
]

describe("merged page, every source separately", () => {
  it("shows one top-level row per model, reporting its best-ranked reading as published", async () => {
    const page = await mount(HLE)
    try {
      const rows = page.modelRows()
      expect(rows.map(routeOf)).toEqual(["anthropic%2Ffable", "anthropic%2Fopus", "openai%2Fgpt"])
      const fable = rows[0]
      // The 0.80 headline reading from LLM Stats with its standing, never
      // the 0.95 arm, which is no headline and takes no standing.
      expect(rankOf(fable)).toBe("#1")
      expect(scoreOf(fable)).toBe("0.80")
      expect(fable.textContent).toContain("LLM Stats")
      expect(fable.textContent).toContain("0.40 to 0.95 across 4 readings")
      // The other models keep the standings their readings had.
      expect(rankOf(rows[1])).toBe("#2")
      expect(rankOf(rows[2])).toBe("#4")
    } finally {
      await page.close()
    }
  })

  it("lists every reading under the model with its own source, standing, setup and score", async () => {
    const page = await mount(HLE)
    try {
      const [head, ...body] = await page.expand("anthropic%2Ffable")
      expect(head).toEqual(["Source", "Rank", "Tools", "Effort", "Score"])
      // Best first. The headline readings keep the standings they have on
      // the flat list of five headline readings (#1, #3, #5); the arm has
      // none.
      expect(body).toEqual([
        ["Artificial Analysis", "—", "—", "Low", "0.95"],
        ["LLM Stats", "#1", "yes", "—", "0.80"],
        ["Artificial Analysis", "#3", "—", "Max", "0.70"],
        ["Epoch AI", "#5", "—", "—", "0.40"],
      ])
    } finally {
      await page.close()
    }
  })

  it("counts headline readings only", async () => {
    const page = await mount(HLE)
    try {
      // Five headline readings of three models; the arm is listed, not counted.
      expect(page.text()).toContain("5 results · 3 models")
      expect(page.text()).not.toContain("6 results")
    } finally {
      await page.close()
    }
  })

  it("renders a model with one reading as a plain row", async () => {
    const page = await mount(HLE)
    try {
      const opus = page.modelRows()[1]
      expect(scoreOf(opus)).toBe("0.75")
      expect(opus.textContent).not.toContain("readings")
      await act(async () => {
        opus.querySelector<HTMLButtonElement>('button[aria-label="Expand details"]')?.click()
      })
      expect(page.text()).not.toContain("Readings on this page")
    } finally {
      await page.close()
    }
  })
})

describe("an arm that outscores its model's headline reading", () => {
  // Opus's low-effort arm beats every headline reading on the page, Fable
  // included. Opus's row still reports its own headline reading and sits
  // where that reading ranks.
  const HIGHER = [
    reading("llm-stats", "fable", 0.8),
    reading("llm-stats", "opus", 0.75, { reasoning_effort: "max" }),
    arm("llm-stats", "opus", 0.99, { reasoning_effort: "low" }),
    reading("epoch", "opus", 0.6),
    reading("epoch", "gpt", 0.7),
  ]
  // Cost per task: lower is better. Opus's arm is cheaper than every
  // headline reading on the page.
  const LOWER = [
    reading("llm-stats", "fable", 0.35),
    reading("llm-stats", "opus", 0.4, { reasoning_effort: "max" }),
    arm("llm-stats", "opus", 0.1, { reasoning_effort: "low" }),
    reading("epoch", "gpt", 0.5),
  ]

  it("reports the headline reading when higher is better", async () => {
    const page = await mount(HIGHER)
    try {
      const rows = page.modelRows()
      expect(rows.map(routeOf)).toEqual(["anthropic%2Ffable", "anthropic%2Fopus", "openai%2Fgpt"])
      expect(rankOf(rows[1])).toBe("#2")
      expect(scoreOf(rows[1])).toBe("0.75")
      const [, ...body] = await page.expand("anthropic%2Fopus")
      expect(body.map((cells) => [cells[1], cells.at(-1)])).toEqual([
        ["—", "0.99"],
        ["#2", "0.75"],
        ["#4", "0.60"],
      ])
    } finally {
      await page.close()
    }
  })

  it("reports the headline reading when lower is better", async () => {
    const page = await mount(LOWER, "", true)
    try {
      const rows = page.modelRows()
      expect(rows.map(routeOf)).toEqual(["anthropic%2Ffable", "anthropic%2Fopus", "openai%2Fgpt"])
      expect(rankOf(rows[0])).toBe("#1")
      expect(scoreOf(rows[0])).toBe("0.35")
      expect(rankOf(rows[1])).toBe("#2")
      expect(scoreOf(rows[1])).toBe("0.40")
      expect(rows[1].textContent).toContain("0.10 to 0.40 across 2 readings")
    } finally {
      await page.close()
    }
  })

  it("is not counted in a combined row", async () => {
    for (const [mode, label] of [["best", "Best of 2 sources"], ["mean", "Mean of 2 sources"]]) {
      const page = await mount(HIGHER, `combine=${mode}`)
      try {
        const rows = page.modelRows()
        expect(rows.map(routeOf)).toEqual(["anthropic%2Ffable", "anthropic%2Fopus", "openai%2Fgpt"])
        // Opus's best pool is Epoch's 0.60 with no stated setup beside
        // LLM Stats's 0.75 at max effort: two pools of one reading each.
        expect(scoreOf(rows[1])).toBe("0.75")
        expect(rows[1].textContent).not.toContain(label)
        expect(rows[1].textContent).not.toContain("0.99")
      } finally {
        await page.close()
      }
    }
  })

  it("is not listed when its model has no headline reading in view", async () => {
    const page = await mount([...HIGHER, arm("epoch", "sonnet", 0.9, { reasoning_effort: "low" })])
    try {
      expect(page.modelRows().map(routeOf)).toEqual([
        "anthropic%2Ffable",
        "anthropic%2Fopus",
        "openai%2Fgpt",
      ])
    } finally {
      await page.close()
    }
    // Choosing only Epoch leaves Fable with no reading and Opus with its
    // Epoch reading: LLM Stats's arm of Opus goes with its source.
    const epochOnly = await mount(HIGHER, "sources=epoch")
    try {
      const rows = epochOnly.modelRows()
      expect(rows.map(routeOf)).toEqual(["openai%2Fgpt", "anthropic%2Fopus"])
      expect(scoreOf(rows[1])).toBe("0.60")
      expect(epochOnly.text()).not.toContain("0.99")
    } finally {
      await epochOnly.close()
    }
  })
})

describe("merged page, combined modes", () => {
  // Fable: two sources ran it with tools, a third without. Opus: two
  // sources, no stated setup.
  const POOLS = [
    reading("llm-stats", "fable", 0.8, { tools: "yes" }),
    reading("artificial-analysis", "fable", 0.7, { tools: "yes" }),
    reading("epoch", "fable", 0.4),
    reading("artificial-analysis", "opus", 0.75),
    reading("epoch", "opus", 0.65),
  ]

  it("never averages readings under different conditions, and names the condition the row reports", async () => {
    const page = await mount(POOLS, "combine=mean")
    try {
      const rows = page.modelRows()
      expect(rows.map(routeOf)).toEqual(["anthropic%2Ffable", "anthropic%2Fopus"])
      // With tools: mean of 0.80 and 0.70. The 0.40 without tools is its
      // own pool; pooling all three would report 0.63.
      expect(rankOf(rows[0])).toBe("#1")
      expect(rows[0].textContent).toContain("0.75")
      expect(page.text()).not.toContain("0.63")
      expect(rows[0].textContent).toContain("Mean of 2 sources")
      expect(rows[0].textContent).toContain("Tools: yes · 1 other setup listed")
      expect(rankOf(rows[1])).toBe("#2")
      expect(rows[1].textContent).toContain("0.70")
      expect(rows[1].textContent).not.toContain("setup listed")
    } finally {
      await page.close()
    }
  })

  it("lists the reported pool, its readings, then the other setups", async () => {
    const page = await mount(POOLS, "combine=mean")
    try {
      const [head, ...body] = await page.expand("anthropic%2Ffable")
      expect(head).toEqual(["Source", "Tools", "Score"])
      expect(body).toEqual([
        ["Mean of 2 sources", "yes", "0.75"],
        ["LLM Stats", "yes", "0.80"],
        ["Artificial Analysis", "yes", "0.70"],
        ["Epoch AI", "—", "0.40"],
      ])
    } finally {
      await page.close()
    }
  })

  it("picks the best pool in best mode too", async () => {
    const page = await mount(POOLS, "combine=best")
    try {
      const fable = page.modelRows()[0]
      expect(fable.textContent).toContain("0.80")
      expect(fable.textContent).toContain("Best of 2 sources")
      expect(fable.textContent).toContain("Tools: yes · 1 other setup listed")
    } finally {
      await page.close()
    }
  })
})

describe("tools and fallback setups", () => {
  // Every row on the page ran with tools and the default fallback, so the
  // page has no column for either.
  const ALL_TOOLS = [
    reading("llm-stats", "fable", 0.8, { fallback: "default", tools: "yes" }),
    reading("llm-stats", "opus", 0.7, { fallback: "default", reasoning_effort: "max", tools: "yes" }),
  ]

  it("shows a stated setup on its row when every row shares it", async () => {
    const page = await mount(ALL_TOOLS)
    try {
      const [fable, opus] = page.modelRows()
      expect(fable.textContent).toContain("Fallback: default")
      expect(fable.textContent).toContain("Tools: yes")
      expect(opus.textContent).toContain("Fallback: default")
      expect(opus.textContent).toContain("Tools: yes")
    } finally {
      await page.close()
    }
  })

  it("raises no study caution", async () => {
    const page = await mount(ALL_TOOLS)
    try {
      expect(page.text()).not.toContain("Study-specific protocol.")
    } finally {
      await page.close()
    }
  })
})
