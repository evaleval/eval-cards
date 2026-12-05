import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { RawDataButton } from "@/components/raw-data-button"
import type {
  BenchmarkEvaluation,
  ModelEvaluationSummary,
} from "@/lib/benchmark-schema"
import {
  CARD_BACKEND_DATASET_URL,
  EEE_DATASTORE_URL,
  buildAutoBenchmarkCardUrl,
  collectEvalRawDataLinks,
  collectModelRawDataLinks,
  filterRawDataGroups,
  formatRawDataUrlsForCopy,
  isDirectJsonUrl,
  isHfDatasetDirectoryUrl,
  normalizeHfDatasetUrl,
  normalizeHttpUrl,
  parseHfDatasetFileUrl,
  resolveApiUrl,
  type RawDataCollection,
} from "@/lib/eee-raw-data"
import type {
  BenchmarkEvalSummary,
  MergedBenchmarkSummary,
} from "@/lib/eval-processing"
import type { HFEvalDetail, HFModelDetail } from "@/lib/hf-data"
import { mergedSummaryToEvalSummary } from "@/lib/merged-adapter"
import { loadFixture } from "./fixtures/loader"

const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(TESTS_DIR, "..")

function assertEveryLinkValidAndUnique(collection: RawDataCollection) {
  const seen = new Set<string>()
  let counted = 0
  for (const group of collection.groups) {
    expect(group.links.length).toBeGreaterThan(0)
    for (const link of group.links) {
      counted++
      expect(seen.has(link.url)).toBe(false)
      seen.add(link.url)

      if (link.url.startsWith("/api/")) {
        expect(link.url).toMatch(/^\/api\/(model-summary|eval-summary)\?/)
      } else {
        const parsed = new URL(link.url)
        expect(["http:", "https:"]).toContain(parsed.protocol)
        expect(parsed.hostname.length).toBeGreaterThan(0)
      }
      if (link.rawUrl) {
        expect(new URL(link.rawUrl).protocol).toBe("https:")
      }
      if (link.viewerUrl) {
        expect(new URL(link.viewerUrl).protocol).toBe("https:")
      }
    }
  }
  expect(counted).toBe(collection.totalLinks)
}

function makeBaseEvaluation(
  overrides: Partial<BenchmarkEvaluation> & {
    eee_record_url?: string
    source_record_url?: string
  } = {},
): BenchmarkEvaluation & { eee_record_url?: string; source_record_url?: string } {
  return {
    schema_version: "1.0",
    evaluation_id: "helm_classic%2Fmmlu",
    retrieved_timestamp: "2026-05-01T00:00:00Z",
    benchmark: "MMLU",
    display_name: "MMLU",
    canonical_display_name: "MMLU",
    composite_slug: "helm-classic",
    source_data: {
      dataset_name: "MMLU",
      hf_repo: "cais/mmlu",
      dataset_url: "https://huggingface.co/datasets/cais/mmlu",
    },
    source_metadata: {
      source_name: "HELM Classic",
      source_type: "leaderboard",
      source_organization_name: "Stanford CRFM",
      source_organization_url: "https://crfm.stanford.edu/",
      evaluator_relationship: "third_party",
      source_url: "https://crfm.stanford.edu/helm/classic/latest/",
    },
    model_info: {
      name: "Demo Frontier 70B",
      id: "acme/demo-frontier-70b",
      developer: "Acme AI",
    },
    evaluation_results: [
      {
        evaluation_name: "Accuracy",
        metric_key: "accuracy",
        evaluation_timestamp: "2026-05-01T00:00:00Z",
        metric_config: {
          evaluation_description: "Exact match accuracy",
          lower_is_better: false,
          score_type: "continuous",
          min_score: 0,
          max_score: 1,
        },
        score_details: { score: 0.84 },
      },
    ],
    ...overrides,
  }
}

function makeModelSummary(
  evaluationsByTag: Record<string, BenchmarkEvaluation[]>,
  overrides: Partial<ModelEvaluationSummary> = {},
): ModelEvaluationSummary {
  return {
    model_info: {
      name: "Demo Frontier 70B",
      id: "acme/demo-frontier-70b",
      developer: "Acme AI",
    },
    model_group_id: "acme/demo-frontier-70b",
    model_route_id: "acme%2Fdemo-frontier-70b",
    model_family_name: "Demo Frontier",
    raw_model_ids: ["acme/demo-frontier-70b"],
    variants: [],
    evaluations_by_tag: evaluationsByTag,
    total_evaluations: Object.values(evaluationsByTag).flat().length,
    last_updated: "2026-05-01T00:00:00Z",
    tags_covered: Object.keys(evaluationsByTag),
    ...overrides,
  }
}

