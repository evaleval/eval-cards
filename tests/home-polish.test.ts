import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { AreaShareChart } from "@/components/area-share-chart"
import { AudienceModeProvider } from "@/components/audience-mode-provider"
import { HomeBenchmarkTabs } from "@/components/home-benchmark-tabs"
import {
  classifyLifecycleHeadroom,
  LifecycleChart,
  matchesHeadroomFilter,
  type LifecycleRow,
} from "@/components/lifecycle-chart"
import {
  dedupeFieldNames,
  ResearcherReproducibilityCard,
} from "@/components/researcher-reproducibility-card"
import { CorpusSignalsStrip } from "@/components/signals/corpus-signals-strip"
import type { CorpusAggregates } from "@/lib/backend-artifacts"
import type { ModelResultForBenchmark } from "@/lib/eval-processing"
import {
  canonicalizeReportingOrg,
  isSingleModelArtifactTitle,
  rollupReportingOrgs,
} from "@/lib/evaluator-rollup"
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

describe("evalevalai.com exact Inter sans-serif font alignment", () => {
  it("loads self-hosted Inter and Geist Mono in app/layout.tsx and wires --font-sans in app/globals.css", () => {
    const layoutSrc = fs.readFileSync(path.join(process.cwd(), "app/layout.tsx"), "utf8")
    const globalsSrc = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
    expect(layoutSrc).toContain("./fonts/InterVariable.woff2")
    expect(layoutSrc).toContain("./fonts/GeistMonoVariable.woff2")
    expect(layoutSrc).not.toContain("next/font/google")
    expect(fs.existsSync(path.join(process.cwd(), "app/fonts/Inter-OFL.txt"))).toBe(true)
    expect(fs.existsSync(path.join(process.cwd(), "app/fonts/GeistMono-OFL.txt"))).toBe(true)
    expect(layoutSrc).not.toContain("Plus_Jakarta_Sans")
    expect(globalsSrc).toContain("'Inter'")
    expect(globalsSrc).not.toContain("Plus Jakarta Sans")
  })
})

