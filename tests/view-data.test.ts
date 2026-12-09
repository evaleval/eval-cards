import { mkdir, mkdtemp, readFile, rm, writeFile } from "fs/promises"
import os from "os"
import path from "path"

import { DuckDBConnection } from "@duckdb/node-api"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import collectionContextFixture from "./fixtures/collection_context.json"
import { SummaryMetricsList, buildBenchmarkGroups } from "../components/benchmark-detail"
import { isNotAssessable } from "../components/signals/signal-utils"
import type { EvalTag, ModelEvaluationSummary } from "../lib/benchmark-schema"
import { mergedSummaryToEvalSummary } from "../lib/merged-adapter"

vi.mock("next/navigation", () => import("./next-navigation-stub"))

function sqlString(value: string) {
  return `'${value.replace(/'/g, "''")}'`
}

async function copyParquet(connection: DuckDBConnection, sql: string, outputPath: string) {
  await connection.run(`COPY (${sql}) TO ${sqlString(outputPath)} (FORMAT parquet)`)
}

async function writeSyntheticStageJSnapshot(
  snapshotDir: string,
  options: {
    includeMergedView?: boolean
    includeCollections?: boolean
    includeTrajectories?: boolean
    includeCollectionContext?: boolean
    includeJudgeColumns?: boolean
    includeReproducibilityEvidence?: boolean
    includeMixedScaleSlice?: boolean
    includeBenchmarkCardSources?: boolean
    dropRawModelIds?: boolean
    leadMetric?: "derived" | "column"
    leadingNonPrimaryMetric?: boolean
  } = {},
) {
  // includeMergedView=false emulates a pre-merged-view snapshot: no
  // merged_evals_view.parquet and no metric_id_effective /
  // scale_conversion / score_canonical columns on eval_results_view.
  // includeCollections=false (the default) emulates a pre-collections
  // snapshot: no collection_id / protocol_condition columns and no
  // collections.json sidecar. includeTrajectories controls the optional
  // collection_trajectories.parquet independently, and
  // includeCollectionContext (default false — every snapshot before the
  // scaffold-context bake) the collection_context.json sidecar.
  // includeJudgeColumns=false (the default) emulates a snapshot from
  // before the judge axis: no judge_condition / is_headline / metric_source_label /
  // comparability_status / score_published columns on eval_results_view.
  // includeReproducibilityEvidence=false (the default) emulates a snapshot from
  // before the backend scored setup items: no reproducibility_evidence column
  // and no headline setup_items.
  // includeMixedScaleSlice adds a second mt-bench slice whose two sources
  // publish the same bounds-less metric as a percent and as a fraction.
  // leadMetric gives gpt-5 several metrics per eval. "derived" (every
  // snapshot so far) ships no is_lead_metric column; "column" ships the
  // pipeline's, set to a reading the derived rule would not pick.
  const {
    includeMergedView = true,
    includeCollections = false,
    includeTrajectories = includeCollections,
    includeCollectionContext = false,
    includeJudgeColumns = false,
    includeReproducibilityEvidence = false,
    includeMixedScaleSlice = false,
    includeBenchmarkCardSources = false,
    dropRawModelIds = false,
    leadMetric,
  } = options
  await mkdir(snapshotDir, { recursive: true })
  const connection = await DuckDBConnection.create()

  await connection.run(
    `
      CREATE OR REPLACE TABLE models_fixture AS
      SELECT
        TIMESTAMP '2026-05-03 00:00:00' AS snapshot_id,
        'openai/gpt-5' AS model_key,
        'openai/gpt-5' AS model_id,
        'openai/gpt-5' AS id,
        'openai%2Fgpt-5' AS route_id,
        'openai%2Fgpt-5' AS model_route_id,
        'openai/gpt-5' AS model_group_id,
        'GPT 5' AS model_name,
        'GPT 5' AS canonical_model_name,
        'GPT 5' AS model_family_name,
        'OpenAI' AS developer,
        DATE '2026-01-01' AS release_date,
        'https://example.test/model' AS model_url,
        'transformer' AS architecture,
        '100B' AS params,
        100.0 AS params_billions,
        ['text']::VARCHAR[] AS input_modalities,
        ['text']::VARCHAR[] AS output_modalities,
        'engine' AS inference_engine,
        'platform' AS inference_platform,
        1::BIGINT AS evaluations_count,
        1::BIGINT AS benchmarks_count,
        1::INTEGER AS variant_count,
        1::BIGINT AS evaluator_count,
        ['OpenAI']::VARCHAR[] AS evaluator_names,
        ['OpenAI']::VARCHAR[] AS verified_evaluator_names,
        1::INTEGER AS source_type_count,
        ['documentation']::VARCHAR[] AS source_types,
        0::BIGINT AS third_party_eval_count,
        0.0 AS independent_verification_ratio,
        1::BIGINT AS evidence_count,
        0::INTEGER AS missing_generation_config_count,
        TIMESTAMP '2026-05-03 00:00:00' AS latest_timestamp,
        'OpenAI' AS latest_source_name,
        ['MMLU']::VARCHAR[] AS benchmark_names,
        ['applied_reasoning']::VARCHAR[] AS derived_tags,
        '{"applied_reasoning":1}'::JSON AS tag_stats,
        'complete' AS reproducibility_status,
        struct_pack(results_total := 1, has_reproducibility_gap_count := 0, populated_ratio_avg := 1.0) AS reproducibility_summary,
        struct_pack(
          total_results := 1,
          total_groups := 1,
          multi_source_groups := 0,
          first_party_only_groups := 1,
          source_type_distribution := struct_pack(first_party := 1, third_party := 0, collaborative := 0, unspecified := 0)
        ) AS provenance_summary,
        struct_pack(
          total_groups := 1,
          groups_with_variant_check := 0,
          groups_with_cross_party_check := 0,
          variant_divergent_count := 0,
          cross_party_divergent_count := 0
        ) AS comparability_summary,
        [struct_pack(name := 'openai-evals', version := '1.0', fork := NULL::VARCHAR)] AS eval_libraries,
        struct_pack(count := 1, min := 0.8, max := 0.8, average := 0.8) AS score_summary,
        [struct_pack(benchmark := 'MMLU', benchmarkKey := 'mmlu', score := 0.8, metric := 'accuracy')] AS top_scores,
        ['https://example.test/source']::VARCHAR[] AS source_urls,
        []::VARCHAR[] AS detail_urls,
        -- Tri-state weights verdict: TRUE published, FALSE registry-curated
        -- closed, NULL unknown. The fixture model is a closed API model.
        FALSE AS open_weights,
        [struct_pack(
          variant_id := 'default',
          variant_key := 'default',
          variant_label := 'Default',
          variant_display_name := 'GPT 5',
          raw_model_ids := ['openai/gpt-5']::VARCHAR[],
          family_id := 'openai/gpt-5',
          family_name := 'GPT 5',
          version_date := NULL::VARCHAR,
          version_qualifier := NULL::VARCHAR,
          total_evaluations := 1,
          last_updated := TIMESTAMP '2026-05-03 00:00:00',
          tags_covered := ['applied_reasoning']::VARCHAR[]
        )] AS variants,
        ['openai/gpt-5', 'openai/GPT-5-Folded-2025-08-07']::VARCHAR[] AS raw_model_ids
    `
  )
  if (includeJudgeColumns) {
    // Judge models as models_view rows. Claude has NO result row on the
    // eval page and is named by a dated id that folded into the survivor,
    // so it only resolves through raw_model_ids; llama is absent from
    // models_view entirely and must keep its raw id.
    const judgeModel = (key: string, name: string, rawIds: string) =>
      connection.run(
        `INSERT INTO models_fixture
         SELECT * REPLACE (
           '${key}' AS model_key,
           '${key}' AS model_id,
           '${key}' AS id,
           '${name}' AS model_name,
           '${name}' AS canonical_model_name,
           ${rawIds} AS raw_model_ids
         )
         FROM models_fixture WHERE model_key = 'openai/gpt-5'`
      )
    await judgeModel("openai/gpt-4o", "GPT-4o", "['openai/gpt-4o']::VARCHAR[]")
    await judgeModel(
      "anthropic/claude-3.5-sonnet",
      "Claude 3.5 Sonnet",
      "['anthropic/claude-3.5-sonnet', 'anthropic/claude-3-5-sonnet-20241022']::VARCHAR[]",
    )
  }
  await copyParquet(
    connection,
    // dropRawModelIds emulates a snapshot whose models_view predates the
    // raw-id column: the batched judge-name lookup binder-errors on it.
    dropRawModelIds
      ? "SELECT * EXCLUDE (raw_model_ids) FROM models_fixture"
      : "SELECT * FROM models_fixture",
    path.join(snapshotDir, "models_view.parquet")
  )

  await connection.run(
    `
      CREATE OR REPLACE TABLE evals_fixture AS
      SELECT
        TIMESTAMP '2026-05-03 00:00:00' AS snapshot_id,
        'mmlu' AS evaluation_id,
        'mmlu' AS benchmark_id,
        'accuracy' AS primary_metric_id,
        'MMLU' AS evaluation_name,
        'MMLU' AS canonical_display_name,
        'mmlu' AS composite_benchmark_key,
        'MMLU' AS composite_benchmark_name,
        'mmlu' AS composite_slug,
        'MMLU' AS composite_display_name,
        'mmlu' AS family_id,
        'MMLU' AS family_display_name,
        false AS is_slice,
        NULL AS parent_benchmark_id,
        '["applied_reasoning"]' AS derived_tags,
        struct_pack(
          evaluation_description := 'Accuracy on MMLU',
          lower_is_better := false,
          score_type := 'continuous',
          min_score := 0.0,
          max_score := 1.0,
          unit := 'proportion'
        ) AS metric_config,
        1::BIGINT AS models_count,
        ['OpenAI']::VARCHAR[] AS evaluator_names,
        ['OpenAI']::VARCHAR[] AS verified_evaluator_names,
        ['documentation']::VARCHAR[] AS source_types,
        'OpenAI' AS latest_source_name,
        0.0 AS third_party_ratio,
        0::INTEGER AS missing_generation_config_count,
        struct_pack(name := 'GPT 5', score := 0.8) AS best_model,
        struct_pack(name := 'GPT 5', score := 0.8) AS worst_model,
        0.8 AS avg_score,
        0.8 AS avg_score_norm,
        0.8 AS top_score,
        ${includeBenchmarkCardSources} AS has_card,
        ${includeBenchmarkCardSources ? `'${JSON.stringify({ benchmark_details: { name: "MMLU" } })}'::JSON` : "NULL"} AS benchmark_card,
        ${includeBenchmarkCardSources ? "'cards/mmlu.json' AS benchmark_card_source_path," : ""}
        false AS is_aggregated,
        [] AS aggregate_sources,
        false AS is_summary_score,
        []::VARCHAR[] AS constituent_evaluation_ids,
        struct_pack(domains := ['knowledge']::VARCHAR[], languages := ['en']::VARCHAR[], tasks := ['qa']::VARCHAR[]) AS tags,
        struct_pack(
          dataset_name := 'MMLU',
          source_type := 'documentation',
          hf_repo := NULL::VARCHAR,
          hf_split := NULL::VARCHAR,
          samples_number := 10,
          url := ['https://example.test/mmlu']::VARCHAR[],
          dataset_url := 'https://example.test/mmlu',
          dataset_version := 'v1'
        ) AS source_data,
        struct_pack(results_total := 1, has_reproducibility_gap_count := 0, populated_ratio_avg := 1.0) AS reproducibility_summary,
        struct_pack(
          total_results := 1,
          total_groups := 1,
          multi_source_groups := 0,
          first_party_only_groups := 1,
          source_type_distribution := struct_pack(first_party := 1, third_party := 0, collaborative := 0, unspecified := 0)
        ) AS provenance_summary,
        struct_pack(
          total_groups := 1,
          groups_with_variant_check := 0,
          groups_with_cross_party_check := 0,
          variant_divergent_count := 0,
          cross_party_divergent_count := 0
        ) AS comparability_summary,
        struct_pack(available := false, url_count := 0::BIGINT, sample_urls := []::VARCHAR[], models_with_loaded_instances := 0) AS instance_data,
        1::INTEGER AS metrics_count,
        ['Accuracy']::VARCHAR[] AS metric_names,
        [${options.leadingNonPrimaryMetric ? `struct_pack(
          column_key := 'root:error-rate',
          metric_summary_id := 'mmlu%3Aerror-rate',
          metric_id := 'error-rate',
          metric_name := 'error-rate',
          display_name := 'Error rate',
          canonical_display_name := 'Error rate',
          lower_is_better := true,
          unit := 'proportion',
          scope := 'root',
          subtask_key := NULL::VARCHAR,
          subtask_name := NULL::VARCHAR
        ), ` : ""}struct_pack(
          column_key := 'root:accuracy',
          metric_summary_id := 'mmlu%3Aaccuracy',
          metric_id := 'accuracy',
          metric_name := 'accuracy',
          display_name := 'Accuracy',
          canonical_display_name := 'Accuracy',
          lower_is_better := false,
          unit := 'proportion',
          scope := 'root',
          subtask_key := NULL::VARCHAR,
          subtask_name := NULL::VARCHAR
        )] AS leaderboard_metrics,
        [] AS leaderboard_rows,
        [struct_pack(
          metric_summary_id := 'mmlu%3Aaccuracy',
          metric_name := 'accuracy',
          display_name := 'Accuracy',
          canonical_display_name := 'Accuracy',
          metric_key := 'accuracy',
          lower_is_better := false,
          models_count := 1,
          top_score := 0.8,
          unit := 'proportion'
        )] AS root_metrics,
        [] AS subtasks,
        0::INTEGER AS subtasks_count
    `
  )
  if (includeBenchmarkCardSources) {
    await connection.run(
      `INSERT INTO evals_fixture
       SELECT * REPLACE (
         'src-a%2Fmmlu' AS evaluation_id,
         'src-a' AS composite_slug,
         '{"benchmark_details":{"name":"Preferred MMLU"}}'::JSON AS benchmark_card,
         'cards/preferred-mmlu.json' AS benchmark_card_source_path
       )
       FROM evals_fixture WHERE evaluation_id = 'mmlu'`
    )
  }
  if (includeCollections) {
    // Synthetic protocol-varied study page (curated collection).
    await connection.run(
      `INSERT INTO evals_fixture
       SELECT * REPLACE (
         'study%2Fbench' AS evaluation_id,
         'bench-x' AS benchmark_id,
         'Study Bench' AS evaluation_name,
         'Study Bench' AS canonical_display_name,
         'aisi-study' AS composite_benchmark_key,
         'AISI Study' AS composite_benchmark_name,
         'aisi-study' AS composite_slug,
         'AISI Study' AS composite_display_name,
         'bench-x' AS family_id,
         'Study Bench' AS family_display_name
       )
       FROM evals_fixture WHERE evaluation_id = 'mmlu'`
    )
  }
  if (leadMetric) {
    // An eval whose primary metric (accuracy) gpt-5 has no reading on.
    await connection.run(
      `INSERT INTO evals_fixture
       SELECT * REPLACE (
         'src-l%2Fbbq' AS evaluation_id,
         'bbq' AS benchmark_id,
         'BBQ' AS evaluation_name,
         'BBQ' AS canonical_display_name,
         'src-l' AS composite_slug,
         'bbq' AS family_id,
         'BBQ' AS family_display_name
       )
       FROM evals_fixture WHERE evaluation_id = 'mmlu'`
    )
  }
  await copyParquet(
    connection,
    "SELECT * FROM evals_fixture",
    path.join(snapshotDir, "evals_view.parquet")
  )

  await connection.run(
    `
      CREATE OR REPLACE TABLE eval_results_fixture AS
      SELECT
        TIMESTAMP '2026-05-03 00:00:00' AS snapshot_id,
        'mmlu' AS evaluation_id,
        'mmlu%3Aaccuracy' AS metric_summary_id,
        'mmlu' AS benchmark_id,
        'accuracy' AS metric_id,
        'openai' AS composite_slug,
        'OpenAI' AS composite_display_name,
        'mmlu' AS family_id,
        'MMLU' AS family_display_name,
        false AS is_slice,
        NULL::VARCHAR AS parent_benchmark_id,
        'accuracy' AS metric_id_effective,
        'none' AS scale_conversion,
        0.8::DOUBLE AS score_canonical,
        'openai/gpt-5' AS model_key,
        'openai/gpt-5' AS model_id,
        'openai%2Fgpt-5' AS model_route_id,
        struct_pack(
          name := 'GPT 5',
          id := 'openai/gpt-5',
          developer := 'OpenAI',
          inference_platform := 'platform',
          inference_engine := 'engine',
          model_version := NULL::VARCHAR,
          architecture := 'transformer',
          parameter_count := '100B',
          release_date := '2026-01-01',
          model_url := 'https://example.test/model',
          modalities := struct_pack(input := ['text']::VARCHAR[], output := ['text']::VARCHAR[])
        ) AS model_info,
        'Accuracy' AS metric_display_name,
        'proportion' AS metric_unit,
        false AS lower_is_better,
        '["applied_reasoning"]' AS derived_tags,
        0.8::DOUBLE AS score,
        struct_pack(
          score := 0.8::DOUBLE,
          standard_error := 0.01::DOUBLE,
          sample_size := 10,
          confidence_interval := struct_pack(
            lower := 0.7::DOUBLE, upper := 0.9::DOUBLE, confidence_level := 0.95::DOUBLE
          )
        ) AS score_details,
        1::INTEGER AS fact_row_count,
        1::INTEGER AS position,
        1::INTEGER AS total,
        1.0 AS percentile,
        TIMESTAMP '2026-05-03 00:00:00' AS evaluation_timestamp,
        struct_pack(
          temperature := 0.2,
          top_p := 0.95,
          max_tokens := 512,
          stop_sequences := ['<END>']::VARCHAR[]
        ) AS generation_config,
        struct_pack(
          source_name := 'OpenAI report',
          source_type := 'documentation',
          source_organization_name := 'OpenAI',
          source_organization_url := 'https://example.test',
          evaluator_relationship := 'first_party',
          source_url := 'https://example.test/report',
          publication_date := DATE '2026-05-03'
        ) AS source_metadata,
        struct_pack(
          dataset_name := 'MMLU',
          source_type := 'documentation',
          hf_repo := NULL::VARCHAR,
          hf_split := NULL::VARCHAR,
          samples_number := 10,
          url := ['https://example.test/mmlu']::VARCHAR[],
          dataset_url := 'https://example.test/mmlu',
          dataset_version := 'v1'
        ) AS source_data,
        'https://example.test/record.json' AS source_record_url,
        'https://example.test/eee-record.json' AS eee_record_url,
        struct_pack(name := 'openai-evals', version := '1.0', fork := NULL::VARCHAR) AS eval_library,
        ['first_party']::VARCHAR[] AS evaluator_relationships,
        true AS has_first_party,
        false AS has_third_party,
        'self' AS coverage_cell,
        ['OpenAI']::VARCHAR[] AS reporting_orgs,
        map(['OpenAI'], [0.8]) AS scores_by_organization,
        false AS is_summary_score,
        NULL::VARCHAR AS summary_score_for,
        [] AS aggregate_components,
        false AS has_reproducibility_gap,
        1.0 AS completeness_score,
        false AS is_multi_source,
        true AS first_party_only,
        false AS has_variant_divergence,
        false AS has_cross_party_divergence,
        -- The producer's annotation struct, copied field-for-field from the
        -- warehouse: the verdict is has_divergence (NOT the long name the
        -- client types declare) and the numbers are magnitude / threshold /
        -- basis / differing_fields. The pre-judge snapshot has no verdict
        -- field in the struct at all and no comparability_status --
        -- OLD_SHAPE_ANNOTATIONS below reduces this struct to that shape.
        struct_pack(
          reproducibility_gap := struct_pack(
            has_reproducibility_gap := true,
            missing_fields := ['decoding']::VARCHAR[],
            populated_count := 1,
            required_count := 2,
            item_states := 'muuduuuu'
          ),
          provenance := struct_pack(
            source_type := 'documentation',
            evaluator_relationship := 'first_party',
            organization_name := 'OpenAI'
          ),
          comparability_status := 'ok',
          variant_divergence := struct_pack(
            has_divergence := false,
            magnitude := 0.0333::DOUBLE,
            threshold := 0.05::DOUBLE,
            basis := 'proportion',
            differing_fields := [{'field': 'temperature', 'values': '[null,0.6]'::JSON}]
          ),
          cross_party_divergence := struct_pack(
            has_divergence := false,
            magnitude := 0.0166::DOUBLE,
            threshold := 0.05::DOUBLE,
            basis := 'proportion',
            differing_fields := [{'field': 'temperature', 'values': '[null,0.6]'::JSON}],
            organization_count := 2
          )
        ) AS evalcards_annotations,
        NULL::VARCHAR AS instance_file_path,
        NULL::VARCHAR AS instance_file_format,
        0::INTEGER AS instance_rows,
        true AS is_verified_evaluator,
        'plain-src' AS collection_id,
        NULL::VARCHAR AS protocol_condition,
        NULL::VARCHAR AS judge_condition,
        true AS is_headline,
        true AS is_lead_metric,
        NULL::VARCHAR AS metric_source_label,
        'ok' AS comparability_status,
        'log_prob' AS scoring_mode,
        0.8::DOUBLE AS score_published,
        [
          {'item': 'harness', 'field': 'row.eval_library', 'value': '"openai-evals"'},
          {'item': 'test_set', 'field': 'score.sample_size', 'value': '10'}
        ] AS reproducibility_evidence
    `
  )

  // Extra observation rows for the merged-benchmark accessor: an echo
  // pair (byte-identical Llama 4 rows from two sources), a div100
  // percent-scale row, a second metric (f1), and a slice-grain row.
  // All derive from the base row via SELECT * REPLACE so the fixture
  // schema stays defined in one place.
  const llamaModelInfo = `struct_pack(
    name := 'Llama 4',
    id := 'meta/llama-4',
    developer := 'Meta',
    inference_platform := 'platform',
    inference_engine := 'engine',
    model_version := NULL::VARCHAR,
    architecture := 'transformer',
    parameter_count := '400B',
    release_date := '2026-02-01',
    model_url := 'https://example.test/llama',
    modalities := struct_pack(input := ['text']::VARCHAR[], output := ['text']::VARCHAR[])
  )`
  const grokModelInfo = `struct_pack(
    name := 'Grok 5',
    id := 'xai/grok-5',
    developer := 'xAI',
    inference_platform := 'platform',
    inference_engine := 'engine',
    model_version := NULL::VARCHAR,
    architecture := 'transformer',
    parameter_count := '300B',
    release_date := '2026-03-01',
    model_url := 'https://example.test/grok',
    modalities := struct_pack(input := ['text']::VARCHAR[], output := ['text']::VARCHAR[])
  )`
  const insertVariant = (replacements: string) =>
    connection.run(
      `INSERT INTO eval_results_fixture
       SELECT * REPLACE (${replacements})
       FROM eval_results_fixture WHERE evaluation_id = 'mmlu'`
    )
  // Echo pair: same model, same score, two different sources.
  for (const source of ["src-a", "src-b"]) {
    await insertVariant(`
      '${source}%2Fmmlu' AS evaluation_id,
      '${source}' AS composite_slug,
      'Source ${source === "src-a" ? "A" : "B"}' AS composite_display_name,
      'meta/llama-4' AS model_key,
      'meta/llama-4' AS model_id,
      'meta%2Fllama-4' AS model_route_id,
      ${llamaModelInfo} AS model_info,
      0.9 AS score,
      0.9 AS score_canonical
    `)
  }
  // Percent-scale publication, converted per-row (85 -> 0.85).
  await insertVariant(`
    'src-a%2Fmmlu' AS evaluation_id,
    'src-a' AS composite_slug,
    'Source A' AS composite_display_name,
    'xai/grok-5' AS model_key,
    'xai/grok-5' AS model_id,
    'xai%2Fgrok-5' AS model_route_id,
    ${grokModelInfo} AS model_info,
    85.0 AS score,
    0.85 AS score_canonical,
    'div100' AS scale_conversion
  `)
  // Secondary metric reported by one source only.
  await insertVariant(`
    'src-a%2Fmmlu' AS evaluation_id,
    'src-a' AS composite_slug,
    'Source A' AS composite_display_name,
    'mmlu%3Af1' AS metric_summary_id,
    'f1' AS metric_id,
    'f1' AS metric_id_effective,
    'F1' AS metric_display_name,
    'meta/llama-4' AS model_key,
    'meta/llama-4' AS model_id,
    'meta%2Fllama-4' AS model_route_id,
    ${llamaModelInfo} AS model_info,
    0.7 AS score,
    0.7 AS score_canonical
  `)
  // Slice-grain observation for the slice-only benchmark mt-bench.
  // Uses a non-gpt-5 model so getModelSummaryById fixtures stay stable.
  await insertVariant(`
    'src-c%2Fmt-bench-turn1' AS evaluation_id,
    'mt-bench-turn1' AS benchmark_id,
    'src-c' AS composite_slug,
    'Source C' AS composite_display_name,
    true AS is_slice,
    'mt-bench' AS parent_benchmark_id,
    'mt-bench-turn1%3Ascore' AS metric_summary_id,
    'score' AS metric_id,
    'score' AS metric_id_effective,
    'Score' AS metric_display_name,
    'meta/llama-4' AS model_key,
    'meta/llama-4' AS model_id,
    'meta%2Fllama-4' AS model_route_id,
    ${llamaModelInfo} AS model_info,
    8.1 AS score,
    8.1 AS score_canonical,
    'no_bounds' AS scale_conversion
  `)
  if (includeMixedScaleSlice) {
    const mixedScaleRow = (source: string, name: string, model: string, info: string, score: number) =>
      insertVariant(`
        '${source}%2Fmt-bench-turn2' AS evaluation_id,
        'mt-bench-turn2' AS benchmark_id,
        '${source}' AS composite_slug,
        '${name}' AS composite_display_name,
        true AS is_slice,
        'mt-bench' AS parent_benchmark_id,
        'mt-bench-turn2%3Ascore' AS metric_summary_id,
        'score' AS metric_id,
        'score' AS metric_id_effective,
        'Score' AS metric_display_name,
        '${model}' AS model_key,
        '${model}' AS model_id,
        '${model.replace("/", "%2F")}' AS model_route_id,
        ${info} AS model_info,
        ${score} AS score,
        ${score} AS score_canonical,
        'no_bounds' AS scale_conversion
      `)
    await mixedScaleRow("src-c", "Source C", "meta/llama-4", llamaModelInfo, 62.0)
    await mixedScaleRow("src-e", "Source E", "xai/grok-5", grokModelInfo, 0.71)
  }

  if (includeCollections) {
    // Study rows: one model across two clean budgets plus an assisted
    // run (the R1 compute-view shape).
    const studyCondition = (feedback: string, tokenLimit: number) =>
      `{"feedback":"${feedback}","token_limit":${tokenLimit}}`
    const studyVariants: Array<[number, string]> = [
      [0.4, studyCondition("none", 2000000)],
      [0.5, studyCondition("none", 5000000)],
      [0.7, studyCondition("answer_feedback", 5000000)],
    ]
    for (const [score, condition] of studyVariants) {
      await insertVariant(`
        'study%2Fbench' AS evaluation_id,
        'bench-x' AS benchmark_id,
        'bench-x%3Aaccuracy' AS metric_summary_id,
        'aisi-study' AS composite_slug,
        'AISI Study' AS composite_display_name,
        'uk-study' AS collection_id,
        '${condition}' AS protocol_condition,
        ${score} AS score,
        ${score} AS score_canonical,
        struct_pack(
          score := ${score},
          standard_error := 0.01,
          sample_size := 9,
          confidence_interval := struct_pack(lower := 0.7, upper := 0.9, confidence_level := 0.95)
        ) AS score_details
      `)
    }
  }

  if (!includeJudgeColumns) {
    // A snapshot predating `is_headline` still holds duplicate groups —
    // the same (composite, benchmark, metric, model) cell with the
    // producer's ranked row and an unranked arm beside it. The ranking is
    // the only marker such a snapshot has left, so the derived headline
    // reads that: the ranked row for gpt-5, and BOTH grok rows, because
    // nothing in that group is ranked at all and a page must not go blank.
    // Selects the ORIGINAL ranked row only, so each insert below adds one
    // row rather than re-copying the ones before it.
    const insertUnrankedMmluRow = (replacements: string) =>
      connection.run(
        `INSERT INTO eval_results_fixture
         SELECT * REPLACE (${replacements})
         FROM eval_results_fixture
         WHERE evaluation_id = 'mmlu' AND position IS NOT NULL`
      )
    const unranked = (score: number) => `
      ${score} AS score,
      ${score} AS score_canonical,
      ${score} AS score_published,
      struct_pack(
        score := ${score},
        standard_error := 0.01,
        sample_size := 9,
        confidence_interval := struct_pack(lower := 0.7, upper := 0.9, confidence_level := 0.95)
      ) AS score_details,
      false AS is_headline,
      NULL::INTEGER AS position,
      NULL::INTEGER AS total,
      NULL::DOUBLE AS percentile
    `
    await insertUnrankedMmluRow(unranked(0.88))
    for (const score of [0.62, 0.64]) {
      await insertUnrankedMmluRow(`
        'xai/grok-5' AS model_key,
        'xai/grok-5' AS model_id,
        'xai%2Fgrok-5' AS model_route_id,
        ${grokModelInfo} AS model_info,
        ${unranked(score)}
      `)
    }
  }

  if (includeJudgeColumns) {
    // WildBench shape: the model's headline reading is the three-judge
    // mean, with each single-judge reading kept beside it, unranked. One
    // single-judge row sits in a comparability group that mixed scales,
    // so its divergence flags are NULL, not FALSE.
    await connection.run(
      `UPDATE eval_results_fixture
       SET judge_condition = '{"judges":["openai/gpt-4o","anthropic/claude-3-5-sonnet-20241022","meta/llama-4"],"label":"score"}',
           metric_source_label = 'score'
       WHERE evaluation_id = 'mmlu' AND model_key = 'openai/gpt-5'`
    )
    // Seeded from the page's headline row only — the judge rows share its
    // evaluation_id, so a plain insertVariant would re-select them.
    const judgeRow = (
      judge: string,
      label: string,
      score: number,
      status: string,
      divergence: string,
    ) =>
      connection.run(
        `INSERT INTO eval_results_fixture
         SELECT * REPLACE (
           '{"judges":["${judge}"],"label":"${label}"}' AS judge_condition,
           false AS is_headline,
           '${label}' AS metric_source_label,
           '${status}' AS comparability_status,
           ${divergence} AS has_variant_divergence,
           ${divergence} AS has_cross_party_divergence,
           struct_pack(
             reproducibility_gap := evalcards_annotations.reproducibility_gap,
             provenance := evalcards_annotations.provenance,
             comparability_status := '${status}',
             variant_divergence := struct_pack(
               has_divergence := ${divergence},
               magnitude := evalcards_annotations.variant_divergence.magnitude,
               threshold := evalcards_annotations.variant_divergence.threshold,
               basis := evalcards_annotations.variant_divergence.basis,
               differing_fields := evalcards_annotations.variant_divergence.differing_fields
             ),
             cross_party_divergence := struct_pack(
               has_divergence := ${divergence},
               magnitude := evalcards_annotations.cross_party_divergence.magnitude,
               threshold := evalcards_annotations.cross_party_divergence.threshold,
               basis := evalcards_annotations.cross_party_divergence.basis,
               differing_fields := evalcards_annotations.cross_party_divergence.differing_fields,
               organization_count := evalcards_annotations.cross_party_divergence.organization_count
             )
           ) AS evalcards_annotations,
           ${score} AS score,
           ${score} AS score_canonical,
           ${score} AS score_published,
           struct_pack(
             score := ${score}::DOUBLE,
             standard_error := 0.01::DOUBLE,
             sample_size := 10,
             confidence_interval := struct_pack(
               lower := 0.7::DOUBLE, upper := 0.9::DOUBLE, confidence_level := 0.95::DOUBLE
             )
           ) AS score_details,
           NULL::INTEGER AS position,
           NULL::INTEGER AS total,
           NULL::DOUBLE AS percentile
         )
         FROM eval_results_fixture
         WHERE evaluation_id = 'mmlu' AND is_headline`
      )
    await judgeRow("openai/gpt-4o", "gpt_score", 0.82, "ok", "false")
    await judgeRow("anthropic/claude-3-5-sonnet-20241022", "claude_score", 0.79, "mixed_scale", "NULL::BOOLEAN")
    await judgeRow("meta/llama-4", "llama_score", 0.77, "ok", "false")
  }

  if (leadMetric) {
    // More readings for gpt-5, each ranked on its own metric. Seeded from
    // its one ranked mmlu row, so each insert adds exactly one row.
    const reading = (
      evaluationId: string,
      metricId: string,
      name: string,
      score: number,
      rank: [number, number] | null,
      pipelineLead: boolean,
    ) =>
      connection.run(
        `INSERT INTO eval_results_fixture
         SELECT * REPLACE (
           '${evaluationId}' AS evaluation_id,
           '${evaluationId}%3A${metricId}' AS metric_summary_id,
           '${metricId}' AS metric_id,
           '${metricId}' AS metric_id_effective,
           '${name}' AS metric_display_name,
           ${score} AS score,
           ${score} AS score_canonical,
           ${score} AS score_published,
           struct_pack(
             score := ${score}::DOUBLE,
             standard_error := 0.01::DOUBLE,
             sample_size := 10,
             confidence_interval := struct_pack(
               lower := 0.7::DOUBLE, upper := 0.9::DOUBLE, confidence_level := 0.95::DOUBLE
             )
           ) AS score_details,
           ${rank ? rank[0] : "NULL"}::INTEGER AS position,
           ${rank ? rank[1] : "NULL"}::INTEGER AS total,
           ${pipelineLead} AS is_lead_metric
         )
         FROM eval_results_fixture
         WHERE evaluation_id = 'mmlu' AND model_key = 'openai/gpt-5'
           AND metric_id = 'accuracy' AND position IS NOT NULL`
      )
    // mmlu: the model has the primary metric (accuracy, 1 of 1); F1 ranks
    // more models and still does not lead.
    await reading("mmlu", "f1", "F1", 0.7, [2, 9], false)
    // bbq: no reading on the primary. BLEU and exact match rank the most
    // models (9 each), and BLEU sorts first. The pipeline's flag is put on
    // F1 so the "column" snapshot can show the column wins.
    await reading("src-l%2Fbbq", "f1", "F1", 0.61, [2, 5], true)
    await reading("src-l%2Fbbq", "exact-match", "Exact Match", 0.55, [4, 9], false)
    await reading("src-l%2Fbbq", "bleu", "BLEU", 0.33, [1, 9], false)
    await reading("src-l%2Fbbq", "chrf", "chrF", 0.4, null, false)
  }

  // The pre-judge warehouse struct: no `comparability_status`, and neither
  // divergence block carries a verdict at all — the flat columns are the
  // only place that answer lives on those snapshots.
  const OLD_SHAPE_ANNOTATIONS = `struct_pack(
    reproducibility_gap := evalcards_annotations.reproducibility_gap,
    provenance := evalcards_annotations.provenance,
    variant_divergence := struct_pack(
      magnitude := evalcards_annotations.variant_divergence.magnitude,
      threshold := evalcards_annotations.variant_divergence.threshold,
      basis := evalcards_annotations.variant_divergence.basis,
      differing_fields := evalcards_annotations.variant_divergence.differing_fields
    ),
    cross_party_divergence := struct_pack(
      magnitude := evalcards_annotations.cross_party_divergence.magnitude,
      threshold := evalcards_annotations.cross_party_divergence.threshold,
      basis := evalcards_annotations.cross_party_divergence.basis,
      differing_fields := evalcards_annotations.cross_party_divergence.differing_fields,
      organization_count := evalcards_annotations.cross_party_divergence.organization_count
    )
  )`

  const evalResultsExcludes = [
    ...(includeMergedView ? [] : ["metric_id_effective", "scale_conversion", "score_canonical"]),
    ...(includeCollections ? [] : ["collection_id", "protocol_condition"]),
    ...(includeJudgeColumns
      ? []
      : [
          "judge_condition",
          "is_headline",
          "metric_source_label",
          "comparability_status",
          "score_published",
        ]),
    ...(includeReproducibilityEvidence ? [] : ["reproducibility_evidence"]),
    ...(leadMetric === "column" ? [] : ["is_lead_metric"]),
  ]
  const annotationsProjection = includeJudgeColumns
    ? ""
    : ` REPLACE (${OLD_SHAPE_ANNOTATIONS} AS evalcards_annotations)`
  await copyParquet(
    connection,
    `SELECT *${
      evalResultsExcludes.length === 0 ? "" : ` EXCLUDE (${evalResultsExcludes.join(", ")})`
    }${annotationsProjection} FROM eval_results_fixture`,
    path.join(snapshotDir, "eval_results_view.parquet")
  )

  if (includeCollections) {
    await writeFile(
      path.join(snapshotDir, "collections.json"),
      JSON.stringify({
        "plain-src": { curated: false, display_name: "Plain source", kind: "unknown" },
        "uk-study": {
          curated: true,
          display_name: "Synthetic Inference Study",
          kind: "paper_study",
          url: "https://example.test/paper",
          has_trajectories: true,
          outcome_type: { benchraw: "binary" },
          protocol_axes: [
            { key: "feedback", type: "categorical", values: ["none", "answer_feedback"] },
            { key: "token_limit", type: "int", unit: "tokens" },
          ],
        },
      })
    )
  }

  if (includeCollectionContext) {
    // Hand-authored sidecar (tests/fixtures/collection_context.json); its
    // uk-study / bench-x entry is sized for this synthetic snapshot.
    await writeFile(
      path.join(snapshotDir, "collection_context.json"),
      JSON.stringify(collectionContextFixture),
    )
  }

  if (includeTrajectories) {
    // Trajectory extract for the study benchmark. benchmark_id is NULL on
    // purpose — the accessor must join on coalesce(benchmark_id,
    // benchmark_key). The model id is a dated raw id that resolves to the
    // canonical model via models_view.raw_model_ids membership.
    const trajectoryRow = (
      condition: string,
      taskId: string,
      isCorrect: string,
      totalTokens: number,
      stopReason: string,
    ) => `
      SELECT
        'uk-study' AS collection_id,
        'benchraw' AS benchmark_raw,
        'openai/gpt-5' AS model_raw,
        '${taskId}' AS task_id,
        '${condition}' AS protocol_condition,
        ${isCorrect} AS is_correct,
        ${totalTokens}::BIGINT AS total_tokens,
        '${stopReason}' AS stop_reason,
        'openai/gpt-5-2026-01-01' AS model_id,
        NULL::VARCHAR AS benchmark_id,
        'openai/gpt-5-2026-01-01' AS model_key,
        'bench-x' AS benchmark_key
    `
    const assisted = `{"feedback":"answer_feedback","token_limit":5000000}`
    const clean = `{"feedback":"none","token_limit":5000000}`
    await copyParquet(
      connection,
      [
        // Oracle-feedback condition: two solve events (t1 twice — the later cheap
        // correct tool_calls attempt must NOT lower the solve step),
        // one correct-but-censored task, two failures.
        trajectoryRow(assisted, "t1", "true", 1000, "completed_on_successful_submit"),
        trajectoryRow(assisted, "t1", "true", 500, "tool_calls"),
        trajectoryRow(assisted, "t2", "true", 4000, "completed_on_successful_submit"),
        trajectoryRow(assisted, "t3", "true", 9000, "tool_calls"),
        trajectoryRow(assisted, "t4", "false", 2500000, "repetition_guard"),
        trajectoryRow(assisted, "t5", "false", 1800000, "token_limit"),
        // No-feedback condition: mixed outcomes incl. a NULL outcome.
        trajectoryRow(clean, "t1", "true", 3000, "tool_calls"),
        trajectoryRow(clean, "t2", "false", 2000, "repetition_guard"),
        trajectoryRow(clean, "t3", "NULL::BOOLEAN", 1000, "token_limit"),
        trajectoryRow(clean, "t4", "true", 1500, "tool_calls"),
        trajectoryRow(clean, "t5", "false", 800, "tool_calls"),
      ].join(" UNION ALL "),
      path.join(snapshotDir, "collection_trajectories.parquet")
    )
  }

  if (includeMergedView) {
    await copyParquet(
      connection,
      `
        SELECT
          TIMESTAMP '2026-05-03 00:00:00' AS snapshot_id,
          'mmlu' AS evaluation_id,
          'mmlu' AS benchmark_id,
          'MMLU' AS display_name,
          'mmlu' AS family_id,
          'MMLU' AS family_display_name,
          'benchmark' AS grain,
          'accuracy' AS preferred_metric_id,
          'Accuracy' AS preferred_metric_display_name,
          true AS preferred_from_registry,
          false AS lower_is_better,
          3::INTEGER AS sources_count,
          4::INTEGER AS all_sources_count,
          4::INTEGER AS results_count,
          3::INTEGER AS models_count,
          struct_pack(
            model_name := 'Llama 4',
            model_key := 'meta/llama-4',
            score := 0.9,
            score_canonical := 0.9,
            composite_slug := 'src-a',
            evaluation_id := 'src-a%2Fmmlu'
          ) AS best_result,
          [
            struct_pack(evaluation_id := 'src-a%2Fmmlu'::VARCHAR, composite_slug := 'src-a', composite_display_name := 'Source A', models_count := 2::INTEGER, results_count := 3::INTEGER, reports_preferred := true, slice_only := false),
            struct_pack(evaluation_id := 'src-b%2Fmmlu'::VARCHAR, composite_slug := 'src-b', composite_display_name := 'Source B', models_count := 1::INTEGER, results_count := 1::INTEGER, reports_preferred := true, slice_only := false),
            struct_pack(evaluation_id := 'mmlu'::VARCHAR, composite_slug := 'openai', composite_display_name := 'OpenAI', models_count := 1::INTEGER, results_count := 1::INTEGER, reports_preferred := true, slice_only := false),
            struct_pack(evaluation_id := NULL::VARCHAR, composite_slug := 'src-d', composite_display_name := 'Source D', models_count := 1::INTEGER, results_count := 2::INTEGER, reports_preferred := false, slice_only := true)
          ] AS aggregate_sources,
          [
            struct_pack(metric_id := 'accuracy', display_name := 'Accuracy', results_count := 4::INTEGER, models_count := 3::INTEGER, sources_count := 3::INTEGER, lower_is_better := false),
            struct_pack(metric_id := 'f1', display_name := 'F1', results_count := 1::INTEGER, models_count := 1::INTEGER, sources_count := 1::INTEGER, lower_is_better := false)
          ] AS metrics,
          CAST(NULL AS STRUCT(slice_id VARCHAR, display_name VARCHAR)[]) AS slices
        UNION ALL
        SELECT
          TIMESTAMP '2026-05-03 00:00:00' AS snapshot_id,
          'mt-bench' AS evaluation_id,
          'mt-bench' AS benchmark_id,
          'MT-Bench' AS display_name,
          NULL::VARCHAR AS family_id,
          NULL::VARCHAR AS family_display_name,
          'slice' AS grain,
          'score' AS preferred_metric_id,
          'Score' AS preferred_metric_display_name,
          false AS preferred_from_registry,
          false AS lower_is_better,
          1::INTEGER AS sources_count,
          1::INTEGER AS all_sources_count,
          1::INTEGER AS results_count,
          1::INTEGER AS models_count,
          struct_pack(
            model_name := 'Llama 4',
            model_key := 'meta/llama-4',
            score := 8.1,
            score_canonical := 8.1,
            composite_slug := 'src-c',
            evaluation_id := NULL::VARCHAR
          ) AS best_result,
          [
            struct_pack(evaluation_id := NULL::VARCHAR, composite_slug := 'src-c', composite_display_name := 'Source C', models_count := 1::INTEGER, results_count := 1::INTEGER, reports_preferred := true, slice_only := true)
          ] AS aggregate_sources,
          [
            struct_pack(metric_id := 'score', display_name := 'Score', results_count := 1::INTEGER, models_count := 1::INTEGER, sources_count := 1::INTEGER, lower_is_better := false)
          ] AS metrics,
          [
            struct_pack(slice_id := 'mt-bench-turn1', display_name := 'Turn 1'),
            struct_pack(slice_id := 'mt-bench-turn2', display_name := 'Turn 2')
          ] AS slices
      `,
      path.join(snapshotDir, "merged_evals_view.parquet")
    )
  }

  await writeFile(
    path.join(snapshotDir, "manifest.json"),
    JSON.stringify({
      generated_at: "2026-05-03T00:00:00Z",
      config_version: 2,
      skipped_configs: [],
      model_count: 1,
      eval_count: 1,
      metric_eval_count: 1,
      source_config_count: 1,
      skipped_config_count: 0,
      summary_artifacts: {
        corpus_aggregates: "headline.json",
        eval_hierarchy: "hierarchy.json",
      },
    })
  )

  const reproducibilityBlock = {
    total_triples: 1,
    triples_with_reproducibility_gap: 0,
    reproducibility_gap_rate: 0,
    agentic_triples: 0,
    per_field_missingness: {
      temperature: {
        missing_count: 0,
        missing_rate: 0,
        denominator: "all_triples",
        denominator_count: 1,
      },
    },
  }
  const completenessBlock = {
    total_triples: 1,
    completeness_avg: 0.75,
    completeness_min: 0.75,
    completeness_max: 0.75,
  }
  const provenanceBlock = {
    total_triples: 1,
    multi_source_triples: 0,
    first_party_only_triples: 1,
    source_type_distribution: {
      first_party: 1,
      third_party: 0,
      collaborative: 0,
      unspecified: 0,
    },
  }
  const comparabilityBlock = {
    total_triples: 1,
    variant_divergent_count: 0,
    cross_party_divergent_count: 0,
    groups_with_variant_check: 1,
    groups_with_cross_party_check: 0,
  }
  await writeFile(
    path.join(snapshotDir, "headline.json"),
    JSON.stringify({
      generated_at: "2026-05-03T00:00:00Z",
      signal_version: "1.0",
      stratification_dimensions: ["tag"],
      reproducibility: {
        overall: reproducibilityBlock,
        by_tag: { reasoning: reproducibilityBlock },
      },
      ...(includeReproducibilityEvidence
        ? {
            setup_items: [
              { id: "decoding", accepted_fields: ["generation_args.temperature"] },
              { id: "harness", accepted_fields: ["row.eval_library"] },
            ],
          }
        : {}),
      completeness: {
        overall: completenessBlock,
        by_tag: { reasoning: completenessBlock },
      },
      provenance: {
        overall: provenanceBlock,
        by_tag: { reasoning: provenanceBlock },
      },
      comparability: {
        overall: comparabilityBlock,
        by_tag: { reasoning: comparabilityBlock },
      },
      developers: [
        {
          developer: "OpenAI",
          route_id: "OpenAI",
          model_count: 1,
          benchmark_count: 1,
          evaluation_count: 1,
          popular_evals: [{ benchmark: "MMLU", model_count: 1 }],
        },
      ],
    })
  )

  await writeFile(
    path.join(snapshotDir, "hierarchy.json"),
    JSON.stringify({
      stats: {
        family_count: 1,
        composite_count: 0,
        standalone_benchmark_count: 1,
        single_benchmark_count: 1,
        slice_count: 0,
        metric_count: 1,
        metric_rows_scanned: 1,
      },
      families: [],
    })
  )
}

