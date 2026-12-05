import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { formatGroupMemberPillLabel } from "@/components/benchmark-table"
import { LifecycleChart, type LifecycleRow } from "@/components/lifecycle-chart"

import {
  computeCorpusSaturationRollup,
  CorpusSignalsStrip,
} from "@/components/signals/corpus-signals-strip"
import { deriveSaturation } from "@/components/signals/benchmark-signals-strip"
import { SignalSquares, SignalSquaresHeader } from "@/components/signals/signal-squares"
import type { CorpusAggregates } from "@/lib/backend-artifacts"
import {
  buildBenchmarkIndex,
  type BenchmarkIndexEvalRow,
  type SignalReading,
} from "@/lib/benchmark-index"
import type { BenchmarkEvalSummary, ModelResultForBenchmark } from "@/lib/eval-processing"

function makeResult(
  routeId: string,
  name: string,
  score: number,
  sourceName: string,
  sampleSize = 2500,
): ModelResultForBenchmark {
  return {
    model_info: { name, id: routeId.replace(/%2F/g, "/") },
    model_route_id: routeId,
    score,
    score_details: { score, sample_size: sampleSize },
    evaluation_timestamp: "2026-01-01T00:00:00Z",
    source_metadata: {
      source_name: sourceName,
      source_type: "leaderboard",
      source_organization_name: sourceName,
      evaluator_relationship: "third_party",
    },
    source_data: { dataset_name: "HLE" },
    result: {
      evaluation_name: "Accuracy",
      evaluation_timestamp: "2026-01-01T00:00:00Z",
      metric_config: {
        evaluation_description: "Accuracy",
        lower_is_better: false,
        score_type: "continuous",
        min_score: 0,
        max_score: 1,
      },
      score_details: { score, sample_size: sampleSize },
    },
    is_headline: true,
  }
}

