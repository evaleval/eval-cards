import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { SignalsRowBadges } from "@/components/signals/signals-row-badges"
import type { ComparabilityStatus, RowAnnotations } from "@/lib/backend-artifacts"

// The row strip shows divergence badges only.

function renderCell(
  annotations: RowAnnotations | null,
  comparabilityStatus?: ComparabilityStatus | null,
): string {
  return renderToStaticMarkup(
    createElement(
      AudienceModeProvider,
      null,
      createElement(SignalsRowBadges, { annotations, comparabilityStatus }),
    ),
  )
}

const CLEAN_ANNOTATIONS = {
  reproducibility_gap: null,
  provenance: null,
  variant_divergence: {
    has_variant_divergence: false,
    divergence_magnitude: 0.01,
    threshold_used: 0.05,
    differing_setup_fields: [],
  },
  cross_party_divergence: null,
} as unknown as RowAnnotations

describe("row divergence badges", () => {
  it("renders positive variant and cross-party divergence badges", () => {
    const html = renderCell(
      {
        ...CLEAN_ANNOTATIONS,
        variant_divergence: {
          has_variant_divergence: true,
          divergence_magnitude: 0.14,
          threshold_used: 0.05,
          differing_setup_fields: [],
        },
        cross_party_divergence: {
          has_cross_party_divergence: true,
          divergence_magnitude: 0.11,
          organization_count: 2,
        },
      } as unknown as RowAnnotations,
      "ok",
    )
    expect(html).toContain("Variant divergence")
    expect(html).toContain("Cross-party divergence")
  })
})

// The reproducibility gap fires on most rows, so the row strip leaves it to
// the merged view's R flag square and the eval page's signals strip. The
// strip has no audience-mode branch, so this holds in research and policy
// views alike.
const GAP_ANNOTATIONS = {
  ...CLEAN_ANNOTATIONS,
  reproducibility_gap: {
    has_reproducibility_gap: true,
    missing_fields: ["harness_version"],
    item_states: null,
  },
} as unknown as RowAnnotations

describe("row badges and the reproducibility gap", () => {
  it("renders nothing for a row whose only signal is a reproducibility gap", () => {
    expect(renderCell(GAP_ANNOTATIONS, "ok")).toBe("")
  })
})