describe("Stage J view-layer backend", () => {
  it("reads a pinned snapshot through the v2 accessors", async () => {
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "eval-card-stage-j-"))
    const previousBackend = process.env.DATA_BACKEND
    const previousSnapshotUrl = process.env.SNAPSHOT_URL

    try {
      await writeSyntheticStageJSnapshot(snapshotDir)
      process.env.DATA_BACKEND = "v2"
      process.env.SNAPSHOT_URL = `file://${snapshotDir}`

      const dataBackend = await import("../lib/data-backend")
      const hfData = await import("../lib/hf-data")

      const [models, evalListData, modelSummary, evalSummary, developers, developerSummary, manifest, hierarchy, aggregates] =
        await Promise.all([
          dataBackend.getModelCardsLite(),
          dataBackend.getEvalListLiteData(),
          dataBackend.getModelSummaryById("openai%2Fgpt-5"),
          dataBackend.getEvalSummaryById("mmlu"),
          dataBackend.getDeveloperList(),
          dataBackend.getDeveloperSummaryById("OpenAI"),
          dataBackend.getBackendManifestData(),
          dataBackend.getEvalHierarchyData(),
          hfData.fetchCorpusAggregates(),
        ])

      expect(models[0]).toMatchObject({
        route_id: "openai%2Fgpt-5",
        model_name: "GPT 5",
        evaluations_count: 1,
      })
      expect(evalListData).toMatchObject({
        totalModels: 1,
        evals: [{ evaluation_id: "mmlu", evaluation_name: "MMLU", models_count: 1 }],
      })
      expect(modelSummary?.evaluations_by_tag.applied_reasoning).toHaveLength(1)
      expect(modelSummary?.evaluations_by_tag.applied_reasoning[0]).toMatchObject({
        source_record_url: "https://example.test/record.json",
        eee_record_url: "https://example.test/eee-record.json",
      })
      expect(modelSummary?.evaluations_by_tag.applied_reasoning[0]?.generation_config).toMatchObject({
        temperature: 0.2,
        top_p: 0.95,
        max_tokens: 512,
        stop_sequences: ["<END>"],
      })
      expect(evalSummary?.model_results[0]).toMatchObject({
        model_route_id: "openai%2Fgpt-5",
        score: 0.8,
        result: { metric_summary_id: "mmlu%3Aaccuracy", is_verified_evaluator: true },
      })
      expect(evalSummary?.benchmark_card_source_path).toBeNull()
      expect(evalSummary?.model_results[0]?.result.generation_config).toMatchObject({
        temperature: 0.2,
        top_p: 0.95,
        max_tokens: 512,
        stop_sequences: ["<END>"],
      })
      expect(developers[0]).toMatchObject({ developer: "OpenAI", route_id: "OpenAI" })
      expect(developerSummary?.models).toHaveLength(1)
      // One value from each JSON sidecar: each is read from a file:// snapshot
      // through its own accessor (manifest.json, hierarchy.json via the
      // adapter and cleaner, headline.json via the DATA_BACKEND=v2 switch).
      expect(manifest.model_count).toBe(1)
      expect(hierarchy.stats?.metric_rows_scanned).toBe(1)
      expect(aggregates?.completeness.overall).toMatchObject({ total_triples: 1 })
    } finally {
      if (previousBackend == null) {
        delete process.env.DATA_BACKEND
      } else {
        process.env.DATA_BACKEND = previousBackend
      }
      if (previousSnapshotUrl == null) {
        delete process.env.SNAPSHOT_URL
      } else {
        process.env.SNAPSHOT_URL = previousSnapshotUrl
      }
      await rm(snapshotDir, { recursive: true, force: true })
    }
  })
})

