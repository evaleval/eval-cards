import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { DuckDBConnection } from "@duckdb/node-api"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  cachedLruGzipJson,
  clearCachedGzipResponsesForTesting,
} from "@/lib/cached-json-response"
import {
  clearClientDataCache,
  fetchBenchmarkIndex,
  fetchEvaluators,
  fetchModelCards,
  fetchModelSummary,
} from "@/lib/dashboard-data-client"
import {
  leaderAt,
  reignsOf,
  type LifecycleLeader,
  type LifecycleRow,
} from "@/components/lifecycle-chart"

function sqlString(value: string) {
  return `'${value.replace(/'/g, "''")}'`
}

async function decodeResponseJson<T>(response: Response): Promise<T> {
  const buf = Buffer.from(await response.arrayBuffer())
  const text =
    response.headers.get("content-encoding") === "gzip"
      ? gunzipSync(buf).toString("utf8")
      : buf.toString("utf8")
  return JSON.parse(text) as T
}

describe("cachedLruGzipJson — bounded LRU, gzip, and pre-compute ETag 304", () => {
  const prevSnapshot = process.env.SNAPSHOT_URL

  beforeEach(() => {
    clearCachedGzipResponsesForTesting()
    process.env.SNAPSHOT_URL = "file:///tmp/snap-a"
  })

  afterEach(() => {
    if (prevSnapshot === undefined) delete process.env.SNAPSHOT_URL
    else process.env.SNAPSHOT_URL = prevSnapshot
  })

  it("compresses large payloads, drops raw buffer safely, and returns 304 without recomputing", async () => {
    // > 256 KB raw JSON so raw buffer is intentionally omitted in memory
    const bigPayload = { items: Array.from({ length: 6000 }, (_, i) => ({ id: i, label: `benchmark-${i}` })) }
    const producer = vi.fn().mockResolvedValue(bigPayload)

    const reqGz = new Request("http://localhost/api/test", {
      headers: { "accept-encoding": "gzip" },
    })
    const res1 = await cachedLruGzipJson(reqGz, "big-key", producer)
    expect(res1.status).toBe(200)
    expect(res1.headers.get("content-encoding")).toBe("gzip")
    expect(res1.headers.get("cache-control")).toBe("public, max-age=600, stale-while-revalidate=3600")
    const etag = res1.headers.get("etag")!
    expect(etag).toBeTruthy()
    expect(await decodeResponseJson(res1)).toEqual(bigPayload)
    expect(producer).toHaveBeenCalledTimes(1)

    // Repeat with matching If-None-Match (including weak W/ form) → 304, zero recompute
    const res304 = await cachedLruGzipJson(
      new Request("http://localhost/api/test", {
        headers: { "if-none-match": `W/${etag}`, "accept-encoding": "gzip" },
      }),
      "big-key",
      producer,
    )
    expect(res304.status).toBe(304)
    expect(res304.headers.get("etag")).toBe(etag)
    expect((await res304.arrayBuffer()).byteLength).toBe(0)
    expect(producer).toHaveBeenCalledTimes(1)

    // Plain identity request gunzips from cached gz buffer with identical ETag + JSON
    const resPlain = await cachedLruGzipJson(
      new Request("http://localhost/api/test"),
      "big-key",
      producer,
    )
    expect(resPlain.status).toBe(200)
    expect(resPlain.headers.get("content-encoding")).toBeNull()
    expect(resPlain.headers.get("etag")).toBe(etag)
    expect(await decodeResponseJson(resPlain)).toEqual(bigPayload)
    expect(producer).toHaveBeenCalledTimes(1)
  })

  it("evicts least-recently-used keys past maxEntries", async () => {
    const calls: string[] = []
    const makeProducer = (k: string) => async () => {
      calls.push(k)
      return { k }
    }
    const req = () => new Request("http://localhost/api/test", { headers: { "accept-encoding": "gzip" } })

    await cachedLruGzipJson(req(), "a", makeProducer("a"), { maxEntries: 2 })
    await cachedLruGzipJson(req(), "b", makeProducer("b"), { maxEntries: 2 })
    // Touch "a" so "b" becomes LRU
    await cachedLruGzipJson(req(), "a", makeProducer("a"), { maxEntries: 2 })
    // Insert "c" → evicts "b"
    await cachedLruGzipJson(req(), "c", makeProducer("c"), { maxEntries: 2 })
    // "a" is still cached, "b" must recompute
    await cachedLruGzipJson(req(), "a", makeProducer("a"), { maxEntries: 2 })
    await cachedLruGzipJson(req(), "b", makeProducer("b"), { maxEntries: 2 })

    expect(calls).toEqual(["a", "b", "c", "b"])
  })

  it("evicts least-recently-used keys past maxBytes of retained buffers", async () => {
    // Each entry keeps its ~10 KB raw buffer plus a small gzip buffer, so two fit in 25 KB.
    const maxBytes = 25_000
    const calls: string[] = []
    const makeProducer = (k: string) => async () => {
      calls.push(k)
      return { k, pad: k.repeat(10_000) }
    }
    const req = () => new Request("http://localhost/api/test", { headers: { "accept-encoding": "gzip" } })

    await cachedLruGzipJson(req(), "a", makeProducer("a"), { maxBytes })
    await cachedLruGzipJson(req(), "b", makeProducer("b"), { maxBytes })
    await cachedLruGzipJson(req(), "a", makeProducer("a"), { maxBytes })
    await cachedLruGzipJson(req(), "c", makeProducer("c"), { maxBytes })
    await cachedLruGzipJson(req(), "a", makeProducer("a"), { maxBytes })
    await cachedLruGzipJson(req(), "b", makeProducer("b"), { maxBytes })

    expect(calls).toEqual(["a", "b", "c", "b"])
  })

  it("keeps an in-flight entry deduplicated while byte pressure evicts resolved ones", async () => {
    const maxBytes = 25_000
    const req = () => new Request("http://localhost/api/test", { headers: { "accept-encoding": "gzip" } })
    let release: () => void = () => {}
    const slow = vi.fn(
      () => new Promise<unknown>((resolve) => { release = () => resolve({ k: "slow" }) }),
    )
    const first = cachedLruGzipJson(req(), "slow", slow, { maxBytes })
    for (const k of ["a", "b", "c"]) {
      await cachedLruGzipJson(req(), k, async () => ({ k, pad: k.repeat(10_000) }), { maxBytes })
    }
    const second = cachedLruGzipJson(req(), "slow", slow, { maxBytes })
    release()
    const [r1, r2] = await Promise.all([first, second])

    expect(slow).toHaveBeenCalledTimes(1)
    expect(await decodeResponseJson(r1)).toEqual({ k: "slow" })
    expect(await decodeResponseJson(r2)).toEqual({ k: "slow" })
  })

  it("isolates cache entries by snapshot and does not pin empty/failed results", async () => {
    const req = () => new Request("http://localhost/api/test", { headers: { "accept-encoding": "gzip" } })

    const p1 = vi.fn().mockResolvedValue({ snap: "a" })
    const r1 = await cachedLruGzipJson(req(), "k", p1)
    expect(await decodeResponseJson(r1)).toEqual({ snap: "a" })

    process.env.SNAPSHOT_URL = "file:///tmp/snap-b"
    const p2 = vi.fn().mockResolvedValue({ snap: "b" })
    const r2 = await cachedLruGzipJson(req(), "k", p2)
    expect(await decodeResponseJson(r2)).toEqual({ snap: "b" })
    expect(p2).toHaveBeenCalledTimes(1)

    // Empty result invokes onEmpty (404) and is NOT cached
    const missing = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ found: true })
    const r404 = await cachedLruGzipJson(req(), "missing", missing, {
      onEmpty: () => Response.json({ error: "not found" }, { status: 404 }),
    })
    expect(r404.status).toBe(404)
    const rFound = await cachedLruGzipJson(req(), "missing", missing, {
      onEmpty: () => Response.json({ error: "not found" }, { status: 404 }),
    })
    expect(rFound.status).toBe(200)
    expect(await decodeResponseJson(rFound)).toEqual({ found: true })
    expect(missing).toHaveBeenCalledTimes(2)
  })
})

