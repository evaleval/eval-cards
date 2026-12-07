import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { ResearcherReproducibilityCard } from "@/components/researcher-reproducibility-card"
import type { ModelResultForBenchmark } from "@/lib/eval-processing"
import { gapFromItemStates } from "@/lib/setup-items"

function makeModelResult(itemStates: string): ModelResultForBenchmark {
  const gap = gapFromItemStates(itemStates)
  return {
    model_info: { name: "Claude 4.5", id: "anthropic/claude-4.5" },
    model_route_id: "anthropic%2Fclaude-4.5",
    score: 0.78,
    score_details: { score: 0.78 },
    evaluation_timestamp: "2026-10-01T00:00:00Z",
    source_metadata: {
      source_name: "Artificial Analysis",
      source_type: "leaderboard",
      source_organization_name: "Artificial Analysis",
      evaluator_relationship: "third_party",
      source_url: "https://example.com/eval",
    },
    source_data: { dataset_name: "HLE" },
    result: {
      evaluation_name: "HLE",
      evaluation_timestamp: "2026-10-01T00:00:00Z",
      metric_config: {
        evaluation_description: "Accuracy",
        lower_is_better: false,
        score_type: "continuous",
      },
      score_details: { score: 0.78 },
      evalcards: {
        annotations: {
          reproducibility_gap: gap,
          provenance: null,
          variant_divergence: null,
          cross_party_divergence: null,
        },
      },
    },
  }
}

describe("ResearcherReproducibilityCard", () => {
  it("counts only disclosed and missing items in the disclosure ratio, not unknown or not-applicable ones", () => {
    // d=disclosed, m=missing, n=not_applicable, u=unknown across the 8 SETUP_ITEMS
    const html = renderToStaticMarkup(
      createElement(
        AudienceModeProvider,
        null,
        createElement(ResearcherReproducibilityCard, {
          modelResult: makeModelResult("mudmduun"),
        }),
      ),
    )

    expect(html).toContain("2/4 disclosed")
    expect(html).toContain("Not disclosed")
  })
})