// Each test points the (module-cached) DuckDB connection at its own
// snapshot dir, so reset modules before importing the backend.
async function withSnapshot(
  options: {
    includeMergedView?: boolean
    includeCollections?: boolean
    includeTrajectories?: boolean
    includeCollectionContext?: boolean
    includeJudgeColumns?: boolean
    includeReproducibilityEvidence?: boolean
    includeMixedScaleSlice?: boolean
    includeBenchmarkCardSources?: boolean
    dropRawModelIds?: boolean
    leadMetric?: "derived" | "column"
    leadingNonPrimaryMetric?: boolean
  },
  run: (
    dataBackend: typeof import("../lib/data-backend"),
    snapshotDir: string,
  ) => Promise<void>,
) {
  const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "eval-card-merged-"))
  const previousBackend = process.env.DATA_BACKEND
  const previousSnapshotUrl = process.env.SNAPSHOT_URL

  try {
    await writeSyntheticStageJSnapshot(snapshotDir, options)
    vi.resetModules()
    process.env.DATA_BACKEND = "v2"
    process.env.SNAPSHOT_URL = `file://${snapshotDir}`
    const dataBackend = await import("../lib/data-backend")
    await run(dataBackend, snapshotDir)
  } finally {
    if (previousBackend == null) {
      delete process.env.DATA_BACKEND
    } else {
      process.env.DATA_BACKEND = previousBackend
    }
    if (previousSnapshotUrl == null) {
      delete process.env.SNAPSHOT_URL
    } else {
      process.env.SNAPSHOT_URL = previousSnapshotUrl
    }
    await rm(snapshotDir, { recursive: true, force: true })
  }
}

