import { EXCLUDED_BENCHMARKS, EXCLUDED_SOURCES } from "@/lib/excluded-sources"
import "server-only"

import { DuckDBConnection } from "@duckdb/node-api"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

let connectionPromise: Promise<DuckDBConnection> | null = null

function getSnapshotUrl() {
  const snapshotUrl = process.env.SNAPSHOT_URL?.trim()
  if (!snapshotUrl) {
    throw new Error("DATA_BACKEND=v2 requires SNAPSHOT_URL to point at a Stage J snapshot directory")
  }

  return snapshotUrl.replace(/\/+$/, "")
}

function snapshotArtifact(name: string) {
  return `${getSnapshotUrl()}/${name}`
}

function isRemoteHttpUrl(url: string): boolean {
  return url.startsWith("http://") || url.startsWith("https://")
}

function sqlString(value: string) {
  return `'${value.replace(/'/g, "''")}'`
}

const VIEW_FILES = {
  models_view: "models_view.parquet",
  evals_view: "evals_view.parquet",
  eval_results_view: "eval_results_view.parquet",
} as const

// Additive snapshot artifacts that older snapshots don't ship. Loaded
// best-effort: a missing file must NOT fail connection init (the required
// loop above hard-fails by design). Consumers probe table presence and
// degrade — getMergedBenchmarkSummary returns null when the merged view
// is absent.
const OPTIONAL_VIEW_FILES = {
  merged_evals_view: "merged_evals_view.parquet",
  // Collections (notes/collection-dashboard-spec.md): per-attempt
  // trajectories for protocol-varied collections; only present on
  // snapshots whose backend shipped a vendored collection extract.
  collection_trajectories: "collection_trajectories.parquet",
} as const

// The comparison leaderboards (one row per eval, per eval metric, per score
// cell). They only mean something together, so they load as one unit: if any
// file is missing or they come from different snapshots, none of them is
// kept and consumers see the comparison data as unavailable.
export const COMPARISON_TABLES = {
  comparison_evals: "comparison_evals.parquet",
  comparison_metrics: "comparison_metrics.parquet",
  comparison_scores: "comparison_scores.parquet",
} as const

// The index's top-level values (comparison_index_version, config_version,
// generated_at, metric_group_order) ride on every comparison_evals row and,
// as JSON, in that file's parquet key-value metadata, so an index with no
// evals still has them. Loading into a table drops file metadata, so the JSON
// is kept here (one row, or none when the file has no such key).
export const COMPARISON_TOP_LEVEL_TABLE = "comparison_top_level"
const TOP_LEVEL_METADATA_KEY = "comparison_index_top_level"

/**
 * Download remote `http(s)://` snapshot parquet files concurrently into a
 * fresh ephemeral temp directory before feeding them sequentially to DuckDB.
 *
 * Overlapping network downloads cuts cold startup across 8 parquet files from
 * ~11s sequential httpfs down to the slowest single file, while DuckDB itself
 * still executes every `CREATE OR REPLACE TABLE` sequentially on its single
 * connection (avoiding overlapping-reader binding crashes and catalog DDL
 * conflicts) and materializes every table into RAM before the temp dir is
 * deleted. Any individual prefetch miss falls back transparently to httpfs.
 */
async function prefetchRemoteParquetFiles(
  fileNames: readonly string[],
): Promise<{ dir: string | null; paths: Map<string, string> }> {
  const snapshotUrl = getSnapshotUrl()
  if (!isRemoteHttpUrl(snapshotUrl)) {
    return { dir: null, paths: new Map() }
  }

  let dir: string | null = null
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), "eval-cards-duckdb-"))
  } catch {
    return { dir: null, paths: new Map() }
  }

  const paths = new Map<string, string>()
  const tempDir = dir
  await Promise.all(
    fileNames.map(async (fileName) => {
      const url = `${snapshotUrl}/${fileName}`
      try {
        const res = await fetch(url)
        if (!res.ok) return
        const buf = Buffer.from(await res.arrayBuffer())
        const localPath = path.join(tempDir, fileName)
        await writeFile(localPath, buf)
        paths.set(fileName, localPath)
      } catch {
        // Fall back to direct httpfs read for this file.
      }
    }),
  )

  return { dir, paths }
}

function resolveParquetSource(fileName: string, prefetched: ReadonlyMap<string, string>): string {
  const local = prefetched.get(fileName)
  if (local) return local
  const url = snapshotArtifact(fileName)
  // file:// SNAPSHOT_URL (local dev) is a filesystem path to
  // read_parquet, not an httpfs URL.
  return url.startsWith("file://") ? fileURLToPath(url) : url
}

function isTopLevel(value: unknown): boolean {
  const v = value as Record<string, unknown> | null
  return (
    typeof v === "object" &&
    v !== null &&
    Number.isInteger(v.comparison_index_version) &&
    Number.isInteger(v.config_version) &&
    typeof v.generated_at === "string" &&
    Array.isArray(v.metric_group_order) &&
    v.metric_group_order.every((group) => typeof group === "string")
  )
}

