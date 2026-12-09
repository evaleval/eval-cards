import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  buildDrawerSignalBadges,
  computeRowWhisker,
  InlineScoreBar,
  resolveModelExternalLink,
  resolveSourceChipLogoSrc,
} from "@/components/benchmark-detail"
import { selectTopPeersForBarCard } from "@/components/charts/model-comparison-bar-grid"
import { buildHistogramBins, ModelGlanceBand } from "@/components/glance"
import { areaColor } from "@/lib/benchmark-areas"
import type { BenchmarkEvaluation, ModelSummaryCore } from "@/lib/benchmark-schema"
import type { BenchmarkField, ModelGlance } from "@/lib/glance"
import { stripDeveloperPrefix } from "@/lib/model-variant-parser"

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
        verificationRatio: 0.4,
      }),
    )
    expect(html).toContain("Leads on <strong>1</strong> of 4 benchmarks")
    // The tile shows the published share of third-party evaluations; the
    // benchmark count says what it counts and is no second percentage.
    expect(html).toContain('<div class="v">40%</div><div class="l">Third-party verified</div>')
    expect(html).toContain("3rd-party results on 3 of 4 benchmarks")
    const noRatio = renderToStaticMarkup(
      createElement(ModelGlanceBand, { routeId: "qwen/qwen3.5-27b", modelName: "Qwen3.5-27B", initialGlance: sampleGlance }),
    )
    expect(noRatio).toContain('<div class="v">—</div><div class="l">Third-party verified</div>')
    expect(html).toContain("#1 on 1")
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

describe("resolveModelExternalLink — attested Hugging Face repo, else a first-party URL", () => {
  it("links Hugging Face only from the published model_url", () => {
    const qwen = makeModelSummary({
      id: "Qwen/Qwen3.5-27B",
      developer: "Alibaba",
      model_url: "https://huggingface.co/Qwen/Qwen3.5-27B",
    })
    expect(resolveModelExternalLink(qwen)).toEqual({
      href: "https://huggingface.co/Qwen/Qwen3.5-27B",
      label: "Hugging Face",
      kind: "huggingface",
      title: "View Qwen/Qwen3.5-27B on Hugging Face",
      logoSrc: "/org-logos/huggingface.svg",
      logoAlt: "Hugging Face",
    })
    // The registry attests repos whose names a pattern would reject.
    const underscored = makeModelSummary({
      id: "LeroyDyer/_Spydaz_Web_AI_AGI_R1_OmG_Coder",
      model_url: "https://huggingface.co/LeroyDyer/_Spydaz_Web_AI_AGI_R1_OmG_Coder",
    })
    expect(resolveModelExternalLink(underscored)?.href).toBe(
      "https://huggingface.co/LeroyDyer/_Spydaz_Web_AI_AGI_R1_OmG_Coder",
    )
  })

  it("never builds a Hugging Face link from a model id or a record URL", () => {
    const openById = makeModelSummary({
      id: "google/gemma3-12b",
      open_weights: true,
      resolution_source: "hf",
      raw_model_ids: ["google/gemma3-12b"],
      evaluations: [
        makeEval({ relationship: "third_party", modelUrl: "https://huggingface.co/google/gemma3-12b" }),
        makeEval({ relationship: "first_party", sourceUrl: "https://huggingface.co/google/gemma3-12b" }),
      ],
    })
    expect(resolveModelExternalLink(openById)).toBeNull()
  })

  it("links a URL from an evaluation the developer reported", () => {
    const claude = makeModelSummary({
      id: "anthropic/claude-opus-5.5",
      developer: "Anthropic",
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

    const googleModel = makeModelSummary({
      id: "google/cobalt-c-high-1p00",
      developer: "Google",
      evaluations: [
        makeEval({
          relationship: "first_party",
          sourceType: "paper",
          sourceUrl: "https://storage.googleapis.com/deepmind-media/Model-Cards/cobalt-model-card.pdf",
        }),
      ],
    })
    expect(resolveModelExternalLink(googleModel)?.label).toBe("Model card")
    expect(resolveModelExternalLink(googleModel)?.logoAlt).toBe("Google DeepMind")
  })

  it.each([
    ["https://research.google.com/pubs/model-card", "Google Research"],
    ["https://deepmind.google/models/model-card", "Google DeepMind"],
    ["https://storage.googleapis.com/partner/deepmind-media/model-card", "Google"],
  ])("uses the publisher of an official Google link at %s", (sourceUrl, expected) => {
    const model = makeModelSummary({
      id: "google/model", developer: "Google",
      evaluations: [makeEval({ relationship: "first_party", sourceUrl })],
    })
    expect(resolveModelExternalLink(model)?.logoAlt).toBe(expected)
  })

  it("falls back to hostname-based org logo resolution when developer is unknown and returns null logo for generic hosts", () => {
    const unknownDevXai = makeModelSummary({
      id: "grok-4",
      developer: "Unknown",
      evaluations: [makeEval({ relationship: "first_party", sourceType: "documentation", sourceUrl: "https://x.ai/news/grok-4" })],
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
      evaluations: [makeEval({ relationship: "first_party", sourceUrl: "https://github.com/some-random-lab/custom-model" })],
    })
    expect(resolveModelExternalLink(unknownDevGithub)?.logoSrc).toBeNull()
  })

  it("returns null when only aggregator or third-party URLs exist (never invents URLs)", () => {
    const unverifiedClosed = makeModelSummary({
      id: "openai/gpt-4o",
      developer: "OpenAI",
      evaluations: [
        makeEval({
          relationship: "third_party",
          sourceUrl: "https://vals.ai/benchmarks/finance",
        }),
        makeEval({
          relationship: "third_party",
          sourceType: "paper",
          sourceUrl: "https://arxiv.org/abs/2503.12329",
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

describe("resolveSourceChipLogoSrc", () => {
  it("resolves suite aliases, falls back to the developer, and gives up on unmapped names", () => {
    expect(resolveSourceChipLogoSrc("Open LLM Leaderboard v2")).toBe("/org-logos/huggingface.svg")
    expect(resolveSourceChipLogoSrc("HELM Capabilities")).toBe("/org-logos/stanford-crfm.png")
    expect(resolveSourceChipLogoSrc("Unknown Custom Suite", undefined, "Anthropic")).toBe(
      "/org-logos/si-anthropic.svg",
    )
    expect(resolveSourceChipLogoSrc("Unmapped Paper Suite")).toBeNull()
  })
})

describe("stripDeveloperPrefix — remove baked '<Developer>: ' prefixes from model names", () => {
  it("strips known and matching developer prefixes while keeping non-org colons intact", () => {
    expect(stripDeveloperPrefix("inclusionAI: Ling 3.2 Air", "inclusionAI")).toBe("Ling 3.2 Air")
    expect(stripDeveloperPrefix("Z Ai: GLM-5v", "Z.AI")).toBe("GLM-5v")
    expect(stripDeveloperPrefix("CustomOrg: Nebula 7B", "CustomOrg")).toBe("Nebula 7B")

    // Non-org colons must never be stripped
    expect(stripDeveloperPrefix("DeepSeek-R1: 14B", "DeepSeek")).toBe("DeepSeek-R1: 14B")
    expect(stripDeveloperPrefix("Qwen3: 32B", "Alibaba")).toBe("Qwen3: 32B")
    expect(stripDeveloperPrefix("Llama 3.1: 8B Instruct", "Meta")).toBe("Llama 3.1: 8B Instruct")
  })
})

describe("selectTopPeersForBarCard", () => {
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

})
