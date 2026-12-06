// @vitest-environment happy-dom

import { act, createElement, type ReactElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { AutoBenchmarkCardsInfo } from "@/components/auto-benchmarkcards-info"
import { EvalDetail } from "@/components/eval-detail"
import { PolicyOverview } from "@/components/policy-overview"
import type { BenchmarkCard } from "@/lib/benchmark-schema"
import type { BenchmarkEvalSummary } from "@/lib/eval-processing"

vi.mock("next/navigation", async () => await import("./next-navigation-stub"))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TRIGGER = 'button[aria-label="About Auto-BenchmarkCards metadata"]'
const POPOVER = '[role="dialog"][aria-label="Auto-BenchmarkCards metadata"]'
const DATASET_URL = "https://huggingface.co/datasets/evaleval/auto-benchmarkcards"
const card: BenchmarkCard = {
  benchmark_details: {
    name: "AA-LCR", overview: "A benchmark overview.", data_type: "text",
    domains: ["reasoning"], languages: [], similar_benchmarks: [], resources: [],
  },
  purpose_and_intended_users: {
    goal: "Measure reasoning.", audience: [], tasks: [], limitations: "", out_of_scope_uses: [],
  },
  data: { source: "", size: "", format: "", annotation: "" },
  methodology: { methods: [], metrics: [], calculation: "", interpretation: "", baseline_results: "", validation: "" },
  ethical_and_legal_considerations: {
    privacy_and_anonymity: "", data_licensing: "", consent_procedures: "", compliance_with_regulations: "",
  },
  possible_risks: [], flagged_fields: {}, missing_fields: [],
  card_info: { created_at: "", llm: "" },
}
const emptyCard: BenchmarkCard = {
  ...card,
  benchmark_details: { ...card.benchmark_details, overview: "", data_type: "", domains: [] },
  purpose_and_intended_users: { ...card.purpose_and_intended_users, goal: "" },
}

function summary(benchmarkCard?: BenchmarkCard, sourcePath?: string | null): BenchmarkEvalSummary {
  return {
    evaluation_id: "source%2Faa-lcr", evaluation_name: "AA-LCR",
    composite_benchmark_key: "source", composite_benchmark_name: "Source",
    metric_config: { evaluation_description: "Reported accuracy.", lower_is_better: false, score_type: "continuous" },
    model_results: [], models_count: 0, evaluator_names: [], source_types: [],
    third_party_ratio: 0, missing_generation_config_count: 0,
    best_model: null, worst_model: null, avg_score: 0, avg_score_norm: null,
    benchmark_card: benchmarkCard,
    benchmark_card_source_path: sourcePath,
  } as BenchmarkEvalSummary
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  window.localStorage.clear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  window.localStorage.clear()
})

async function render(element: ReactElement) {
  // EvalDetail loads the card panel through next/dynamic; load it first so
  // the dynamic component resolves within the act below.
  await import("@/components/benchmark-card-panel")
  await act(async () => root.render(createElement(AudienceModeProvider, null, element)))
}

async function click(element: HTMLElement) {
  await act(async () => element.click())
}