async function loadTopLevel(connection: DuckDBConnection, evalsSource: string) {
  await connection.run(
    `CREATE OR REPLACE TABLE ${COMPARISON_TOP_LEVEL_TABLE} AS
     SELECT decode(value) AS top_level FROM parquet_kv_metadata(${sqlString(evalsSource)})
     WHERE decode(key) = ${sqlString(TOP_LEVEL_METADATA_KEY)}`,
  )
  const [stored] = (
    await connection.runAndReadAll(`SELECT top_level FROM ${COMPARISON_TOP_LEVEL_TABLE}`)
  ).getRowObjectsJS()
  const [row] = (
    await connection.runAndReadAll(
      `SELECT
         CAST(comparison_index_version AS INTEGER) AS comparison_index_version,
         CAST(config_version AS INTEGER) AS config_version,
         generated_at,
         metric_group_order
       FROM comparison_evals
       LIMIT 1`,
    )
  ).getRowObjectsJS()
  if (stored === undefined) {
    if (row === undefined) throw new Error("comparison_evals has no rows and no top-level metadata")
    return
  }
  const topLevel = JSON.parse(String(stored.top_level))
  if (!isTopLevel(topLevel)) throw new Error("comparison_evals top-level metadata is malformed")
  if (
    row !== undefined &&
    JSON.stringify([
      row.comparison_index_version,
      row.config_version,
      row.generated_at,
      row.metric_group_order,
    ]) !==
      JSON.stringify([
        topLevel.comparison_index_version,
        topLevel.config_version,
        topLevel.generated_at,
        topLevel.metric_group_order,
      ])
  ) {
    throw new Error("comparison_evals rows disagree with its top-level metadata")
  }
}

async function loadComparisonTables(
  connection: DuckDBConnection,
  prefetched: ReadonlyMap<string, string>,
): Promise<boolean> {
  try {
    const sources: Record<string, string> = {}
    for (const [tableName, fileName] of Object.entries(COMPARISON_TABLES)) {
      const source = resolveParquetSource(fileName, prefetched)
      sources[tableName] = source
      await connection.run(
        `CREATE OR REPLACE TABLE ${tableName} AS SELECT * FROM read_parquet(${sqlString(source)})`,
      )
    }
    await loadTopLevel(connection, sources.comparison_evals)
    // An empty table carries no snapshot_id, so this cannot tell which
    // snapshot an empty file came from.
    const reader = await connection.runAndReadAll(
      `SELECT count(DISTINCT snapshot_id) AS n FROM (${Object.keys(COMPARISON_TABLES)
        .map((tableName) => `SELECT DISTINCT snapshot_id FROM ${tableName}`)
        .join(" UNION ALL ")})`,
    )
    const distinctSnapshots = Number(reader.getRowObjectsJS()[0]?.n)
    if (distinctSnapshots > 1) {
      throw new Error(`expected one snapshot_id across the comparison tables, found ${distinctSnapshots}`)
    }
    return true
  } catch (err) {
    for (const tableName of [...Object.keys(COMPARISON_TABLES), COMPARISON_TOP_LEVEL_TABLE]) {
      await connection.run(`DROP TABLE IF EXISTS ${tableName}`).catch(() => {})
    }
    console.warn(
      `[duckdb] comparison tables unavailable (${
        err instanceof Error ? err.message : String(err)
      }); continuing without them`,
    )
    return false
  }
}

/**
 * Remove every row belonging to a withheld source (lib/excluded-sources)
 * from the loaded tables, so no query can return one.
 *
 * The two core tables key rows by `composite_slug`. The comparison tables
 * key them by evaluation id, whose first segment is that slug. A merged
 * benchmark that no remaining source reports goes too; one that other
 * sources still report keeps its row, and its per-source list and counts
 * are corrected where they are read (lib/view-data).
 */
