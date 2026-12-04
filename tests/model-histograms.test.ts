import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  buildDrawerSignalBadges,
  resolveModelExternalLink,
} from "@/components/benchmark-detail"
import {
  buildHistogramBins,
  DistributionChart,
  InlineField,
  ModelGlanceBand,
} from "@/components/glance"
import type { BenchmarkEvaluation, ModelSummaryCore } from "@/lib/benchmark-schema"
import type { BenchmarkField, ModelGlance } from "@/lib/glance"
import { scoreDensity } from "@/lib/score-density"

function makeBenchmarkField(scores: number[]): BenchmarkField {
  const sorted = [...scores].sort((a, b) => b - a)
  return {
    total: sorted.length,
    sampled: false,
    points: sorted.map((score, i) => ({
      key: `lab/model-${i + 1}`,
      model: `Model ${i + 1}`,
      developer: i % 2 === 0 ? "Anthropic" : "OpenAI",
      score,
      rank: i + 1,
      date: "2026-01-15",
      dateKind: "release",
    })),
    density: scoreDensity(sorted),
  }
}

function makeModelSummary(overrides: {
  id: string
  name?: string
  developer?: string
  open_weights?: boolean | null
  model_url?: string
  resolution_source?: string
  raw_model_ids?: string[]
  model_route_id?: string
  evaluations?: BenchmarkEvaluation[]
}): ModelSummaryCore & { raw_model_ids?: string[]; model_route_id?: string } {
  return {
    model_info: {
      id: overrides.id,
      name: overrides.name ?? overrides.id,
      developer: overrides.developer ?? "Unknown",
      open_weights: overrides.open_weights,
      model_url: overrides.model_url,
    },
    evaluations_by_tag: overrides.evaluations ? { reasoning: overrides.evaluations } : {},
    total_evaluations: overrides.evaluations?.length ?? 0,
    last_updated: "2026-03-01T00:00:00Z",
    tags_covered: overrides.evaluations ? ["reasoning"] : [],
    resolution_source: overrides.resolution_source,
    raw_model_ids: overrides.raw_model_ids,
    model_route_id: overrides.model_route_id,
  }
}

function makeEval(opts: {
  relationship: "first_party" | "third_party" | "collaborative" | "other"
  sourceType?: "documentation" | "paper" | "leaderboard" | "evaluation_run"
  sourceUrl?: string
  detailUrl?: string
  modelUrl?: string
  openWeights?: boolean | null
}): BenchmarkEvaluation {
  return {
    schema_version: "1.0",
    evaluation_id: "eval-1",
    retrieved_timestamp: "2026-03-01T00:00:00Z",
    source_data: { dataset_name: "HLE" },
    source_metadata: {
      source_type: opts.sourceType ?? "documentation",
      source_organization_name: "Lab",
      evaluator_relationship: opts.relationship,
      source_url: opts.sourceUrl,
    },
    model_info: {
      id: "lab/model",
      name: "Model",
      model_url: opts.modelUrl,
      open_weights: opts.openWeights,
    },
    evaluation_results: [
      {
        evaluation_name: "Accuracy",
        evaluation_timestamp: "2026-03-01T00:00:00Z",
        metric_config: {
          evaluation_description: "Accuracy",
          lower_is_better: false,
          score_type: "continuous",
        },
        score_details: { score: 0.42 },
        detailed_evaluation_results_url: opts.detailUrl,
      },
    ],
  }
}

describe("buildHistogramBins", () => {
  it("bins scores cleanly with visible non-empty bar heights and handles range boundaries", () => {
    const bins = buildHistogramBins([0, 0.05, 0.25, 0.5, 0.52, 0.55, 1.0], 0, 1, 10, 86, 4)
    expect(bins).toHaveLength(10)
    expect(bins.reduce((sum, b) => sum + b.count, 0)).toBe(7)
    // Peak bin (0.5–0.6, count 3) reaches full maxHeight (86)
    expect(bins[5].count).toBe(3)
    expect(bins[5].h).toBeCloseTo(86, 4)
    // Top boundary value (1.0) lands cleanly in the last bin
    expect(bins[9].count).toBe(1)
    expect(bins[9].h).toBeGreaterThanOrEqual(4)
    // Empty bins have zero height
    expect(bins[3].count).toBe(0)
    expect(bins[3].h).toBe(0)
  })
})