describe("URL validation & Hugging Face helpers", () => {
  it("accepts valid http(s) URLs and rejects unsafe or relative paths", () => {
    expect(normalizeHttpUrl("https://huggingface.co/datasets/evaleval/EEE_datastore")).toBe(
      "https://huggingface.co/datasets/evaleval/EEE_datastore",
    )
    expect(normalizeHttpUrl("  http://localhost:3000/api/eval-summary?id=hle  ")).toBe(
      "http://localhost:3000/api/eval-summary?id=hle",
    )
    expect(normalizeHttpUrl("results/local-file.json")).toBeNull()
    expect(normalizeHttpUrl("javascript:alert(1)")).toBeNull()
    expect(normalizeHttpUrl("file:///etc/passwd")).toBeNull()
    expect(normalizeHttpUrl("data:text/plain;base64,SGVsbG8=")).toBeNull()
    expect(normalizeHttpUrl("N/A")).toBeNull()
    expect(normalizeHttpUrl("")).toBeNull()
    expect(normalizeHttpUrl(null)).toBeNull()
  })

  it("normalizes HF dataset slugs and rejects invalid values", () => {
    expect(normalizeHfDatasetUrl("Mercor/APEX-v1")).toBe(
      "https://huggingface.co/datasets/Mercor/APEX-v1",
    )
    expect(normalizeHfDatasetUrl("https://huggingface.co/datasets/cais/mmlu")).toBe(
      "https://huggingface.co/datasets/cais/mmlu",
    )
    expect(normalizeHfDatasetUrl("unknown")).toBeNull()
    expect(normalizeHfDatasetUrl("foo/../bar")).toBeNull()
    expect(normalizeHfDatasetUrl("too/many/segments")).toBeNull()
  })

  it("parses HF dataset /blob/ and /resolve/ file URLs into viewer + raw siblings", () => {
    const info = parseHfDatasetFileUrl(
      "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/ab/cd/1234.json",
    )
    expect(info).toEqual({
      repoSlug: "evaleval/EEE_datastore",
      ref: "main",
      filePath: "flat/objects/ab/cd/1234.json",
      fileName: "1234.json",
      viewerUrl:
        "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/ab/cd/1234.json",
      rawUrl:
        "https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/main/flat/objects/ab/cd/1234.json",
    })
    expect(parseHfDatasetFileUrl("https://example.com/file.json")).toBeNull()
  })

  it("distinguishes direct .json file URLs from HF /tree/ directory URLs", () => {
    const commitJson =
      "https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/0337090c95406ef3eaaf376c689887d38de2b9b0/data/hle/openai/gpt-5.1-thinking/49e6aac0-0885-400b-9007-832c4db19bfe.json"
    const dirUrl =
      "https://huggingface.co/datasets/evaleval/EEE_datastore/tree/main/data/hle/openai"

    expect(isDirectJsonUrl(commitJson)).toBe(true)
    expect(isHfDatasetDirectoryUrl(commitJson)).toBe(false)
    expect(isHfDatasetDirectoryUrl(dirUrl)).toBe(true)
    expect(isDirectJsonUrl(dirUrl)).toBe(false)
  })

  it("builds safe Auto-BenchmarkCards URLs and rejects traversal", () => {
    expect(buildAutoBenchmarkCardUrl("cards/apex-v1.json")).toBe(
      "https://huggingface.co/datasets/evaleval/auto-benchmarkcards/blob/main/cards/apex-v1.json",
    )
    expect(buildAutoBenchmarkCardUrl("../secret.json")).toBeNull()
    expect(buildAutoBenchmarkCardUrl("")).toBeNull()
  })

  it("resolves API URLs with or without an explicit origin", () => {
    expect(resolveApiUrl("/api/eval-summary?id=hle")).toBe("/api/eval-summary?id=hle")
    expect(resolveApiUrl("/api/eval-summary?id=hle", "https://evalcards.evalevalai.com/")).toBe(
      "https://evalcards.evalevalai.com/api/eval-summary?id=hle",
    )
    expect(resolveApiUrl("/api/eval-summary?id=hle", "not-a-url")).toBe(
      "/api/eval-summary?id=hle",
    )
  })
})

