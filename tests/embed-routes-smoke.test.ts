import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

let mockParams: { id?: string[] } = { id: ["bfcl", "bfcl"] }
let mockSearch = new URLSearchParams()

vi.mock("next/navigation", async () => ({
  ...(await import("./next-navigation-stub")),
  useParams: () => mockParams,
  useSearchParams: () => mockSearch,
}))

const NEW_EMBED_ROUTE_FILES = [
  "app/embed/eval/tradeoff/[...id]/page.tsx",
  "app/embed/eval/multi-metric/[...id]/page.tsx",
  "app/embed/eval/signals/[...id]/page.tsx",
  "app/embed/signals/page.tsx",
  "app/embed/insights/coverage-matrix/page.tsx",
  "app/embed/insights/cost-frontier/page.tsx",
  "app/embed/insights/reproducibility/page.tsx",
  "app/embed/insights/claims/page.tsx",
  "app/embed/insights/lifecycle/page.tsx",
] as const

const NEW_CHART_FILES = [
  "components/charts/tradeoff-scatter-chart.tsx",
  "components/charts/coverage-blindspot-matrix.tsx",
  "components/charts/reproducibility-gap-strip.tsx",
  "components/charts/cost-adjusted-frontier.tsx",
  "components/insights-new-viz-section.tsx",
] as const

const originalWindow = (globalThis as { window?: unknown }).window

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window
  } else {
    ;(globalThis as { window?: unknown }).window = originalWindow
  }
  mockSearch = new URLSearchParams()
})

function installOpaqueOriginSandboxWindow() {
  const hostileWindow = {}
  Object.defineProperty(hostileWindow, "localStorage", {
    configurable: true,
    get() {
      throw new Error(
        "SecurityError: Forbidden in a sandboxed document without the 'allow-same-origin' flag",
      )
    },
  })
  Object.defineProperty(hostileWindow, "sessionStorage", {
    configurable: true,
    get() {
      throw new Error(
        "SecurityError: Forbidden in a sandboxed document without the 'allow-same-origin' flag",
      )
    },
  })
  ;(globalThis as { window?: unknown }).window = hostileWindow
}

describe("Static embed safety audit", () => {
  it("never touches raw localStorage or sessionStorage in any new embed route or chart", () => {
    const root = process.cwd()
    for (const relPath of [...NEW_EMBED_ROUTE_FILES, ...NEW_CHART_FILES]) {
      const src = fs.readFileSync(path.join(root, relPath), "utf8")
      // Strip single-line and block comments before checking for raw storage access
      const stripped = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
      expect(stripped, `${relPath} must not access raw localStorage`).not.toMatch(
        /\blocalStorage\b/,
      )
      expect(stripped, `${relPath} must not access raw sessionStorage`).not.toMatch(
        /\bsessionStorage\b/,
      )
    }
  })

  it("opens all outbound links in new embed routes with target=_blank and rel=noopener noreferrer", () => {
    const root = process.cwd()
    for (const relPath of NEW_EMBED_ROUTE_FILES) {
      const src = fs.readFileSync(path.join(root, relPath), "utf8")
      const anchorMatches = src.match(/<a\b[\s\S]*?>/g) ?? []
      for (const tag of anchorMatches) {
        expect(tag, `${relPath} anchor must open in new tab`).toContain('target="_blank"')
        expect(tag, `${relPath} anchor must set rel=noopener noreferrer`).toContain(
          'rel="noopener noreferrer"',
        )
      }
    }
  })
})

describe("New /embed/* routes runtime smoke tests under opaque-origin sandbox", () => {
  it.each([
    ["eval/tradeoff", "@/app/embed/eval/tradeoff/[...id]/page", "x=cost&metric=accuracy&theme=dark"],
    ["eval/multi-metric", "@/app/embed/eval/multi-metric/[...id]/page", "x=cost&cols=2&theme=light"],
    ["eval/signals", "@/app/embed/eval/signals/[...id]/page", "layout=compact&source=cais"],
    ["signals", "@/app/embed/signals/page", "layout=row&category=agentic&theme=dark"],
    [
      "insights/coverage-matrix",
      "@/app/embed/insights/coverage-matrix/page",
      "top=15&areas=code,agents&provenance=third_party&mode=policy",
    ],
    [
      "insights/cost-frontier",
      "@/app/embed/insights/cost-frontier/page",
      "benchmark=livecodebench&tiers=1,5,20&since=2024-01",
    ],
    ["insights/reproducibility", "@/app/embed/insights/reproducibility/page", "category=mathematics"],
    ["insights/claims", "@/app/embed/insights/claims/page", "benchmarks=mmlu&clip=30"],
    [
      "insights/lifecycle",
      "@/app/embed/insights/lifecycle/page",
      "benchmarks=aime-2025&measure=best&sort=recent",
    ],
  ])(
    "renders %s without throwing or touching localStorage and never outputs a blank frame",
    async (_label, modulePath, query) => {
      installOpaqueOriginSandboxWindow()
      mockParams = { id: ["bfcl", "bfcl"] }
      mockSearch = new URLSearchParams(query)

      const mod = await import(modulePath)
      const Page = mod.default
      expect(typeof Page).toBe("function")

      const html = renderToStaticMarkup(createElement(Page))
      expect(html.trim().length).toBeGreaterThan(20)
    },
  )
})

describe("Flagship visualization declared-absence fallbacks", () => {
  it("renders explicit declared-absence messages (never blank) when data is empty", async () => {
    installOpaqueOriginSandboxWindow()

    const { CoverageBlindSpotMatrix } = await import(
      "@/components/charts/coverage-blindspot-matrix"
    )
    const { ReproducibilityGapStrip } = await import(
      "@/components/charts/reproducibility-gap-strip"
    )
    const { CostAdjustedFrontierChart } = await import(
      "@/components/charts/cost-adjusted-frontier"
    )
    const { TradeoffScatterChart } = await import("@/components/charts/tradeoff-scatter-chart")

    const covHtml = renderToStaticMarkup(createElement(CoverageBlindSpotMatrix, { data: null }))
    expect(covHtml).toContain("Coverage matrix data is unavailable")

    const reproHtml = renderToStaticMarkup(createElement(ReproducibilityGapStrip, { data: null }))
    expect(reproHtml).toContain("Reproducibility missingness data is unavailable")

    const cfHtml = renderToStaticMarkup(createElement(CostAdjustedFrontierChart, { data: null }))
    expect(cfHtml).toContain("No priced frontier trajectory is available")

    const emptySummary = {
      evaluation_id: "empty-eval",
      evaluation_name: "Empty Eval",
      composite_benchmark_key: "test",
      composite_benchmark_name: "Test",
      metric_config: {
        evaluation_description: "Accuracy",
        lower_is_better: false,
        score_type: "continuous" as const,
      },
      model_results: [],
      models_count: 0,
      evaluator_names: [],
      source_types: [],
      third_party_ratio: 0,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 0,
      avg_score_norm: null,
    }
    const tdHtml = renderToStaticMarkup(
      createElement(TradeoffScatterChart, { summary: emptySummary, embedded: true }),
    )
    expect(tdHtml).toContain("Insufficient paired observations")
  })
})
