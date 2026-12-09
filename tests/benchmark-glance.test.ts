import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

const mockBackend = vi.hoisted(() => ({
  getBenchmarkIndex: vi.fn(),
  getInsights: vi.fn(),
  getBenchmarkFields: vi.fn(),
  getBenchmarkMetricField: vi.fn(),
  getNativeBenchmarkField: vi.fn(),
  getBenchmarkSpreads: vi.fn(),
  getModelStandings: vi.fn(),
}))

vi.mock("@/lib/data-backend", () => mockBackend)

import { BenchmarkGlanceBand } from "@/components/glance"
import { glanceHeadlineName, selectGlanceHeadline } from "@/lib/benchmark-glance"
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
      { key: "anthropic%2Fclaude-fable-5.2", model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743, source: "Anthropic" },
      { key: "claude-fable-5.2-w-tools", model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742, source: "Scale" },
      { key: "kimi-k3.1-pro-max-w-tools", model: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI", score: 0.7, source: "Moonshot" },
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

describe("benchmark-glance headline and names", () => {
  it("takes the best entry as leader and the next distinct base model as runner-up", () => {
    const result = selectGlanceHeadline([
      { key: "anthropic%2Fclaude-fable-5.2", model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743 },
      { key: "claude-fable-5.2-w-tools", model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742 },
      { key: "kimi-k3.1-pro-max-w-tools", model: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI", score: 0.7 },
    ])
    expect(result.leader?.model).toBe("Claude Fable 5.2")
    expect(result.runnerUp?.model).toBe("kimi-k3.1-pro-max-w-tools")
    expect(result.runnerUp?.score).toBe(0.7)
  })

  it("names a distinct model that shares the leader's name as runner-up, and tells the two apart", () => {
    // llama-guard-1 CS on the prod snapshot: two registry models, one name.
    const allam = { key: "ALLaM-AI%2FALLaM-7B-Instruct-preview", model: "ALLaM 7B Instruct Preview", developer: "ALLaM-AI", score: 0.9 }
    const humain = { key: "humain-ai%2FALLaM-7B-Instruct-preview", model: "ALLaM 7B Instruct Preview", developer: "humain-ai", score: 0.9 }
    const other = { key: "swiss-ai%2Fapertus-8b", model: "Apertus 8B", developer: "Swiss AI", score: 0.8 }
    const { leader, runnerUp } = selectGlanceHeadline([allam, humain, other])
    expect(leader).toBe(allam)
    expect(runnerUp).toBe(humain)
    expect(glanceHeadlineName(runnerUp!, leader)).toBe("ALLaM 7B Instruct Preview (humain-ai)")
    expect(glanceHeadlineName(other, leader)).toBe("Apertus 8B")
    const twin = { ...humain, developer: "ALLaM-AI", key: "allam-ai%2Fallam-7b-instruct-preview" }
    expect(glanceHeadlineName(twin, allam)).toBe("ALLaM 7B Instruct Preview (allam-ai/allam-7b-instruct-preview)")
    expect(selectGlanceHeadline([allam]).runnerUp).toBeNull()
    expect(selectGlanceHeadline([])).toEqual({ leader: null, runnerUp: null })
  })

  it("passes the published names through getBenchmarkGlance and getBenchmarkField", async () => {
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
          model_key: "anthropic%2Fclaude-fable-5.2",
          model: "Claude Fable 5.2",
          developer: "Anthropic",
          score: 0.743,
          source: "Anthropic",
          released: "2026-10-01",
        },
        {
          benchmark_id: "hle",
          model_key: "claude-fable-5.2-w-tools",
          model: "claude-fable-5.2-w-tools",
          developer: "Anthropic",
          score: 0.742,
          source: "Scale",
          released: "2026-09-15",
        },
        {
          benchmark_id: "hle",
          model_key: "kimi-k3.1-pro-max-w-tools",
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
      "Claude Fable 5.2",
      "Kimi K3.1 Pro Max",
    ])
    expect(glance!.frontier.map((f) => f.model)).toEqual([
      "o3-mini",
      "Claude Fable 5.2",
      "Claude Fable 5.2",
    ])
    // Two distinct base models held the record (o3-mini -> Claude Fable 5.2).
    expect(glance!.recordHolders).toBe(2)

    const field = await getBenchmarkField("hle")
    expect(field).not.toBeNull()
    expect(field!.points.map((p) => p.model)).toEqual([
      "Claude Fable 5.2",
      "Claude Fable 5.2",
      "Kimi K3.1 Pro Max",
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
  })

  it("scopes the field and both embed links to a selected metric", async () => {
    const point: FieldPoint = {
      key: "meta-llama/llama-3.3-70b-instruct",
      model: "Llama 3.3 70B Instruct",
      developer: "Meta",
      score: 0.2433,
      rank: 1,
      date: "2024-12-06",
      dateKind: "release",
    }
    mockBackend.getBenchmarkFields.mockClear()
    mockBackend.getBenchmarkMetricField.mockResolvedValue([point])
    const field = await getBenchmarkField("squad-v2", null, "exact-match")
    expect(mockBackend.getBenchmarkMetricField).toHaveBeenCalledWith("squad-v2", "exact-match")
    expect(mockBackend.getBenchmarkFields).not.toHaveBeenCalled()
    expect(field!.points.map((p) => p.score)).toEqual([0.2433])

    const hrefs = (metric: string | null, style: "histogram" | "beeswarm") =>
      [
        ...renderToStaticMarkup(
          createElement(BenchmarkGlanceBand, {
            benchmarkId: "squad-v2",
            metric,
            defaultDistributionStyle: style,
            initialGlance: makeGlance({ id: "squad-v2", embedId: "squad-v2" }),
            initialField: field,
          }),
        ).matchAll(/class="glance-embed" href="([^"]+)"/g),
      ].map((m) => m[1].replace(/&amp;/g, "&"))
    expect(hrefs("exact-match", "beeswarm")).toEqual([
      "/embed/eval/frontier/squad-v2?metric=exact-match",
      "/embed/eval/distribution/squad-v2?style=beeswarm&metric=exact-match",
    ])
    expect(hrefs(null, "beeswarm")).toEqual([
      "/embed/eval/frontier/squad-v2",
      "/embed/eval/distribution/squad-v2?style=beeswarm",
    ])
  })

  it("renders native bounded scales (e.g. 0–4) in the standard two-column glance band without percentage conversion", async () => {
    mockBackend.getBenchmarkFields.mockResolvedValue(new Map())
    mockBackend.getNativeBenchmarkField.mockResolvedValue({
      points: [
        { key: "google/gemini-4-carbon", model: "Gemini 4 Carbon", developer: "Google", score: 1.764, rank: 1, date: "2026-10-01", dateKind: "release" },
        { key: "anthropic/claude-fable-5.2", model: "Claude Fable 5.2", developer: "Anthropic", score: 0.989, rank: 2, date: "2026-09-15", dateKind: "release" },
        { key: "google/gemini-3.8-flash", model: "Gemini 3.8 Flash", developer: "Google", score: 0.803, rank: 3, date: "2026-06-01", dateKind: "release" },
        { key: "muse/wonder-1.0", model: "Muse Wonder 1.0", developer: "Muse", score: 0.171, rank: 4, date: "2026-03-01", dateKind: "release" },
      ],
      scale: { isPercent: false, min: 0, max: 4, unit: "points", lowerIsBetter: false },
    })

    const field = await getBenchmarkField("suicide-memory-bench")
    expect(field).not.toBeNull()
    expect(field!.scale).toEqual({ isPercent: false, min: 0, max: 4, unit: "points", lowerIsBetter: false })
    expect(field!.density).not.toBeNull()
    // Density range must NOT be clamped to [0, 1] when the scale is 0..4.
    expect(field!.density!.hi).toBeGreaterThan(1.76)
    expect(field!.density!.hi).toBeLessThanOrEqual(4)

    const html = renderToStaticMarkup(
      createElement(BenchmarkGlanceBand, {
        benchmarkId: "suicide-memory-bench",
        initialGlance: makeGlance({
          id: "suicide-memory-bench",
          embedId: "suicide-memory-bench",
          name: "Suicide Memory Bench",
          area: "safety",
          category: "safety",
          modelsCount: 18,
          sourcesCount: 1,
          top: [],
          frontier: [],
          recordHolders: 0,
        }),
        initialField: field,
      }),
    )

    const headlineMatch = html.match(/<h2 class="glance-finding">([\s\S]*?)<\/h2>/)
    expect(headlineMatch).not.toBeNull()
    expect(stripTags(headlineMatch![1])).toBe(
      "Gemini 4 Carbon leads with 1.76, ahead of Claude Fable 5.2 (0.99).",
    )
    // Renders the standard 2-column glance plots with 0..4 axis labels and no 85% threshold line.
    expect(html).toContain("glance-cols")
    expect(html).not.toContain('class="threshold"')
    expect(html).toContain('<span class="y y100">4</span>')
    expect(html).toContain('<span class="y y50">2</span>')
    expect(html).toContain('<span class="y y0">0</span>')
    expect(stripTags(html)).not.toContain("100%")
  })

  it("tracks descending records and unbounded density for lower-is-better native metrics", async () => {
    mockBackend.getBenchmarkFields.mockResolvedValue(new Map())
    mockBackend.getNativeBenchmarkField.mockResolvedValue({
      points: [
        { key: "fast-model", model: "Fast Model", developer: "Lab A", score: 120, rank: 1, date: "2026-08-01", dateKind: "release" },
        { key: "mid-model", model: "Mid Model", developer: "Lab B", score: 250, rank: 2, date: "2026-05-01", dateKind: "release" },
        { key: "slow-model", model: "Slow Model", developer: "Lab C", score: 480, rank: 3, date: "2026-02-01", dateKind: "release" },
      ],
      scale: { isPercent: false, min: null, max: null, unit: "ms", lowerIsBetter: true },
    })

    const field = await getBenchmarkField("latency-bench")
    expect(field).not.toBeNull()
    expect(field!.density!.lo).toBeLessThan(120)
    expect(field!.density!.hi).toBeGreaterThan(480)

    const html = renderToStaticMarkup(
      createElement(BenchmarkGlanceBand, {
        benchmarkId: "latency-bench",
        initialGlance: makeGlance({
          id: "latency-bench",
          embedId: "latency-bench",
          top: [],
          frontier: [],
          recordHolders: 0,
        }),
        initialField: field,
      }),
    )
    const headlineMatch = html.match(/<h2 class="glance-finding">([\s\S]*?)<\/h2>/)
    expect(stripTags(headlineMatch![1])).toBe(
      "Fast Model leads with 120 ms, ahead of Mid Model (250 ms).",
    )
    expect(html).toContain("Best: <strong>Fast Model</strong>, 120 ms")
  })

  it("queries getNativeBenchmarkField with the active slice id on slice-only benchmarks", async () => {
    mockBackend.getBenchmarkFields.mockClear()
    mockBackend.getBenchmarkMetricField.mockClear()
    mockBackend.getNativeBenchmarkField.mockResolvedValue({
      points: [
        { key: "google/gemma-4-31b-it", model: "Gemma 4 31B It", developer: "Google", score: 0.956, rank: 1, date: "2026-03-11", dateKind: "release" },
        { key: "meta/llama-4", model: "Llama 4", developer: "Meta", score: 0.812, rank: 2, date: "2026-01-10", dateKind: "release" },
      ],
      scale: { isPercent: true, min: 0, max: 1, unit: "proportion", lowerIsBetter: false },
    })

    const field = await getBenchmarkField("realguardrails", null, "success-rate", "realguardrails-s-rules")
    expect(mockBackend.getBenchmarkFields).not.toHaveBeenCalled()
    expect(mockBackend.getBenchmarkMetricField).not.toHaveBeenCalled()
    expect(mockBackend.getNativeBenchmarkField).toHaveBeenCalledWith(
      "realguardrails",
      "success-rate",
      "realguardrails-s-rules",
    )
    expect(field).not.toBeNull()
    expect(field!.scale?.isPercent).toBe(true)
    expect(field!.points[0].score).toBeCloseTo(0.956)
  })
})
