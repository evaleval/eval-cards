#!/usr/bin/env node
// Export the committed fixture for the published benchmark categories from a
// real warehouse snapshot.
//
// Usage:
//   node scripts/build-categories-fixture.mjs <snapshot-dir>
//
// Writes tests/fixtures/view-fields/benchmark-categories.json:
//   - evals_view: the first two rows (in table order) of each tags_basis, the
//     first benchmark row of each primary_category, and the first general
//     benchmark row of each tags_basis, with the columns the frontend reads
//     for tags and categories.
//   - hierarchy: the first two nodes of each level of hierarchy.json, with
//     their derivedTags.

import fs from "node:fs"
import path from "node:path"
import { DuckDBConnection } from "@duckdb/node-api"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT = path.join(ROOT, "tests", "fixtures", "view-fields", "benchmark-categories.json")

const snapshotDir = process.argv[2]
if (!snapshotDir) {
  console.error("usage: node scripts/build-categories-fixture.mjs <snapshot-dir>")
  process.exit(2)
}
const source = (name) => path.join(path.resolve(snapshotDir), name)
const sql = (value) => `'${String(value).replace(/'/g, "''")}'`

const connection = await DuckDBConnection.create()
const reader = await connection.runAndReadAll(`
  SELECT evaluation_id, benchmark_id, is_slice, parent_benchmark_id, canonical_display_name,
         CAST(derived_tags AS VARCHAR) AS derived_tags, tags_basis, primary_category
  FROM read_parquet(${sql(source("evals_view.parquet"))}, file_row_number = true)
  QUALIFY row_number() OVER (PARTITION BY tags_basis ORDER BY file_row_number) <= 2
    OR (NOT is_slice AND row_number() OVER (PARTITION BY is_slice, primary_category ORDER BY file_row_number) = 1)
    OR (NOT is_slice AND primary_category = 'general'
        AND row_number() OVER (PARTITION BY is_slice, primary_category, tags_basis ORDER BY file_row_number) = 1)
  ORDER BY tags_basis, file_row_number
`)
const evals = reader.getRowObjectsJS().map((row) => ({
  ...row,
  derived_tags: JSON.parse(String(row.derived_tags)),
}))
const bases = new Set(evals.map((row) => row.tags_basis))
for (const basis of ["curated", "parent", "none"]) {
  if (!bases.has(basis)) throw new Error(`${snapshotDir} evals_view has no row with tags_basis ${basis}`)
}

const hierarchy = JSON.parse(fs.readFileSync(source("hierarchy.json"), "utf8"))
const nodes = { family: [], composite: [], benchmark: [], slice: [] }
const keep = (level, nodePath, node) => {
  if (nodes[level].length < 2) nodes[level].push({ level, path: nodePath, derivedTags: node.derivedTags ?? null })
}
for (const family of hierarchy.families ?? []) {
  keep("family", [family.key], family)
  const benchmarks = [
    ...(family.standalone_benchmarks ?? []).map((b) => [[family.key, b.key], b]),
    ...(family.benchmarks ?? []).map((b) => [[family.key, b.key], b]),
  ]
  for (const composite of family.composites ?? []) {
    keep("composite", [family.key, composite.key], composite)
    for (const b of composite.benchmarks ?? []) benchmarks.push([[family.key, composite.key, b.key], b])
  }
  for (const [benchmarkPath, benchmark] of benchmarks) {
    keep("benchmark", benchmarkPath, benchmark)
    for (const slice of benchmark.slices ?? []) keep("slice", [...benchmarkPath, slice.key], slice)
  }
}

fs.mkdirSync(path.dirname(OUT), { recursive: true })
fs.writeFileSync(
  OUT,
  JSON.stringify({ evals_view: evals, hierarchy: Object.values(nodes).flat() }, null, 1) + "\n",
)
console.log(`wrote ${OUT}: ${evals.length} evals_view rows, ${Object.values(nodes).flat().length} hierarchy nodes`)