describe("dashboard-data-client in-memory promise/TTL cache", () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    clearClientDataCache()
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  it("deduplicates concurrent and repeat index/detail fetches and retries after errors", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url === "/api/model-cards-lite/v2") {
        return new Response(JSON.stringify({ models: [{ id: "m1" }], benchmark_names: [] }), { status: 200 })
      }
      if (url === "/api/benchmark-index") {
        return new Response(JSON.stringify({ asOf: "2026-12-04", entries: [] }), { status: 200 })
      }
      if (url === "/api/evaluators") {
        return new Response(JSON.stringify([{ name: "EvalOrg", slug: "evalorg", evalCount: 3, verifiedCount: 3, isVerified: true }]), { status: 200 })
      }
      if (url.startsWith("/api/model-summary")) {
        return new Response(JSON.stringify({ model_route_id: "openai%2Fgpt-5" }), { status: 200 })
      }
      return new Response("not found", { status: 404 })
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const [c1, c2] = await Promise.all([fetchModelCards(), fetchModelCards()])
    const c3 = await fetchModelCards()
    expect(c1).toEqual({ models: [{ id: "m1" }], benchmark_names: [] })
    expect(c2).toBe(c1)
    expect(c3).toBe(c1)

    await fetchBenchmarkIndex()
    await fetchBenchmarkIndex()
    await fetchEvaluators()
    await fetchEvaluators()
    await fetchModelSummary("openai%2Fgpt-5")
    await fetchModelSummary("openai%2Fgpt-5")

    expect(fetchMock).toHaveBeenCalledTimes(4)

    // Rejected fetch must NOT stay cached
    clearClientDataCache()
    fetchMock
      .mockResolvedValueOnce(new Response("boom", { status: 500 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ models: [{ id: "recovered" }], benchmark_names: [] }), { status: 200 }))

    await expect(fetchModelCards()).rejects.toThrow("Request failed: 500")
    expect(await fetchModelCards()).toEqual({ models: [{ id: "recovered" }], benchmark_names: [] })
  })
})