describe("DistributionChart — HLE & AA-LCR histogram and beeswarm rendering", () => {
  const hleField = makeBenchmarkField([
    0.032, 0.045, 0.058, 0.071, 0.089, 0.112, 0.145, 0.184, 0.215, 0.242, 0.268, 0.312, 0.381, 0.415,
  ])
  const aalcrField = makeBenchmarkField([
    0.18, 0.24, 0.31, 0.37, 0.44, 0.51, 0.55, 0.59, 0.63, 0.67, 0.71, 0.74, 0.78,
  ])

  it("renders HLE histogram with explicit plot height, visible bars, IQR band, and median marker", () => {
    const html = renderToStaticMarkup(
      createElement(DistributionChart, { field: hleField, color: "#0b6e99", styleMode: "histogram" }),
    )
    expect(html).toContain('data-dist-style="histogram"')
    expect(html).toContain("height:170px")
    expect(html).toContain("hist-bar-rect")
    expect(html).toContain('class="iqr"')
    expect(html).toContain("median ")
    expect(html).toContain("14 models")
  })

  it("renders AA-LCR histogram and supports toggling to beeswarm mode", () => {
    const histHtml = renderToStaticMarkup(
      createElement(DistributionChart, { field: aalcrField, color: "#2d7d6f", styleMode: "histogram" }),
    )
    expect(histHtml).toContain("hist-bar-rect")
    expect(histHtml).toContain("histogram-plot")

    const swarmHtml = renderToStaticMarkup(
      createElement(DistributionChart, { field: aalcrField, color: "#2d7d6f", styleMode: "beeswarm" }),
    )
    expect(swarmHtml).toContain('data-dist-style="beeswarm"')
    expect(swarmHtml).toContain("beeswarm-plot")
    expect(swarmHtml).toContain("beeswarm-dot")
  })
})

describe("InlineField — Beeswarm & Histogram mini peer strips", () => {
  const field = makeBenchmarkField([0.12, 0.25, 0.38, 0.44, 0.51, 0.58, 0.64, 0.72, 0.81, 0.88])
  const benchmark = {
    id: "gpqa-diamond",
    name: "GPQA Diamond",
    area: "reasoning" as const,
    score: 0.72,
    rank: 3,
    total: 10,
    spread: { min: 0.12, q1: 0.38, median: 0.545, q3: 0.72, max: 0.88 },
  }

  it("defaults to beeswarm mode for full backward compatibility with /embed/eval/strip", () => {
    const html = renderToStaticMarkup(
      createElement(InlineField, { benchmark, modelKey: "lab/model-3", initialField: field }),
    )
    expect(html).toContain('data-strip-style="beeswarm"')
    expect(html).toContain('class="me"')
    expect(html).not.toContain("mchart-hist-svg")
  })

  it("renders crisp binned histogram bars with a high-contrast vertical pin and marker dot in histogram mode", () => {
    const html = renderToStaticMarkup(
      createElement(InlineField, {
        benchmark,
        modelKey: "lab/model-3",
        styleMode: "histogram",
        initialField: field,
      }),
    )
    expect(html).toContain('data-strip-style="histogram"')
    expect(html).toContain("is-histogram")
    expect(html).toContain("mchart-hist-svg")
    expect(html).toContain("hist-bar-rect")
    expect(html).toContain("model-bin")
    expect(html).toContain("mchart-hist-pin")
    expect(html).toContain("mchart-hist-dot")
    expect(html).toContain("left:72%")
  })
})