describe("CorpusSignalsStrip (5-card R · S · P · C · X)", () => {
  it("computes corpus saturation ceiling share, median headroom, and statistical counts", () => {
    const entries = [
      {
        id: "b1",
        signals: {
          reproducibility: null,
          completeness: null,
          provenance: { sources: 1, multiSourceShare: null, thirdPartyShare: null },
          comparability: { checks: 0, divergent: 0 },
          saturation: { index: 0.85, category: "very_high" as const, testSetSize: 1000, sizeSource: "results" as const },
        },
      },
      {
        id: "b2",
        signals: {
          reproducibility: null,
          completeness: null,
          provenance: { sources: 1, multiSourceShare: null, thirdPartyShare: null },
          comparability: { checks: 0, divergent: 0 },
          saturation: { index: 0.4, category: "low" as const, testSetSize: 1000, sizeSource: "results" as const },
        },
      },
      {
        id: "b3",
        signals: {
          reproducibility: null,
          completeness: null,
          provenance: { sources: 1, multiSourceShare: null, thirdPartyShare: null },
          comparability: { checks: 0, divergent: 0 },
          saturation: null,
        },
      },
    ]
    const spreads = new Map<string, { max: number }>([
      ["b1", { max: 0.92 }],
      ["b2", { max: 0.75 }],
      ["b3", { max: 0.50 }],
    ])

    const rollup = computeCorpusSaturationRollup(entries, spreads)
    expect(rollup).toEqual({
      ceilingCount: 1,
      ceilingTotal: 3,
      medianHeadroomPts: 25,
      statisticalSaturated: 1,
      statisticalTotal: 2,
    })
  })

  it("renders all five signals in exact R · S · P · C · X order without stripey fill bars", () => {
    const aggregates = {
      generated_at: "2026-12-04T10:50:47Z",
      signal_version: "1",
      stratification_dimensions: ["category"],
      reproducibility: {
        overall: { reproducibility_gap_rate: 0.8, per_field_missingness: {} },
        by_category: {},
      },
      completeness: {
        overall: { completeness_avg: 0.42, completeness_min: 0.1, completeness_max: 0.9, total_triples: 1000 },
        by_category: {},
      },
      provenance: {
        overall: {
          total_triples: 1000,
          multi_source_triples: 120,
          source_type_distribution: { third_party: 800, first_party: 200 },
        },
        by_category: {},
      },
      comparability: {
        overall: {
          variant_divergent_count: 50,
          groups_with_variant_check: 200,
          cross_party_divergent_count: 10,
          groups_with_cross_party_check: 100,
        },
        by_category: {},
      },
    } as unknown as CorpusAggregates

    const html = renderToStaticMarkup(
      createElement(CorpusSignalsStrip, {
        aggregates,
        saturation: {
          ceilingCount: 717,
          ceilingTotal: 2122,
          medianHeadroomPts: 24.6,
          statisticalSaturated: 65,
          statisticalTotal: 144,
        },
      }),
    )

    const order = [
      html.indexOf("sig-tile-reproducibility"),
      html.indexOf("sig-tile-saturation"),
      html.indexOf("sig-tile-provenance"),
      html.indexOf("sig-tile-completeness"),
      html.indexOf("sig-tile-comparability"),
    ]
    expect(order.every((idx) => idx >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(html).toContain("34")
    expect(html).toContain("24.6 pts median headroom")
    expect(html).toContain("65 of 144 (45%)")
    expect((html.match(/class="sig-tile-bar"/g) ?? []).length).toBe(0)
    expect(html).toContain("signals-grid-clean")
  })
})

describe("SignalSquares color-coded classes", () => {
  it("applies per-signal OKLCH classes alongside level classes", () => {
    const readings: SignalReading[] = [
      { glyph: "R", name: "Reproducibility", level: "full", detail: "90%" },
      { glyph: "S", name: "Saturation", level: "flag", detail: "88%" },
      { glyph: "P", name: "Provenance", level: "partial", detail: "1 source" },
      { glyph: "C", name: "Completeness", level: "none", detail: "10%" },
      { glyph: "X", name: "Comparability", level: "na", detail: "None" },
    ]
    const html = renderToStaticMarkup(createElement(SignalSquares, { readings }))
    expect(html).toContain("sigsq sigsq-r sigsq-full")
    expect(html).toContain("sigsq sigsq-s sigsq-flag")
    expect(html).toContain("sigsq sigsq-p sigsq-partial")
    expect(html).toContain("sigsq sigsq-c sigsq-none")
    expect(html).toContain("sigsq sigsq-x sigsq-na")

    const headerHtml = renderToStaticMarkup(
      createElement(SignalSquaresHeader, { glyphs: ["R", "S", "P", "C", "X"] }),
    )
    expect(headerHtml).toContain("sigsq-letter-r")
    expect(headerHtml).toContain("sigsq-letter-s")
    expect(headerHtml).toContain("sigsq-letter-p")
    expect(headerHtml).toContain("sigsq-letter-c")
    expect(headerHtml).toContain("sigsq-letter-x")
  })
})

describe("deriveSaturation multi-source deduplication (HLE fix)", () => {
  it("deduplicates repeated observations of the same model before taking top 5", () => {
    const uniqueTopFive: ModelResultForBenchmark[] = [
      makeResult("org%2Fm1", "Model 1", 0.58, "SourceA"),
      makeResult("org%2Fm2", "Model 2", 0.52, "SourceA"),
      makeResult("org%2Fm3", "Model 3", 0.47, "SourceA"),
      makeResult("org%2Fm4", "Model 4", 0.43, "SourceA"),
      makeResult("org%2Fm5", "Model 5", 0.39, "SourceA"),
    ]
    const withDuplicates: ModelResultForBenchmark[] = [
      ...uniqueTopFive,
      // Four extra sources reporting slightly lower/identical scores for m1 & m2.
      // Without deduplication these would flood the top-5 window and inflate S_index.
      makeResult("org%2Fm1", "Model 1", 0.57, "SourceB"),
      makeResult("org%2Fm1", "Model 1", 0.56, "SourceC"),
      makeResult("org%2Fm1", "Model 1", 0.55, "SourceD"),
      makeResult("org%2Fm2", "Model 2", 0.51, "SourceB"),
    ]

    const baseSummary = {
      evaluation_id: "hle",
      evaluation_name: "Humanity's Last Exam",
      composite_benchmark_key: "merged",
      composite_benchmark_name: "Merged",
      metric_config: {
        evaluation_description: "Accuracy",
        lower_is_better: false,
        score_type: "continuous",
        min_score: 0,
        max_score: 1,
        unit: "proportion",
      },
      evaluator_names: ["SourceA", "SourceB"],
      source_types: [],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 0.48,
      avg_score_norm: 0.48,
    } as unknown as BenchmarkEvalSummary

    const sUnique = deriveSaturation({ ...baseSummary, model_results: uniqueTopFive, models_count: 5 })
    const sDup = deriveSaturation({ ...baseSummary, model_results: withDuplicates, models_count: 5 })

    expect(sDup.statValue).toBe(sUnique.statValue)
    expect(sDup.breakdown.inputs.find((i) => i.label === "Top score (s1)")?.value).toBe("0.580")
    expect(sDup.breakdown.inputs.find((i) => i.label === "#5 score (s5)")?.value).toBe("0.390")
    expect(sDup.breakdown.inputs.find((i) => i.label === "Score range")?.value).toBe("0.190")
  })
})

describe("BenchmarkIndexEntry optional capability & headroom fields", () => {
  it("propagates optional metricsCount, hasCostMetric, hasLatencyMetric, and topScore cleanly", () => {
    const evalRow: BenchmarkIndexEvalRow = {
      evaluation_id: "bfcl%2Fbfcl",
      composite_slug: "bfcl",
      composite_display_name: "BFCL",
      benchmark_id: "bfcl",
      is_slice: false,
      parent_benchmark_id: null,
      evaluation_name: "BFCL",
      canonical_display_name: "BFCL",
      derived_tags: ["agentic"],
      models_count: 92,
      evaluator_names: ["Berkeley"],
      verified_evaluator_names: ["Berkeley"],
      metric_name: "Accuracy",
      overview: "Function calling benchmark.",
      domains: [],
      dataset_name: null,
      goal: null,
      repro_total: 10,
      repro_gap: 2,
      prov_groups: 10,
      prov_multi: 0,
      prov_first_party: 0,
      prov_third_party: 10,
      prov_results: 10,
      cmp_variant_checks: 0,
      cmp_cross_checks: 0,
      cmp_variant_divergent: 0,
      cmp_cross_divergent: 0,
      metrics_count: 6,
      has_cost_metric: true,
      has_latency_metric: true,
    }

    const index = buildBenchmarkIndex({
      asOf: "2026-12-04",
      evals: [evalRow],
      merged: [],
      results: [
        {
          benchmark_id: "bfcl",
          models: 92,
          results: 552,
          newest_model_date: "2026-11-15",
          newest_model_name: "Claude 5",
          last_run_date: "2026-11-20",
          completeness: 0.75,
        },
      ],
      saturation: [
        {
          benchmark_id: "bfcl",
          top: [0.724, 0.71, 0.69, 0.67, 0.65],
          test_set_size: 2000,
        },
      ],
    })

    expect(index.entries).toHaveLength(1)
    expect(index.entries[0].metricsCount).toBe(6)
    expect(index.entries[0].hasCostMetric).toBe(true)
    expect(index.entries[0].hasLatencyMetric).toBe(true)
    expect(index.entries[0].topScore).toBeCloseTo(0.724)
  })
})

describe("BenchmarkTable row polish (/evals)", () => {
  it("shortens duplicate base group pill labels to 'Base' while keeping distinct variant names", () => {
    expect(formatGroupMemberPillLabel("Humanity's Last Exam", "Humanity's Last Exam")).toBe("Base")
    expect(formatGroupMemberPillLabel("CritPt", "CritPt")).toBe("Base")
    expect(formatGroupMemberPillLabel("  critpt ", "CritPt")).toBe("Base")
    expect(formatGroupMemberPillLabel("Verified", "SWE-bench")).toBe("Verified")
    expect(formatGroupMemberPillLabel("v2", "ARC-AGI")).toBe("v2")
  })

  it("removes the redundant 3px left color border on /evals table rows", () => {
    const globalsSrc = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
    const tableSrc = fs.readFileSync(
      path.join(process.cwd(), "components/benchmark-table.tsx"),
      "utf8",
    )
    expect(globalsSrc).not.toContain("inset 3px 0 0 var(--row-area")
    expect(tableSrc).not.toContain('"--row-area"')
  })

  it("uses fixed table layout with colgroup tracks inside .ec-table-wrap so /evals never overflows desktop viewports", () => {
    const globalsSrc = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
    const tableSrc = fs.readFileSync(
      path.join(process.cwd(), "components/benchmark-table.tsx"),
      "utf8",
    )
    expect(tableSrc).toContain('className="ec-table-wrap"')
    expect(tableSrc).toContain("<colgroup>")
    expect(globalsSrc).toMatch(/\.bench-table\s*\{[^}]*table-layout:\s*fixed/)
  })
})

describe("LifecycleChart reign logos, truncation, and right-column fit (/insights)", () => {
  it("hides logos and labels on narrow reign slivers while keeping crisp logos and ellipsis labels on wide reigns", () => {
    const months = Array.from({ length: 48 }, (_, i) => {
      const y = 2023 + Math.floor(i / 12)
      const m = String((i % 12) + 1).padStart(2, "0")
      return `${y}-${m}`
    })
    // Default SSR track width is 820px -> 1 month ≈ 17px (<24px: no logo, no label),
    // 2 months ≈ 34px (>=24px, <52px: logo only), 6 months ≈ 102px (>=52px: logo + ellipsis label).
    const row: LifecycleRow = {
      id: "mmlu-test",
      rank: 0,
      name: "MMLU",
      href: "/evals/mmlu",
      area: "knowledge",
      totalModels: 200,
      models: months.map(() => 5),
      best: months.map((_, i) => Math.min(0.95, 0.5 + i * 0.01)),
      reigns: [
        { start: 0, end: 0, model: "Tiny Sliver Model", developer: "OpenAI" },
        { start: 1, end: 2, model: "Icon Only Model", developer: "Google" },
        { start: 3, end: 8, model: "Full Label Model", developer: "Anthropic" },
      ],
      passed85: 35,
      passed95: null,
      firstMonth: 0,
      status: "In use",
      latestBest: 0.95,
      headroomState: "saturated",
    }

    const html = renderToStaticMarkup(createElement(LifecycleChart, { months, rows: [row] }))
    // Narrow 1-month sliver should NOT render its label text as visible span (title still has it)
    expect(html).not.toContain(">Tiny Sliver Model<")
    // Medium 2-month sliver renders icon-only class without visible text label
    expect(html).toContain("life-reign alt icon-only")
    expect(html).not.toContain(">Icon Only Model<")
    // Wide 6-month reign renders explicit .life-reign-label span
    expect(html).toContain('class="life-reign-label">Full Label Model</span>')

    const globalsSrc = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
    // Ensure .life-reign > span no longer applies padding to .lab-logo
    expect(globalsSrc).not.toMatch(/\.life-reign\s*>\s*span\s*\{/)
    expect(globalsSrc).toMatch(/\.life-reign-label\s*\{[^}]*text-overflow:\s*ellipsis/)
  })
})

describe("ModelTable and DeveloperTable balanced fixed columns (/models)", () => {
  it("uses fixed table layout with balanced colgroup tracks, left-aligned Released, and wider coverage bar", () => {
    const globalsSrc = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8")
    const modelTableSrc = fs.readFileSync(
      path.join(process.cwd(), "components/model-table.tsx"),
      "utf8",
    )
    const devTableSrc = fs.readFileSync(
      path.join(process.cwd(), "components/developer-table.tsx"),
      "utf8",
    )

    expect(modelTableSrc).toContain('className="ec-table-wrap"')
    expect(modelTableSrc).toContain("<colgroup>")
    expect(modelTableSrc).toContain('className="model-col-developer"')
    expect(modelTableSrc).toContain('className="model-col-released"')
    // Released column must be left-aligned (not .num) so it sits cleanly next to Developer
    expect(modelTableSrc).toContain('<SortTh col="released">Released</SortTh>')
    expect(modelTableSrc).not.toMatch(/SortTh\s+col="released"\s+className="num"/)
    expect(globalsSrc).toMatch(/\.model-table\s*\{[^}]*table-layout:\s*fixed/)
    expect(globalsSrc).toMatch(/\.model-col-developer\s*\{\s*width:\s*15%/)
    expect(globalsSrc).toMatch(/\.model-cov-bar\s*\{[^}]*width:\s*104px/)

    expect(devTableSrc).toContain('className="ec-table-wrap"')
    expect(devTableSrc).toContain("<colgroup>")
    expect(devTableSrc).toContain('className="dev-col-action"')
    expect(globalsSrc).toMatch(/\.developer-table\s*\{[^}]*table-layout:\s*fixed/)
  })
})
