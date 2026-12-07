import { describe, expect, it } from "vitest"

describe("buildEvalChartEmbedVariants", () => {
  it("exposes Multi-metric grid variant only when metricsCount > 1", async () => {
    const { buildEvalChartEmbedVariants, resolveEmbedUrl } = await import(
      "@/components/embed-button"
    )

    const single = buildEvalChartEmbedVariants("aime-2025", { metricsCount: 1 })
    expect(single.map((v) => v.id)).toEqual(["distribution", "frontier", "tradeoff"])

    const multi = buildEvalChartEmbedVariants("bfcl%2Fbfcl", { metricsCount: 6 })
    expect(multi.map((v) => v.id)).toEqual([
      "distribution",
      "frontier",
      "tradeoff",
      "multi-metric",
    ])
    expect(resolveEmbedUrl(multi[2].embedPath)).toBe(
      "https://evaleval-general-eval-card.hf.space/embed/eval/tradeoff/bfcl/bfcl",
    )
    expect(resolveEmbedUrl(multi[3].embedPath)).toBe(
      "https://evaleval-general-eval-card.hf.space/embed/eval/multi-metric/bfcl/bfcl",
    )
  })
})