describe("ModelGlanceBand — Where it ranks Beeswarm | Histogram toggle", () => {
  const sampleGlance: ModelGlance = {
    scored: 4,
    ranked: 4,
    first: 1,
    topThree: 3,
    medianStanding: 0.18,
    byArea: [
      {
        area: "reasoning",
        benchmarks: [
          { id: "hle", name: "HLE", href: "/evals/hle", rank: 1, total: 50, score: 0.415 },
          { id: "gpqa", name: "GPQA Diamond", href: "/evals/gpqa", rank: 3, total: 80, score: 0.842 },
          { id: "arc", name: "ARC-AGI 2", href: "/evals/arc", rank: 8, total: 40, score: 0.32 },
        ],
      },
      {
        area: "code",
        benchmarks: [
          { id: "swe", name: "SWE-bench Verified", href: "/evals/swe", rank: 2, total: 65, score: 0.71 },
        ],
      },
    ],
    leads: [{ id: "hle", name: "HLE", href: "/evals/hle", score: 0.415, total: 50 }],
    benchmarks: [],
    modelKey: "qwen/qwen3.5-27b",
    measuredBy: { labOnly: 1, thirdPartyOnly: 2, both: 1 },
    claims: null,
  }

  it("renders Beeswarm | Histogram toggle in the Where it ranks header and switches cleanly between modes", () => {
    const beeswarmHtml = renderToStaticMarkup(
      createElement(ModelGlanceBand, {
        routeId: "qwen/qwen3.5-27b",
        modelName: "Qwen3.5-27B",
        styleMode: "beeswarm",
        initialGlance: sampleGlance,
      }),
    )
    expect(beeswarmHtml).toContain("Where it ranks")
    expect(beeswarmHtml).toContain("dist-style-toggle")
    expect(beeswarmHtml).toContain("Beeswarm")
    expect(beeswarmHtml).toContain("Histogram")
    expect(beeswarmHtml).toContain('data-rank-style="beeswarm"')

    const histHtml = renderToStaticMarkup(
      createElement(ModelGlanceBand, {
        routeId: "qwen/qwen3.5-27b",
        modelName: "Qwen3.5-27B",
        styleMode: "histogram",
        initialGlance: sampleGlance,
      }),
    )
    expect(histHtml).toContain('data-rank-style="histogram"')
    expect(histHtml).toContain("glance-area-hist-svg")
    expect(histHtml).toContain("hist-bar-rect")
    expect(histHtml).toContain("mchart-hist-pin")
    expect(histHtml).toContain("mchart-hist-dot")
  })
})

