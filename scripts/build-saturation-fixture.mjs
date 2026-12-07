#!/usr/bin/env node
// Export the committed fixture for the producer's saturation fields from a real warehouse snapshot.
//
// Usage:
//   node scripts/build-saturation-fixture.mjs <snapshot-dir>
//
// Writes tests/fixtures/saturation/saturation.json with, for each published
// outcome (every category and every reason code that occurs), the first two
// records in id order of:
//   - evals_view: saturation, saturation_by_metric, primary_metric_id and the
//     eval's root metric ids;
//   - merged_evals_view (per grain): saturation, saturation_by_metric,
//     preferred_metric_id, metrics[].metric_id and slices[].slice_id;
//   - benchmark_index.json: benchmarks[id].saturation, plus the first two
//     entries that carry saturation_by_evaluator (two evaluators each);
// and headline.json `saturation` with the counts of the benchmark_index
// entries it summarises.

import fs from "node:fs"
import path from "node:path"
import { DuckDBConnection } from "@duckdb/node-api"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT = path.join(ROOT, "tests", "fixtures", "saturation")

const snapshotDir = process.argv[2]
if (!snapshotDir) {
  console.error("usage: node scripts/build-saturation-fixture.mjs <snapshot-dir>")
  process.exit(2)
}
const source = (name) => path.join(path.resolve(snapshotDir), name)
const sql = (value) => `'${String(value).replace(/'/g, "''")}'`

const connection = await DuckDBConnection.create()
const rows = async (query) => (await connection.runAndReadAll(query)).getRowObjectsJS()
const json = (row, ...keys) => {
  for (const key of keys) row[key] = row[key] == null ? null : JSON.parse(String(row[key]))
  return row
}

const evals = (
  await rows(`
    SELECT evaluation_id, primary_metric_id,
           CAST(to_json(list_distinct(list_transform(
             list_filter(leaderboard_metrics, m -> m.scope IS DISTINCT FROM 'subtask'),
             m -> m.metric_id))) AS VARCHAR) AS root_metric_ids,
           CAST(to_json(saturation) AS VARCHAR) AS saturation,
           CAST(to_json(saturation_by_metric) AS VARCHAR) AS saturation_by_metric
    FROM read_parquet(${sql(source("evals_view.parquet"))})
    QUALIFY row_number() OVER (
      PARTITION BY COALESCE(saturation.reason, saturation.category) ORDER BY evaluation_id) <= 2
    ORDER BY COALESCE(saturation.reason, saturation.category), evaluation_id
  `)
).map((row) => json(row, "root_metric_ids", "saturation", "saturation_by_metric"))

const merged = (
  await rows(`
    SELECT benchmark_id, grain, preferred_metric_id,
           CAST(to_json(list_transform(metrics, m -> m.metric_id)) AS VARCHAR) AS metric_ids,
           CAST(to_json(list_transform(slices, s -> s.slice_id)) AS VARCHAR) AS slice_ids,
           CAST(to_json(saturation) AS VARCHAR) AS saturation,
           CAST(to_json(saturation_by_metric) AS VARCHAR) AS saturation_by_metric
    FROM read_parquet(${sql(source("merged_evals_view.parquet"))})
    QUALIFY row_number() OVER (
      PARTITION BY grain, COALESCE(saturation.reason, saturation.category) ORDER BY benchmark_id) <= 2
    ORDER BY grain, COALESCE(saturation.reason, saturation.category), benchmark_id
  `)
).map((row) => json(row, "metric_ids", "slice_ids", "saturation", "saturation_by_metric"))

const index = JSON.parse(fs.readFileSync(source("benchmark_index.json"), "utf8"))
const headline = JSON.parse(fs.readFileSync(source("headline.json"), "utf8"))
if (!headline.saturation) throw new Error(`${snapshotDir} headline.json carries no saturation`)

const ids = Object.keys(index.benchmarks).sort()
const outcome = (s) => s?.reason ?? s?.category ?? "absent"
const perOutcome = new Map()
const byEvaluator = []
const counts = { benchmarks_count: 0, computed_count: 0, saturated_count: 0, by_category: {}, by_reason: {} }
for (const id of ids) {
  const entry = index.benchmarks[id]
  const s = entry.saturation
  const key = outcome(s)
  const taken = perOutcome.get(key) ?? []
  if (taken.length < 2) perOutcome.set(key, [...taken, { benchmark_id: id, is_slice: entry.is_slice, saturation: s }])
  const evaluators = Object.keys(entry.saturation_by_evaluator ?? {}).sort()
  if (evaluators.length > 0 && byEvaluator.length < 2) {
    byEvaluator.push({
      benchmark_id: id,
      saturation_by_evaluator: Object.fromEntries(
        evaluators.slice(0, 2).map((name) => [name, entry.saturation_by_evaluator[name]]),
      ),
    })
  }
  if (entry.is_slice) continue
  counts.benchmarks_count += 1
  if (s?.index != null) counts.computed_count += 1
  if (s?.is_saturated === true) counts.saturated_count += 1
  if (s?.category) counts.by_category[s.category] = (counts.by_category[s.category] ?? 0) + 1
  if (s?.reason) counts.by_reason[s.reason] = (counts.by_reason[s.reason] ?? 0) + 1
}

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(
  path.join(OUT, "saturation.json"),
  JSON.stringify(
    {
      evals,
      merged,
      benchmark_index: [...perOutcome.values()].flat(),
      benchmark_index_by_evaluator: byEvaluator,
      headline: headline.saturation,
      benchmark_index_counts: counts,
    },
    null,
    1,
  ) + "\n",
)
console.log(
  `wrote ${OUT}/saturation.json: ${evals.length} evals, ${merged.length} merged, ${perOutcome.size} index outcomes`,
)