describe("LifecycleChart compact leaderRuns deduplication", () => {
  it("produces identical reigns and per-month leaders as full leaders[] arrays", () => {
    const catalog: LifecycleLeader[] = [
      { model: "GPT-4", developer: "OpenAI" },
      { model: "Claude 3.5 Sonnet", developer: "Anthropic" },
    ]
    const fullLeaders: Array<LifecycleLeader | null> = [
      null,
      catalog[0],
      catalog[0],
      catalog[0],
      catalog[1],
      catalog[1],
    ]
    const base = {
      id: "mmlu",
      rank: 0,
      name: "MMLU",
      href: "/evals/mmlu",
      area: "knowledge" as const,
      totalModels: 100,
      models: [0, 5, 10, 12, 8, 9],
      best: [null, 0.7, 0.7, 0.7, 0.88, 0.88],
      passed85: 4,
      passed95: null,
      firstMonth: 1,
      status: "In use" as const,
    }
    const legacyRow: LifecycleRow = { ...base, leaders: fullLeaders }
    const compactRow: LifecycleRow = {
      ...base,
      leaderRuns: [
        [1, 3, 0],
        [4, 5, 1],
      ],
    }

    expect(reignsOf(compactRow, catalog)).toEqual(reignsOf(legacyRow))
    for (let i = 0; i < fullLeaders.length; i++) {
      expect(leaderAt(compactRow, i, catalog)).toEqual(leaderAt(legacyRow, i))
    }
  })
})