describe("collectModelRawDataLinks", () => {
  it("groups EEE records, pipeline JSONs, instance files, API links, and upstream pages without double-counting multi-tag rows", () => {
    const eeeUrl =
      "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/12/34/mmlu-run.json"
    const eeeResolveDuplicate =
      "https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/main/flat/objects/12/34/mmlu-run.json"
    const backendRecordUrl =
      "https://huggingface.co/datasets/evaleval/card_backend/resolve/main/records/acme__demo/mmlu.json"
    const instanceUrl =
      "https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/main/instances/mmlu-samples.jsonl"

    const sharedEval = makeBaseEvaluation({
      eee_record_url: eeeUrl,
      source_record_url: backendRecordUrl,
      evaluation_results: [
        {
          evaluation_name: "Accuracy",
          metric_key: "accuracy",
          evaluation_timestamp: "2026-05-01T00:00:00Z",
          detailed_evaluation_results_url: instanceUrl,
          metric_config: {
            evaluation_description: "Exact match",
            lower_is_better: false,
            score_type: "continuous",
          },
          score_details: { score: 0.84 },
        },
      ],
    })

    // Second eval referencing the same EEE file via /resolve/ instead of /blob/
    // plus an invalid relative instance path that must be ignored.
    const secondEval = makeBaseEvaluation({
      evaluation_id: "helm_classic%2Fgpqa",
      benchmark: "GPQA",
      display_name: "GPQA",
      canonical_display_name: "GPQA",
      eee_record_url: eeeResolveDuplicate,
      evaluation_results: [
        {
          evaluation_name: "Accuracy",
          metric_key: "accuracy",
          evaluation_timestamp: "2026-05-01T00:00:00Z",
          detailed_evaluation_results_url: "relative/not-a-url.jsonl",
          metric_config: {
            evaluation_description: "Exact match",
            lower_is_better: false,
            score_type: "continuous",
          },
          score_details: { score: 0.61 },
        },
      ],
    })

    // Place `sharedEval` under two tags to exercise multi-membership dedupe.
    const summary = makeModelSummary(
      {
        knowledge: [sharedEval],
        general: [sharedEval],
        applied_reasoning: [secondEval],
      },
      {
        collections: {
          "study-1": {
            curated: true,
            display_name: "Inference Compute Study",
            url: "https://arxiv.org/abs/2601.00001",
          },
        },
      },
    )

    const result = collectModelRawDataLinks(summary, {
      origin: "https://evalcards.evalevalai.com",
    })

    assertEveryLinkValidAndUnique(result)
    expect(result.entityKind).toBe("model")
    expect(result.apiJsonUrl).toBe(
      "https://evalcards.evalevalai.com/api/model-summary?id=acme%252Fdemo-frontier-70b",
    )
    expect(result.groups.map((g) => g.id)).toEqual(["eee", "api", "upstream"])

    const eeeGroup = result.groups.find((g) => g.id === "eee")!
    // /blob/ and /resolve/ of mmlu-run.json collapse into a single EEE record entry
    const eeeRecords = eeeGroup.links.filter((l) => l.kind === "eee_record")
    expect(eeeRecords).toHaveLength(1)
    expect(eeeRecords[0].viewerUrl).toBe(eeeUrl)
    expect(eeeRecords[0].rawUrl).toBe(eeeResolveDuplicate)
    expect(eeeRecords[0].benchmarks).toEqual(["GPQA", "MMLU"])
    expect(eeeRecords[0].resultCount).toBe(2)

    const backendRecords = eeeGroup.links.filter((l) => l.kind === "card_backend_record")
    expect(backendRecords).toHaveLength(1)
    // Shared eval appeared under 2 tags -> must only count as 1 observation
    expect(backendRecords[0].resultCount).toBe(1)

    const instanceLinks = eeeGroup.links.filter((l) => l.kind === "instance_data")
    expect(instanceLinks).toHaveLength(1)
    expect(instanceLinks[0].url).toBe(instanceUrl)

    const apiGroup = result.groups.find((g) => g.id === "api")!
    expect(apiGroup.links.some((l) => l.url === result.apiJsonUrl && l.kind === "api_json")).toBe(
      true,
    )
    expect(apiGroup.links.some((l) => l.url === CARD_BACKEND_DATASET_URL)).toBe(true)

    const upstreamGroup = result.groups.find((g) => g.id === "upstream")!
    expect(
      upstreamGroup.links.some((l) => l.url === "https://arxiv.org/abs/2601.00001"),
    ).toBe(true)
    expect(
      upstreamGroup.links.some((l) => l.url === "https://huggingface.co/datasets/cais/mmlu"),
    ).toBe(true)
  })

  it("includes the canonical EEE_datastore link when no row-level eee_record_url is present", () => {
    const summary = makeModelSummary({
      knowledge: [makeBaseEvaluation()],
    })
    const result = collectModelRawDataLinks(summary)
    assertEveryLinkValidAndUnique(result)

    const eeeGroup = result.groups.find((g) => g.id === "eee")!
    expect(eeeGroup.links.some((l) => l.url === EEE_DATASTORE_URL && l.kind === "eee_datastore")).toBe(
      true,
    )
  })

  it("extracts valid deduplicated links from a real model fixture (bytedance__seed-2-0-lite)", () => {
    const fixture = loadFixture<HFModelDetail>("models", "bytedance__seed-2-0-lite")
    const evalsByTag: Record<string, BenchmarkEvaluation[]> = {}
    for (const [cat, list] of Object.entries(fixture.evaluations_by_category ?? {})) {
      evalsByTag[cat] = list as unknown as BenchmarkEvaluation[]
    }

    const summary: ModelEvaluationSummary = {
      model_info: fixture.model_info,
      model_group_id: fixture.model_group_id,
      model_route_id: fixture.model_route_id,
      model_family_name: fixture.model_family_name ?? fixture.model_info.name,
      raw_model_ids: fixture.raw_model_ids ?? [fixture.model_info.id],
      variants: [],
      evaluations_by_tag: evalsByTag,
      total_evaluations: fixture.total_evaluations ?? 0,
      last_updated: fixture.last_updated ?? "",
      tags_covered: Object.keys(evalsByTag),
    }

    const result = collectModelRawDataLinks(summary)
    assertEveryLinkValidAndUnique(result)
    expect(result.eeeFileCount).toBeGreaterThan(0)
    expect(
      result.groups
        .find((g) => g.id === "eee")!
        .links.some((l) => l.url.includes("huggingface.co/datasets/evaleval/card_backend/")),
    ).toBe(true)
    expect(
      result.groups
        .find((g) => g.id === "upstream")!
        .links.some((l) => l.url.includes("llm-stats.com")),
    ).toBe(true)
  })

  it("filters and formats 60+ EEE files cleanly for search and Copy all URLs", () => {
    const evals: BenchmarkEvaluation[] = Array.from({ length: 65 }, (_, idx) =>
      makeBaseEvaluation({
        evaluation_id: `suite%2Fbench-${idx}`,
        benchmark: `Bench ${idx}`,
        display_name: `Bench ${idx}`,
        canonical_display_name: `Bench ${idx}`,
        eee_record_url: `https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/00/${String(idx).padStart(2, "0")}/bench-${idx}.json`,
      }),
    )
    const summary = makeModelSummary({ general: evals })
    const result = collectModelRawDataLinks(summary)

    expect(result.eeeRecordCount).toBe(65)
    const filtered = filterRawDataGroups(result.groups, "bench-42", "eee")
    expect(filtered).toHaveLength(1)
    expect(filtered[0].links).toHaveLength(1)
    expect(filtered[0].links[0].url).toContain("bench-42.json")

    const copyText = formatRawDataUrlsForCopy(result.groups)
    const lines = copyText.split("\n")
    expect(lines.length).toBe(result.totalLinks)
    expect(new Set(lines).size).toBe(lines.length)

    expect(filterRawDataGroups(result.groups, "nonexistent-xyz-benchmark", "all")).toEqual([])
  })

  it("supports scoping links to a specific model variant via options.variant", () => {
    const v1Eval = makeBaseEvaluation({
      evaluation_id: "helm%2Fmmlu",
      benchmark: "MMLU",
      eee_record_url:
        "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/01/01/v1.json",
    })
    const v2Eval = makeBaseEvaluation({
      evaluation_id: "helm%2Fgpqa",
      benchmark: "GPQA",
      eee_record_url:
        "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/02/02/v2.json",
    })
    const summary = makeModelSummary(
      { general: [v1Eval, v2Eval] },
      {
        variants: [
          {
            variant_id: "acme/demo:v1",
            variant_key: "v1",
            variant_label: "v1",
            variant_display_name: "Demo v1",
            raw_model_ids: ["acme/demo:v1"],
            family_id: "acme/demo",
            family_name: "Demo",
            model_info: { name: "Demo v1", id: "acme/demo:v1" },
            evaluations_by_tag: { general: [v1Eval] },
            total_evaluations: 1,
            last_updated: "2026-05-01T00:00:00Z",
            tags_covered: ["general"],
          },
        ],
      },
    )

    const scoped = collectModelRawDataLinks(summary, { variant: summary.variants[0] })
    assertEveryLinkValidAndUnique(scoped)
    const eeeUrls = scoped.groups.find((g) => g.id === "eee")!.links.map((l) => l.url)
    expect(eeeUrls).toContain(
      "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/01/01/v1.json",
    )
    expect(eeeUrls).not.toContain(
      "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/02/02/v2.json",
    )
  })

  it("canonicalizes commit-pinned EEE_datastore /resolve/ .json URLs to HF blob viewer + raw download siblings", () => {
    const commitSha = "0337090c95406ef3eaaf376c689887d38de2b9b0"
    const filePath =
      "data/swissai_apertus_evals/Qwen/Qwen3.5-27B/5a157ba5-3023-4175-860f-dd4b3ab95711.json"
    const resolveUrl = `https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/${commitSha}/${filePath}`
    const blobUrl = `https://huggingface.co/datasets/evaleval/EEE_datastore/blob/${commitSha}/${filePath}`

    const linkedEval = makeBaseEvaluation({
      evaluation_id: "swissai-apertus-evals%2Fgpqa",
      benchmark: "GPQA",
      display_name: "GPQA",
      canonical_display_name: "GPQA",
      composite_slug: "swissai-apertus-evals",
      source_metadata: {
        source_name: "SwissAI Apertus Evals",
        source_type: "leaderboard",
        source_organization_name: "SwissAI",
        evaluator_relationship: "third_party",
      },
      eee_record_url: resolveUrl,
    })

    // Directory fallback URL should not be promoted as a direct .json file
    const dirOnlyEval = makeBaseEvaluation({
      evaluation_id: "other-src%2Fmbpp",
      benchmark: "MBPP",
      display_name: "MBPP",
      canonical_display_name: "MBPP",
      composite_slug: "other-src",
      source_metadata: {
        source_name: "Other Source",
        source_type: "leaderboard",
        source_organization_name: "Other Org",
        evaluator_relationship: "third_party",
      },
      eee_record_url:
        "https://huggingface.co/datasets/evaleval/EEE_datastore/tree/main/data/other-src",
    })

    const summary = makeModelSummary({ general: [linkedEval, dirOnlyEval] })
    const result = collectModelRawDataLinks(summary)
    assertEveryLinkValidAndUnique(result)

    expect(result.eeeRecordCount).toBe(1)
    expect(result.unlinkedEeeSources).toEqual(["Other Source"])

    const eeeLinks = result.groups.find((g) => g.id === "eee")!.links
    expect(eeeLinks[0]).toMatchObject({
      kind: "eee_record",
      url: blobUrl,
      viewerUrl: blobUrl,
      rawUrl: resolveUrl,
      fileName: "5a157ba5-3023-4175-860f-dd4b3ab95711.json",
      filePath,
      isDirectJson: true,
      badge: "EEE JSON",
    })
    // Secondary fallback sorts after the direct .json file
    expect(eeeLinks.slice(1).every((l) => l.kind === "eee_datastore")).toBe(true)

    // Filter matches repo file path & raw URL cleanly
    expect(filterRawDataGroups(result.groups, "swissai_apertus_evals", "eee")[0].links).toHaveLength(1)
    expect(filterRawDataGroups(result.groups, "/resolve/", "eee")[0].links).toHaveLength(1)
  })
})

