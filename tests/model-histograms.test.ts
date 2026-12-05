import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  BenchmarkHoverCard,
  buildDrawerSignalBadges,
  computeRowWhisker,
  InlineScoreBar,
  resolveModelExternalLink,
  resolveSourceChipLogoSrc,
  SourceChipLogo,
} from "@/components/benchmark-detail"
import {
  ModelComparisonBarGrid,
  selectTopPeersForBarCard,
} from "@/components/charts/model-comparison-bar-grid"
import {
  buildHistogramBins,
  DistributionChart,
  InlineField,
  ModelGlanceBand,
} from "@/components/glance"
import { areaColor } from "@/lib/benchmark-areas"
import type { BenchmarkEvaluation, ModelSummaryCore } from "@/lib/benchmark-schema"
import type { BenchmarkField, ModelGlance } from "@/lib/glance"
import { stripDeveloperPrefix } from "@/lib/model-variant-parser"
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

  it("renders HLE density curve with explicit plot height, KDE area/line, rug ticks, IQR band, and median marker without blocky bars", () => {
    const html = renderToStaticMarkup(
      createElement(DistributionChart, { field: hleField, color: "#0b6e99", styleMode: "histogram" }),
    )
    expect(html).toContain('data-dist-style="histogram"')
    expect(html).toContain("height:170px")
    expect(html).toContain("density-plot")
    expect(html).toContain("<path")
    expect(html).toContain('class="rug"')
    expect(html).not.toContain("hist-bar-rect")
    expect(html).toContain('class="iqr"')
    expect(html).toContain("median ")
    expect(html).toContain("14 models")
  })

  it("renders AA-LCR density curve and supports toggling to beeswarm mode", () => {
    const densityHtml = renderToStaticMarkup(
      createElement(DistributionChart, { field: aalcrField, color: "#2d7d6f", styleMode: "histogram" }),
    )
    expect(densityHtml).toContain("density-plot")
    expect(densityHtml).toContain('class="rug"')
    expect(densityHtml).not.toContain("hist-bar-rect")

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

describe("ModelGlanceBand — Capability Profile Card", () => {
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

  it("renders narrative headline, 4 high-signal KPIs, and domain capability profile sorted strongest to weakest without redundant Beeswarm|Histogram toggle", () => {
    const html = renderToStaticMarkup(
      createElement(ModelGlanceBand, {
        routeId: "qwen/qwen3.5-27b",
        modelName: "Qwen3.5-27B",
        initialGlance: sampleGlance,
      }),
    )
    expect(html).toContain('data-capability-profile="true"')
    expect(html).toContain("Leads on <strong>1</strong> of 4 benchmarks")
    expect(html).toContain("Strongest domain")
    expect(html).toContain("Third-party verified")
    expect(html).toContain("75%")
    expect(html).toContain("3 3rd-party · 2 lab")
    expect(html).toContain("Capability profile")
    expect(html).toContain("Top 25%")
    expect(html).toContain("cap-median-dot")
    expect(html).toContain("#1 on 1")
    expect(html).not.toContain("dist-style-toggle")
    expect(html).not.toContain("0/1 first")
    // Strongest domain (Coding: rank 2/65 -> Top 2%) sorts ahead of Reasoning (median rank 3/80 -> Top 3%)
    expect(html.indexOf('data-capability-area="code"')).toBeLessThan(
      html.indexOf('data-capability-area="reasoning"'),
    )
  })

  it("renders a clear median-standing narrative and Top N% labels when the model holds zero #1 leads (never '#1 on 0' or '0/N first')", () => {
    const noLeadsGlance: ModelGlance = {
      ...sampleGlance,
      scored: 4,
      ranked: 4,
      first: 0,
      topThree: 1,
      leads: [],
      byArea: [
        {
          area: "reasoning",
          benchmarks: [
            { id: "hle", name: "HLE", href: "/evals/hle", rank: 4, total: 50, score: 0.31 },
            { id: "gpqa", name: "GPQA Diamond", href: "/evals/gpqa", rank: 3, total: 80, score: 0.79 },
          ],
        },
        {
          area: "code",
          benchmarks: [
            { id: "swe", name: "SWE-bench Verified", href: "/evals/swe", rank: 20, total: 50, score: 0.41 },
            { id: "lcb", name: "LiveCodeBench", href: "/evals/lcb", rank: 25, total: 50, score: 0.35 },
          ],
        },
      ],
    }
    const html = renderToStaticMarkup(
      createElement(ModelGlanceBand, {
        routeId: "inclusionai/ling-3.2-air",
        modelName: "Ling 3.2 Air",
        initialGlance: noLeadsGlance,
      }),
    )
    expect(html).toContain("median standing across 4 benchmarks")
    expect(html).toContain("strongest in <strong>Reasoning &amp; maths</strong>")
    expect(html).toContain("weakest in Code")
    expect(html).not.toContain("#1 on 0")
    expect(html).not.toContain("0/2 first")
    expect(html).not.toContain("Ranked first")
  })

  it("always includes subtasks by default without an 'Include subtasks' checkbox or rollup note", () => {
    const withSubtasks: ModelGlance = {
      ...sampleGlance,
      scored: 4,
      ranked: 4,
      first: 2,
      topThree: 4,
      byArea: [
        {
          area: "knowledge",
          benchmarks: [
            { id: "fab-overall", name: "fabv2 1 Overall", href: "/evals/fab-overall", rank: 2, total: 47, score: 0.686 },
            { id: "fab-earnings", name: "fabv2 1 Earnings Analysis", href: "/evals/fab-earnings", rank: 1, total: 47, score: 0.885 },
            { id: "fab-market", name: "fabv2 1 Market Analysis", href: "/evals/fab-market", rank: 1, total: 47, score: 0.84 },
            { id: "gpqa", name: "GPQA Diamond", href: "/evals/gpqa", rank: 3, total: 80, score: 0.842 },
          ],
        },
      ],
      leads: [
        { id: "fab-earnings", name: "fabv2 1 Earnings Analysis", href: "/evals/fab-earnings", score: 0.885, total: 47 },
        { id: "fab-market", name: "fabv2 1 Market Analysis", href: "/evals/fab-market", score: 0.84, total: 47 },
      ],
    }
    const html = renderToStaticMarkup(
      createElement(ModelGlanceBand, {
        routeId: "anthropic/claude-opus",
        modelName: "Claude Opus",
        initialGlance: withSubtasks,
      }),
    )
    expect(html).not.toContain("Include subtasks")
    expect(html).not.toContain("glance-subtask-toggle")
    expect(html).not.toContain("subtasks rolled into parent suites")
    expect(html).toContain("Leads on <strong>2</strong> of 4 benchmarks")
    expect(html).toContain(">4<")
    expect(html).toContain("Benchmarks")
  })
})

describe("BenchmarkHoverCard — clean metadata without negative 'No benchmark card' copy", () => {
  it("renders real metadata cleanly and never prints 'No benchmark card' when no brief exists", () => {
    const info: ModelGlance["benchmarks"][number] = {
      id: "epoch-ai-mirrorcode",
      name: "Epoch AI Mirrorcode",
      href: "/evals/epoch-ai-mirrorcode",
      area: "code",
      category: "coding",
      score: 0.64,
      rank: 4,
      total: 32,
      spread: { min: 0.1, q1: 0.3, median: 0.48, q3: 0.62, max: 0.78 },
      groupKey: null,
      metric: "Pass@1",
      description: "Measures code generation on real-world software engineering tasks.",
      sources: ["Epoch AI"],
      modelsCount: 32,
      newestModelName: "Claude Opus 4.6",
      newestModelDate: "2026-02-01",
      activity: "active",
      saturationIndex: null,
    }
    const html = renderToStaticMarkup(
      createElement(BenchmarkHoverCard, { info, initialBrief: null }),
    )
    expect(html).toContain("Epoch AI Mirrorcode")
    expect(html).toContain("Measures code generation on real-world software engineering tasks.")
    expect(html).toContain("<i>Metric</i>Pass@1")
    expect(html).toContain("<i>Models</i>32")
    expect(html).toContain("<i>Sources</i>Epoch AI")
    expect(html).not.toMatch(/No benchmark card/i)
    expect(html).not.toMatch(/Benchmark card unavailable/i)
    expect(html).not.toMatch(/Loading the benchmark card/i)
  })
})

describe("InlineScoreBar & computeRowWhisker — Vals.ai filled bars with multi-source & ±SE whiskers", () => {
  it("computes multi-source spread whisker and renders crisp filled bar with median/leader ticks", () => {
    const whisker = computeRowWhisker({
      score: 0.834,
      appearancesCount: 3,
      min: 0.817,
      max: 0.851,
      isPercentScale: false,
      formatValue: (v) => `${(v * 100).toFixed(1)}%`,
    })
    expect(whisker).not.toBeNull()
    expect(whisker?.kind).toBe("sources")
    expect(whisker?.label).toBe("Spread across 3 sources: 81.7%–85.1%")

    const html = renderToStaticMarkup(
      createElement(InlineScoreBar, {
        score: 0.834,
        color: areaColor("reasoning"),
        spread: { min: 0.2, q1: 0.45, median: 0.62, q3: 0.78, max: 0.91 },
        whisker,
        ariaLabel: "GPQA Diamond: 83.4%",
      }),
    )
    expect(html).toContain('data-score-bar="true"')
    expect(html).toContain("score-bar-fill")
    expect(html).toContain("width:83.40%")
    expect(html).toContain("score-bar-ref median")
    expect(html).toContain("score-bar-ref leader")
    expect(html).toContain('data-whisker-kind="sources"')
    expect(html).toContain("Spread across 3 sources: 81.7%–85.1%")
  })

  it("computes ±SE whisker for single-source benchmarks with uncertainty", () => {
    const whisker = computeRowWhisker({
      score: 0.72,
      appearancesCount: 1,
      uncertainty: { value: 0.014, canonicalValue: 0.014, isPercentScale: false, displayValue: "1.4%" },
    })
    expect(whisker).toEqual({
      lo: expect.closeTo(0.706, 4),
      hi: expect.closeTo(0.734, 4),
      label: "±1.4% SE",
      kind: "se",
    })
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
      logoSrc: "/org-logos/huggingface.svg",
      logoAlt: "Hugging Face",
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
      logoSrc: "/org-logos/huggingface.svg",
      logoAlt: "Hugging Face",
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
      logoSrc: "/org-logos/si-anthropic.svg",
      logoAlt: "Anthropic",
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
      logoSrc: "/org-logos/lh-openai.svg",
      logoAlt: "OpenAI",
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
    expect(resolveModelExternalLink(googleModel)?.logoSrc).toBe("/org-logos/si-google.svg")
  })

  it("falls back to hostname-based org logo resolution when developer is unknown and returns null logo for generic hosts", () => {
    const unknownDevXai = makeModelSummary({
      id: "grok-4",
      developer: "Unknown",
      open_weights: false,
      model_url: "https://x.ai/news/grok-4",
    })
    expect(resolveModelExternalLink(unknownDevXai)).toEqual({
      href: "https://x.ai/news/grok-4",
      label: "Release page",
      kind: "official",
      title: "Release page (x.ai)",
      logoSrc: "/org-logos/lh-xai.svg",
      logoAlt: "xAI",
    })

    const unknownDevGithub = makeModelSummary({
      id: "custom-model",
      developer: "Unknown",
      open_weights: false,
      model_url: "https://github.com/some-random-lab/custom-model",
    })
    expect(resolveModelExternalLink(unknownDevGithub)?.logoSrc).toBeNull()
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
    expect(badges.map((b) => b.label)).toEqual(["Setup items undisclosed", "Docs 11%", "Third-party only"])
    expect(badges[0].tooltip).toContain("Reproducibility: undisclosed setup items:")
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

describe("resolveSourceChipLogoSrc & SourceChipLogo — crisp org logos in source chips", () => {
  it("resolves known evaluators, labs, and suite aliases to on-disk org logos", () => {
    expect(resolveSourceChipLogoSrc("Hugging Face")).toBe("/org-logos/huggingface.svg")
    expect(resolveSourceChipLogoSrc("Open LLM Leaderboard v2")).toBe("/org-logos/huggingface.svg")
    expect(resolveSourceChipLogoSrc("Artificial Analysis")).toBe("/org-logos/artificial-analysis.svg")
    expect(resolveSourceChipLogoSrc("Vals.ai")).toBe("/org-logos/org-vals.svg")
    expect(resolveSourceChipLogoSrc("LLM Stats")).toBe("/org-logos/llm-stats.svg")
    expect(resolveSourceChipLogoSrc("Epoch AI")).toBe("/org-logos/org-epoch.svg")
    expect(resolveSourceChipLogoSrc("HELM Capabilities")).toBe("/org-logos/stanford-crfm.png")
    expect(resolveSourceChipLogoSrc("inclusionAI")).toBe("/org-logos/org-antgroup.svg")
    expect(resolveSourceChipLogoSrc("Unknown Custom Suite", undefined, "Anthropic")).toBe(
      "/org-logos/si-anthropic.svg",
    )
    expect(resolveSourceChipLogoSrc("Unmapped Paper Suite")).toBeNull()
  })

  it("renders Hugging Face icon directly and monochrome org icons inside a light plate", () => {
    const hfHtml = renderToStaticMarkup(
      createElement(SourceChipLogo, { src: "/org-logos/huggingface.svg", size: 14 }),
    )
    expect(hfHtml).toContain('class="src-logo-raw"')
    expect(hfHtml).toContain("/org-logos/huggingface.svg")
    expect(hfHtml).not.toContain("src-logo-plate")

    const aaHtml = renderToStaticMarkup(
      createElement(SourceChipLogo, { src: "/org-logos/artificial-analysis.svg", size: 14 }),
    )
    expect(aaHtml).toContain('class="src-logo-plate"')
    expect(aaHtml).toContain("/org-logos/artificial-analysis.svg")
  })
})

describe("stripDeveloperPrefix — remove baked '<Developer>: ' prefixes from model names", () => {
  it("strips known and matching developer prefixes while keeping non-org colons intact", () => {
    expect(stripDeveloperPrefix("inclusionAI: Ling 3.2 Air", "inclusionAI")).toBe("Ling 3.2 Air")
    expect(stripDeveloperPrefix("OpenAI: GPT-4 Turbo", "OpenAI")).toBe("GPT-4 Turbo")
    expect(stripDeveloperPrefix("Anthropic: Claude 3.5 Sonnet", "Anthropic")).toBe("Claude 3.5 Sonnet")
    expect(stripDeveloperPrefix("Z Ai: GLM-5v", "Z.AI")).toBe("GLM-5v")
    expect(stripDeveloperPrefix("Google: Gemini 2.5 Pro", "Google")).toBe("Gemini 2.5 Pro")
    expect(stripDeveloperPrefix("CustomOrg: Nebula 7B", "CustomOrg")).toBe("Nebula 7B")

    // Non-org colons must never be stripped
    expect(stripDeveloperPrefix("DeepSeek-R1: 14B", "DeepSeek")).toBe("DeepSeek-R1: 14B")
    expect(stripDeveloperPrefix("Qwen3: 32B", "Alibaba")).toBe("Qwen3: 32B")
    expect(stripDeveloperPrefix("Llama 3.1: 8B Instruct", "Meta")).toBe("Llama 3.1: 8B Instruct")
  })
})

describe("ModelComparisonBarGrid — 4-column small-multiples vertical comparison bar grid", () => {
  const peerField: BenchmarkField = {
    total: 47,
    sampled: false,
    density: null,
    points: [
      { key: "anthropic/claude-opus-4.6", model: "Anthropic: Claude Opus 4.6", developer: "Anthropic", score: 0.727, rank: 1, date: "2026-02-01", dateKind: "release" },
      { key: "anthropic/claude-opus-4.6-high", model: "Claude Opus 4.6 (high)", developer: "Anthropic", score: 0.715, rank: 2, date: "2026-02-01", dateKind: "release" },
      { key: "minimax/m2.7", model: "MiniMax M2.7", developer: "MiniMax", score: 0.684, rank: 3, date: "2026-03-01", dateKind: "release" },
      { key: "openai/gpt-5.2", model: "OpenAI: GPT-5.2", developer: "OpenAI", score: 0.662, rank: 4, date: "2026-01-15", dateKind: "release" },
      { key: "google/gemini-3-pro", model: "Google: Gemini 3 Pro", developer: "Google", score: 0.641, rank: 5, date: "2026-01-10", dateKind: "release" },
      { key: "deepseek/deepseek-r1", model: "DeepSeek-R1", developer: "DeepSeek", score: 0.618, rank: 6, date: "2025-12-01", dateKind: "release" },
    ],
  }

  it("selects up to 4 diverse top peer developers excluding the focal model by key", () => {
    const peers = selectTopPeersForBarCard(peerField.points, "minimax/m2.7", 4)
    expect(peers).toHaveLength(4)
    expect(peers.map((p) => p.developer)).toEqual(["Anthropic", "OpenAI", "Google", "DeepSeek"])
    expect(peers.some((p) => p.key === "minimax/m2.7")).toBe(false)
  })

  it("keeps a distinct model whose name shares the focal model's base name", () => {
    const peers = selectTopPeersForBarCard(peerField.points, "anthropic/claude-opus-4.6", 6)
    expect(peers.map((p) => p.key)).toContain("anthropic/claude-opus-4.6-high")
    expect(peers.some((p) => p.key === "anthropic/claude-opus-4.6")).toBe(false)
  })

  it("renders a 4-column responsive grid with category-colored focal bars, neutral peers, and single-bar fallback", () => {
    const html = renderToStaticMarkup(
      createElement(ModelComparisonBarGrid, {
        focalModelKey: "minimax/m2.7",
        focalModelName: "MiniMax M2.7",
        focalDeveloper: "MiniMax",
        items: [
          {
            key: "swe-bench",
            benchmarkId: "swe-bench",
            benchmarkName: "SWE-bench Pro",
            href: "/evals/swe-bench",
            area: "code",
            category: "coding",
            score: 0.684,
            displayScore: "68.4%",
            isProportionScore: true,
            rank: { position: 3, total: 47 },
            subtaskCount: 4,
            initialField: peerField,
          },
          {
            key: "custom-no-peers",
            benchmarkId: null,
            benchmarkName: "Custom Eval",
            href: "/evals/custom",
            area: "reasoning",
            category: "reasoning",
            score: 0.562,
            displayScore: "56.2%",
            isProportionScore: true,
            rank: null,
            initialField: null,
          },
          {
            key: "unranked-summary",
            benchmarkId: null,
            benchmarkName: "Unranked Eval",
            href: "/evals/unranked",
            area: "code",
            category: "coding",
            score: null,
            displayScore: "42.0%–68.0%",
            isProportionScore: true,
            rank: null,
            initialField: null,
          },
        ],
      }),
    )

    expect(html).toContain('data-comparison-bar-grid="true"')
    expect(html).toContain("xl:grid-cols-4")
    expect(html).toContain(`--card-area:${areaColor("code")}`)
    expect(html).toContain('class="mbar-fill focal"')
    expect(html).toContain('class="mbar-fill peer"')
    expect(html).toContain('class="mbar-val-inside">68.4</span>')
    // Stripped peer display names (no baked "Anthropic: " or "OpenAI: " prefix)
    expect(html).toContain(">Claude Opus 4.6<")
    expect(html).toContain(">GPT-5.2<")
    expect(html).not.toContain(">Anthropic: Claude Opus 4.6<")
    // Card header link, rank pill, subtask pill, single-bar fallback, and subtle header-row ghost embed affordance
    expect(html).toContain('href="/evals/swe-bench"')
    expect(html).toContain("#3/47")
    expect(html).toContain("+4 subtasks")
    expect(html).toContain("No comparable peer spread")
    expect(html).toContain("No peer ranking yet")
    expect(html).not.toContain("Summary reading")
    expect(html).toContain("mbar-header")
    expect(html).toContain("mbar-embed-wrap")
    expect(html).toContain("embed-btn is-sm is-ghost")
    // Header (with title + embed button) precedes the bar stage so the trigger never overlaps logos/bars
    expect(html.indexOf('class="mbar-header"')).toBeLessThan(html.indexOf('class="mbar-stage"'))
    expect(html.indexOf('class="mbar-embed-wrap"')).toBeLessThan(html.indexOf('class="mbar-stage"'))
  })
})