describe("merged benchmark accessor (merged-benchmark-view F1)", () => {
  it("keeps source paths with the selected card in lists, details, and merged pages", async () => {
    await withSnapshot({ includeBenchmarkCardSources: true }, async (dataBackend) => {
      const list = await dataBackend.getEvalListLiteData()
      expect(list.evals.find((row) => row.evaluation_id === "mmlu")?.benchmark_card_source_path)
        .toBe("cards/mmlu.json")
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(summary).toMatchObject({
        benchmark_card: { benchmark_details: { name: "MMLU" } },
        benchmark_card_source_path: "cards/mmlu.json",
      })
      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      expect(merged).toMatchObject({
        benchmark_card: { benchmark_details: { name: "Preferred MMLU" } },
        benchmark_card_source_path: "cards/preferred-mmlu.json",
      })
      expect(mergedSummaryToEvalSummary(merged!).benchmark_card_source_path)
        .toBe("cards/preferred-mmlu.json")
    })
  })

  it("returns the merged row with echo rows intact, sorted by score_canonical", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      expect(merged).toMatchObject({
        merged: true,
        evaluation_id: "mmlu",
        benchmark_id: "mmlu",
        display_name: "MMLU",
        grain: "benchmark",
        preferred_metric_id: "accuracy",
        preferred_from_registry: true,
        selected_metric_id: "accuracy",
        sources_count: 3,
        all_sources_count: 4,
        models_count: 3,
      })
      expect(merged!.metrics.map((m) => m.metric_id)).toEqual(["accuracy", "f1"])
      expect(merged!.best_result).toMatchObject({
        model_name: "Llama 4",
        score_canonical: 0.9,
        composite_slug: "src-a",
      })
      expect(merged!.results[0]).toMatchObject({
        source_record_url: "https://example.test/record.json",
        eee_record_url: "https://example.test/eee-record.json",
      })

      // Observation grain, canonical-score order, echoes NOT deduped:
      // two byte-identical Llama 4 rows from different sources survive.
      // The 0.64 / 0.62 pair is the unranked Grok group: this snapshot
      // marks no headline, and the derived rule keeps every row of a group
      // the producer never ranked rather than emptying it.
      expect(
        merged!.results.filter((r) => r.is_headline).map((r) => r.score_canonical),
      ).toEqual([0.9, 0.9, 0.85, 0.8, 0.64, 0.62])
      // gpt-5's unranked arm comes too, marked as no headline, in score
      // order with the rest.
      expect(merged!.results.map((r) => r.score_canonical)).toEqual([
        0.9, 0.9, 0.88, 0.85, 0.8, 0.64, 0.62,
      ])
      expect(merged!.results.find((r) => r.score_canonical === 0.88)!.is_headline).toBe(false)
      const echoes = merged!.results.filter((r) => r.model_info.name === "Llama 4")
      expect(echoes).toHaveLength(2)
      expect(new Set(echoes.map((r) => r.composite_slug))).toEqual(new Set(["src-a", "src-b"]))

      // Per-row scale conversion surfaces (85 raw -> 0.85 canonical).
      const grok = merged!.results.find((r) => r.model_info.name === "Grok 5")
      expect(grok).toMatchObject({
        score: 85,
        score_canonical: 0.85,
        scale_conversion: "div100",
        composite_slug: "src-a",
      })
    })
  })

  it("narrows results when a non-default metric is selected", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const f1 = await dataBackend.getMergedBenchmarkSummary("mmlu", "f1")
      expect(f1).toMatchObject({ selected_metric_id: "f1", preferred_metric_id: "accuracy" })
      expect(f1!.results).toHaveLength(1)
      expect(f1!.results[0]).toMatchObject({
        score: 0.7,
        composite_slug: "src-a",
      })

      // Unknown metric ids fall back to the page default.
      const unknown = await dataBackend.getMergedBenchmarkSummary("mmlu", "does-not-exist")
      expect(unknown!.selected_metric_id).toBe("accuracy")
      // Four ranked readings plus the unranked Grok pair as headline
      // readings, and gpt-5's unranked arm, which is no headline because
      // its group IS ranked elsewhere.
      expect(unknown!.results).toHaveLength(7)
      expect(unknown!.results.filter((r) => r.is_headline)).toHaveLength(6)
    })
  })

  it("serves slice-grain pages from the first slice by default", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const sliceGrain = await dataBackend.getMergedBenchmarkSummary("mt-bench")
      expect(sliceGrain).toMatchObject({
        grain: "slice",
        selected_slice_id: "mt-bench-turn1",
      })
      expect(sliceGrain!.slices?.map((s) => s.slice_id)).toEqual([
        "mt-bench-turn1",
        "mt-bench-turn2",
      ])
      expect(sliceGrain!.results).toHaveLength(1)
      expect(sliceGrain!.results[0]).toMatchObject({
        composite_slug: "src-c",
        score: 8.1,
        scale_conversion: "no_bounds",
      })
    })
  })

  it("recomputes best_result once a mixed-scale pool is put on one scale", async () => {
    await withSnapshot({ includeMixedScaleSlice: true }, async (dataBackend) => {
      const merged = await dataBackend.getMergedBenchmarkSummary("mt-bench", undefined, "mt-bench-turn2")
      // The fraction source leads once both are percent; ranked as
      // published, 62 would have beaten 0.71.
      expect(merged!.results.map((r) => [r.composite_slug, r.score, r.score_canonical])).toEqual([
        ["src-e", 0.71, 71],
        ["src-c", 62, 62],
      ])
      expect(merged!.results[0].scale_harmonized).toBe("mul100")
      expect(merged!.best_result).toEqual({
        model_name: "Grok 5",
        model_key: "xai/grok-5",
        score: 0.71,
        score_canonical: 71,
        composite_slug: "src-e",
        evaluation_id: "src-e%2Fmt-bench-turn2",
      })

      // A pool on one scale keeps the producer's best_result.
      const untouched = await dataBackend.getMergedBenchmarkSummary("mt-bench")
      expect(untouched!.best_result).toMatchObject({ model_name: "Llama 4", score_canonical: 8.1 })
    })
  })

  it("tolerates snapshots without merged_evals_view: connects, accessor returns null", async () => {
    await withSnapshot({ includeMergedView: false }, async (dataBackend) => {
      // The connection still initialises and existing accessors work.
      const evalSummary = await dataBackend.getEvalSummaryById("mmlu")
      // The ranked gpt-5 row, its unranked arm, and the unranked Grok pair
      // — the benchmark page shows them all and marks which are headline.
      expect(evalSummary?.model_results).toHaveLength(4)

      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      expect(merged).toBeNull()
    })
  })
})