describe("collectEvalRawDataLinks", () => {
  it("handles single-source BenchmarkEvalSummary without leaking unrelated sibling sources", () => {
    const summary: BenchmarkEvalSummary = {
      evaluation_id: "helm_classic%2Ftruthfulqa",
      evaluation_name: "TruthfulQA",
      canonical_display_name: "TruthfulQA",
      composite_benchmark_key: "helm_classic",
      composite_benchmark_name: "HELM Classic",
      metric_config: {
        evaluation_description: "Exact match",
        lower_is_better: false,
        score_type: "continuous",
        min_score: 0,
        max_score: 1,
      },
      model_results: [
        {
          model_info: { name: "Model A", id: "org/model-a", developer: "Org" },
          score: 0.72,
          score_details: { score: 0.72 },
          evaluation_timestamp: "2026-05-01T00:00:00Z",
          source_metadata: {
            source_name: "HELM Classic",
            source_type: "leaderboard",
            source_organization_name: "Stanford CRFM",
            source_url: "https://crfm.stanford.edu/helm/classic/latest/",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "TruthfulQA", hf_repo: "truthfulqa/truthful_qa" },
          eee_record_url:
            "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/aa/bb/tqa-a.json",
          source_record_url:
            "https://huggingface.co/datasets/evaleval/card_backend/resolve/main/records/org__model-a/tqa.json",
          result: {
            evaluation_name: "Accuracy",
            evaluation_timestamp: "2026-05-01T00:00:00Z",
            metric_config: {
              evaluation_description: "Exact match",
              lower_is_better: false,
              score_type: "continuous",
            },
            score_details: { score: 0.72 },
          },
        },
        {
          model_info: { name: "Model B", id: "org/model-b", developer: "Org" },
          score: 0.68,
          score_details: { score: 0.68 },
          evaluation_timestamp: "2026-05-01T00:00:00Z",
          source_metadata: {
            source_name: "HELM Classic",
            source_type: "leaderboard",
            source_organization_name: "Stanford CRFM",
            source_url: "https://crfm.stanford.edu/helm/classic/latest/",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "TruthfulQA", hf_repo: "truthfulqa/truthful_qa" },
          eee_record_url:
            "https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/objects/aa/bb/tqa-b.json",
          result: {
            evaluation_name: "Accuracy",
            evaluation_timestamp: "2026-05-01T00:00:00Z",
            metric_config: {
              evaluation_description: "Exact match",
              lower_is_better: false,
              score_type: "continuous",
            },
            score_details: { score: 0.68 },
          },
        },
      ],
      models_count: 2,
      evaluator_names: ["Stanford CRFM"],
      source_types: ["leaderboard"],
      third_party_ratio: 1,
      missing_generation_config_count: 0,
      best_model: { name: "Model A", score: 0.72 },
      worst_model: { name: "Model B", score: 0.68 },
      avg_score: 0.7,
      avg_score_norm: 0.7,
      benchmark_card_source_path: "cards/truthfulqa.json",
      instance_data: {
        available: true,
        url_count: 1,
        sample_urls: [
          "https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/main/instances/tqa.jsonl",
        ],
        models_with_loaded_instances: 1,
      },
      // Sibling switcher option on a single-source page must NOT leak into raw data API list.
      source_options: {
        merged_evaluation_id: "truthfulqa",
        sources: [
          {
            evaluation_id: "other_source%2Ftruthfulqa",
            composite_slug: "other-source",
            composite_display_name: "Other Source",
            models_count: 50,
          },
        ],
      },
    }

    const result = collectEvalRawDataLinks(summary)
    assertEveryLinkValidAndUnique(result)
    expect(result.isMerged).toBeUndefined()
    expect(result.eeeRecordCount).toBe(2)
    expect(result.eeeFileCount).toBe(4) // 2 eee_record + 1 card_backend_record + 1 instance_data

    const apiGroup = result.groups.find((g) => g.id === "api")!
    expect(apiGroup.links.some((l) => l.kind === "api_source_json")).toBe(false)
    expect(
      apiGroup.links.some(
        (l) =>
          l.kind === "benchmark_card" &&
          l.url ===
            "https://huggingface.co/datasets/evaleval/auto-benchmarkcards/blob/main/cards/truthfulqa.json",
      ),
    ).toBe(true)
  })

  it("extracts links across all constituent sources on merged benchmarks (raw & adapted)", () => {
    const merged: MergedBenchmarkSummary = {
      merged: true,
      evaluation_id: "hle",
      benchmark_id: "hle",
      display_name: "Humanity's Last Exam",
      grain: "benchmark",
      preferred_metric_id: "accuracy",
      preferred_metric_display_name: "Accuracy",
      preferred_from_registry: true,
      lower_is_better: false,
      sources_count: 2,
      all_sources_count: 2,
      results_count: 2,
      models_count: 2,
      best_result: null,
      aggregate_sources: [
        {
          evaluation_id: "artificial_analysis%2Fhle",
          composite_slug: "artificial-analysis",
          composite_display_name: "Artificial Analysis",
          models_count: 45,
          results_count: 45,
          reports_preferred: true,
          slice_only: false,
        },
        {
          evaluation_id: "scale_seal%2Fhle",
          composite_slug: "scale-seal",
          composite_display_name: "Scale SEAL",
          models_count: 30,
          results_count: 30,
          reports_preferred: true,
          slice_only: false,
        },
      ],
      metrics: [
        {
          metric_id: "accuracy",
          display_name: "Accuracy",
          results_count: 75,
          models_count: 60,
          sources_count: 2,
          lower_is_better: false,
        },
      ],
      slices: null,
      selected_metric_id: "accuracy",
      selected_lower_is_better: false,
      selected_slice_id: null,
      benchmark_card_source_path: "cards/hle.json",
      collections: {
        "c-hle": {
          curated: true,
          display_name: "Frontier HLE Evaluation",
          url: "https://arxiv.org/abs/2501.14249",
        },
      },
      results: [
        {
          model_info: { name: "GPT-5", id: "openai/gpt-5", developer: "OpenAI" },
          evaluation_id: "artificial_analysis%2Fhle",
          composite_slug: "artificial-analysis",
          composite_display_name: "Artificial Analysis",
          score: 0.42,
          score_canonical: 0.42,
          scale_conversion: "none",
          evaluation_timestamp: "2026-04-01T00:00:00Z",
          source_metadata: {
            source_name: "Artificial Analysis",
            source_type: "leaderboard",
            source_organization_name: "Artificial Analysis",
            source_url: "https://artificialanalysis.ai/evaluations/humanitys-last-exam",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "HLE", hf_repo: "cais/hle" },
          collection_id: "c-hle",
        },
        {
          model_info: { name: "Claude 4.5", id: "anthropic/claude-4-5", developer: "Anthropic" },
          evaluation_id: "scale_seal%2Fhle",
          composite_slug: "scale-seal",
          composite_display_name: "Scale SEAL",
          score: 0.39,
          score_canonical: 0.39,
          scale_conversion: "none",
          evaluation_timestamp: "2026-04-01T00:00:00Z",
          source_metadata: {
            source_name: "Scale SEAL",
            source_type: "leaderboard",
            source_organization_name: "Scale AI",
            source_url: "https://scale.com/leaderboard/humanitys_last_exam",
            evaluator_relationship: "third_party",
          },
          source_data: { dataset_name: "HLE", hf_repo: "cais/hle" },
        },
      ],
    }

    // 1. Direct raw MergedBenchmarkSummary
    const rawResult = collectEvalRawDataLinks(merged)
    assertEveryLinkValidAndUnique(rawResult)
    expect(rawResult.isMerged).toBe(true)
    expect(rawResult.apiJsonUrl).toBe("/api/eval-summary?id=hle&metric=accuracy")

    const rawApiLinks = rawResult.groups.find((g) => g.id === "api")!.links
    const sourceApiLinks = rawApiLinks.filter((l) => l.kind === "api_source_json")
    expect(sourceApiLinks).toHaveLength(2)
    expect(sourceApiLinks.map((l) => l.url).sort()).toEqual([
      "/api/eval-summary?id=artificial_analysis%252Fhle",
      "/api/eval-summary?id=scale_seal%252Fhle",
    ])

    const rawUpstream = rawResult.groups.find((g) => g.id === "upstream")!.links
    expect(
      rawUpstream.some(
        (l) => l.url === "https://artificialanalysis.ai/evaluations/humanitys-last-exam",
      ),
    ).toBe(true)
    expect(
      rawUpstream.some((l) => l.url === "https://scale.com/leaderboard/humanitys_last_exam"),
    ).toBe(true)
    expect(
      rawUpstream.some((l) => l.url === "https://huggingface.co/datasets/cais/hle"),
    ).toBe(true)

    // 2. Adapted BenchmarkEvalSummary + EvalDetail's `mergedSources` shape (`href`)
    const adapted = mergedSummaryToEvalSummary(merged)
    const adaptedResult = collectEvalRawDataLinks(adapted, {
      constituentSources: [
        {
          slug: "artificial-analysis",
          name: "Artificial Analysis",
          models: 45,
          href: "/evals/artificial_analysis/hle",
        },
        {
          slug: "scale-seal",
          name: "Scale SEAL",
          models: 30,
          href: "/evals/scale_seal/hle",
        },
      ],
    })
    assertEveryLinkValidAndUnique(adaptedResult)
    expect(adaptedResult.isMerged).toBe(true)
    const adaptedSourceApis = adaptedResult.groups
      .find((g) => g.id === "api")!
      .links.filter((l) => l.kind === "api_source_json")
    expect(adaptedSourceApis).toHaveLength(2)
  })

  it("surfaces direct EEE_datastore .json links on merged benchmarks and keeps directory fallback only for unlinked sources", () => {
    const sha = "0337090c95406ef3eaaf376c689887d38de2b9b0"
    const aaJsonPath = "data/artificial-analysis-llms/openai/gpt-5/11111111-aaaa.json"
    const sealJsonPath = "data/hle/anthropic/claude-4-5/22222222-bbbb.json"
    const aaResolve = `https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/${sha}/${aaJsonPath}`
    const aaBlob = `https://huggingface.co/datasets/evaleval/EEE_datastore/blob/${sha}/${aaJsonPath}`
    const sealResolve = `https://huggingface.co/datasets/evaleval/EEE_datastore/resolve/${sha}/${sealJsonPath}`
    const sealBlob = `https://huggingface.co/datasets/evaleval/EEE_datastore/blob/${sha}/${sealJsonPath}`

    const merged: MergedBenchmarkSummary = {
      merged: true,
      evaluation_id: "hle",
      benchmark_id: "hle",
      display_name: "Humanity's Last Exam",
      grain: "benchmark",
      preferred_metric_id: "accuracy",
      preferred_metric_display_name: "Accuracy",
      preferred_from_registry: true,
      lower_is_better: false,
      sources_count: 3,
      all_sources_count: 3,
      results_count: 3,
      models_count: 3,
      best_result: null,
      aggregate_sources: [
        {
          evaluation_id: "artificial-analysis-llms%2Fhle",
          composite_slug: "artificial-analysis-llms",
          composite_display_name: "Artificial Analysis",
          models_count: 1,
          results_count: 1,
          reports_preferred: true,
          slice_only: false,
        },
        {
          evaluation_id: "scale-seal-hle%2Fhle",
          composite_slug: "scale-seal-hle",
          composite_display_name: "Scale SEAL",
          models_count: 1,
          results_count: 1,
          reports_preferred: true,
          slice_only: false,
        },
        {
          evaluation_id: "aisi-inference-scaling%2Fhle",
          composite_slug: "aisi-inference-scaling",
          composite_display_name: "AISI Inference Scaling",
          models_count: 1,
          results_count: 1,
          reports_preferred: true,
          slice_only: false,
        },
      ],
      metrics: [
        {
          metric_id: "accuracy",
          display_name: "Accuracy",
          results_count: 3,
          models_count: 3,
          sources_count: 3,
          lower_is_better: false,
        },
      ],
      slices: null,
      selected_metric_id: "accuracy",
      selected_lower_is_better: false,
      selected_slice_id: null,
      results: [
        {
          model_info: { name: "GPT-5", id: "openai/gpt-5", developer: "OpenAI" },
          evaluation_id: "artificial-analysis-llms%2Fhle",
          composite_slug: "artificial-analysis-llms",
          composite_display_name: "Artificial Analysis",
          result_row: 10,
          score: 0.42,
          score_canonical: 0.42,
          scale_conversion: "none",
          evaluation_timestamp: "2026-04-01T00:00:00Z",
          source_metadata: {
            source_name: "Artificial Analysis",
            source_type: "leaderboard",
            source_organization_name: "Artificial Analysis",
            evaluator_relationship: "third_party",
          },
          eee_record_url: aaResolve,
        },
        {
          model_info: { name: "Claude 4.5", id: "anthropic/claude-4-5", developer: "Anthropic" },
          evaluation_id: "scale-seal-hle%2Fhle",
          composite_slug: "scale-seal-hle",
          composite_display_name: "Scale SEAL",
          result_row: 11,
          score: 0.39,
          score_canonical: 0.39,
          scale_conversion: "none",
          evaluation_timestamp: "2026-04-01T00:00:00Z",
          source_metadata: {
            source_name: "Scale SEAL",
            source_type: "leaderboard",
            source_organization_name: "Scale AI",
            evaluator_relationship: "third_party",
          },
          eee_record_url: sealResolve,
        },
        {
          model_info: { name: "Gemini 2.5", id: "google/gemini-2.5", developer: "Google" },
          evaluation_id: "aisi-inference-scaling%2Fhle",
          composite_slug: "aisi-inference-scaling",
          composite_display_name: "AISI Inference Scaling",
          result_row: 12,
          score: 0.35,
          score_canonical: 0.35,
          scale_conversion: "none",
          evaluation_timestamp: "2026-04-01T00:00:00Z",
          source_metadata: {
            source_name: "AISI Inference Scaling",
            source_type: "leaderboard",
            source_organization_name: "UK AISI",
            evaluator_relationship: "third_party",
          },
        },
      ],
    }

    const adapted = mergedSummaryToEvalSummary(merged)
    const collected = collectEvalRawDataLinks(adapted, { mergedSummary: merged })
    assertEveryLinkValidAndUnique(collected)

    expect(collected.eeeRecordCount).toBe(2)
    expect(collected.unlinkedEeeSources).toEqual(["AISI Inference Scaling"])

    const eeeGroup = collected.groups.find((g) => g.id === "eee")!
    const directFiles = eeeGroup.links.filter((l) => l.kind === "eee_record")
    expect(directFiles).toHaveLength(2)
    expect(directFiles.map((l) => l.url).sort()).toEqual([aaBlob, sealBlob].sort())
    expect(directFiles.map((l) => l.rawUrl).sort()).toEqual([aaResolve, sealResolve].sort())
    // Deduped observation count stays 1 per row even when both adapted & mergedSummary are supplied
    expect(directFiles.every((l) => l.resultCount === 1)).toBe(true)

    // Secondary fallback is placed after direct .json files and names only the unlinked source
    const fallback = eeeGroup.links[eeeGroup.links.length - 1]
    expect(fallback.kind).toBe("eee_datastore")
    expect(fallback.url).toBe(EEE_DATASTORE_URL)
    expect(fallback.subtitle).toContain("AISI Inference Scaling")

    // When every source has direct .json URLs, zero directory fallback links appear
    const allLinkedMerged: MergedBenchmarkSummary = {
      ...merged,
      results: merged.results.slice(0, 2),
    }
    const allLinkedResult = collectEvalRawDataLinks(mergedSummaryToEvalSummary(allLinkedMerged), {
      mergedSummary: allLinkedMerged,
    })
    expect(allLinkedResult.unlinkedEeeSources).toBeUndefined()
    expect(
      allLinkedResult.groups.find((g) => g.id === "eee")!.links.every((l) => l.kind === "eee_record"),
    ).toBe(true)
  })

  it("extracts real record, dataset, card, and paper links from the apex_v1 eval fixture", () => {
    const fixture = loadFixture<HFEvalDetail>("evals", "apex_v1")
    const primaryMetric = fixture.metrics[0]
    const summary: BenchmarkEvalSummary = {
      evaluation_id: fixture.eval_summary_id,
      evaluation_name: fixture.benchmark,
      canonical_display_name: fixture.canonical_display_name,
      composite_benchmark_key: fixture.benchmark_family_key,
      composite_benchmark_name: fixture.benchmark,
      metric_config: {
        evaluation_description: "Pass@1",
        lower_is_better: primaryMetric.lower_is_better,
        score_type: "continuous",
      },
      model_results: primaryMetric.model_results.map((r) => ({
        model_info: { name: r.model_name, id: r.model_id, developer: r.developer },
        model_route_id: r.model_route_id,
        score: r.score,
        score_details: { score: r.score },
        evaluation_timestamp: r.retrieved_timestamp ?? "",
        source_metadata: r.source_metadata,
        source_data: r.source_data ?? fixture.source_data,
        source_record_url: r.source_record_url,
        result: {
          evaluation_name: primaryMetric.metric_name,
          evaluation_timestamp: r.retrieved_timestamp ?? "",
          metric_config: {
            evaluation_description: "Pass@1",
            lower_is_better: primaryMetric.lower_is_better,
            score_type: "continuous",
          },
          score_details: { score: r.score },
        },
      })),
      models_count: primaryMetric.model_results.length,
      evaluator_names: [],
      source_types: [],
      third_party_ratio: 0,
      missing_generation_config_count: 0,
      best_model: null,
      worst_model: null,
      avg_score: 0,
      avg_score_norm: null,
      source_data: fixture.source_data,
      benchmark_card: fixture.benchmark_card ?? undefined,
      benchmark_card_source_path: fixture.benchmark_card_source_path ?? null,
    }

    const result = collectEvalRawDataLinks(summary)
    assertEveryLinkValidAndUnique(result)
    expect(result.eeeFileCount).toBeGreaterThan(0)
    expect(
      result.groups
        .find((g) => g.id === "api")!
        .links.some((l) => l.url.includes("evaleval/auto-benchmarkcards/blob/main/cards/apex-v1.json")),
    ).toBe(true)
    expect(
      result.groups
        .find((g) => g.id === "upstream")!
        .links.some((l) => l.url === "https://huggingface.co/datasets/Mercor/APEX-v1"),
    ).toBe(true)
    expect(
      result.groups
        .find((g) => g.id === "upstream")!
        .links.some((l) => l.url === "https://arxiv.org/abs/2601.14242"),
    ).toBe(true)
  })
})