describe("rollupReportingOrgs canonicalization & single-model artifact filtering", () => {
  const orgMeta = {
    aixamine: { name: "aiXamine", id: "aixamine", url: "https://aixamine.qcri.org" },
    "llm stats": { name: "LLM Stats", id: "llm-stats", logo: "/org-logos/llm-stats.svg" },
    "vals.ai": { name: "Vals.ai", id: "vals-ai" },
    google: { name: "Google", id: "google" },
    "stanford crfm": { name: "Stanford CRFM", id: "stanford-crfm", logo: "/org-logos/stanford-crfm.png" },
    "swiss-ai-initiative": { name: "swiss-ai-initiative", id: "swiss-ai-initiative" },
  }

  it("merges multi-suite aiXamine rows into ONE aiXamine org with logo and drops single-model Fourier GigaSpeechBench", () => {
    const entries = [
      // 3 separate aiXamine suites
      {
        id: "aix-1",
        modelsCount: 115,
        evaluators: ["aiXamine"],
        sources: [{ slug: "aixamine-safety-alignment", name: "aiXamine Safety & Alignment", models: 115, evaluationId: null }],
      },
      {
        id: "aix-2",
        modelsCount: 116,
        evaluators: ["aiXamine"],
        sources: [{ slug: "aixamine-adversarial-robustness", name: "aiXamine Adversarial Robustness", models: 116, evaluationId: null }],
      },
      {
        id: "aix-3",
        modelsCount: 10,
        evaluators: [], // fallback path through source name
        sources: [{ slug: "aixamine-hallucination", name: "aiXamine Hallucination", models: 10, evaluationId: null }],
      },
      // Single-model Oruk / Fourier 2B BF16 GigaSpeechBench splits (maxModels === 1),
      // including one merged benchmark (fleurs) where another org reports 6 models.
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `oruk-split-${i}`,
        modelsCount: 1,
        evaluators: ["Oruk"],
        sources: [
          {
            slug: "oruk-asr-evaluations",
            name: "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, Vertical Domains, Hotword B-WER, Older-Children)",
            models: 1,
            evaluationId: null,
          },
        ],
      })),
      {
        id: "fleurs",
        modelsCount: 6,
        evaluators: ["Oruk", "LLM Stats"],
        sources: [
          {
            slug: "oruk-asr-evaluations",
            name: "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, Vertical Domains, Hotword B-WER, Older-Children)",
            models: 1,
            evaluationId: null,
          },
          { slug: "llm-stats", name: "LLM Stats", models: 6, evaluationId: null },
        ],
      },
      // Epoch AI Benchmarking Hub
      {
        id: "epoch-1",
        modelsCount: 53,
        evaluators: [],
        sources: [{ slug: "epoch-ai-benchmarking", name: "Epoch AI Benchmarking Hub", models: 53, evaluationId: null }],
      },
      // WeatherBench 2 Scorecard
      {
        id: "wb-1",
        modelsCount: 11,
        evaluators: ["Google"],
        sources: [{ slug: "weatherbench2", name: "WeatherBench 2 Scorecard", models: 11, evaluationId: null }],
      },
      // Vals.ai & LLM Stats
      {
        id: "vals-1",
        modelsCount: 120,
        evaluators: ["Vals.ai"],
        sources: [{ slug: "vals-ai", name: "Vals.ai", models: 120, evaluationId: null }],
      },
      {
        id: "llms-1",
        modelsCount: 50,
        evaluators: ["LLM Stats"],
        sources: [{ slug: "llm-stats", name: "LLM Stats", models: 50, evaluationId: null }],
      },
    ]

    const rollup = rollupReportingOrgs(entries, { orgMeta, limit: 8 })
    const names = rollup.topOrgs.map((o) => o.name)

    expect(names).toContain("aiXamine")
    expect(names.filter((x) => x.toLowerCase().includes("aixamine"))).toHaveLength(1)
    expect(names.some((x) => x.toLowerCase().includes("fourier") || x.toLowerCase().includes("gigaspeech"))).toBe(false)
    expect(names).not.toContain("Oruk")

    const aix = rollup.topOrgs.find((o) => o.name === "aiXamine")!
    expect(aix.benchmarks).toBe(3)
    expect(aix.suitesCount).toBe(3)
    expect(aix.logoSrc).toBe("/org-logos/org-aixamine.svg")

    const epoch = rollup.topOrgs.find((o) => o.name === "Epoch AI")!
    expect(epoch.logoSrc).toBe("/org-logos/org-epoch.svg")

    const wb = rollup.topOrgs.find((o) => o.name === "Google Research / WeatherBench 2")!
    expect(wb.logoSrc).toBe("/org-logos/si-google.svg")
    expect(wb.slug).toBe("google")

    const vals = rollup.topOrgs.find((o) => o.name === "Vals.ai")!
    expect(vals.logoSrc).toBe("/org-logos/org-vals.svg")

    const llmStats = rollup.topOrgs.find((o) => o.name === "LLM Stats")!
    expect(llmStats.logoSrc).toBe("/org-logos/llm-stats.svg")
  })

  it("detects raw single-model artifact titles and canonicalizes suite names cleanly", () => {
    expect(
      isSingleModelArtifactTitle(
        "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, Vertical Domains, Hotword B-WER, Older-Children)",
      ),
    ).toBe(true)
    expect(isSingleModelArtifactTitle("ResearchGym local evaluation run")).toBe(true)
    expect(isSingleModelArtifactTitle("Epoch AI Benchmarking Hub")).toBe(false)
    expect(canonicalizeReportingOrg("aiXamine Safety & Alignment")?.name).toBe("aiXamine")
    expect(canonicalizeReportingOrg("Epoch AI Benchmarking Hub")?.name).toBe("Epoch AI")
    expect(canonicalizeReportingOrg("WeatherBench 2 Scorecard")?.name).toBe("Google Research / WeatherBench 2")
  })
})