describe("collection surfaces (collection-benchmark-page spec)", () => {
  it("attaches the curated collection + compute axis on the study page only", async () => {
    await withSnapshot({ includeCollections: true }, async (dataBackend) => {
      const study = await dataBackend.getEvalSummaryById("study%2Fbench")
      expect(study?.collection).toMatchObject({
        collection_id: "uk-study",
        display_name: "Synthetic Inference Study",
        curated: true,
        has_trajectories: true,
        outcome_type: undefined,
        compute_axis: { key: "token_limit", label: "token budget (limit)" },
      })
      // Protocol fields flow through onto the study rows.
      expect(study?.model_results.some((r) => r.protocol_condition != null)).toBe(true)

      // Ordinary pages carry a collection_id too (every submission
      // channel has one) but their entry is uncurated → no attachment.
      const plain = await dataBackend.getEvalSummaryById("mmlu")
      expect(plain?.collection).toBeUndefined()
    })
  })

  it("attaches source_options with the merged target when a merged page exists", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(summary?.source_options).toMatchObject({ merged_evaluation_id: "mmlu" })
      expect(
        summary?.source_options?.sources.map((s) => s.evaluation_id),
      ).toContain("mmlu")
    })
  })

  it("omits source_options for single-source benchmarks with no merged page", async () => {
    await withSnapshot({ includeMergedView: false }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      // One sibling and no merged page → never render a switcher that
      // could navigate to a nonexistent merged page.
      expect(summary?.source_options).toBeUndefined()
    })
  })

  it("keeps pre-collections snapshots byte-compatible: no attachment, no trajectories", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(summary?.collection).toBeUndefined()
      expect(await dataBackend.getEvalTrajectories("mmlu")).toBeNull()
    })
  })

  it("serves shaped trajectory panels through the full resolution chain", async () => {
    await withSnapshot({ includeCollections: true }, async (dataBackend) => {
      const payload = await dataBackend.getEvalTrajectories("study%2Fbench")
      expect(payload).not.toBeNull()
      expect(payload).toMatchObject({
        evaluation_id: "study%2Fbench",
        benchmark_id: "bench-x",
        collection_id: "uk-study",
        outcome_type: "binary",
        task_count: 5,
      })
      // Canonical model identity via raw_model_ids membership (dated
      // trajectory id → the page's canonical model_key).
      expect(payload!.models).toEqual([
        {
          key: "openai/gpt-5",
          label: "GPT 5",
          releaseDate: expect.stringContaining("2026-01-01"),
          unmatched: false,
        },
      ])
      expect(payload!.conditions).toEqual(["none", "answer_feedback"])

      // R2a: solve events only (the cheap correct tool_calls attempt on
      // t1 never lowers the step; t3 is correct-but-censored).
      const curve = payload!.tokens_to_success?.curves[0]
      expect(curve).toMatchObject({
        modelKey: "openai/gpt-5",
        attemptedTasks: 5,
        solvedTasks: 2,
        censoredTasks: 3,
        censorTokens: 2500000,
      })
      expect(curve?.steps).toEqual([
        { tokens: 1000, rate: 0.2 },
        { tokens: 4000, rate: 0.4 },
      ])

      // R2b: bins are SHARED across condition panels and pooled across
      // both conditions for the difficulty axis, so t3 (unscored under
      // no feedback, scored under oracle) still gets a bin — all five
      // tasks bin, hardest (t5: both conditions failed) first.
      const nonePanel = payload!.reliability.find((p) => p.condition === "none")
      const oraclePanel = payload!.reliability.find((p) => p.condition === "answer_feedback")
      expect(nonePanel?.bins.reduce((acc, b) => acc + b.taskCount, 0)).toBe(5)
      expect(nonePanel?.bins[0].taskIds).toEqual(["t5"])
      expect(oraclePanel?.bins).toEqual(nonePanel?.bins)

      // R2c: the termination partition sums to the run count, the
      // correct-submission row is withheld outside oracle feedback, and
      // the separate outcome line excludes the NULL outcome from its
      // denominator (4 scored of 5 runs, 2 correct) — never counted
      // incorrect.
      const noneTermination = payload!.termination.find((t) => t.condition === "none")
      expect(noneTermination).toMatchObject({
        runCount: 5,
        endedOnCorrectSubmission: null,
        repetitionGuard: { n: 1, denominator: 5 },
        budgetExhausted: { n: 1, denominator: 5 },
        otherEndings: { n: 3, denominator: 5 },
        reachedCorrectAnswer: { n: 2, denominator: 4 },
      })
      const oracleTermination = payload!.termination.find(
        (t) => t.condition === "answer_feedback",
      )
      expect(oracleTermination?.endedOnCorrectSubmission).toEqual({ n: 2, denominator: 6 })
    })
  })

  it("attaches the scaffold-context payload from the collection_context sidecar", async () => {
    await withSnapshot(
      { includeCollections: true, includeCollectionContext: true },
      async (dataBackend) => {
        const study = await dataBackend.getEvalSummaryById("study%2Fbench")
        const context = study?.collection?.context
        expect(context).not.toBeNull()
        expect(context).toMatchObject({
          harvestedAt: "2026-05-03T00:00:00Z",
          officialTaskCount: 10,
          contextSourceDisplay: "Agg Board, Synthetic Board",
          contextSources: [
            { id: "agg-board", display_name: "Agg Board" },
            { id: "synthetic-board", display_name: "Synthetic Board" },
          ],
          modelsWithoutContext: ["Llama 4"],
          modelsWithoutAssisted: [],
          collectionLabel: "Synthetic Inference Study",
          hiddenTotal: 0,
        })
        expect(context!.models).toHaveLength(1)
        expect(context!.models[0]).toMatchObject({
          key: "openai/gpt-5",
          displayName: "GPT 5",
          score: 0.4,
          scoreSe: 0.045,
          nTasks: 9,
          attemptsMin: 2,
          attemptsMax: 4,
          hiddenCount: 0,
          // The sidecar shows the 2M no-feedback condition; the page's
          // best-scoring no-feedback row is the 5M one at 0.5.
          conditionDiffersFromBestScoring: true,
          assisted: {
            score: 0.55,
            scoreSe: 0.05,
            nTasks: 9,
            protocolCondition: '{"feedback":"answer_feedback","token_limit":2000000}',
          },
        })
        expect(context!.models[0].points.map((p) => p.scaffold)).toEqual([
          "Codex CLI",
          null,
          "OpenHands",
          "Terminus 2",
        ])
        expect(context!.models[0].points[1]).toMatchObject({
          scaffold: null,
          source: "Agg Board",
          score: 0.47,
          scoreSe: null,
        })

        // Ordinary pages never reach the builder at all — no attachment.
        expect((await dataBackend.getEvalSummaryById("mmlu"))?.collection).toBeUndefined()
      },
    )
  })

  it("leaves the context null when the snapshot carries no collection_context sidecar", async () => {
    await withSnapshot({ includeCollections: true }, async (dataBackend) => {
      const study = await dataBackend.getEvalSummaryById("study%2Fbench")
      // The collection attachment is unaffected; only the Context view is
      // absent, so the page renders exactly as it did before the feature.
      expect(study?.collection?.collection_id).toBe("uk-study")
      expect(study?.collection?.compute_axis).toMatchObject({ key: "token_limit" })
      expect(study?.collection?.context).toBeNull()
    })
  })

  it("returns clean absence when the trajectory table is missing", async () => {
    await withSnapshot(
      { includeCollections: true, includeTrajectories: false },
      async (dataBackend) => {
        // The attachment (sidecar-driven) still works; the panels don't.
        const study = await dataBackend.getEvalSummaryById("study%2Fbench")
        expect(study?.collection?.collection_id).toBe("uk-study")
        expect(await dataBackend.getEvalTrajectories("study%2Fbench")).toBeNull()
      },
    )
  })
})


