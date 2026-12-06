#!/usr/bin/env node
// Export the committed fixture for two view-layer fields from a real warehouse snapshot.
//
// Usage:
//   node scripts/build-view-fields-fixture.mjs <snapshot-dir>
//
// Writes tests/fixtures/view-fields/:
//   - headline-developers.json: every `headline.developers` route_id, and
//     developer, route_id and aliases of each entry that has aliases.
//   - aggregate-components.json: eval_results_view rows whose
//     aggregate_components pool more than one reading, the first two (in
//     table order) of each kind the page treats differently: readings of more
//     than one model, readings of one model other than the row's, readings
//     with a stated platform, readings all of the row's model, and suite parts.

import fs from "node:fs"
import path from "node:path"
import { DuckDBConnection } from "@duckdb/node-api"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT = path.join(ROOT, "tests", "fixtures", "view-fields")

const snapshotDir = process.argv[2]
if (!snapshotDir) {
  console.error("usage: node scripts/build-view-fields-fixture.mjs <snapshot-dir>")
  process.exit(2)
}
const source = (name) => path.join(path.resolve(snapshotDir), name)
const sql = (value) => `'${String(value).replace(/'/g, "''")}'`

const headline = JSON.parse(fs.readFileSync(source("headline.json"), "utf8"))
const developers = headline.developers ?? []
if (!developers.some((d) => Array.isArray(d.aliases))) {
  throw new Error(`${snapshotDir} headline.developers carries no aliases`)
}

const connection = await DuckDBConnection.create()
const model = "coalesce(x.model_id, x.model_raw)"
const reader = await connection.runAndReadAll(`
  WITH pooled AS (
    SELECT
      file_row_number AS row_order,
      evaluation_id,
      metric_summary_id,
      model_key,
      model_info.id AS row_model_id,
      value_aggregation,
      aggregate_components,
      len(list_distinct(list_transform(aggregate_components, x -> ${model}))) AS models,
      list_bool_or(list_transform(aggregate_components, x -> x.inference_platform IS NOT NULL)) AS platform,
      list_bool_and(list_transform(aggregate_components, x -> ${model} = model_info.id)) AS all_row_model
    FROM read_parquet(${sql(source("eval_results_view.parquet"))}, file_row_number = true)
    WHERE len(aggregate_components) > 1
  ),
  kinds AS (
    SELECT *,
      CASE
        WHEN value_aggregation IN ('mean', 'weighted_mean') THEN 'suite_parts'
        WHEN platform THEN 'stated_platform'
        WHEN models > 1 THEN 'several_models'
        WHEN all_row_model THEN 'row_model_only'
        ELSE 'one_other_model'
      END AS kind
    FROM pooled
  )
  SELECT kind, evaluation_id, metric_summary_id, model_key, row_model_id, value_aggregation,
         CAST(to_json(aggregate_components) AS VARCHAR) AS aggregate_components
  FROM kinds
  QUALIFY row_number() OVER (PARTITION BY kind ORDER BY row_order) <= 2
  ORDER BY kind, row_order
`)
const rows = reader.getRowObjectsJS().map((row) => ({
  ...row,
  aggregate_components: JSON.parse(String(row.aggregate_components)),
}))
const kinds = new Set(rows.map((row) => row.kind))
for (const kind of ["several_models", "one_other_model", "stated_platform", "row_model_only", "suite_parts"]) {
  if (!kinds.has(kind)) throw new Error(`${snapshotDir} has no pooled row of kind ${kind}`)
}

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(
  path.join(OUT, "headline-developers.json"),
  JSON.stringify(
    {
      route_ids: developers.map((d) => d.route_id),
      with_aliases: developers
        .filter((d) => (d.aliases ?? []).length > 0)
        .map(({ developer, route_id, aliases }) => ({ developer, route_id, aliases })),
    },
    null,
    1,
  ) + "\n",
)
fs.writeFileSync(path.join(OUT, "aggregate-components.json"), JSON.stringify(rows, null, 1) + "\n")
console.log(`wrote ${OUT}: ${developers.length} route ids, ${rows.length} pooled rows`)