describe("v2 view-data perf optimizations (lite models, developer aliases, evaluators, metadata, benchmark-index)", () => {
  let snapshotDir: string
  const prevBackend = process.env.DATA_BACKEND
  const prevSnapshot = process.env.SNAPSHOT_URL

  beforeEach(async () => {
    clearCachedGzipResponsesForTesting()
    snapshotDir = await mkdtemp(path.join(os.tmpdir(), "eval-card-perf-opt-"))
    await mkdir(snapshotDir, { recursive: true })
    const conn = await DuckDBConnection.create()

    await conn.run(`
      CREATE TABLE models_fixture AS
      SELECT
        TIMESTAMP '2026-12-04 00:00:00' AS snapshot_id,
        'meta/llama-4' AS model_key,
        'meta/llama-4' AS model_id,
        'meta/llama-4' AS id,
        'meta%2Fllama-4' AS route_id,
        'meta%2Fllama-4' AS model_route_id,
        'meta/llama-4' AS model_group_id,
        'Llama 4' AS model_name,
        'Llama 4' AS canonical_model_name,
        'Llama 4' AS model_family_name,
        'Meta' AS developer,
        DATE '2026-06-01' AS release_date,
        'https://example.test/llama4' AS model_url,
        'transformer' AS architecture,
        '70B' AS params,
        70.0 AS params_billions,
        ['text']::VARCHAR[] AS input_modalities,
        ['text']::VARCHAR[] AS output_modalities,
        'vllm' AS inference_engine,
        'hf' AS inference_platform,
        5::BIGINT AS evaluations_count,
        2::BIGINT AS benchmarks_count,
        1::INTEGER AS variant_count,
        2::BIGINT AS evaluator_count,
        ['Meta', 'Artificial Analysis']::VARCHAR[] AS evaluator_names,
        ['Meta']::VARCHAR[] AS verified_evaluator_names,
        2::INTEGER AS source_type_count,
        ['documentation', 'leaderboard']::VARCHAR[] AS source_types,
        2::BIGINT AS third_party_eval_count,
        0.4 AS independent_verification_ratio,
        5::BIGINT AS evidence_count,
        0::INTEGER AS missing_generation_config_count,
        TIMESTAMP '2026-12-04 00:00:00' AS latest_timestamp,
        'Meta' AS latest_source_name,
        ['MMLU', 'GPQA', 'HLE']::VARCHAR[] AS benchmark_names,
        ['reasoning']::VARCHAR[] AS derived_tags,
        '{"reasoning":2}'::JSON AS tag_stats,
        'complete' AS reproducibility_status,
        struct_pack(results_total := 5, has_reproducibility_gap_count := 0, populated_ratio_avg := 1.0) AS reproducibility_summary,
        struct_pack(total_results := 5, total_groups := 2, multi_source_groups := 1, first_party_only_groups := 1,
          source_type_distribution := struct_pack(first_party := 3, third_party := 2, collaborative := 0, unspecified := 0)) AS provenance_summary,
        struct_pack(total_groups := 2, groups_with_variant_check := 0, groups_with_cross_party_check := 1,
          variant_divergent_count := 0, cross_party_divergent_count := 0) AS comparability_summary,
        [struct_pack(name := 'lm-eval', version := '0.4', fork := NULL::VARCHAR)] AS eval_libraries,
        struct_pack(count := 2, min := 0.7, max := 0.9, average := 0.8) AS score_summary,
        [struct_pack(benchmark := 'MMLU', benchmarkKey := 'mmlu', score := 0.9, metric := 'accuracy')] AS top_scores,
        ['https://example.test/source']::VARCHAR[] AS source_urls,
        ['https://example.test/detail']::VARCHAR[] AS detail_urls,
        TRUE AS open_weights,
        [] AS variants,
        ['meta/llama-4', 'meta-llama/Llama-4-20260601']::VARCHAR[] AS raw_model_ids
      UNION ALL
      SELECT
        TIMESTAMP '2026-12-04 00:00:00' AS snapshot_id,
        'meta-llama/llama-3.3' AS model_key,
        'meta-llama/llama-3.3' AS model_id,
        'meta-llama/llama-3.3' AS id,
        'meta-llama%2Fllama-3.3' AS route_id,
        'meta-llama%2Fllama-3.3' AS model_route_id,
        'meta-llama/llama-3.3' AS model_group_id,
        'Llama 3.3' AS model_name,
        'Llama 3.3' AS canonical_model_name,
        'Llama 3.3' AS model_family_name,
        'meta-llama' AS developer,
        DATE '2025-12-01' AS release_date,
        'https://example.test/llama33' AS model_url,
        'transformer' AS architecture,
        '70B' AS params,
        70.0 AS params_billions,
        ['text']::VARCHAR[] AS input_modalities,
        ['text']::VARCHAR[] AS output_modalities,
        'vllm' AS inference_engine,
        'hf' AS inference_platform,
        3::BIGINT AS evaluations_count,
        1::BIGINT AS benchmarks_count,
        1::INTEGER AS variant_count,
        1::BIGINT AS evaluator_count,
        ['Meta']::VARCHAR[] AS evaluator_names,
        ['Meta']::VARCHAR[] AS verified_evaluator_names,
        1::INTEGER AS source_type_count,
        ['documentation']::VARCHAR[] AS source_types,
        0::BIGINT AS third_party_eval_count,
        0.0 AS independent_verification_ratio,
        3::BIGINT AS evidence_count,
        0::INTEGER AS missing_generation_config_count,
        TIMESTAMP '2026-12-04 00:00:00' AS latest_timestamp,
        'Meta' AS latest_source_name,
        ['MMLU']::VARCHAR[] AS benchmark_names,
        ['reasoning']::VARCHAR[] AS derived_tags,
        '{"reasoning":1}'::JSON AS tag_stats,
        'complete' AS reproducibility_status,
        struct_pack(results_total := 3, has_reproducibility_gap_count := 0, populated_ratio_avg := 1.0) AS reproducibility_summary,
        struct_pack(total_results := 3, total_groups := 1, multi_source_groups := 0, first_party_only_groups := 1,
          source_type_distribution := struct_pack(first_party := 3, third_party := 0, collaborative := 0, unspecified := 0)) AS provenance_summary,
        struct_pack(total_groups := 1, groups_with_variant_check := 0, groups_with_cross_party_check := 0,
          variant_divergent_count := 0, cross_party_divergent_count := 0) AS comparability_summary,
        [struct_pack(name := 'lm-eval', version := '0.4', fork := NULL::VARCHAR)] AS eval_libraries,
        struct_pack(count := 1, min := 0.85, max := 0.85, average := 0.85) AS score_summary,
        [struct_pack(benchmark := 'MMLU', benchmarkKey := 'mmlu', score := 0.85, metric := 'accuracy')] AS top_scores,
        ['https://example.test/source2']::VARCHAR[] AS source_urls,
        ['https://example.test/detail2']::VARCHAR[] AS detail_urls,
        TRUE AS open_weights,
        [] AS variants,
        ['meta-llama/llama-3.3']::VARCHAR[] AS raw_model_ids
    `)
    await conn.run(
      `COPY (SELECT * FROM models_fixture) TO ${sqlString(path.join(snapshotDir, "models_view.parquet"))} (FORMAT parquet)`,
    )

    await conn.run(`
      CREATE TABLE evals_fixture AS
      SELECT
        TIMESTAMP '2026-12-04 00:00:00' AS snapshot_id,
        'aa%2Fmmlu' AS evaluation_id,
        'mmlu' AS benchmark_id,
        'accuracy' AS primary_metric_id,
        'MMLU' AS evaluation_name,
        'MMLU' AS canonical_display_name,
        'aa' AS composite_slug,
        'Artificial Analysis' AS composite_display_name,
        'mmlu' AS family_id,
        'MMLU' AS family_display_name,
        false AS is_slice,
        NULL::VARCHAR AS parent_benchmark_id,
        '["reasoning"]' AS derived_tags,
        struct_pack(evaluation_description := 'Accuracy', lower_is_better := false, score_type := 'continuous', min_score := 0.0, max_score := 1.0, unit := 'proportion') AS metric_config,
        2::BIGINT AS models_count,
        ['Artificial Analysis', 'Meta']::VARCHAR[] AS evaluator_names,
        ['Meta']::VARCHAR[] AS verified_evaluator_names,
        ['leaderboard']::VARCHAR[] AS source_types,
        'Artificial Analysis' AS latest_source_name,
        0.5 AS third_party_ratio,
        0::INTEGER AS missing_generation_config_count,
        struct_pack(name := 'Llama 4', score := 0.9) AS best_model,
        struct_pack(name := 'Llama 3.3', score := 0.85) AS worst_model,
        0.875 AS avg_score,
        0.875 AS avg_score_norm,
        0.9 AS top_score,
        false AS has_card,
        struct_pack(
          benchmark_details := struct_pack(overview := 'Knowledge benchmark', domains := ['knowledge']::VARCHAR[]),
          purpose_and_intended_users := struct_pack(goal := 'Test reasoning', tasks := ['qa']::VARCHAR[]),
          data := struct_pack(size := '14042')
        ) AS benchmark_card,
        struct_pack(domains := ['knowledge']::VARCHAR[], tasks := ['qa']::VARCHAR[]) AS tags,
        struct_pack(dataset_name := 'MMLU', samples_number := 14042) AS source_data,
        struct_pack(results_total := 2, has_reproducibility_gap_count := 0, populated_ratio_avg := 1.0) AS reproducibility_summary,
        struct_pack(total_results := 2, total_groups := 2, multi_source_groups := 1, first_party_only_groups := 0,
          source_type_distribution := struct_pack(first_party := 1, third_party := 1, collaborative := 0, unspecified := 0)) AS provenance_summary,
        struct_pack(total_groups := 2, groups_with_variant_check := 0, groups_with_cross_party_check := 1,
          variant_divergent_count := 0, cross_party_divergent_count := 0) AS comparability_summary,
        struct_pack(available := false) AS instance_data,
        3::INTEGER AS metrics_count,
        ['Accuracy', 'Cost USD', 'Output Tokens Per Second']::VARCHAR[] AS metric_names,
        [] AS root_metrics,
        0::INTEGER AS subtasks_count,
        [] AS subtasks,
        [] AS leaderboard_metrics,
        false AS is_summary_score
    `)
    await conn.run(
      `COPY (SELECT * FROM evals_fixture) TO ${sqlString(path.join(snapshotDir, "evals_view.parquet"))} (FORMAT parquet)`,
    )

    await conn.run(`
      CREATE TABLE eval_results_fixture AS
      SELECT
        TIMESTAMP '2026-12-04 00:00:00' AS snapshot_id,
        'aa%2Fmmlu' AS evaluation_id,
        'aa%2Fmmlu%3Aaccuracy' AS metric_summary_id,
        'mmlu' AS benchmark_id,
        NULL::VARCHAR AS parent_benchmark_id,
        false AS is_slice,
        'aa' AS composite_slug,
        'Artificial Analysis' AS composite_display_name,
        'accuracy' AS metric_id,
        'accuracy' AS metric_id_effective,
        'Accuracy' AS metric_display_name,
        'proportion' AS metric_unit,
        false AS lower_is_better,
        0.0 AS min_score,
        1.0 AS max_score,
        'meta/llama-4' AS model_key,
        'meta%2Fllama-4' AS model_route_id,
        struct_pack(name := 'Llama 4', id := 'meta/llama-4', developer := 'Meta', release_date := '2026-06-01', open_weights := true) AS model_info,
        '["reasoning"]' AS derived_tags,
        0.9 AS score,
        0.9 AS score_canonical,
        'identity' AS scale_conversion,
        struct_pack(score := 0.9, sample_size := 14042) AS score_details,
        TIMESTAMP '2026-12-01 00:00:00' AS evaluation_timestamp,
        struct_pack(temperature := 0.0) AS generation_config,
        struct_pack(source_type := 'leaderboard', source_organization_name := 'Artificial Analysis', evaluator_relationship := 'third_party') AS source_metadata,
        struct_pack(dataset_name := 'MMLU', samples_number := 14042) AS source_data,
        'https://example.test/rec' AS source_record_url,
        'https://example.test/eee' AS eee_record_url,
        struct_pack(name := 'lm-eval') AS eval_library,
        [] AS aggregate_components,
        struct_pack(reproducibility_gap := struct_pack(item_states := '{}')) AS evalcards_annotations,
        true AS is_multi_source,
        false AS first_party_only,
        'both' AS coverage_cell,
        0.85 AS completeness_score,
        NULL::VARCHAR AS instance_file_path,
        true AS is_verified_evaluator,
        1::INTEGER AS position,
        2::INTEGER AS total,
        100.0 AS percentile,
        true AS is_headline
      UNION ALL
      SELECT
        TIMESTAMP '2026-12-04 00:00:00',
        'aa%2Fmmlu',
        'aa%2Fmmlu%3Acost_usd',
        'mmlu',
        NULL::VARCHAR,
        false,
        'aa',
        'Artificial Analysis',
        'cost_usd',
        'cost_usd',
        'Cost (USD)',
        'USD',
        true,
        0.0,
        100.0,
        'meta/llama-4',
        'meta%2Fllama-4',
        struct_pack(name := 'Llama 4', id := 'meta/llama-4', developer := 'Meta', release_date := '2026-06-01', open_weights := true),
        '["reasoning"]',
        1.25,
        1.25,
        'identity',
        struct_pack(score := 1.25, sample_size := 14042),
        TIMESTAMP '2026-12-01 00:00:00',
        struct_pack(temperature := 0.0),
        struct_pack(source_type := 'leaderboard', source_organization_name := 'Artificial Analysis', evaluator_relationship := 'third_party'),
        struct_pack(dataset_name := 'MMLU', samples_number := 14042),
        'https://example.test/rec2',
        'https://example.test/eee2',
        struct_pack(name := 'lm-eval'),
        [],
        struct_pack(reproducibility_gap := struct_pack(item_states := '{}')),
        false,
        false,
        'third',
        0.85,
        NULL::VARCHAR,
        true,
        1::INTEGER,
        1::INTEGER,
        100.0,
        true
      UNION ALL
      SELECT
        TIMESTAMP '2026-12-04 00:00:00',
        'aa%2Fmmlu',
        'aa%2Fmmlu%3Atokens_per_second',
        'mmlu',
        NULL::VARCHAR,
        false,
        'aa',
        'Artificial Analysis',
        'median_output_tokens_per_second',
        'median_output_tokens_per_second',
        'Output Tokens/s',
        'tok/s',
        false,
        0.0,
        500.0,
        'meta/llama-4',
        'meta%2Fllama-4',
        struct_pack(name := 'Llama 4', id := 'meta/llama-4', developer := 'Meta', release_date := '2026-06-01', open_weights := true),
        '["reasoning"]',
        120.0,
        120.0,
        'identity',
        struct_pack(score := 120.0, sample_size := 14042),
        TIMESTAMP '2026-12-01 00:00:00',
        struct_pack(temperature := 0.0),
        struct_pack(source_type := 'leaderboard', source_organization_name := 'Artificial Analysis', evaluator_relationship := 'third_party'),
        struct_pack(dataset_name := 'MMLU', samples_number := 14042),
        'https://example.test/rec3',
        'https://example.test/eee3',
        struct_pack(name := 'lm-eval'),
        [],
        struct_pack(reproducibility_gap := struct_pack(item_states := '{}')),
        false,
        false,
        'third',
        0.85,
        NULL::VARCHAR,
        true,
        1::INTEGER,
        1::INTEGER,
        100.0,
        true
    `)
    await conn.run(
      `COPY (SELECT * FROM eval_results_fixture) TO ${sqlString(path.join(snapshotDir, "eval_results_view.parquet"))} (FORMAT parquet)`,
    )

    await writeFile(
      path.join(snapshotDir, "headline.json"),
      JSON.stringify({
        developers: [
          {
            developer: "Meta",
            route_id: "Meta",
            model_count: 1,
            benchmark_count: 2,
            evaluation_count: 5,
            popular_evals: [{ benchmark: "MMLU", model_count: 1 }],
          },
          {
            developer: "meta-llama",
            route_id: "meta-llama",
            model_count: 1,
            benchmark_count: 1,
            evaluation_count: 3,
            popular_evals: [{ benchmark: "MMLU", model_count: 1 }],
          },
          {
            developer: "Z.AI",
            route_id: "Z.AI",
            model_count: 10,
            benchmark_count: 5,
            evaluation_count: 40,
            popular_evals: [],
          },
          {
            developer: "zai-org",
            route_id: "zai-org",
            model_count: 4,
            benchmark_count: 2,
            evaluation_count: 12,
            popular_evals: [],
          },
        ],
      }),
    )
    await writeFile(path.join(snapshotDir, "organizations.json"), JSON.stringify({}))
    await writeFile(path.join(snapshotDir, "collections.json"), JSON.stringify({}))

    process.env.DATA_BACKEND = "v2"
    process.env.SNAPSHOT_URL = `file://${snapshotDir}`
    vi.resetModules()
  })

  afterEach(async () => {
    if (prevBackend === undefined) delete process.env.DATA_BACKEND
    else process.env.DATA_BACKEND = prevBackend
    if (prevSnapshot === undefined) delete process.env.SNAPSHOT_URL
    else process.env.SNAPSHOT_URL = prevSnapshot
    await rm(snapshotDir, { recursive: true, force: true })
  })

  it("slims getModelCardsLite(), merges developer aliases while preserving old slugs, computes evaluator rollups, metadata, and benchmark-index extras", async () => {
    const viewData = await import("@/lib/view-data")
    const evaluatorsRoute = await import("@/app/api/evaluators/route")
    const developersRoute = await import("@/app/api/developers/route")
    const modelSummaryRoute = await import("@/app/api/model-summary/route")
    const evalSummaryRoute = await import("@/app/api/eval-summary/route")
    const modelCardsLiteRoute = await import("@/app/api/model-cards-lite/route")
    const modelCardsLiteV2Route = await import("@/app/api/model-cards-lite/v2/route")

    // 1. Slim getModelCardsLite()
    const lite = await viewData.getModelCardsLite()
    expect(lite).toHaveLength(2)
    expect(lite[0]).toMatchObject({
      route_id: "meta%2Fllama-4",
      model_name: "Llama 4",
      developer: "Meta",
      benchmarks_count: 2,
      evaluations_count: 5,
      evidence_count: 5,
      open_weights: true,
      tag_stats: { reasoning: 2 },
      top_scores: [],
      source_urls: [],
      detail_urls: [],
    })
    expect(lite[0].benchmark_names).toEqual(["MMLU", "GPQA", "HLE"])
    expect(lite[0].eval_libraries).toBeUndefined()
    expect(lite[0].score_summary).toBeUndefined()

    const liteRows = await decodeResponseJson<Array<Record<string, unknown>>>(
      await modelCardsLiteRoute.GET(
        new Request("http://localhost/api/model-cards-lite", { headers: { "accept-encoding": "gzip" } }),
      ),
    )
    // The old URL keeps its full card rows for clients that predate /v2.
    expect(liteRows.map((m) => m.route_id)).toEqual(lite.map((m) => m.route_id))
    const fullRows = await viewData.getModelCards()
    expect(Object.keys(liteRows[0])).toEqual(expect.arrayContaining(Object.keys(fullRows[0])))
    expect(liteRows[0].benchmark_names).toEqual(["MMLU", "GPQA", "HLE"])
    expect(liteRows.some((m) => "benchmark_ids" in m)).toBe(false)

    const liteRes = await modelCardsLiteV2Route.GET(
      new Request("http://localhost/api/model-cards-lite/v2", { headers: { "accept-encoding": "gzip" } }),
    )
    const litePayload = await decodeResponseJson<{
      models: Array<Record<string, unknown> & { benchmark_ids: number[] }>
      benchmark_names: string[]
    }>(liteRes)
    expect(litePayload.benchmark_names).toEqual(["GPQA", "HLE", "MMLU"])
    expect(litePayload.models.map((m) => m.benchmark_ids.map((i) => litePayload.benchmark_names[i]))).toEqual([
      ["MMLU", "GPQA", "HLE"],
      ["MMLU"],
    ])
    expect(litePayload.models[0].benchmark_names).toBeUndefined()

    // 2. Aggregated developers + old alias slug preservation
    const devs = await viewData.getDeveloperList()
    expect(devs.map((d) => d.developer)).toEqual(["Meta", "Z.AI"])
    expect(devs[0]).toMatchObject({
      developer: "Meta",
      route_id: "Meta",
      model_count: 2,
      evaluation_count: 8,
      popular_evals: [{ benchmark: "MMLU", model_count: 2 }],
    })
    expect(devs[1]).toMatchObject({
      developer: "Z.AI",
      route_id: "Z.AI",
      model_count: 14,
      evaluation_count: 52,
    })

    // Both canonical `/developers/Meta` and legacy `/developers/meta-llama` resolve to BOTH Meta models
    const byCanonical = await viewData.getDeveloperSummaryById("Meta")
    const byLegacyAlias = await viewData.getDeveloperSummaryById("meta-llama")
    expect(byCanonical?.developer).toBe("Meta")
    expect(byCanonical?.models.map((m) => m.model_name).sort()).toEqual(["Llama 3.3", "Llama 4"])
    expect(byLegacyAlias?.developer).toBe("Meta")
    expect(byLegacyAlias?.models.map((m) => m.model_name).sort()).toEqual(["Llama 3.3", "Llama 4"])

    // 3. Lightweight metadata-only queries
    expect(await viewData.getModelMetadataById("meta%2Fllama-4")).toEqual({
      name: "Llama 4",
      developer: "Meta",
    })
    expect(await viewData.getModelMetadataById("meta-llama/Llama-4-20260601")).toEqual({
      name: "Llama 4",
      developer: "Meta",
    })
    expect(await viewData.getEvalMetadataById("aa%2Fmmlu")).toEqual({
      name: "MMLU",
      category: "reasoning",
      modelsCount: 2,
    })

    // 4. Benchmark index extras (metricsCount, hasCostMetric, hasLatencyMetric, topScore)
    const index = await viewData.getBenchmarkIndex()
    expect(index.entries).toHaveLength(1)
    expect(index.entries[0]).toMatchObject({
      id: "mmlu",
      metricsCount: 3,
      hasCostMetric: true,
      hasLatencyMetric: true,
      topScore: 0.9,
    })

    // 5. Gzipped API routes + ETag 304
    const evalsRes = await evaluatorsRoute.GET(
      new Request("http://localhost/api/evaluators", { headers: { "accept-encoding": "gzip" } }),
    )
    expect(evalsRes.status).toBe(200)
    expect(evalsRes.headers.get("content-encoding")).toBe("gzip")
    const evalGroups = await decodeResponseJson<Array<{ name: string; evalCount: number; verifiedCount: number; isVerified: boolean }>>(evalsRes)
    expect(evalGroups).toEqual([
      expect.objectContaining({ name: "Artificial Analysis", evalCount: 1, verifiedCount: 1, isVerified: false }),
      expect.objectContaining({ name: "Meta", evalCount: 1, verifiedCount: 1, isVerified: true }),
    ])

    const devsRes = await developersRoute.GET(
      new Request("http://localhost/api/developers", { headers: { "accept-encoding": "gzip" } }),
    )
    expect(devsRes.status).toBe(200)
    expect(devsRes.headers.get("content-encoding")).toBe("gzip")
    expect(devsRes.headers.get("etag")).toBeTruthy()

    const modelRes = await modelSummaryRoute.GET(
      new Request("http://localhost/api/model-summary?id=meta%252Fllama-4", {
        headers: { "accept-encoding": "gzip" },
      }),
    )
    expect(modelRes.status).toBe(200)
    expect(modelRes.headers.get("content-encoding")).toBe("gzip")
    const modelEtag = modelRes.headers.get("etag")!
    const model304 = await modelSummaryRoute.GET(
      new Request("http://localhost/api/model-summary?id=meta%252Fllama-4", {
        headers: { "if-none-match": modelEtag, "accept-encoding": "gzip" },
      }),
    )
    expect(model304.status).toBe(304)

    const evalRes = await evalSummaryRoute.GET(
      new Request("http://localhost/api/eval-summary?id=aa%252Fmmlu", {
        headers: { "accept-encoding": "gzip" },
      }),
    )
    expect(evalRes.status).toBe(200)
    expect(evalRes.headers.get("content-encoding")).toBe("gzip")
    const evalEtag = evalRes.headers.get("etag")!
    const eval304 = await evalSummaryRoute.GET(
      new Request("http://localhost/api/eval-summary?id=aa%252Fmmlu", {
        headers: { "if-none-match": evalEtag, "accept-encoding": "gzip" },
      }),
    )
    expect(eval304.status).toBe(304)

    const missingEvalRes = await evalSummaryRoute.GET(
      new Request("http://localhost/api/eval-summary?id=does%252Fnot-exist"),
    )
    expect(missingEvalRes.status).toBe(404)
  })
})
