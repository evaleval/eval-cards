import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

const originalEmbedSiteUrl = process.env.NEXT_PUBLIC_EMBED_SITE_URL

afterEach(() => {
  if (originalEmbedSiteUrl === undefined) {
    delete process.env.NEXT_PUBLIC_EMBED_SITE_URL
  } else {
    process.env.NEXT_PUBLIC_EMBED_SITE_URL = originalEmbedSiteUrl
  }
  vi.resetModules()
})

describe("resolveEmbedUrl", () => {
  it("falls back to the Hugging Face Space host for iframe snippets", async () => {
    delete process.env.NEXT_PUBLIC_EMBED_SITE_URL
    vi.resetModules()
    const { resolveEmbedUrl } = await import("@/components/embed-button")

    expect(resolveEmbedUrl("/embed/eval/distribution/aime-2025")).toBe(
      "https://evaleval-general-eval-card.hf.space/embed/eval/distribution/aime-2025",
    )
  })

  it("uses NEXT_PUBLIC_EMBED_SITE_URL when configured", async () => {
    process.env.NEXT_PUBLIC_EMBED_SITE_URL = "https://example.com///"
    vi.resetModules()
    const { resolveEmbedUrl } = await import("@/components/embed-button")

    expect(resolveEmbedUrl("/embed/eval/distribution/aime-2025")).toBe(
      "https://example.com/embed/eval/distribution/aime-2025",
    )
  })
})

describe("new embed route URL builders", () => {
  it("builds eval tradeoff, multi-metric, and signals embed paths with query params", async () => {
    const mod = await import("@/components/embed-button")

    expect(
      mod.buildEvalTradeoffEmbedPath("bfcl%2Fbfcl", {
        x: "cost",
        metric: "accuracy",
        mode: "spread",
        color: "developer",
        scale: "log",
        source: "gorilla",
        highlight: "openai%2Fgpt-5",
        theme: "dark",
      }),
    ).toBe(
      "/embed/eval/tradeoff/bfcl/bfcl?x=cost&metric=accuracy&mode=spread&color=developer&scale=log&source=gorilla&highlight=openai%252Fgpt-5&theme=dark",
    )

    expect(
      mod.buildEvalMultiMetricEmbedPath("openeval%2Fharmbench", {
        x: "cost",
        metrics: ["asr", "refusal-rate", "harmbench-refusal-score"],
        cols: 3,
      }),
    ).toBe(
      "/embed/eval/multi-metric/openeval/harmbench?x=cost&metrics=asr%2Crefusal-rate%2Charmbench-refusal-score&cols=3",
    )

    expect(
      mod.buildEvalSignalsEmbedPath("hle", { layout: "compact", source: "cais", theme: "light" }),
    ).toBe("/embed/eval/signals/hle?layout=compact&source=cais&theme=light")

    expect(
      mod.buildCorpusSignalsEmbedPath({ layout: "row", category: "agentic" }),
    ).toBe("/embed/signals?layout=row&category=agentic")
  })

  it("builds insights embed paths for coverage-matrix, cost-frontier, reproducibility, claims, and lifecycle", async () => {
    const mod = await import("@/components/embed-button")

    expect(
      mod.buildCoverageMatrixEmbedPath({
        top: 25,
        areas: ["code", "agents"],
        provenance: "third_party",
        mode: "policy",
      }),
    ).toBe(
      "/embed/insights/coverage-matrix?top=25&areas=code%2Cagents&provenance=third_party&mode=policy",
    )

    expect(
      mod.buildCostFrontierEmbedPath({
        benchmark: "livecodebench",
        tiers: [1, 5, 20],
        since: "2024-01",
      }),
    ).toBe("/embed/insights/cost-frontier?benchmark=livecodebench&tiers=1%2C5%2C20&since=2024-01")

    expect(
      mod.buildReproducibilityEmbedPath({ category: "mathematics", theme: "dark" }),
    ).toBe("/embed/insights/reproducibility?category=mathematics&theme=dark")

    expect(
      mod.buildClaimsEmbedPath({ benchmarks: ["mmlu", "gpqa"], clip: 30, model: "GPT-5" }),
    ).toBe("/embed/insights/claims?benchmarks=mmlu%2Cgpqa&clip=30&model=GPT-5")

    expect(
      mod.buildLifecycleEmbedPath({
        benchmarks: ["aime-2025"],
        measure: "best",
        sort: "recent",
      }),
    ).toBe("/embed/insights/lifecycle?benchmarks=aime-2025&measure=best&sort=recent")
  })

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

describe("EmbedButton portalized editorial modal dialog", () => {
  it("renders SSR safely without mounting portal markup or touching localStorage", async () => {
    const src = fs.readFileSync(path.join(process.cwd(), "components/embed-button.tsx"), "utf8")
    const stripped = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
    expect(stripped).not.toMatch(/\blocalStorage\b/)
    expect(stripped).not.toMatch(/\bsessionStorage\b/)
    expect(stripped).toContain("createPortal(")
    expect(stripped).toContain("document.body")
    expect(stripped).toContain('aria-modal="true"')
    expect(stripped).toContain("Embed chart")
    expect(stripped).toContain("Copy iframe")
    expect(stripped).toContain('e.key === "Escape"')
    expect(stripped).toContain("triggerRef.current?.focus()")

    const { EmbedButton } = await import("@/components/embed-button")
    const ghostHtml = renderToStaticMarkup(
      createElement(EmbedButton, {
        embedPath: "/embed/eval/histogram/epoch-ai/posttrainbench?model=openai%2Fgpt-5",
        label: "Epoch AI PostTrainBench histogram",
        defaultHeight: 320,
        size: "sm",
        triggerVariant: "ghost",
      }),
    )
    expect(ghostHtml).toContain("embed-btn is-sm is-ghost")
    expect(ghostHtml).toContain('aria-haspopup="dialog"')
    expect(ghostHtml).toContain('aria-expanded="false"')
    expect(ghostHtml).not.toContain('role="dialog"')

    const defaultHtml = renderToStaticMarkup(
      createElement(EmbedButton, {
        embedPath: "/embed/eval/distribution/aime-2025",
        label: "AIME 2025 distribution",
      }),
    )
    expect(defaultHtml).toContain('class="embed-btn"')
    expect(defaultHtml).not.toContain("is-ghost")
    expect(defaultHtml).not.toContain('role="dialog"')
  })

  it("styles the portalized modal and non-overlapping bar-grid embed button cleanly for light & dark themes", () => {
    const globalsCss = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
    expect(globalsCss).toContain(".embed-modal-backdrop")
    expect(globalsCss).toContain("z-index: 1000;")
    expect(globalsCss).toContain("rgba(20, 22, 27, 0.36)")
    expect(globalsCss).toContain("rgba(0, 0, 0, 0.56)")
    expect(globalsCss).toContain("backdrop-filter: blur(2px);")
    expect(globalsCss).toContain("max-width: 540px;")
    expect(globalsCss).toContain("border-radius: 10px;")
    expect(globalsCss).toContain("resize: none;")

    const detailCss = fs.readFileSync(
      path.join(process.cwd(), "components/detail-redesign.css"),
      "utf8",
    )
    const mbarEmbedBlock = detailCss.match(/\.mbar-embed-wrap\s*\{[^}]*\}/)?.[0] ?? ""
    expect(mbarEmbedBlock).not.toContain("position: absolute")
    expect(mbarEmbedBlock).toContain("opacity: 0.55;")
  })
})