async function dropExcludedSources(connection: DuckDBConnection): Promise<void> {
  if (EXCLUDED_SOURCES.length > 0) {
    const slugs = EXCLUDED_SOURCES.map(sqlString).join(", ")
    await connection.run(`DELETE FROM evals_view WHERE composite_slug IN (${slugs})`)
    await connection.run(`DELETE FROM eval_results_view WHERE composite_slug IN (${slugs})`)

    const optional: string[] = [
      // Only a merged benchmark every one of whose sources is withheld.
      `DELETE FROM merged_evals_view
       WHERE len(aggregate_sources) > 0
         AND len(list_filter(aggregate_sources, s -> s.composite_slug NOT IN (${slugs}))) = 0`,
      ...Object.keys(COMPARISON_TABLES).flatMap((tableName) =>
        EXCLUDED_SOURCES.map(
          (slug) =>
            `DELETE FROM ${tableName} WHERE starts_with(evaluation_id, ${sqlString(`${slug}%2F`)})`,
        ),
      ),
    ]
    for (const statement of optional) {
      // These tables are optional artifacts; one being absent, or keyed
      // differently on an older snapshot, is not a reason to fail startup.
      await connection.run(statement).catch(() => {})
    }
  }

  if (EXCLUDED_BENCHMARKS.length > 0) {
    const benchIds = EXCLUDED_BENCHMARKS.map((b) => sqlString(b.toLowerCase())).join(", ")
    await connection.run(`DELETE FROM evals_view WHERE lower(benchmark_id) IN (${benchIds})`)
    await connection.run(`DELETE FROM eval_results_view WHERE lower(benchmark_id) IN (${benchIds})`)

    const optionalBench: string[] = [
      `DELETE FROM merged_evals_view WHERE lower(benchmark_id) IN (${benchIds})`,
      ...Object.keys(COMPARISON_TABLES).flatMap((tableName) =>
        EXCLUDED_BENCHMARKS.map(
          (b) =>
            `DELETE FROM ${tableName} WHERE lower(evaluation_id) = ${sqlString(b.toLowerCase())} OR ends_with(lower(evaluation_id), ${sqlString(`%2f${b.toLowerCase()}`)})`,
        ),
      ),
    ]
    for (const statement of optionalBench) {
      await connection.run(statement).catch(() => {})
    }
  }
}

export async function getConnection(): Promise<DuckDBConnection> {
  if (!connectionPromise) {
    const pending = (async () => {
      // Check SNAPSHOT_URL before starting DuckDBConnection.create(): if it is
      // unset, rejecting while the native connection open is still in flight
      // leaves an orphaned handle that aborts Node with Napi::Error at exit.
      getSnapshotUrl()
      const t0 = Date.now()
      const allFiles = [
        ...Object.values(VIEW_FILES),
        ...Object.values(OPTIONAL_VIEW_FILES),
        ...Object.values(COMPARISON_TABLES),
      ]
      // Open the DuckDB connection and prefetch remote parquet files in
      // parallel so network latency overlaps across all 8 snapshot artifacts.
      const [connection, prefetched] = await Promise.all([
        DuckDBConnection.create(),
        prefetchRemoteParquetFiles(allFiles),
      ])

      try {
        // The snapshot tables live in a compressed in-memory database. Held
        // uncompressed they are the largest thing in the process (about 45x
        // their Parquet size), and the image build is killed when it runs
        // out of memory.
        await connection.run("ATTACH IF NOT EXISTS ':memory:' AS snapshot (COMPRESS)")
        await connection.run("USE snapshot")
        for (const [viewName, fileName] of Object.entries(VIEW_FILES)) {
          const source = resolveParquetSource(fileName, prefetched.paths)
          await connection.run(
            `CREATE OR REPLACE TABLE ${viewName} AS SELECT * FROM read_parquet(${sqlString(source)})`,
          )
        }
        let optionalLoaded = 0
        for (const [viewName, fileName] of Object.entries(OPTIONAL_VIEW_FILES)) {
          const source = resolveParquetSource(fileName, prefetched.paths)
          try {
            await connection.run(
              `CREATE OR REPLACE TABLE ${viewName} AS SELECT * FROM read_parquet(${sqlString(source)})`,
            )
            optionalLoaded += 1
          } catch (err) {
            console.warn(
              `[duckdb] optional snapshot table ${viewName} unavailable (${
                err instanceof Error ? err.message : String(err)
              }) — continuing without it`,
            )
          }
        }
        if (await loadComparisonTables(connection, prefetched.paths)) {
          optionalLoaded += Object.keys(COMPARISON_TABLES).length
        }
        await dropExcludedSources(connection)
        console.warn(
          `[duckdb] loaded ${Object.keys(VIEW_FILES).length + optionalLoaded} snapshot tables in ${Date.now() - t0}ms` +
            (prefetched.paths.size > 0 ? ` (prefetched ${prefetched.paths.size} in parallel)` : ""),
        )
      } catch (err) {
        try {
          connection.closeSync?.()
        } catch {
          // Ignore close errors while propagating the original init failure.
        }
        throw err
      } finally {
        if (prefetched.dir) {
          await rm(prefetched.dir, { recursive: true, force: true }).catch(() => {})
        }
      }

      return connection
    })()
    connectionPromise = pending
    // If init fails (e.g. a transient httpfs blip during the snapshot
    // read), clear the cached rejected promise so the NEXT request retries
    // instead of every request awaiting a permanently-rejected promise
    // until the Space restarts. Guard on identity so a later retry already
    // in flight is never stomped.
    pending.catch(() => {
      if (connectionPromise === pending) connectionPromise = null
    })
  }

  return connectionPromise
}

let queryQueue: Promise<unknown> = Promise.resolve()

/** Run `query` after every earlier queued query has settled. All readers of
 *  the shared connection go through this queue: overlapping readers on the
 *  one connection can trip linux-only binding failures. */
export function serialized<T>(query: () => Promise<T>): Promise<T> {
  const scheduled = queryQueue.then(query, query)
  queryQueue = scheduled.then(() => undefined, () => undefined)
  return scheduled
}