describe("resolveModelExternalLink — HF open-weight & official closed model links", () => {
  it("links open-weight models (open_weights=true or resolution_source='hf') directly to Hugging Face", () => {
    const qwen = makeModelSummary({
      id: "Qwen/Qwen3.5-27B",
      developer: "Alibaba",
      open_weights: true,
    })
    expect(resolveModelExternalLink(qwen)).toEqual({
      href: "https://huggingface.co/Qwen/Qwen3.5-27B",
      label: "Hugging Face",
      kind: "huggingface",
      title: "View Qwen/Qwen3.5-27B on Hugging Face",
    })

    const deepseek = makeModelSummary({
      id: "deepseek-ai/DeepSeek-R1-Distill-Qwen-14B",
      developer: "DeepSeek",
      resolution_source: "hf",
    })
    expect(resolveModelExternalLink(deepseek)).toEqual({
      href: "https://huggingface.co/deepseek-ai/DeepSeek-R1-Distill-Qwen-14B",
      label: "Hugging Face",
      kind: "huggingface",
      title: "View deepseek-ai/DeepSeek-R1-Distill-Qwen-14B on Hugging Face",
    })
  })

  it("extracts direct HF model repo URLs while ignoring HF Spaces and Datasets", () => {
    const fromUrl = makeModelSummary({
      id: "llama-3.3-70b",
      model_url: "https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct/tree/main",
    })
    expect(resolveModelExternalLink(fromUrl)?.href).toBe(
      "https://huggingface.co/meta-llama/Llama-3.3-70B-Instruct",
    )

    const onlySpace = makeModelSummary({
      id: "anthropic/claude-opus-5.5",
      open_weights: false,
      evaluations: [
        makeEval({
          relationship: "third_party",
          sourceUrl: "https://huggingface.co/spaces/open-llm-leaderboard/open_llm_leaderboard",
        }),
      ],
    })
    expect(resolveModelExternalLink(onlySpace)).toBeNull()
  })

  it("links closed models to verified official model_url or first-party system card / release URLs", () => {
    const claude = makeModelSummary({
      id: "anthropic/claude-opus-5.5",
      developer: "Anthropic",
      open_weights: false,
      evaluations: [
        makeEval({
          relationship: "third_party",
          sourceUrl: "https://artificialanalysis.ai/models/claude-opus-5-5",
        }),
        makeEval({
          relationship: "first_party",
          sourceType: "documentation",
          sourceUrl: "https://www.anthropic.com/claude-opus-5-5-system-card",
        }),
      ],
    })
    expect(resolveModelExternalLink(claude)).toEqual({
      href: "https://www.anthropic.com/claude-opus-5-5-system-card",
      label: "System card",
      kind: "official",
      title: "System card (www.anthropic.com)",
    })

    const gpt4o = makeModelSummary({
      id: "openai/gpt-4o",
      developer: "OpenAI",
      open_weights: false,
      model_url: "https://openai.com/index/hello-gpt-4o/",
    })
    expect(resolveModelExternalLink(gpt4o)).toEqual({
      href: "https://openai.com/index/hello-gpt-4o/",
      label: "Release page",
      kind: "official",
      title: "Release page (openai.com)",
    })

    const googleModel = makeModelSummary({
      id: "google/cobalt-c-high-1p00",
      developer: "Google",
      open_weights: false,
      evaluations: [
        makeEval({
          relationship: "first_party",
          sourceType: "paper",
          sourceUrl: "https://storage.googleapis.com/deepmind-media/Model-Cards/cobalt-model-card.pdf",
        }),
      ],
    })
    expect(resolveModelExternalLink(googleModel)?.label).toBe("Model card")
  })

  it("returns null for closed models with only aggregator URLs or no verified URL (never invents URLs)", () => {
    const unverifiedClosed = makeModelSummary({
      id: "openai/gpt-4o",
      developer: "OpenAI",
      open_weights: false,
      evaluations: [
        makeEval({
          relationship: "third_party",
          sourceUrl: "https://vals.ai/benchmarks/finance",
        }),
        makeEval({
          relationship: "first_party",
          sourceUrl: "https://lmarena.ai/leaderboard",
        }),
      ],
    })
    expect(resolveModelExternalLink(unverifiedClosed)).toBeNull()
  })
})

describe("buildDrawerSignalBadges — clear plain-language badges instead of cryptic letter squares", () => {
  it("formats reproducibility, documentation completeness, and single-party coverage cleanly", () => {
    const badges = buildDrawerSignalBadges({
      reproducibility_gap: {
        has_reproducibility_gap: true,
        missing_fields: ["temperature", "max_tokens"],
        populated_field_count: 1,
        required_field_count: 3,
      },
      reporting_completeness: {
        completeness_score: 0.11,
      },
      provenance: {
        source_type: "third_party",
        coverage_cell: "third",
      },
      variant_divergence: null,
      cross_party_divergence: null,
    })
    expect(badges.map((b) => b.label)).toEqual(["Setup missing", "Docs 11%", "Third-party only"])
    expect(badges[0].tooltip).toContain("Reproducibility: setup missing")
    expect(badges[1].tooltip).toContain("11%")
    expect(badges[2].tooltip).toContain("third-party")
  })

  it("returns empty array when no signals fire", () => {
    expect(
      buildDrawerSignalBadges({
        reproducibility_gap: { has_reproducibility_gap: false, missing_fields: [] },
        reporting_completeness: { completeness_score: 0.92 },
        provenance: { source_type: "third_party", coverage_cell: "both" },
        variant_divergence: null,
        cross_party_divergence: null,
      }),
    ).toEqual([])
  })
})
