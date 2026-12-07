import { readFileSync } from "fs"
import path from "path"
import { fileURLToPath } from "url"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { BenchmarkTable } from "@/components/benchmark-table"
import {
  buildBenchmarkIndex,
  type BenchmarkIndexEntry,
  type BenchmarkIndexEvalRow,
} from "@/lib/benchmark-index"
import type { TagsBasis } from "@/lib/benchmark-tags"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

interface PublishedRow {
  evaluation_id: string
  benchmark_id: string
  is_slice: boolean
  parent_benchmark_id: string | null
  canonical_display_name: string
  derived_tags: string[]
  tags_basis?: TagsBasis
  primary_category?: string
}

const fixture = JSON.parse(
  readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "view-fields", "benchmark-categories.json"),
    "utf8",
  ),
) as { evals_view: PublishedRow[] }

// The bases the contract calls inferred.
const INFERRED = new Set(["name", "metric", "card", "dataset", "description", "source"])

function evalRow(row: PublishedRow): BenchmarkIndexEvalRow {
  return {
    evaluation_id: row.evaluation_id,
    composite_slug: row.evaluation_id.split("%2F")[0],
    composite_display_name: null,
    benchmark_id: row.benchmark_id,
    is_slice: row.is_slice,
    parent_benchmark_id: row.parent_benchmark_id,
    evaluation_name: row.canonical_display_name,
    canonical_display_name: row.canonical_display_name,
    derived_tags: row.derived_tags,
    primary_category: row.primary_category,
    tags_basis: row.tags_basis,
    models_count: 10,
    evaluator_names: [],
    verified_evaluator_names: [],
    metric_name: null,
    overview: null,
    domains: [],
    dataset_name: null,
    goal: null,
    repro_total: 0,
    repro_gap: 0,
    prov_groups: 0,
    prov_multi: 0,
    prov_first_party: 0,
    prov_third_party: 0,
    prov_results: 0,
    cmp_variant_checks: 0,
    cmp_cross_checks: 0,
    cmp_variant_divergent: 0,
    cmp_cross_divergent: 0,
  }
}

function indexOf(rows: PublishedRow[]): Map<string, BenchmarkIndexEntry> {
  const { entries } = buildBenchmarkIndex({
    asOf: "2026-12-04",
    evals: rows.map(evalRow),
    merged: [],
    results: [],
    saturation: {},
  })
  return new Map(entries.map((entry) => [entry.id, entry]))
}

/** The category pill /evals draws for one benchmark. */
function pillOf(entry: BenchmarkIndexEntry) {
  const html = renderToStaticMarkup(
    createElement(BenchmarkTable, { sections: [{ key: null, total: 1, rows: [{ entry, members: [] }] }] }),
  )
  const match = html.match(/<span class="(bench-cat-pill[^"]*)"[^>]*title="([^"]*)"[^>]*>(.*?)<\/span><\/span>/)
  if (!match) throw new Error(`no category pill for ${entry.id}`)
  const [, className, title, inner] = match
  const dot = inner.match(/class="area-dot[^"]*" style="background:([^"]+)"/)
  const label = inner.replace(/<[^>]+>/g, "")
  return {
    classes: className.split(" "),
    title: title.replace(/&#x27;/g, "'"),
    dot: dot ? dot[1] : null,
    label,
  }
}

describe("/evals category pill shows the published category", () => {
  const published = fixture.evals_view.filter((row) => !row.is_slice)
  const byId = indexOf(published)

  it("marks a pill inferred exactly when the published basis is inferred", () => {
    for (const row of published) {
      const pill = pillOf(byId.get(row.benchmark_id)!)
      const inferred = INFERRED.has(row.tags_basis!)
      expect(pill.classes.includes("inferred"), `${row.benchmark_id} (${row.tags_basis})`).toBe(inferred)
      if (inferred) expect(pill.title, row.benchmark_id).toMatch(/^Inferred from the benchmark's .+; not yet curated$/)
    }
  })

  it("labels a multimodal benchmark's pill \"Multimodal input\", not the bare area name", () => {
    expect(pillOf(byId.get("lmarena_image_edit")!)).toMatchObject({
      label: "Multimodal input",
      dot: "var(--area-multimodal)",
    })
  })

  it("shows a published general category as uncategorised, curated or not", () => {
    for (const id of ["helm-classic-leaderboard", "lmarena-text"]) {
      const pill = pillOf(byId.get(id)!)
      expect(pill, id).toMatchObject({ label: "Uncategorised", dot: null, title: "Not yet categorised" })
      expect(pill.classes, id).toContain("general")
      expect(pill.classes, id).not.toContain("inferred")
    }
  })
})

describe("a snapshot without the published category", () => {
  const older = fixture.evals_view
    .filter((row) => !row.is_slice)
    .map(({ tags_basis: _basis, primary_category: _category, ...row }) => row)
  const byId = indexOf(older)

  it("shows every benchmark as uncategorised, with no inferred marker", () => {
    for (const entry of byId.values()) {
      const pill = pillOf(entry)
      expect(pill, entry.id).toMatchObject({ label: "Uncategorised", dot: null })
      expect(pill.classes, entry.id).not.toContain("inferred")
    }
  })
})

