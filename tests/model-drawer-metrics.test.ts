// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { BenchmarkDetail } from "@/components/benchmark-detail"
import type { BenchmarkEvaluation, ModelEvaluationSummary } from "@/lib/benchmark-schema"

vi.mock("next/navigation", () => import("./next-navigation-stub"))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const EVAL_ID = "vals-ai%2Flegal-research-bench"

function result(key: string, name: string, score: number, lead = false) {
  return {
    evaluation_name: name,
    display_name: name,
    canonical_display_name: name,
    metric_key: key,
    metric_summary_id: `${EVAL_ID}:${key}`,
    ...(lead ? { is_lead_metric: true } : {}),
    evaluation_timestamp: "2026-05-01T00:00:00Z",
    metric_config: {
      evaluation_description: name,
      metric_name: name,
      lower_is_better: false,
      score_type: "continuous",
      min_score: 0,
      max_score: 1,
    },
    score_details: { score },
  }
}

// The summary publishes one evaluation as one object per tag; each object
// carries a share of the evaluation's results.
function evalPart(results: ReturnType<typeof result>[]): BenchmarkEvaluation {
  return {
    schema_version: "1.0",
    evaluation_id: EVAL_ID,
    eval_summary_id: EVAL_ID,
    retrieved_timestamp: "2026-05-01T00:00:00Z",
    benchmark: "Legal Research Bench",
    display_name: "Legal Research Bench",
    canonical_display_name: "Legal Research Bench",
    composite_slug: "vals-ai",
    source_data: { dataset_name: "Legal Research Bench" },
    source_metadata: {
      source_name: "Vals.ai",
      source_type: "leaderboard",
      source_organization_name: "Vals.ai",
      evaluator_relationship: "third_party",
    },
    model_info: { name: "Demo Frontier", id: "acme/demo-frontier", developer: "Acme" },
    evaluation_results: results,
  } as unknown as BenchmarkEvaluation
}

describe("model page row drawer", () => {
  it("lists the evaluation's other metrics, from every object the summary splits it into", async () => {
    const summary: ModelEvaluationSummary = {
      model_info: { name: "Demo Frontier", id: "acme/demo-frontier", developer: "Acme" },
      model_group_id: "acme/demo-frontier",
      model_route_id: "acme%2Fdemo-frontier",
      model_family_name: "Demo Frontier",
      raw_model_ids: ["acme/demo-frontier"],
      variants: [],
      evaluations_by_tag: {
        legal: [evalPart([result("accuracy", "Accuracy", 0.742, true)])],
        reasoning: [evalPart([result("f1", "F1", 0.611)])],
      },
      total_evaluations: 1,
      last_updated: "2026-05-01T00:00:00Z",
      tags_covered: ["legal", "reasoning"],
    }
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await act(async () => {
        root.render(createElement(AudienceModeProvider, null, createElement(BenchmarkDetail, { summary })))
      })
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[role="button"].grid[aria-expanded="false"]'))
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) await act(async () => row.click())
      const lines = Array.from(document.querySelectorAll("[data-drawer-other-metrics]")).map((l) =>
        l.textContent?.replace(/\s+/g, " ").trim(),
      )
      expect(lines.join(" | ")).toMatch(/F1: 61\.1/)
    } finally {
      await act(async () => root.unmount())
      container.remove()
    }
  })
})