describe("setup-item evidence for one result row", () => {
  it("looks a row up by the result_row and snapshot its page carries", async () => {
    await withSnapshot({ includeReproducibilityEvidence: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const row = summary!.model_results.find((r) => r.model_route_id === "openai%2Fgpt-5")!
      expect(Number.isInteger(row.result_row)).toBe(true)
      expect(summary!.snapshot_id).toBeTruthy()

      const evidence = await dataBackend.getEvalRowReproducibility(row.result_row!, summary!.snapshot_id!)
      expect(evidence!.evidence.find((entry) => entry.item === "harness")).toEqual({
        item: "harness",
        field: "row.eval_library",
        value: '"openai-evals"',
      })
      expect(evidence!.accepted_fields).toEqual({
        decoding: ["generation_args.temperature"],
        harness: ["row.eval_library"],
      })
      expect(await dataBackend.getEvalRowReproducibility(1_000_000, summary!.snapshot_id!)).toBeNull()
    })
  })

  it("refuses a row id from a page built on another snapshot", async () => {
    await withSnapshot({ includeReproducibilityEvidence: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const row = summary!.model_results[0]
      expect(await dataBackend.getEvalRowReproducibility(row.result_row!, "2020-01-01 00:00:00")).toBeNull()
    })
  })

  it("gives a merged row the same result_row, the snapshot and its setup-item reading", async () => {
    await withSnapshot({ includeReproducibilityEvidence: true }, async (dataBackend) => {
      const source = await dataBackend.getEvalSummaryById("mmlu")
      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      const sourceRow = source!.model_results.find((r) => r.model_route_id === "openai%2Fgpt-5")
      const mergedRow = merged!.results.find(
        (r) => r.model_route_id === "openai%2Fgpt-5" && r.evaluation_id === "mmlu" && r.is_headline,
      )
      expect(merged!.snapshot_id).toBe(source!.snapshot_id)
      expect(mergedRow!.result_row).toBe(sourceRow!.result_row)
      expect(mergedRow!.item_states).toBe("muuduuuu")
    })
  })

  it("returns nothing on a snapshot without the evidence column", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const row = summary!.model_results[0]
      expect(await dataBackend.getEvalRowReproducibility(row.result_row!, summary!.snapshot_id!)).toBeNull()
    })
  })
})

describe("judge conditions and headline rows", () => {
  it("keeps the judge rows on the benchmark page and projects their identity columns", async () => {
    await withSnapshot({ includeJudgeColumns: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const gpt5 = summary!.model_results.filter((r) => r.model_route_id === "openai%2Fgpt-5")
      // One headline (the three-judge mean) plus the three single-judge
      // readings — the page shows them all, the backend ranks one.
      expect(gpt5).toHaveLength(4)
      const headline = gpt5.filter((r) => r.is_headline !== false)
      expect(headline).toHaveLength(1)
      expect(headline[0]).toMatchObject({
        score: 0.8,
        score_published: 0.8,
        metric_source_label: "score",
        comparability_status: "ok",
      })
      expect(JSON.parse(headline[0].judge_condition as string).judges).toHaveLength(3)

      // metric_source_label is the SOURCE's own channel name; the metric
      // identity stays the view's (renamed) metric_id.
      const byJudge = new Map(
        gpt5
          .filter((r) => r.is_headline === false)
          .map((r) => [r.metric_source_label, r]),
      )
      expect([...byJudge.keys()].sort()).toEqual(["claude_score", "gpt_score", "llama_score"])
      expect(byJudge.get("gpt_score")).toMatchObject({ score: 0.82, comparability_status: "ok" })
      expect(byJudge.get("gpt_score")!.result.metric_key).toBe("accuracy")
      // A group that mixed scales was never assessed — status, not a
      // FALSE boolean.
      expect(byJudge.get("claude_score")!.comparability_status).toBe("mixed_scale")
    })
  })

  it("resolves judge display names from models_view, including judges with no row on the page", async () => {
    await withSnapshot({ includeJudgeColumns: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(summary!.judge_display_names).toEqual({
        "openai/gpt-4o": "GPT-4o",
        // Named by a dated id that folded into the survivor, and not a
        // model on this page at all — resolved through raw_model_ids.
        "anthropic/claude-3-5-sonnet-20241022": "Claude 3.5 Sonnet",
        // meta/llama-4 has no models_view row, so it is absent and the
        // label falls back to the raw id.
      })
    })
  })

  it("degrades to raw judge ids when models_view carries no raw_model_ids", async () => {
    await withSnapshot(
      { includeJudgeColumns: true, dropRawModelIds: true },
      async (dataBackend) => {
        const summary = await dataBackend.getEvalSummaryById("mmlu")
        // The lookup costs the names, never the page: the rows are all
        // still here and the labels fall back to the raw ids.
        expect(summary!.judge_display_names).toBeUndefined()
        expect(summary!.model_results).toHaveLength(4)
      },
    )
  })

  it("serves headline rows only to the model page, and marks the merged page's other readings", async () => {
    await withSnapshot({ includeJudgeColumns: true }, async (dataBackend) => {
      const model = await dataBackend.getModelSummaryById("openai%2Fgpt-5")
      const modelRows = model!.evaluations_by_tag.applied_reasoning
      expect(modelRows).toHaveLength(1)
      expect(modelRows[0]?.evaluation_results[0]?.score_details?.score).toBe(0.8)

      // The merged pool is one observation per (model, source); three
      // judge readings of one model are not three observations. The other
      // two come marked as no headline, so the page can list them under
      // the model and count neither.
      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      expect(
        merged!.results.filter((r) => r.is_headline).map((r) => r.score_canonical),
      ).toEqual([0.9, 0.9, 0.85, 0.8])
      expect(
        merged!.results.filter((r) => r.is_headline === false).map((r) => r.score_canonical),
      ).toEqual([0.82, 0.79, 0.77])
    })
  })

  it("normalises the producer's annotation struct into the shape the badges read", async () => {
    await withSnapshot({ includeJudgeColumns: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const gpt5 = summary!.model_results.filter((r) => r.model_route_id === "openai%2Fgpt-5")
      const headline = gpt5.find((r) => r.is_headline !== false)!
      const annotations = headline.result.evalcards!.annotations!

      // The warehouse struct calls the verdict has_divergence and its
      // numbers magnitude / threshold / basis / differing_fields. Every one
      // of them reaches the client under the name the badges read.
      expect(annotations.variant_divergence).toMatchObject({
        has_variant_divergence: false,
        divergence_magnitude: 0.0333,
        threshold_used: 0.05,
        threshold_basis: "proportion",
      })
      expect(annotations.variant_divergence!.differing_setup_fields[0]).toMatchObject({
        field: "temperature",
      })
      expect(annotations.cross_party_divergence).toMatchObject({
        has_cross_party_divergence: false,
        organization_count: 2,
      })
      expect(annotations.comparability_status).toBe("ok")
      // Assessed and clean — the row must not claim it was never checked.
      expect(isNotAssessable(annotations, headline.comparability_status)).toBe(false)

      // The mixed-scale judge row: the group was never assessed, so both
      // verdicts are NULL and the status says why.
      const claude = gpt5.find((r) => r.metric_source_label === "claude_score")!
      const claudeAnnotations = claude.result.evalcards!.annotations!
      expect(claudeAnnotations.variant_divergence!.has_variant_divergence).toBeNull()
      expect(claudeAnnotations.cross_party_divergence!.has_cross_party_divergence).toBeNull()
      expect(isNotAssessable(claudeAnnotations, claude.comparability_status)).toBe(true)
    })
  })

  it("reads the flat verdict on a pre-judge snapshot rather than calling every row not assessable", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const annotations = summary!.model_results[0].result.evalcards!.annotations!
      // That snapshot's struct carries no verdict at all; the flat column
      // is the only place it lives, and it says FALSE.
      expect(annotations.variant_divergence).toMatchObject({
        has_variant_divergence: false,
        divergence_magnitude: 0.0333,
      })
      expect(annotations.cross_party_divergence!.has_cross_party_divergence).toBe(false)
      expect(annotations.comparability_status).toBeUndefined()
      expect(isNotAssessable(annotations, summary!.model_results[0].comparability_status)).toBe(
        false,
      )
    })
  })

  it("builds the fallback leaderboard from headline rows only", async () => {
    await withSnapshot({ includeJudgeColumns: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      // The page itself shows 4 rows for GPT-5; the leaderboard the embed
      // board re-ranks and the distribution series reads must see 1.
      expect(summary!.model_results).toHaveLength(4)
      expect(summary!.leaderboard_rows).toHaveLength(1)
      expect(Object.values(summary!.leaderboard_rows![0].values)).toEqual([0.8])
    })
  })

  it("puts the primary metric's readings under its own column when it is not the first", async () => {
    await withSnapshot({ includeJudgeColumns: true, leadingNonPrimaryMetric: true }, async (dataBackend) => {
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(summary!.leaderboard_metrics![0].column_key).toBe("root:error-rate")
      // Accuracy readings, never filed under the lower-is-better error rate.
      expect(summary!.leaderboard_rows![0].values).toEqual({ "root:accuracy": 0.8 })
    })
  })

    it("carries score_published and the judge name map onto merged rows", async () => {
    await withSnapshot({ includeJudgeColumns: true }, async (dataBackend) => {
      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      expect(merged!.results.every((r) => typeof r.score_published === "number")).toBe(true)
      expect(merged!.judge_display_names).toMatchObject({ "openai/gpt-4o": "GPT-4o" })
    })
  })

  it("fails closed when the capability probe cannot read the view", async () => {
    // A probe that errors must not read as "legacy snapshot" — that
    // silently drops the headline predicate and serves every judge arm as
    // a separate result. Only the DESCRIBE fails here; every other query
    // on the connection still works, which is exactly the transient blip
    // the old catch-and-return-empty swallowed.
    const snapshotDir = await mkdtemp(path.join(os.tmpdir(), "eval-card-probe-"))
    const previousBackend = process.env.DATA_BACKEND
    const previousSnapshotUrl = process.env.SNAPSHOT_URL
    try {
      await writeSyntheticStageJSnapshot(snapshotDir, { includeJudgeColumns: true })
      vi.resetModules()
      process.env.DATA_BACKEND = "v2"
      process.env.SNAPSHOT_URL = `file://${snapshotDir}`
      const duckdb = await import("../lib/duckdb")
      const realGetConnection = duckdb.getConnection
      vi.doMock("../lib/duckdb", async () => ({
        ...duckdb,
        getConnection: async () => {
          const connection = await realGetConnection()
          return new Proxy(connection, {
            get(target, prop, receiver) {
              if (prop === "runAndRead") {
                return async (sql: string, ...rest: unknown[]) => {
                  if (String(sql).startsWith("DESCRIBE eval_results_view")) {
                    throw new Error("connection blip")
                  }
                  return (target as never as { runAndRead: (...a: unknown[]) => unknown })
                    .runAndRead(sql, ...rest)
                }
              }
              const value = Reflect.get(target, prop, receiver)
              return typeof value === "function" ? value.bind(target) : value
            },
          })
        },
      }))
      const dataBackend = await import("../lib/data-backend")
      await expect(dataBackend.getEvalSummaryById("mmlu")).rejects.toThrow(
        /capability probe failed/,
      )
    } finally {
      vi.doUnmock("../lib/duckdb")
      vi.resetModules()
      if (previousBackend == null) delete process.env.DATA_BACKEND
      else process.env.DATA_BACKEND = previousBackend
      if (previousSnapshotUrl == null) delete process.env.SNAPSHOT_URL
      else process.env.SNAPSHOT_URL = previousSnapshotUrl
      await rm(snapshotDir, { recursive: true, force: true })
    }
  })

  it("synthesises the judge columns on an older snapshot instead of binder-erroring", async () => {
    await withSnapshot({}, async (dataBackend) => {
      // Every accessor that splices the capability object must still run:
      // the projection falls back to NULL aliases and no is_headline
      // predicate is emitted at all.
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(summary!.model_results).toHaveLength(4)
      const ranked = summary!.model_results.find((r) => r.score === 0.8)!
      expect(ranked).toMatchObject({
        judge_condition: undefined,
        metric_source_label: undefined,
        comparability_status: undefined,
      })
      // The headline is DERIVED from the ranking, not aliased TRUE: gpt-5's
      // group holds a ranked row and an unranked arm, so only the ranked
      // row is the model's summary reading.
      expect(ranked.is_headline).toBe(true)
      expect(ranked.score_published).toBe(0.8)
      expect(
        summary!.model_results.find((r) => r.score === 0.88)!.is_headline,
      ).toBe(false)
      // Grok's group is ranked nowhere at all, so both of its rows stay —
      // the rule must not empty a page the producer never ranked.
      const grok = summary!.model_results.filter(
        (r) => r.model_route_id === "xai%2Fgrok-5",
      )
      expect(grok.map((r) => r.score).sort()).toEqual([0.62, 0.64])
      expect(grok.every((r) => r.is_headline === true)).toBe(true)

      const model = await dataBackend.getModelSummaryById("openai%2Fgpt-5")
      expect(model!.evaluations_by_tag.applied_reasoning).toHaveLength(1)
      const merged = await dataBackend.getMergedBenchmarkSummary("mmlu")
      // The unranked gpt-5 arm is no headline, so it stays out of the
      // one-row-per-model pools; the two unranked grok rows are headline,
      // because nothing ranked them either.
      expect(merged!.results).toHaveLength(7)
      expect(merged!.results.filter((r) => r.is_headline === false).map((r) => r.score)).toEqual([0.88])
    })
  })
})