describe("HomeBenchmarkTabs & AreaShareChart fused homepage modules", () => {
  it("renders all 3 spotlight tab pills and top-7 rows with links", () => {
    const html = renderToStaticMarkup(
      createElement(HomeBenchmarkTabs, {
        mostReported: [
          { id: "mmlu", name: "MMLU", href: "/evals/mmlu", area: "knowledge", modelsCount: 412 },
          { id: "swe", name: "SWE-bench Verified", href: "/evals/swe", area: "code", modelsCount: 188 },
        ],
        mostIndependent: [
          { id: "gpqa", name: "GPQA Diamond", href: "/evals/gpqa", area: "reasoning", sourcesCount: 6 },
        ],
        disagreements: [
          { id: "hle", name: "Humanity's Last Exam", href: "/evals/hle", area: "reasoning", ratePct: 42, checks: 60 },
        ],
        multiSourceCount: 180,
        totalBenchmarks: 1000,
      }),
    )

    expect(html).toContain("Most reported")
    expect(html).toContain("Most independent")
    expect(html).toContain("Disagreements")
    expect(html).toContain("MMLU")
    expect(html).toContain("SWE-bench Verified")
    expect(html).toContain('role="tablist"')
  })

  it("fuses overall capability-area corpus breakdown into AreaShareChart", () => {
    const html = renderToStaticMarkup(
      createElement(AreaShareChart, {
        periods: [
          { period: "2025 H1", total: 500, byArea: { knowledge: 250, code: 150, safety: 100 } },
          { period: "2025 H2", total: 600, byArea: { knowledge: 200, code: 250, safety: 150 } },
          { period: "2026 H1", total: 700, byArea: { knowledge: 180, code: 320, safety: 200 } },
        ],
        areaTotals: [
          { id: "knowledge", label: "Knowledge", benchmarks: 420, active: 280, results: 50000, sharePct: 42, href: "/evals?area=knowledge" },
          { id: "code", label: "Code", benchmarks: 260, active: 210, results: 32000, sharePct: 26, href: "/evals?area=code" },
        ],
        totalBenchmarks: 1000,
      }),
    )

    expect(html).toContain("area-share-corpus")
    expect(html).toContain("Corpus share by capability area")
    expect(html).toContain("/evals?area=knowledge")
    expect(html).toContain("42%")
  })
})

describe("LifecycleChart fused headroom & saturation filters and badges", () => {
  const sampleRows: LifecycleRow[] = [
    {
      id: "hle",
      rank: 0,
      name: "Humanity's Last Exam",
      href: "/evals/hle",
      area: "reasoning",
      totalModels: 120,
      models: [10, 20, 30],
      best: [0.12, 0.24, 0.34],
      passed85: null,
      passed95: null,
      firstMonth: 0,
      status: "In use",
      latestBest: 0.34,
      saturated: false,
      activity: "active",
      headroomState: "moving",
    },
    {
      id: "gsm8k",
      rank: 1,
      name: "GSM8K",
      href: "/evals/gsm8k",
      area: "reasoning",
      totalModels: 310,
      models: [40, 25, 10],
      best: [0.88, 0.92, 0.94],
      passed85: 0,
      passed95: null,
      firstMonth: 0,
      status: "In use",
      latestBest: 0.94,
      saturationIndex: 0.89,
      saturated: true,
      activity: "active",
      headroomState: "saturated",
    },
    {
      id: "old-bench",
      rank: 2,
      name: "Legacy QA",
      href: "/evals/old-bench",
      area: "knowledge",
      totalModels: 45,
      models: [5, 0, 0],
      best: [0.61, 0.61, 0.61],
      passed85: null,
      passed95: null,
      firstMonth: 0,
      status: "Dropped",
      latestBest: 0.61,
      saturated: false,
      activity: "dormant",
      headroomState: "dormant",
    },
  ]

  it("classifies moving, saturated/near-ceiling, and dormant rows cleanly and renders filter strip + badges", () => {
    expect(classifyLifecycleHeadroom(sampleRows[0]).badgeLabel).toBe("Moving · 34%")
    expect(classifyLifecycleHeadroom(sampleRows[1]).badgeLabel).toBe("Near ceiling · 94%")
    expect(classifyLifecycleHeadroom(sampleRows[2]).badgeLabel).toBe("Dormant · 61%")

    expect(matchesHeadroomFilter(sampleRows[0], "moving")).toBe(true)
    expect(matchesHeadroomFilter(sampleRows[1], "saturated")).toBe(true)
    expect(matchesHeadroomFilter(sampleRows[2], "dormant")).toBe(true)

    const html = renderToStaticMarkup(
      createElement(LifecycleChart, {
        months: ["2025-01", "2025-02", "2025-03"],
        rows: sampleRows,
      }),
    )

    expect(html).toContain("Still moving")
    expect(html).toContain("Running out of headroom")
    expect(html).toContain("Dormant")
    expect(html).toContain("Moving · 34%")
    expect(html).toContain("Near ceiling · 94%")
  })
})