async function escape() {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe("Auto-BenchmarkCards feedback", () => {
  it.each([
    ["cards/aa-lcr.json", `${DATASET_URL}/blob/main/cards/aa-lcr.json`],
    ["cards/éval #1?100%.json", `${DATASET_URL}/blob/main/cards/%C3%A9val%20%231%3F100%25.json`],
    ["cards/a%2Fb.json", `${DATASET_URL}/blob/main/cards/a%252Fb.json`],
    [undefined, DATASET_URL],
    [null, DATASET_URL],
    ["", DATASET_URL],
    ["../cards/a.json", DATASET_URL],
    ["/cards/a.json", DATASET_URL],
  ])("links source path %s to %s", async (sourcePath, expected) => {
    await render(createElement(AutoBenchmarkCardsInfo, { sourcePath }))
    await click(container.querySelector<HTMLButtonElement>(TRIGGER)!)
    expect(document.querySelector<HTMLAnchorElement>(`${POPOVER} a`)?.href).toBe(expected)
  })

  it("opens on activation, exposes source links, and keeps clicks inside a navigable card", async () => {
    const navigate = vi.fn()
    await render(createElement("div", { onClick: navigate }, createElement(AutoBenchmarkCardsInfo)))
    const trigger = container.querySelector<HTMLButtonElement>(TRIGGER)!
    expect(trigger.type).toBe("button")
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
    expect(trigger.getAttribute("aria-expanded")).toBe("false")
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    await click(trigger)
    const popover = document.querySelector<HTMLElement>(POPOVER)!
    expect(trigger.getAttribute("aria-expanded")).toBe("true")
    expect(popover.textContent).toContain("This metadata is generated via Auto-BenchmarkCards.Spotted an error?")
    expect(document.getElementById(popover.getAttribute("aria-describedby")!)).not.toBeNull()
    const links = [...popover.querySelectorAll("a")]
    expect(links.map((link) => link.href)).toEqual([DATASET_URL])
    expect(links[0].textContent).toBe("Suggest corrections")
    for (const link of links) {
      expect(link.target).toBe("_blank")
      expect(link.rel).toBe("noopener noreferrer")
      link.addEventListener("click", (event) => event.preventDefault())
      await click(link)
    }
    expect(navigate).not.toHaveBeenCalled()

    await escape()
    expect(document.querySelector(POPOVER)).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it("dismisses when a pointer interaction occurs outside", async () => {
    await render(createElement(AutoBenchmarkCardsInfo))
    await click(container.querySelector<HTMLButtonElement>(TRIGGER)!)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      document.body.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }))
      document.body.click()
    })
    expect(document.querySelector(POPOVER)).toBeNull()
  })

  it("labels policy metadata but leaves fallback descriptions unattributed", async () => {
    await render(createElement(PolicyOverview, { summary: summary(card, "cards/aa-lcr.json") }))
    expect(container.querySelector(TRIGGER)).not.toBeNull()
    await click(container.querySelector<HTMLButtonElement>(TRIGGER)!)
    expect(document.querySelector<HTMLAnchorElement>(`${POPOVER} a`)?.href)
      .toBe(`${DATASET_URL}/blob/main/cards/aa-lcr.json`)
    await render(createElement(PolicyOverview, { summary: summary() }))
    expect(container.textContent).toContain("Reported accuracy.")
    expect(container.querySelector(TRIGGER)).toBeNull()
  })

  it("does not attribute fallback-only content to an empty metadata card", async () => {
    const fallback = { ...summary(emptyCard), source_data: { dataset_name: "Reported dataset" } }
    await render(createElement(PolicyOverview, { summary: fallback }))
    expect(container.querySelector(TRIGGER)).toBeNull()
    await render(createElement(EvalDetail, { summary: fallback }))
    expect(container.textContent).toContain("Reported dataset")
    expect(container.querySelector(TRIGGER)).toBeNull()
  })

  it("labels card quality badges in policy mode even when the prose is missing", async () => {
    window.localStorage.setItem("eval-cards-audience-mode", "policy")
    const qualityOnly = {
      ...summary({ ...emptyCard, missing_fields: ["methodology.validation"] }),
      source_data: { dataset_name: "Reported dataset" },
    }
    await render(createElement(EvalDetail, { summary: qualityOnly }))
    const sectionToggle = [...container.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.includes("Benchmark card"))!
    if (sectionToggle.getAttribute("aria-expanded") === "false") await click(sectionToggle)
    expect(container.textContent).toContain("0 flagged · 1 missing")
    expect(container.querySelector(TRIGGER)).not.toBeNull()
  })

  // The card is collapsed by default and opened from the masthead
  // "Benchmark card" toggle; the metadata trigger lives in the open card.
  async function openCard() {
    const toggle = container.querySelector<HTMLButtonElement>("button[data-benchmark-card-trigger]")!
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(container.querySelector(TRIGGER)).toBeNull()
    await click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    return toggle
  }

  it("opens beside the benchmark section without toggling it or nesting buttons", async () => {
    await render(createElement(EvalDetail, { summary: summary(card, "cards/aa-lcr.json") }))
    const sectionToggle = await openCard()
    const trigger = container.querySelector<HTMLButtonElement>(TRIGGER)!
    expect(trigger.parentElement?.closest("button, a")).toBeNull()
    await click(trigger)
    expect(sectionToggle.getAttribute("aria-expanded")).toBe("true")
    expect(document.querySelector<HTMLAnchorElement>(`${POPOVER} a`)?.href)
      .toBe(`${DATASET_URL}/blob/main/cards/aa-lcr.json`)
    await escape()
    expect(sectionToggle.getAttribute("aria-expanded")).toBe("true")
    await click(sectionToggle)
    expect(sectionToggle.getAttribute("aria-expanded")).toBe("false")
    expect(container.querySelector(TRIGGER)).toBeNull()
  })

  it("names every toggle on the benchmark card bar, even with no section links", async () => {
    // A goal alone repeats the masthead description, so the card would add
    // nothing and is not offered; a limitation is content of its own.
    const limitationOnly = {
      ...emptyCard,
      purpose_and_intended_users: { ...emptyCard.purpose_and_intended_users, limitations: "English only." },
    }
    await render(createElement(EvalDetail, { summary: summary(limitationOnly, "cards/aa-lcr.json") }))
    await openCard()
    const bar = container.querySelector<HTMLButtonElement>(TRIGGER)!.closest(".ec-card")!
    const buttons = [...bar.querySelectorAll<HTMLButtonElement>("button")]
    expect(buttons.filter((button) => button.hasAttribute("aria-expanded"))).toHaveLength(3)
    for (const button of buttons) {
      expect(button.getAttribute("aria-label") || button.textContent?.trim()).toBeTruthy()
    }
  })

})
