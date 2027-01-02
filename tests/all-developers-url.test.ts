// @vitest-environment happy-dom

import { act, createElement, type ReactElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", async () => await import("./next-navigation-stub"))

const MODELS = [
  { model_route_id: "openai%2Flab-model", model_name: "Lab Model", developer: "OpenAI" },
  { model_route_id: "cloudyu%2Fcommunity-model", model_name: "Community Model", developer: "cloudyu" },
].map((m) => ({
  ...m,
  model_family_id: m.model_route_id,
  canonical_model_name: m.model_name,
  benchmarks_count: 1,
  evaluations_count: 1,
  benchmark_ids: [0],
  params_billions: 7,
  open_weights: true,
  release_date: "2026-01-01",
}))

vi.mock("@/lib/dashboard-data-client", () => ({
  fetchModelCards: async () => ({ models: MODELS, benchmark_names: ["Bench"] }),
  fetchBenchmarkMetadata: async () => ({}),
  fetchDevelopers: async () => [],
  fetchBenchmarkAudits: async () => ({}),
  clearClientDataCache: () => {},
}))

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { EvalDetail } from "@/components/eval-detail"
import ModelsPage from "@/app/models/page"
import type { BenchmarkEvalSummary, ModelResultForBenchmark } from "@/lib/eval-processing"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

async function render(url: string, element: ReactElement) {
  window.history.replaceState(null, "", url)
  await act(async () => {
    root.render(createElement(AudienceModeProvider, null, element))
    await new Promise((r) => setTimeout(r, 20))
  })
}

function result(name: string, developer: string, score: number): ModelResultForBenchmark {
  const id = `${developer.toLowerCase()}/${name.toLowerCase().replace(/ /g, "-")}`
  return {
    model_info: { name, id, developer },
    model_route_id: encodeURIComponent(id),
    score,
    score_details: { score },
    evaluation_timestamp: "2026-01-01T00:00:00Z",
    source_metadata: { source_name: "Src", source_type: "leaderboard", source_organization_name: "Src", evaluator_relationship: "third_party" },
    source_data: { dataset_name: "Bench" },
    result: {
      evaluation_name: "Score",
      evaluation_timestamp: "2026-01-01T00:00:00Z",
      metric_config: { evaluation_description: "Score", lower_is_better: false, score_type: "continuous" },
      score_details: { score },
    },
  } as ModelResultForBenchmark
}

const summary = {
  evaluation_id: "src%2Fbench",
  evaluation_name: "Bench",
  composite_benchmark_key: "src",
  composite_benchmark_name: "Src",
  metric_config: { evaluation_description: "Score", lower_is_better: false, score_type: "continuous", min_score: 0, max_score: 1 },
  model_results: [result("Lab Model", "OpenAI", 0.8), result("Community Model", "cloudyu", 0.9)],
  models_count: 2,
  evaluator_names: ["Src"],
  source_types: [],
  third_party_ratio: 1,
  missing_generation_config_count: 0,
  best_model: null,
  worst_model: null,
  avg_score: 0.85,
  avg_score_norm: 0.85,
} as BenchmarkEvalSummary

describe("the every-developer choice is in the URL", () => {
  it("leaderboard: ticking Show other developers writes ?developers=all and a shared link opens ticked", async () => {
    await render("/evals/src%2Fbench?metric=score", createElement(EvalDetail, { summary }))
    const box = () => container.querySelector<HTMLInputElement>("label.claims-check input")!
    expect(box().checked).toBe(false)
    expect(container.textContent).not.toContain("Community Model")
    await act(async () => box().click())
    expect(window.location.search).toBe("?metric=score&developers=all")
    expect(container.textContent).toContain("Community Model")

    await act(async () => root.unmount())
    root = createRoot(container)
    await render("/evals/src%2Fbench?developers=all", createElement(EvalDetail, { summary }))
    expect(box().checked).toBe(true)
    expect(container.textContent).toContain("Community Model")
    await act(async () => box().click())
    expect(window.location.search).toBe("")
  })

  it("/models: All developers writes ?developers=all and a shared link opens on it", async () => {
    await render("/models", createElement(ModelsPage))
    const chip = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Developer filter"] button')].find(
        (b) => b.textContent === label,
      )!
    expect(chip("Popular developers").getAttribute("aria-pressed")).toBe("true")
    expect(container.textContent).not.toContain("Community Model")
    await act(async () => chip("All developers").click())
    expect(window.location.search).toBe("?developers=all")
    expect(container.textContent).toContain("Community Model")

    await act(async () => root.unmount())
    root = createRoot(container)
    await render("/models?developers=all", createElement(ModelsPage))
    expect(chip("All developers").getAttribute("aria-pressed")).toBe("true")
    expect(container.textContent).toContain("Community Model")
    await act(async () => chip("Popular developers").click())
    expect(window.location.search).toBe("")
  })
})