describe("model page lead metric", () => {
  type Summary = ModelEvaluationSummary

  // [eval, metric, leads the row, position, total] per reading.
  function readings(model: Summary) {
    return model.evaluations_by_tag.applied_reasoning
      .map((evaluation) => {
        const result = evaluation.evaluation_results[0]
        return [
          evaluation.eval_summary_id,
          result.metric_key,
          result.is_lead_metric,
          result.position,
          result.total,
        ]
      })
      .sort((a, b) => `${a[0]} ${a[1]}`.localeCompare(`${b[0]} ${b[1]}`))
  }

  // The Summary view's text for the model, as a reader sees it.
  function summaryText(model: Summary) {
    const entries = Object.entries(model.evaluations_by_tag).flatMap(([tag, evaluations]) =>
      evaluations.flatMap((evaluation) =>
        evaluation.evaluation_results.map((result) => ({ evaluation, result, category: tag as EvalTag })),
      ),
    )
    return renderToStaticMarkup(
      createElement(SummaryMetricsList, {
        groups: buildBenchmarkGroups(entries, undefined),
        hierarchyIndex: null,
        sourcePrefixFamily: new Map(),
      }),
    )
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|\u00a0/g, " ")
      .replace(/\s+/g, " ")
  }

  it("derives the lead reading on a snapshot without is_lead_metric", async () => {
    await withSnapshot({ leadMetric: "derived" }, async (dataBackend) => {
      const model = (await dataBackend.getModelSummaryById("openai%2Fgpt-5"))!

      expect(readings(model)).toEqual([
        // The eval's primary metric leads, though F1 ranks more models.
        ["mmlu", "accuracy", true, 1, 1],
        ["mmlu", "f1", false, 2, 9],
        // No reading on the primary: the metric ranking the most models
        // leads, the tie going to the first metric id.
        ["src-l%2Fbbq", "bleu", true, 1, 9],
        ["src-l%2Fbbq", "chrf", false, undefined, undefined],
        ["src-l%2Fbbq", "exact-match", false, 4, 9],
        ["src-l%2Fbbq", "f1", false, 2, 5],
      ])

      const text = summaryText(model)
      expect(text).toContain("Bbq Applied reasoning ↑ Higher is better · BLEU rank 1 of 9 33.0% ")
      expect(text).toContain("MMLU Applied reasoning ↑ Higher is better · Accuracy rank 1 of 1 80.0% ")
    })
  })

  it("takes the pipeline's is_lead_metric over the derived rule when the snapshot has it", async () => {
    await withSnapshot({ leadMetric: "column", includeJudgeColumns: true }, async (dataBackend) => {
      const model = (await dataBackend.getModelSummaryById("openai%2Fgpt-5"))!

      expect(readings(model).filter((reading) => reading[2])).toEqual([
        ["mmlu", "accuracy", true, 1, 1],
        ["src-l%2Fbbq", "f1", true, 2, 5],
      ])
      expect(summaryText(model)).toContain("Bbq Applied reasoning ↑ Higher is better · F1 rank 2 of 5 61.0% ")
    })
  })
})

describe("folded model id resolution (preflight bug A)", () => {
  // The browser page path re-encodes the decoded Next.js path param before
  // fetching, so `getModelSummaryById` receives the id still percent-ENCODED.
  // `route_id` is stored encoded, so the primary lookup is fine; the
  // `raw_model_ids` fallback is not, because those store plain spellings.
  // Matching the encoded form there 404'd every fold the baked redirect map
  // did not already cover (239 of 2,392 folded URLs on the live snapshot).
  const FOLDED = "openai/GPT-5-Folded-2025-08-07"

  it("resolves a folded raw id sent in the ENCODED form the page path produces", async () => {
    await withSnapshot({}, async (dataBackend) => {
      const summary = await dataBackend.getModelSummaryById(encodeURIComponent(FOLDED))
      expect(summary).not.toBeNull()
      expect(summary?.model_info?.id).toBe("openai/gpt-5")
    })
  })

  it("still resolves the plain and case-shifted forms, and the canonical route id", async () => {
    await withSnapshot({}, async (dataBackend) => {
      // Plain id: what a direct API caller sends (worked before the fix).
      expect(await dataBackend.getModelSummaryById(FOLDED)).not.toBeNull()
      // raw_model_ids preserve HF casing, so the match stays case-insensitive
      // in the decoded domain too.
      expect(
        await dataBackend.getModelSummaryById(encodeURIComponent(FOLDED.toLowerCase())),
      ).not.toBeNull()
      // The primary encoded route_id lookup is untouched.
      expect(await dataBackend.getModelSummaryById("openai%2Fgpt-5")).not.toBeNull()
    })
  })

  it("still returns null for an id no row and no raw_model_ids entry backs", async () => {
    await withSnapshot({}, async (dataBackend) => {
      expect(await dataBackend.getModelSummaryById("openai%2Fnot-a-model")).toBeNull()
    })
  })
})

// Rewrites one table of a written snapshot before the first read loads it.
async function rewriteParquet(snapshotDir: string, file: string, select: string) {
  const target = path.join(snapshotDir, file)
  const connection = await DuckDBConnection.create()
  await connection.run(`CREATE TABLE t AS SELECT * FROM read_parquet(${sqlString(target)})`)
  await copyParquet(connection, select, target)
}

describe("developer addresses", () => {
  // Three developers. Before the backend read namespaces through the
  // registry, `bfl` and `meta-llama` were developers of their own; the
  // snapshot now lists them as `aliases` of the developer they read as.
  async function writeDevelopers(snapshotDir: string, aliases: Record<string, string[]> | null) {
    await rewriteParquet(
      snapshotDir,
      "models_view.parquet",
      `SELECT * FROM t
       UNION ALL BY NAME
       SELECT * REPLACE ('bfl/flux-1' AS model_key, 'bfl/flux-1' AS model_id, 'bfl/flux-1' AS id,
         'bfl%2Fflux-1' AS route_id, 'FLUX.1' AS model_name, 'Black Forest Labs' AS developer) FROM t
       UNION ALL BY NAME
       SELECT * REPLACE ('meta-llama/llama-4' AS model_key, 'meta-llama/llama-4' AS model_id,
         'meta-llama/llama-4' AS id, 'meta-llama%2Fllama-4' AS route_id, 'Llama 4' AS model_name,
         'Meta' AS developer) FROM t`,
    )
    const entry = (developer: string, route_id: string) => ({
      developer,
      route_id,
      model_count: 1,
      benchmark_count: 1,
      evaluation_count: 1,
      popular_evals: [],
      ...(aliases ? { aliases: aliases[developer] ?? [] } : {}),
    })
    const headlinePath = path.join(snapshotDir, "headline.json")
    const headline = JSON.parse(await readFile(headlinePath, "utf8"))
    headline.developers = [
      entry("OpenAI", "OpenAI"),
      entry("Black Forest Labs", "Black%20Forest%20Labs"),
      entry("Meta", "Meta"),
    ]
    await writeFile(headlinePath, JSON.stringify(headline))
  }

  const opened = async (
    dataBackend: typeof import("../lib/data-backend"),
    routeId: string,
  ) => {
    const summary = await dataBackend.getDeveloperSummaryById(routeId)
    return summary && { developer: summary.developer, models: summary.models.map((m) => m.model_name) }
  }

  it("opens an old developer address through the entry's aliases", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await writeDevelopers(snapshotDir, {
        "Black Forest Labs": ["Black Forest", "bfl"],
        Meta: ["meta-llama"],
      })
      expect(await opened(dataBackend, "bfl")).toEqual({ developer: "Black Forest Labs", models: ["FLUX.1"] })
      expect(await opened(dataBackend, "meta-llama")).toEqual({ developer: "Meta", models: ["Llama 4"] })
      // The address is the alias percent-encoded as a route_id is.
      expect(await opened(dataBackend, "Black%20Forest")).toEqual({
        developer: "Black Forest Labs",
        models: ["FLUX.1"],
      })
      expect(await opened(dataBackend, "Black%20Forest%20Labs")).toEqual({
        developer: "Black Forest Labs",
        models: ["FLUX.1"],
      })
    })
  })

  it("never lets an alias stand in for another developer's route_id", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await writeDevelopers(snapshotDir, { Meta: ["OpenAI", "meta-llama"] })
      expect(await opened(dataBackend, "OpenAI")).toEqual({ developer: "OpenAI", models: ["GPT 5"] })
    })
  })

  it("opens nothing for an address the snapshot does not list", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await writeDevelopers(snapshotDir, { Meta: ["meta-llama"] })
      expect(await opened(dataBackend, "facebook")).toBeNull()
      expect(await opened(dataBackend, "meta")).toBeNull()
      expect(await opened(dataBackend, "bfl")).toBeNull()
    })
  })

  it("opens only route ids on a snapshot that predates aliases", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await writeDevelopers(snapshotDir, null)
      expect(await opened(dataBackend, "OpenAI")).toEqual({ developer: "OpenAI", models: ["GPT 5"] })
      expect(await opened(dataBackend, "Black%20Forest%20Labs")).toEqual({
        developer: "Black Forest Labs",
        models: ["FLUX.1"],
      })
      expect(await opened(dataBackend, "meta-llama")).toBeNull()
      expect(await opened(dataBackend, "bfl")).toBeNull()
    })
  })
})