describe("RawDataButton component", () => {
  it("renders editorial trigger markup cleanly for both model and eval pages", () => {
    const modelHtml = renderToStaticMarkup(
      createElement(RawDataButton, {
        modelSummary: makeModelSummary({ general: [makeBaseEvaluation()] }),
      }),
    )
    expect(modelHtml).toContain("View raw data")
    expect(modelHtml).toContain("model-chip")
    expect(modelHtml).toContain('data-raw-data-trigger="model"')

    const evalHtml = renderToStaticMarkup(
      createElement(RawDataButton, {
        evalSummary: {
          evaluation_id: "hle",
          evaluation_name: "HLE",
          composite_benchmark_key: "hle",
          composite_benchmark_name: "HLE",
          metric_config: {
            evaluation_description: "Accuracy",
            lower_is_better: false,
            score_type: "continuous",
          },
          model_results: [],
          models_count: 0,
          evaluator_names: [],
          source_types: [],
          third_party_ratio: 0,
          missing_generation_config_count: 0,
          best_model: null,
          worst_model: null,
          avg_score: 0,
          avg_score_norm: null,
        },
      }),
    )
    expect(evalHtml).toContain("View raw data")
    expect(evalHtml).toContain("eval-card-trigger")
    expect(evalHtml).toContain('data-raw-data-trigger="eval"')
  })

  it("uses a portalized z-1000 modal with Escape/backdrop dismiss and zero raw localStorage calls", () => {
    const files = [
      path.join(REPO_ROOT, "lib", "eee-raw-data.ts"),
      path.join(REPO_ROOT, "components", "raw-data-button.tsx"),
    ]
    for (const file of files) {
      const src = readFileSync(file, "utf8")
      expect(src).not.toMatch(/\b(localStorage|sessionStorage)\b/)
    }

    const buttonSrc = readFileSync(
      path.join(REPO_ROOT, "components", "raw-data-button.tsx"),
      "utf8",
    )
    expect(buttonSrc).toContain("createPortal")
    expect(buttonSrc).toContain("zIndex: 1000")
    expect(buttonSrc).toContain('e.key === "Escape"')
    expect(buttonSrc).toContain("e.target === e.currentTarget")
  })
})
