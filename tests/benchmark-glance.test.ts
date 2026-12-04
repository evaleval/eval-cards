import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

const mockBackend = vi.hoisted(() => ({
  getBenchmarkIndex: vi.fn(),
  getInsights: vi.fn(),
  getBenchmarkFields: vi.fn(),
  getBenchmarkSpreads: vi.fn(),
  getModelStandings: vi.fn(),
}))

vi.mock("@/lib/data-backend", () => mockBackend)

import { BenchmarkGlanceBand } from "@/components/glance"
import {
  formatModelVariantQualifier,
  normalizeGlanceFieldPoints,
  normalizeGlanceModelEntries,
  normalizeGlanceModelName,
  selectGlanceHeadline,
} from "@/lib/benchmark-glance"
import {
  getBenchmarkField,
  getBenchmarkGlance,
  type BenchmarkField,
  type BenchmarkGlance,
} from "@/lib/glance"
import { scoreDensity } from "@/lib/score-density"
import type { FieldPoint } from "@/lib/view-data"

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()
}

function makeGlance(overrides: Partial<BenchmarkGlance> = {}): BenchmarkGlance {
  return {
    id: "hle",
    embedId: "hle",
    name: "Humanity's Last Exam",
    area: "reasoning",
    category: "reasoning",
    activity: "active",
    saturated: false,
    saturationIndex: 0.42,
    modelsCount: 120,
    sourcesCount: 4,
    newestModelName: "claude-fable-5.2-w-tools",
    newestModelDate: "2026-11-15",
    related: [],
    relatedLabel: null,
    top: [
      { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
      { model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742, source: "Scale" },
      { model: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI", score: 0.7, source: "Moonshot" },
    ],
    frontier: [{ month: "2025-01", best: 0.25, model: "o3-mini", record: true }],
    recordHolders: 5,
    claims: null,
    ...overrides,
  }
}

function makeField(points: FieldPoint[]): BenchmarkField {
  return {
    total: points.length,
    sampled: false,
    points,
    density: scoreDensity(points.map((p) => p.score)),
  }
}

describe("benchmark-glance model name normalization", () => {
  it("formats variant modifiers into concise human qualifiers", () => {
    expect(formatModelVariantQualifier({})).toBeNull()
    expect(formatModelVariantQualifier({ scaffold: "with tools" })).toBe("with tools")
    expect(formatModelVariantQualifier({ effort: "high" })).toBe("high effort")
    expect(formatModelVariantQualifier({ thinking: "thinking", budget: "16K" })).toBe("16K thinking")
    expect(
      formatModelVariantQualifier({ scaffold: "with tools", effort: "high", precision: "FP8" }),
    ).toBe("with tools, high effort, FP8")
    // Snapshots are already kept in the display name, not duplicated in qualifier parens
    expect(formatModelVariantQualifier({ snapshot: "2025-09-29" })).toBeNull()
  })

  it("cleans catalog leaks and humanizes raw slugs via normalizeGlanceModelName", () => {
    expect(normalizeGlanceModelName("claude-fable-5.2-w-tools", "Anthropic")).toBe("Claude Fable 5.2")
    expect(normalizeGlanceModelName("kimi-k3.1-pro-max-w-tools", "Moonshot AI")).toBe("Kimi K3.1 Pro Max")
    expect(normalizeGlanceModelName("anthropic/claude-opus-5.5", "Anthropic")).toBe("Claude Opus 5.5")
    expect(normalizeGlanceModelName("OpenAI: GPT-4 Turbo (free)", "OpenAI")).toBe("GPT-4 Turbo")
    expect(normalizeGlanceModelName("unknown/mistral-large-4-0", null)).toBe("Mistral Large 4.0")
    expect(normalizeGlanceModelName("Mistral Large 4 0", "Mistral AI")).toBe("Mistral Large 4.0")
    expect(normalizeGlanceModelName("Gemma3:12b", "Google")).toBe("Gemma3 12B")
    expect(normalizeGlanceModelName("DeepSeek V4 Pro 0813", "DeepSeek")).toBe("DeepSeek V4 Pro 0813")
    expect(normalizeGlanceModelName("Claude Mythos Preview", "Anthropic")).toBe("Claude Mythos Preview")
  })

  it("disambiguates colliding base-model variants with clean qualifiers while keeping unique models clean", () => {
    const entries = normalizeGlanceModelEntries([
      { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
      { model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742, source: "Scale" },
      { model: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI", score: 0.7, source: "Moonshot" },
    ])

    expect(entries.map((e) => e.model)).toEqual([
      "Claude Fable 5.2",
      "Claude Fable 5.2 (with tools)",
      "Kimi K3.1 Pro Max",
    ])
    expect(entries.map((e) => e.baseKey)).toEqual([
      "claude-fable-5.2",
      "claude-fable-5.2",
      "kimi-k3.1-pro-max",
    ])

    // Idempotent when called again on already-normalized entries
    const secondPass = normalizeGlanceModelEntries(entries)
    expect(secondPass.map((e) => e.model)).toEqual(entries.map((e) => e.model))
  })

  it("prefers the first distinct base model as headline runner-up when #1 and #2 share the same base model", () => {
    const rawTop = [
      { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
      { model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742, source: "Scale" },
      { model: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI", score: 0.7, source: "Moonshot" },
    ]

    // Works on raw entries directly
    const fromRaw = selectGlanceHeadline(rawTop)
    expect(fromRaw.leader?.model).toBe("Claude Fable 5.2")
    expect(fromRaw.leader?.score).toBe(0.743)
    expect(fromRaw.runnerUp?.model).toBe("Kimi K3.1 Pro Max")
    expect(fromRaw.runnerUp?.score).toBe(0.7)

    // Works identically on pre-normalized entries carrying baseKey (from getBenchmarkGlance)
    const fromNormalized = selectGlanceHeadline(normalizeGlanceModelEntries(rawTop))
    expect(fromNormalized.leader?.model).toBe("Claude Fable 5.2")
    expect(fromNormalized.runnerUp?.model).toBe("Kimi K3.1 Pro Max")
  })

  it("surfaces the qualifier when leader itself is a qualified variant colliding with its base model", () => {
    const result = selectGlanceHeadline([
      { model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.743, source: "Scale" },
      { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.742, source: "Anthropic" },
      { model: "gpt-5.4", developer: "OpenAI", score: 0.71, source: "OpenAI" },
    ])

    expect(result.leader?.model).toBe("Claude Fable 5.2 (with tools)")
    expect(result.runnerUp?.model).toBe("GPT-5.4")
  })

  it("falls back to disambiguated variant name when every entry shares the leader's base model", () => {
    const result = selectGlanceHeadline([
      { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
      { model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742, source: "Scale" },
    ])

    expect(result.leader?.model).toBe("Claude Fable 5.2")
    expect(result.runnerUp?.model).toBe("Claude Fable 5.2 (with tools)")
    expect(result.runnerUp?.score).toBe(0.742)
  })

  it("omits runner-up rather than repeating an identical normalized name when no qualifier distinguishes them", () => {
    const result = selectGlanceHeadline([
      { model: "OpenAI: GPT-5.2 (free)", developer: "OpenAI", score: 0.81, source: "A" },
      { model: "gpt-5.2", developer: "OpenAI", score: 0.805, source: "B" },
    ])

    expect(result.leader?.model).toBe("GPT-5.2")
    expect(result.runnerUp).toBeNull()
  })

  it("handles developer-missing variants of the same base model cleanly", () => {
    const result = selectGlanceHeadline([
      { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
      { model: "claude-fable-5.2-w-tools", developer: null, score: 0.742, source: "Scale" },
      { model: "Qwen3.6-35B-A3B_no_thinking", developer: "Alibaba", score: 0.65, source: "Qwen" },
    ])

    expect(result.leader?.model).toBe("Claude Fable 5.2")
    expect(result.runnerUp?.model).toBe("Qwen3.6 35B A3B")
  })

  it("normalizes BenchmarkField points without mutating the source array", () => {
    const source: FieldPoint[] = [
      {
        key: "anthropic/claude-fable-5.2",
        model: "Claude Fable 5.2",
        developer: "Anthropic",
        score: 0.743,
        rank: 1,
        date: "2026-09-01",
        dateKind: "release",
      },
      {
        key: "anthropic/claude-fable-5.2-w-tools",
        model: "claude-fable-5.2-w-tools",
        developer: "Anthropic",
        score: 0.742,
        rank: 2,
        date: "2026-09-15",
        dateKind: "release",
      },
      {
        key: "moonshot/kimi-k3.1-pro-max-w-tools",
        model: "kimi-k3.1-pro-max-w-tools",
        developer: "Moonshot AI",
        score: 0.7,
        rank: 3,
        date: "2026-08-10",
        dateKind: "release",
      },
    ]

    const normalized = normalizeGlanceFieldPoints(source)
    expect(normalized.map((p) => p.model)).toEqual([
      "Claude Fable 5.2",
      "Claude Fable 5.2 (with tools)",
      "Kimi K3.1 Pro Max",
    ])
    // Source objects remain untouched
    expect(source[1].model).toBe("claude-fable-5.2-w-tools")
    expect(source[2].model).toBe("kimi-k3.1-pro-max-w-tools")
  })

  it("renders clean hero headline, newest-model tile, and frontier caption in BenchmarkGlanceBand", () => {
    const glance = makeGlance()
    const field = makeField([
      {
        key: "moonshot/kimi-k3.1-pro-max-w-tools",
        model: "kimi-k3.1-pro-max-w-tools",
        developer: "Moonshot AI",
        score: 0.7,
        rank: 3,
        date: "2026-06-01",
        dateKind: "release",
      },
      {
        key: "anthropic/claude-fable-5.2-w-tools",
        model: "claude-fable-5.2-w-tools",
        developer: "Anthropic",
        score: 0.742,
        rank: 2,
        date: "2026-09-01",
        dateKind: "release",
      },
      {
        key: "anthropic/claude-fable-5.2",
        model: "Claude Fable 5.2",
        developer: "Anthropic",
        score: 0.743,
        rank: 1,
        date: "2026-10-01",
        dateKind: "release",
      },
    ])

    const html = renderToStaticMarkup(
      createElement(BenchmarkGlanceBand, {
        benchmarkId: "hle",
        initialGlance: glance,
        initialField: field,
      }),
    )

    const headlineMatch = html.match(/<h2 class="glance-finding">([\s\S]*?)<\/h2>/)
    expect(headlineMatch).not.toBeNull()
    expect(stripTags(headlineMatch![1])).toBe(
      "Claude Fable 5.2 leads with 74.3%, ahead of Kimi K3.1 Pro Max (70.0%).",
    )

    // No raw slugs anywhere in the rendered glance band
    expect(html).not.toContain("claude-fable-5.2-w-tools")
    expect(html).not.toContain("kimi-k3.1-pro-max-w-tools")
    // Newest model tile normalized cleanly
    expect(html).toContain('title="Claude Fable 5.2"')
    // Frontier chart "Best:" caption normalized cleanly
    expect(html).toContain("Best: <strong>Claude Fable 5.2</strong>")
  })

  it("renders disambiguated variant in BenchmarkGlanceBand when only one base model is present", () => {
    const glance = makeGlance({
      top: [
        { model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
        { model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742, source: "Scale" },
      ],
    })

    const html = renderToStaticMarkup(
      createElement(BenchmarkGlanceBand, {
        benchmarkId: "hle",
        initialGlance: glance,
        initialField: null,
      }),
    )

    const headlineMatch = html.match(/<h2 class="glance-finding">([\s\S]*?)<\/h2>/)
    expect(headlineMatch).not.toBeNull()
    expect(stripTags(headlineMatch![1])).toBe(
      "Claude Fable 5.2 leads with 74.3%, ahead of Claude Fable 5.2 (with tools) (74.2%).",
    )
    expect(html).not.toContain("claude-fable-5.2-w-tools")
  })

  it("normalizes server payloads from getBenchmarkGlance and getBenchmarkField", async () => {
    mockBackend.getBenchmarkIndex.mockResolvedValue({
      entries: [
        {
          id: "hle",
          href: "/evals/hle",
          name: "Humanity's Last Exam",
          category: "reasoning",
          activity: "active",
          modelsCount: 120,
          sources: [{ name: "Anthropic" }, { name: "Scale" }],
          newestModelName: "claude-fable-5.2-w-tools",
          newestModelDate: "2026-11-15",
          group: null,
          signals: { saturation: { index: 0.42, saturated: false } },
          metric: "accuracy",
          description: null,
        },
      ],
    })
    mockBackend.getInsights.mockResolvedValue({
      claims: [],
      lifecycle: [
        {
          benchmark_id: "hle",
          month: "2025-01",
          models: 10,
          best: 0.25,
          best_model: "openai/o3-mini",
          best_developer: "OpenAI",
        },
        {
          benchmark_id: "hle",
          month: "2026-09",
          models: 80,
          best: 0.742,
          best_model: "claude-fable-5.2-w-tools",
          best_developer: "Anthropic",
        },
        {
          benchmark_id: "hle",
          month: "2026-10",
          models: 120,
          best: 0.743,
          best_model: "Claude Fable 5.2",
          best_developer: "Anthropic",
        },
      ],
      openClosed: [],
      topModels: [
        {
          benchmark_id: "hle",
          model: "Claude Fable 5.2",
          developer: "Anthropic",
          score: 0.743,
          source: "Anthropic",
          released: "2026-10-01",
        },
        {
          benchmark_id: "hle",
          model: "claude-fable-5.2-w-tools",
          developer: "Anthropic",
          score: 0.742,
          source: "Scale",
          released: "2026-09-15",
        },
        {
          benchmark_id: "hle",
          model: "kimi-k3.1-pro-max-w-tools",
          developer: "Moonshot AI",
          score: 0.7,
          source: "Moonshot",
          released: "2026-08-10",
        },
      ],
    })
    mockBackend.getBenchmarkFields.mockResolvedValue(
      new Map<string, FieldPoint[]>([
        [
          "hle",
          [
            {
              key: "anthropic/claude-fable-5.2",
              model: "Claude Fable 5.2",
              developer: "Anthropic",
              score: 0.743,
              rank: 1,
              date: "2026-10-01",
              dateKind: "release",
            },
            {
              key: "anthropic/claude-fable-5.2-w-tools",
              model: "claude-fable-5.2-w-tools",
              developer: "Anthropic",
              score: 0.742,
              rank: 2,
              date: "2026-09-15",
              dateKind: "release",
            },
            {
              key: "moonshot/kimi-k3.1-pro-max-w-tools",
              model: "kimi-k3.1-pro-max-w-tools",
              developer: "Moonshot AI",
              score: 0.7,
              rank: 3,
              date: "2026-08-10",
              dateKind: "release",
            },
          ],
        ],
      ]),
    )

    const glance = await getBenchmarkGlance("hle")
    expect(glance).not.toBeNull()
    expect(glance!.newestModelName).toBe("Claude Fable 5.2")
    expect(glance!.top.map((t) => t.model)).toEqual([
      "Claude Fable 5.2",
      "Claude Fable 5.2 (with tools)",
      "Kimi K3.1 Pro Max",
    ])
    expect(glance!.frontier.map((f) => f.model)).toEqual([
      "o3-mini",
      "Claude Fable 5.2",
      "Claude Fable 5.2",
    ])
    expect(glance!.recordHolders).toBe(2)

    const field = await getBenchmarkField("hle")
    expect(field).not.toBeNull()
    expect(field!.points.map((p) => p.model)).toEqual([
      "Claude Fable 5.2",
      "Claude Fable 5.2 (with tools)",
      "Kimi K3.1 Pro Max",
    ])

    // Rendering the real server payloads produces the exact expected hero headline
    const html = renderToStaticMarkup(
      createElement(BenchmarkGlanceBand, {
        benchmarkId: "hle",
        initialGlance: glance,
        initialField: field,
      }),
    )
    const headlineMatch = html.match(/<h2 class="glance-finding">([\s\S]*?)<\/h2>/)
    expect(headlineMatch).not.toBeNull()
    expect(stripTags(headlineMatch![1])).toBe(
      "Claude Fable 5.2 leads with 74.3%, ahead of Kimi K3.1 Pro Max (70.0%).",
    )
  })
})