describe("pooled readings' models", () => {
  const component = (fields: string) => `struct_pack(
    evaluation_id := 'mmlu/openai_gpt-5-2025-08-07/1', composite_slug := 'openai',
    composite_display_name := 'OpenAI', score := 0.8::DOUBLE, source_name := 'OpenAI'${fields})`

  it("carries each reading's model, platform and nulls as the snapshot states them", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await rewriteParquet(
        snapshotDir,
        "eval_results_view.parquet",
        `SELECT * REPLACE ([
           ${component(`, model_id := 'openai/gpt-5-2025-08-07', model_display_name := 'GPT-5 (2025-08-07)',
             model_raw := 'openai/gpt-5-2025-08-07', inference_platform := NULL::VARCHAR`)},
           ${component(`, model_id := NULL::VARCHAR, model_display_name := NULL::VARCHAR,
             model_raw := 'gpt5-preview', inference_platform := 'azure'`)}
         ] AS aggregate_components) FROM t`,
      )
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      expect(
        summary!.model_results[0].aggregate_components!.map(
          ({ model_id, model_display_name, model_raw, inference_platform }) => ({
            model_id,
            model_display_name,
            model_raw,
            inference_platform,
          }),
        ),
      ).toEqual([
        {
          model_id: "openai/gpt-5-2025-08-07",
          model_display_name: "GPT-5 (2025-08-07)",
          model_raw: "openai/gpt-5-2025-08-07",
          inference_platform: null,
        },
        { model_id: null, model_display_name: null, model_raw: "gpt5-preview", inference_platform: "azure" },
      ])
    })
  })

  it("has no model fields on a snapshot that predates them", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await rewriteParquet(
        snapshotDir,
        "eval_results_view.parquet",
        `SELECT * REPLACE ([${component("")}, ${component("")}] AS aggregate_components) FROM t`,
      )
      const summary = await dataBackend.getEvalSummaryById("mmlu")
      const components = summary!.model_results[0].aggregate_components!
      expect(components).toHaveLength(2)
      for (const c of components) {
        expect(c).not.toHaveProperty("model_id")
        expect(c).not.toHaveProperty("model_raw")
      }
    })
  })
})

describe("pivotMultiMetricLeaderboardRows — atomic replacement metadata", () => {
  it("clears stale verified, comparability, and judge metadata when a winning reading replaces a previous one", async () => {
    const { pivotMultiMetricLeaderboardRows } = await import("@/lib/view-data")
    const baseModel = {
      model_info: { id: "org/m1", name: "Model 1", developer: "Org" },
      model_route_id: "org%2Fm1",
      evaluation_timestamp: "2026-05-01T00:00:00Z",
      source_metadata: {
        source_name: "OpenEval",
        source_type: "leaderboard",
        source_organization_name: "OpenEval",
        evaluator_relationship: "third_party",
      },
      source_data: { dataset_name: "HarmBench" },
    }
    const assistedVerified = {
      ...baseModel,
      score: 0.95,
      score_details: { score: 0.95 },
      is_headline: true,
      protocol_condition: JSON.stringify({ feedback: "answer_feedback" }),
      judge_condition: "judge-a",
      result: {
        evaluation_name: "HarmBench",
        evaluation_timestamp: "2026-05-01T00:00:00Z",
        metric_config: { lower_is_better: false, score_type: "continuous" },
        score_details: { score: 0.95 },
        is_verified_evaluator: true,
      },
    }
    const cleanUnverified = {
      ...baseModel,
      score: 0.81,
      score_details: { score: 0.81 },
      is_headline: true,
      protocol_condition: undefined,
      judge_condition: undefined,
      result: {
        evaluation_name: "HarmBench",
        evaluation_timestamp: "2026-05-01T00:00:00Z",
        metric_config: { lower_is_better: false, score_type: "continuous" },
        score_details: { score: 0.81 },
        is_verified_evaluator: false,
      },
    }
    const altJudge = {
      ...baseModel,
      score: 0.77,
      score_details: { score: 0.77 },
      is_headline: false,
      judge_condition: "judge-b",
      result: {
        evaluation_name: "HarmBench",
        evaluation_timestamp: "2026-05-01T00:00:00Z",
        metric_config: { lower_is_better: false, score_type: "continuous" },
        score_details: { score: 0.77 },
      },
    }

    const rows = pivotMultiMetricLeaderboardRows(
      [{ column_key: "acc", metric_id: "acc", lower_is_better: false, scope: "root" }],
      [assistedVerified as any, cleanUnverified as any, altJudge as any],
      [
        { metric_id: "acc", score_canonical: 0.95, comparability_status: "ok" },
        { metric_id: "acc", score_canonical: 0.81, comparability_status: null },
        { metric_id: "acc", score_canonical: 0.77, comparability_status: null },
      ],
      new Map([["org%2Fm1", cleanUnverified as any]]),
    )

    expect(rows).toHaveLength(1)
    expect(rows[0].values).toEqual({ acc: 0.81 })
    expect(rows[0].verified).toBeUndefined()
    expect(rows[0].comparability_status_by_metric).toBeUndefined()
    expect(rows[0].judge_condition_by_metric).toBeUndefined()
    expect(rows[0].judge_alternates_by_metric).toEqual({
      acc: [{ judge_condition: "judge-b", score: 0.77 }],
    })
  })
})

describe("getCollectionOverviewData — overview_models allowlist", () => {
  it("filters overview columns to overview_models while keeping each row's full models_count", async () => {
    await withSnapshot({ includeCollections: true }, async (dataBackend, snapshotDir) => {
      const overviewModels = ["org/m1", "org/m2", "org/m3"]
      const allModels = Array.from({ length: 12 }, (_, i) => `org/m${i + 1}`)

      await rewriteParquet(
        snapshotDir,
        "eval_results_view.parquet",
        allModels
          .map(
            (mKey, i) => `
          (SELECT * REPLACE (
            'study%2Fbench' AS evaluation_id,
            'bench-x' AS benchmark_id,
            'accuracy' AS metric_id,
            'accuracy' AS metric_id_effective,
            'aisi-study' AS collection_id,
            '${mKey}' AS model_key,
            '${mKey}' AS model_id,
            '${mKey.replace("/", "%2F")}' AS model_route_id,
            struct_pack(
              name := 'Model ${i + 1}',
              id := '${mKey}',
              developer := 'Org',
              inference_platform := 'platform',
              inference_engine := 'engine',
              model_version := NULL::VARCHAR,
              architecture := 'transformer',
              parameter_count := '10B',
              release_date := '2026-01-01',
              model_url := 'https://example.test/model',
              modalities := struct_pack(input := ['text']::VARCHAR[], output := ['text']::VARCHAR[])
            ) AS model_info,
            ${(0.5 + i * 0.03).toFixed(2)}::DOUBLE AS score,
            ${(0.5 + i * 0.03).toFixed(2)}::DOUBLE AS score_canonical
          ) FROM t LIMIT 1)`,
          )
          .join(" UNION ALL "),
      )

      const collectionsPath = path.join(snapshotDir, "collections.json")
      const existing = JSON.parse(await readFile(collectionsPath, "utf8"))
      existing["aisi-study"] = {
        ...existing["aisi-study"],
        curated: true,
        display_name: "Curated Study",
        overview_models: overviewModels,
      }
      await writeFile(collectionsPath, JSON.stringify(existing))

      const overview = await dataBackend.getCollectionOverviewData("aisi-study")
      expect(overview).not.toBeNull()
      expect(overview!.models).toHaveLength(3)
      expect(overview!.models.map((m) => m.model_key).sort()).toEqual(overviewModels)
      expect(overview!.evaluations).toHaveLength(1)
      expect(overview!.evaluations[0].models_count).toBe(12)
    })
  })
})

describe("getNativeBenchmarkField — tri-state lowerIsBetter", () => {
  const rewriteNativeBenchmark = async (
    snapshotDir: string,
    rows: Array<{ model: string; score: number; lowerIsBetter: boolean | null }>,
  ) => {
    await rewriteParquet(
      snapshotDir,
      "evals_view.parquet",
      `SELECT * FROM t
       UNION ALL BY NAME
       (SELECT * REPLACE (
         'custom%2Fbench' AS evaluation_id,
         'custom-bench' AS benchmark_id,
         'rubric' AS primary_metric_id,
         'Custom Bench' AS evaluation_name,
         'Custom Bench' AS canonical_display_name,
         false AS is_slice,
         struct_pack(
           evaluation_description := 'Rubric',
           lower_is_better := NULL::BOOLEAN,
           score_type := 'continuous',
           min_score := 0.0,
           max_score := 10.0,
           unit := 'score'
         ) AS metric_config
       ) FROM t LIMIT 1)`,
    )

    const selects = rows.map(
      (r) => `
      (SELECT * REPLACE (
        'custom%2Fbench' AS evaluation_id,
        'custom-bench' AS benchmark_id,
        'rubric' AS metric_id,
        'rubric' AS metric_id_effective,
        '${r.model}' AS model_key,
        '${r.model}' AS model_id,
        '${r.model.replace("/", "%2F")}' AS model_route_id,
        struct_pack(
          name := '${r.model}',
          id := '${r.model}',
          developer := 'Org',
          inference_platform := 'platform',
          inference_engine := 'engine',
          model_version := NULL::VARCHAR,
          architecture := 'transformer',
          parameter_count := '10B',
          release_date := '2026-01-01',
          model_url := 'https://example.test/model',
          modalities := struct_pack(input := ['text']::VARCHAR[], output := ['text']::VARCHAR[])
        ) AS model_info,
        'score' AS metric_unit,
        ${r.lowerIsBetter === null ? "NULL::BOOLEAN" : String(r.lowerIsBetter)} AS lower_is_better,
        ${r.score}::DOUBLE AS score,
        ${r.score}::DOUBLE AS score_canonical
      ), 0.0::DOUBLE AS min_score, 10.0::DOUBLE AS max_score FROM t LIMIT 1)`,
    )
    await rewriteParquet(snapshotDir, "eval_results_view.parquet", selects.join(" UNION ALL "))
  }

  it("returns lowerIsBetter: null when all rows have lower_is_better: null", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await rewriteNativeBenchmark(snapshotDir, [
        { model: "org/a", score: 3.5, lowerIsBetter: null },
        { model: "org/b", score: 6.5, lowerIsBetter: null },
      ])
      const field = await dataBackend.getNativeBenchmarkField("custom-bench", "rubric")
      expect(field).not.toBeNull()
      expect(field!.scale.lowerIsBetter).toBeNull()
    })
  })

  it("preserves lowerIsBetter: true and false, and returns null on conflicting directions", async () => {
    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await rewriteNativeBenchmark(snapshotDir, [
        { model: "org/a", score: 3.5, lowerIsBetter: true },
        { model: "org/b", score: 6.5, lowerIsBetter: true },
      ])
      const asc = await dataBackend.getNativeBenchmarkField("custom-bench", "rubric")
      expect(asc!.scale.lowerIsBetter).toBe(true)
      expect(asc!.points[0].key).toBe("org%2Fa")
    })

    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await rewriteNativeBenchmark(snapshotDir, [
        { model: "org/a", score: 3.5, lowerIsBetter: false },
        { model: "org/b", score: 6.5, lowerIsBetter: false },
      ])
      const desc = await dataBackend.getNativeBenchmarkField("custom-bench", "rubric")
      expect(desc!.scale.lowerIsBetter).toBe(false)
      expect(desc!.points[0].key).toBe("org%2Fb")
    })

    await withSnapshot({}, async (dataBackend, snapshotDir) => {
      await rewriteNativeBenchmark(snapshotDir, [
        { model: "org/a", score: 3.5, lowerIsBetter: true },
        { model: "org/b", score: 6.5, lowerIsBetter: false },
      ])
      const mixed = await dataBackend.getNativeBenchmarkField("custom-bench", "rubric")
      expect(mixed).toBeNull()
    })
  })
})

