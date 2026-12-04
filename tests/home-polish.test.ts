import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import {
  dedupeFieldNames,
  ResearcherReproducibilityCard,
} from "@/components/researcher-reproducibility-card"
import { CorpusSignalsStrip } from "@/components/signals/corpus-signals-strip"
import type { CorpusAggregates } from "@/lib/backend-artifacts"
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

describe("ResearcherReproducibilityCard compact 4×2 grid", () => {
  it("deduplicates accepted schema field names while preserving order", () => {
    expect(
      dedupeFieldNames([
        "gen.temperature",
        "gen.top_p",
        "gen.top_k",
        "protocol.temperature",
        "protocol.top_p",
        "raw.temperature_raw",
        "extra.temperature",
      ]),
    ).toEqual(["temperature", "top p", "top k", "temperature raw"])
  })

  it("renders a single 4×2 tile grid without redundant pill row or debug 'looked for' dumps", () => {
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

    expect(html).toContain("lg:grid-cols-4")
    expect(html).toContain("2/4 disclosed")
    expect(html).toContain("Not disclosed")
    expect(html).not.toContain("looked for")
    expect(html).not.toContain(">unknown<")
    expect(html).not.toContain("1px dashed")
    // All 8 setup items appear once inside the grid (not duplicated in a separate pill bar).
    expect((html.match(/>Harness</g) ?? []).length).toBe(1)
    expect((html.match(/>Decoding</g) ?? []).length).toBe(1)
  })
})

describe("CorpusSignalsStrip de-striped editorial presentation", () => {
  it("renders 5 clean cards without horizontal progress bars or ALL-CAPS mono kickers", () => {
    const aggregates = {
      generated_at: "2026-12-04T10:50:47Z",
      signal_version: "1",
      stratification_dimensions: ["category"],
      reproducibility: {
        overall: { reproducibility_gap_rate: 0.75, per_field_missingness: {} },
        by_category: {},
      },
      completeness: {
        overall: { completeness_avg: 0.52, completeness_min: 0.2, completeness_max: 0.9, total_triples: 500 },
        by_category: {},
      },
      provenance: {
        overall: {
          total_triples: 500,
          multi_source_triples: 75,
          source_type_distribution: { third_party: 400, first_party: 100 },
        },
        by_category: {},
      },
      comparability: {
        overall: {
          variant_divergent_count: 10,
          groups_with_variant_check: 100,
          cross_party_divergent_count: 2,
          groups_with_cross_party_check: 40,
        },
        by_category: {},
      },
    } as unknown as CorpusAggregates

    const html = renderToStaticMarkup(
      createElement(CorpusSignalsStrip, {
        aggregates,
        saturation: {
          ceilingCount: 100,
          ceilingTotal: 400,
          medianHeadroomPts: 22.4,
          statisticalSaturated: 20,
          statisticalTotal: 80,
        },
      }),
    )

    expect(html).toContain("signals-grid-clean")
    expect(html).not.toContain("sig-tile-bar")
    expect(html).not.toContain('class="kicker"')
    expect(html).toContain("sig-tile-asks-label")
  })
})
