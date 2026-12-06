import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

const mockBackend = vi.hoisted(() => ({
  getBenchmarkIndex: vi.fn(),
  getInsights: vi.fn(),
  getBenchmarkFields: vi.fn(),
  getBenchmarkMetricField: vi.fn(),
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
  it("takes the best entry as leader and the next model's entry as runner-up", () => {
    const result = selectGlanceHeadline([
      { key: "anthropic%2Fclaude-fable-5.2", model: "Claude Fable 5.2", developer: "Anthropic", score: 0.743 },
      { key: "claude-fable-5.2-w-tools", model: "claude-fable-5.2-w-tools", developer: "Anthropic", score: 0.742 },
      { key: "kimi-k3.1-pro-max-w-tools", model: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI", score: 0.7 },
    ])
    // A raw name is its own row: the registry has not said it is the same
    // model as "Claude Fable 5.2", so the headline does not skip it.
    expect(result.leader?.model).toBe("Claude Fable 5.2")
    expect(result.runnerUp?.model).toBe("claude-fable-5.2-w-tools")
    expect(result.runnerUp?.score).toBe(0.742)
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

  it("renders the published names in the hero headline, newest-model tile and frontier caption", () => {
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
      "Claude Fable 5.2 leads with 74.3%, ahead of claude-fable-5.2-w-tools (74.2%).",
    )
    expect(html).toContain('title="claude-fable-5.2-w-tools"')
    expect(html).toContain("Best: <strong>Claude Fable 5.2</strong>")
    // No run condition is appended to a name.
    expect(html).not.toContain("(with tools)")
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
    expect(glance!.newestModelName).toBe("claude-fable-5.2-w-tools")
    expect(glance!.top.map((t) => t.model)).toEqual([
      "Claude Fable 5.2",
      "claude-fable-5.2-w-tools",
      "kimi-k3.1-pro-max-w-tools",
    ])
    expect(glance!.frontier.map((f) => f.model)).toEqual([
      "openai/o3-mini",
      "claude-fable-5.2-w-tools",
      "Claude Fable 5.2",
    ])
    // Three different published models held the record.
    expect(glance!.recordHolders).toBe(3)

    const field = await getBenchmarkField("hle")
    expect(field).not.toBeNull()
    expect(field!.points.map((p) => p.model)).toEqual([
      "Claude Fable 5.2",
      "claude-fable-5.2-w-tools",
      "kimi-k3.1-pro-max-w-tools",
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
      "Claude Fable 5.2 leads with 74.3%, ahead of claude-fable-5.2-w-tools (74.2%).",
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
})
