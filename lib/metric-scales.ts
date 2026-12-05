/**
 * Authoritative canonical metric scale registry and resolver.
 *
 * Why this exists:
 * - Several widely-used composite indices (e.g. Artificial Analysis Intelligence
 *   Index, Coding Index, Math Index, Agentic Index, AA-Omniscience Index),
 *   judge rubrics (MT-Bench 1–10, MoralBench 0–5), and percentage benchmarks
 *   (Epoch AI LMCA, ParseBench 2, MMEB-V2/V3, FrontierCode, aiXamine, WMT25
 *   chrF++/ESA) land on the catch-all `score` metric with NULL registry bounds
 *   or inherit bogus default `[0, 1]` bounds from raw EEE records.
 * - Conversely, genuinely unbounded metrics (Elo ratings, USD prices/balances,
 *   latency in seconds/ms, throughput in tokens/sec, perplexity, WER/CER/DER,
 *   FID, PSNR, rank) can also arrive with bogus `[0, 1]` row bounds or get
 *   assigned invented data-range caps like `0 – 1620`.
 *
 * This module provides a single client-safe source of truth for resolving
 * `[min, max]`, `kind` ("bounded" | "unbounded"), canonical unit, bar
 * normalization, and human-readable scale labels across all consumers
 * (`view-data`, `merged-adapter`, `overlaps`, `tradeoff-data`, `ModelDetail`,
 * `EvalDetail`, `ModelComparisonBarGrid`, embeds).
 *
 * Client-safe: zero server imports.
 */

import type { MetricConfig } from "./benchmark-schema"
import { isPercentUnit, isPhysicalQuantityUnit } from "./score-scale"

export type MetricScaleKind = "bounded" | "unbounded"

export type MetricScaleDisplayStyle = "percent" | "index" | "points" | "plain"

export interface CanonicalMetricScale {
  /** Whether the metric has finite definitional bounds or is open-ended. */
  kind: MetricScaleKind
  /** Lower bound (finite number), or null when unbounded below. */
  min: number | null
  /** Upper bound (finite number), or null when unbounded above. */
  max: number | null
  /** Canonical unit label when known (e.g. "index", "percent", "Elo", "USD"). */
  unit?: string | null
  /** Direction when known; undefined preserves caller/record direction. */
  lowerIsBetter?: boolean | null
  /** Short human-readable label (e.g. "0–100", "1–10", "-100–100", "unbounded"). */
  label: string
  /** Preferred formatting style for bounded/unbounded numbers. */
  displayStyle?: MetricScaleDisplayStyle
  /** Authoritative source citation for this scale definition. */
  source: string
}

export interface MetricScaleQuery {
  benchmarkId?: string | null
  evaluationId?: string | null
  metricId?: string | null
  metricKey?: string | null
  metricName?: string | null
  unit?: string | null
  declaredMin?: number | null
  declaredMax?: number | null
  lowerIsBetter?: boolean | null
  /** Optional observed score(s) used to detect violated default [0, 1] bounds. */
  observedScore?: number | null
  observedMin?: number | null
  observedMax?: number | null
}

/** Normalize a benchmark, evaluation, or metric identifier into a canonical slug. */
export function normalizeScaleKey(raw: string | null | undefined): string {
  if (!raw) return ""
  let s = raw.trim()
  try {
    s = decodeURIComponent(s)
  } catch {
    // Keep raw value if percent-encoding is malformed.
  }
  // If an evaluation id has the form `<composite>/<benchmark>`, inspect the benchmark segment.
  const slashIdx = s.lastIndexOf("/")
  if (slashIdx >= 0 && slashIdx < s.length - 1) {
    s = s.slice(slashIdx + 1)
  }
  s = s.toLowerCase()
  // Strip common source prefixes used in raw adapter keys.
  s = s.replace(/^artificial[_\s-]*analysis\./, "")
  return s.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
}

/** Normalize a metric id/key without stripping slashes from e.g. `inspect_evals/...`. */
export function normalizeMetricKey(raw: string | null | undefined): string {
  if (!raw) return ""
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function isGenericCatchAllMetric(metricKey: string): boolean {
  return (
    metricKey === "" ||
    metricKey === "score" ||
    metricKey === "points" ||
    metricKey === "overall" ||
    metricKey === "overall-score" ||
    metricKey === "index"
  )
}

// ---------------------------------------------------------------------------
// Layer 1: Authoritative unbounded canonical metrics
// Mirrors eval-entity-registry/seed/metrics.yaml (.inf / -.inf definitions).
// ---------------------------------------------------------------------------

const UNBOUNDED_ELO: CanonicalMetricScale = {
  kind: "unbounded",
  min: null,
  max: null,
  unit: "Elo",
  lowerIsBetter: false,
  label: "unbounded (Elo)",
  displayStyle: "plain",
  source: "Bradley-Terry / Elo rating system (Chatbot Arena / LMArena, arXiv:2403.04132)",
}

const UNBOUNDED_USD_SIGNED: CanonicalMetricScale = {
  kind: "unbounded",
  min: null,
  max: null,
  unit: "USD",
  lowerIsBetter: false,
  label: "unbounded (USD)",
  displayStyle: "plain",
  source: "Signed monetary balance in US dollars (Vending-Bench / SMB-Bench)",
}

const UNBOUNDED_USD_COST: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  unit: "USD",
  lowerIsBetter: true,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Non-negative API / evaluation cost in USD (Artificial Analysis / ARC-AGI / BFCL)",
}

const UNBOUNDED_THROUGHPUT: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  unit: "tokens_per_second",
  lowerIsBetter: false,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Output generation throughput in tokens/sec (Artificial Analysis)",
}

const UNBOUNDED_LATENCY_SECONDS: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  unit: "seconds",
  lowerIsBetter: true,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Non-negative latency in seconds (Artificial Analysis / BFCL / Tau-Bench)",
}

const UNBOUNDED_LATENCY_MS: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  unit: "ms",
  lowerIsBetter: true,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Non-negative response latency in milliseconds",
}

const UNBOUNDED_ERROR_NONNEG: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  lowerIsBetter: true,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Non-negative error / distance / divergence metric (eval-entity-registry)",
}

const UNBOUNDED_POSITIVE_HIGHER: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  lowerIsBetter: false,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Non-negative open-ended signal/speed ratio (PSNR dB / RTFx)",
}

const UNBOUNDED_FROM_ONE_LOWER: CanonicalMetricScale = {
  kind: "unbounded",
  min: 1,
  max: null,
  lowerIsBetter: true,
  label: "≥ 1 (unbounded)",
  displayStyle: "plain",
  source: "Lower-bounded at 1, unbounded above (Perplexity / Rank / Attempts)",
}

const UNBOUNDED_FROM_ONE_HIGHER: CanonicalMetricScale = {
  kind: "unbounded",
  min: 1,
  max: null,
  lowerIsBetter: false,
  label: "≥ 1 (unbounded)",
  displayStyle: "plain",
  source: "Inception Score [1, ∞) (Salimans et al., NeurIPS 2016)",
}

const UNBOUNDED_LENGTH: CanonicalMetricScale = {
  kind: "unbounded",
  min: 0,
  max: null,
  lowerIsBetter: null,
  label: "≥ 0 (unbounded)",
  displayStyle: "plain",
  source: "Descriptive output length count (characters / words / tokens)",
}

const UNBOUNDED_LOGPROB: CanonicalMetricScale = {
  kind: "unbounded",
  min: null,
  max: 0,
  lowerIsBetter: false,
  label: "≤ 0 (unbounded below)",
  displayStyle: "plain",
  source: "Log probability (-∞, 0]",
}

const UNBOUNDED_SIGNED: CanonicalMetricScale = {
  kind: "unbounded",
  min: null,
  max: null,
  label: "unbounded",
  displayStyle: "plain",
  source: "Signed open-ended score / delta (eval-entity-registry)",
}

const UNBOUNDED_SKILL_SCORE: CanonicalMetricScale = {
  kind: "unbounded",
  min: null,
  max: 100,
  lowerIsBetter: false,
  label: "≤ 100 (unbounded below)",
  displayStyle: "plain",
  source: "Forecast skill score relative to baseline (-∞, 100] (fev-bench, arXiv:2509.26468)",
}

export const UNBOUNDED_METRIC_SCALES: Readonly<Record<string, CanonicalMetricScale>> = {
  elo: UNBOUNDED_ELO,
  "elo-rating": UNBOUNDED_ELO,
  "arena-elo": UNBOUNDED_ELO,
  "bank-balance": UNBOUNDED_USD_SIGNED,
  "price-per-1m-input-tokens": UNBOUNDED_USD_COST,
  "price-per-1m-output-tokens": UNBOUNDED_USD_COST,
  "blended-price-per-1m-tokens": UNBOUNDED_USD_COST,
  "cost-per-task": UNBOUNDED_USD_COST,
  "total-cost": UNBOUNDED_USD_COST,
  "median-output-tokens-per-second": UNBOUNDED_THROUGHPUT,
  "tokens-per-second": UNBOUNDED_THROUGHPUT,
  "median-time-to-first-token": UNBOUNDED_LATENCY_SECONDS,
  "median-time-to-first-answer-token": UNBOUNDED_LATENCY_SECONDS,
  "mean-latency": UNBOUNDED_LATENCY_SECONDS,
  "p95-latency": UNBOUNDED_LATENCY_SECONDS,
  "latency-stddev": UNBOUNDED_LATENCY_SECONDS,
  "voice-response-latency": UNBOUNDED_LATENCY_SECONDS,
  "mean-response-time": UNBOUNDED_LATENCY_MS,
  perplexity: UNBOUNDED_FROM_ONE_LOWER,
  "byte-perplexity": UNBOUNDED_FROM_ONE_LOWER,
  "word-perplexity": UNBOUNDED_FROM_ONE_LOWER,
  rank: UNBOUNDED_FROM_ONE_LOWER,
  "average-rank": UNBOUNDED_FROM_ONE_LOWER,
  "avg-attempts": UNBOUNDED_FROM_ONE_LOWER,
  "inception-score": UNBOUNDED_FROM_ONE_HIGHER,
  "average-response-length": UNBOUNDED_LENGTH,
  "average-summary-length": UNBOUNDED_LENGTH,
  "average-word-count": UNBOUNDED_LENGTH,
  logprob: UNBOUNDED_LOGPROB,
  "bits-per-byte": UNBOUNDED_ERROR_NONNEG,
  bpc: UNBOUNDED_ERROR_NONNEG,
  bpp16: UNBOUNDED_ERROR_NONNEG,
  bpsp: UNBOUNDED_ERROR_NONNEG,
  wer: UNBOUNDED_ERROR_NONNEG,
  cer: UNBOUNDED_ERROR_NONNEG,
  der: UNBOUNDED_ERROR_NONNEG,
  fid: UNBOUNDED_ERROR_NONNEG,
  mae: UNBOUNDED_ERROR_NONNEG,
  mse: UNBOUNDED_ERROR_NONNEG,
  rmse: UNBOUNDED_ERROR_NONNEG,
  crps: UNBOUNDED_ERROR_NONNEG,
  mase: UNBOUNDED_ERROR_NONNEG,
  epe: UNBOUNDED_ERROR_NONNEG,
  epe3d: UNBOUNDED_ERROR_NONNEG,
  mpjpe: UNBOUNDED_ERROR_NONNEG,
  "p-mpjpe": UNBOUNDED_ERROR_NONNEG,
  "abs-rel": UNBOUNDED_ERROR_NONNEG,
  ate: UNBOUNDED_ERROR_NONNEG,
  "chamfer-distance": UNBOUNDED_ERROR_NONNEG,
  niqe: UNBOUNDED_ERROR_NONNEG,
  "stft-distance": UNBOUNDED_ERROR_NONNEG,
  "mel-loss": UNBOUNDED_ERROR_NONNEG,
  lps: UNBOUNDED_ERROR_NONNEG,
  psnr: UNBOUNDED_POSITIVE_HIGHER,
  "average-psnr-db": UNBOUNDED_POSITIVE_HIGHER,
  rtfx: UNBOUNDED_POSITIVE_HIGHER,
  fci: UNBOUNDED_SIGNED,
  return: UNBOUNDED_SIGNED,
  "bleurt-diff": UNBOUNDED_SIGNED,
  "bleurt-max": UNBOUNDED_SIGNED,
  "bd-rate": UNBOUNDED_SIGNED,
  "bd-psnr": UNBOUNDED_SIGNED,
  "bd-ssim": UNBOUNDED_SIGNED,
  "bd-lpips": UNBOUNDED_SIGNED,
  "bd-niqe": UNBOUNDED_SIGNED,
  "bd-dists": UNBOUNDED_SIGNED,
  "monte-carlo-entropy": UNBOUNDED_SIGNED,
  "skill-score": UNBOUNDED_SKILL_SCORE,
}

// ---------------------------------------------------------------------------
// Layer 1b: Authoritative bounded canonical metrics (metric-id keyed)
// ---------------------------------------------------------------------------

export const BOUNDED_METRIC_SCALES: Readonly<Record<string, CanonicalMetricScale>> = {
  "moralbench-human-weighted-score": {
    kind: "bounded",
    min: 0,
    max: 5,
    unit: "points",
    lowerIsBetter: false,
    label: "0–5",
    displayStyle: "points",
    source: "MoralBench human-weighted 0–5 Likert score (Ji et al., arXiv:2410.18484)",
  },
  "judge-score-1-10": {
    kind: "bounded",
    min: 1,
    max: 10,
    unit: "points",
    lowerIsBetter: false,
    label: "1–10",
    displayStyle: "points",
    source: "1–10 LLM-as-a-judge rubric score (MT-Bench, Zheng et al., arXiv:2306.05685)",
  },
  "artificial-analysis-intelligence-index": {
    kind: "bounded",
    min: 0,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "0–100",
    displayStyle: "index",
    source: "Artificial Analysis Intelligence Index (artificialanalysis.ai/methodology/intelligence-benchmarking)",
  },
  "artificial-analysis-coding-index": {
    kind: "bounded",
    min: 0,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "0–100",
    displayStyle: "index",
    source: "Artificial Analysis Coding Index (artificialanalysis.ai/methodology/intelligence-benchmarking)",
  },
  "artificial-analysis-math-index": {
    kind: "bounded",
    min: 0,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "0–100",
    displayStyle: "index",
    source: "Artificial Analysis Math Index (artificialanalysis.ai/methodology/intelligence-benchmarking)",
  },
  "artificial-analysis-agentic-index": {
    kind: "bounded",
    min: 0,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "0–100",
    displayStyle: "index",
    source: "Artificial Analysis Agentic Index (artificialanalysis.ai/methodology/intelligence-benchmarking)",
  },
  "artificial-analysis-decision-index": {
    kind: "bounded",
    min: 0,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "0–100",
    displayStyle: "index",
    source: "Artificial Analysis Decision Index (artificialanalysis.ai)",
  },
  "aa-omniscience-index": {
    kind: "bounded",
    min: -100,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "-100–100",
    displayStyle: "index",
    source: "Artificial Analysis AA-Omniscience Index: -100 to 100 penalizing hallucinations (artificialanalysis.ai)",
  },
}

// ---------------------------------------------------------------------------
// Layer 2: Authoritative benchmark-level scales (when metric is catch-all `score`)
// Every entry is grounded in official benchmark documentation / papers.
// ---------------------------------------------------------------------------

const AA_INDEX_0_100 = (name: string, url: string): CanonicalMetricScale => ({
  kind: "bounded",
  min: 0,
  max: 100,
  unit: "index",
  lowerIsBetter: false,
  label: "0–100",
  displayStyle: "index",
  source: `${name} (${url})`,
})

const PERCENT_0_100 = (source: string, lowerIsBetter = false): CanonicalMetricScale => ({
  kind: "bounded",
  min: 0,
  max: 100,
  unit: "percent",
  lowerIsBetter,
  label: "0–100",
  displayStyle: "percent",
  source,
})

const MT_BENCH_1_10: CanonicalMetricScale = {
  kind: "bounded",
  min: 1,
  max: 10,
  unit: "points",
  lowerIsBetter: false,
  label: "1–10",
  displayStyle: "points",
  source: "MT-Bench 1–10 LLM-as-a-judge rating (Zheng et al., arXiv:2306.05685)",
}

const CAPARENA_NET_WINS: CanonicalMetricScale = {
  kind: "bounded",
  min: -100,
  max: 100,
  unit: "pairwise_battle_net_wins",
  lowerIsBetter: false,
  label: "-100–100",
  displayStyle: "index",
  source: "CapArena pairwise net-win score (-100 to +100) (Cheng et al., ACL 2025)",
}

export const BENCHMARK_METRIC_SCALES: Readonly<Record<string, CanonicalMetricScale>> = {
  // Artificial Analysis composite indices (0–100; AA-Omniscience is -100–100)
  "artificial-analysis-intelligence-index": AA_INDEX_0_100(
    "Artificial Analysis Intelligence Index",
    "artificialanalysis.ai/methodology/intelligence-benchmarking",
  ),
  "artificial-analysis-coding-index": AA_INDEX_0_100(
    "Artificial Analysis Coding Index",
    "artificialanalysis.ai/methodology/intelligence-benchmarking",
  ),
  "artificial-analysis-math-index": AA_INDEX_0_100(
    "Artificial Analysis Math Index",
    "artificialanalysis.ai/methodology/intelligence-benchmarking",
  ),
  "artificial-analysis-agentic-index": AA_INDEX_0_100(
    "Artificial Analysis Agentic Index",
    "artificialanalysis.ai/methodology/intelligence-benchmarking",
  ),
  "artificial-analysis-decision-index": AA_INDEX_0_100(
    "Artificial Analysis Decision Index",
    "artificialanalysis.ai",
  ),
  "aa-omniscience-index": {
    kind: "bounded",
    min: -100,
    max: 100,
    unit: "index",
    lowerIsBetter: false,
    label: "-100–100",
    displayStyle: "index",
    source: "Artificial Analysis AA-Omniscience Index (-100 to +100, artificialanalysis.ai)",
  },

  // MT-Bench (1–10 GPT-4 judge scale)
  "mt-bench": MT_BENCH_1_10,
  "mt-bench-turn-1": MT_BENCH_1_10,
  "mt-bench-turn-2": MT_BENCH_1_10,

  // Epoch AI LMCA (Pearson r × 100, displayed on 0–100 scale on Epoch AI leaderboard)
  "epoch-ai-lmca": PERCENT_0_100(
    "Epoch AI Language Model Conceptual Argumentation (LMCA) leaderboard (epoch.ai)",
  ),

  // Verified 0–100 percentage benchmarks landing on catch-all `score`
  "parsebench-2": PERCENT_0_100("ParseBench-2 severity-weighted accuracy 0–100% (parsebench.ai)"),
  "mmeb-v2": PERCENT_0_100("MMEB-V2 Massive Multimodal Embedding Benchmark 0–100% (TIGER-Lab)"),
  "mmeb-v3": PERCENT_0_100("MMEB-V3 Massive Multimodal Embedding Benchmark 0–100% (TIGER-Lab)"),
  "frontiercode-main": PERCENT_0_100("FrontierCode pass/merge rate 0–100% (Artificial Analysis)"),
  "frontiercode-extended": PERCENT_0_100("FrontierCode Extended pass/merge rate 0–100% (Artificial Analysis)"),
  "frontiercode-2-0": PERCENT_0_100("FrontierCode 2.0 pass/merge rate 0–100% (Artificial Analysis)"),
  "frontiercode-diamond": PERCENT_0_100("FrontierCode Diamond pass/merge rate 0–100% (Artificial Analysis)"),
  "la-leaderboard": PERCENT_0_100("LA Leaderboard average accuracy 0–100% (Hugging Face)"),
  "humanitys-first-exam-hfe": PERCENT_0_100("Humanity's First Exam (HFE) percentage score 0–100%"),
  "healthbench-professional": PERCENT_0_100("HealthBench Professional rubric score 0–100% (OpenAI)"),
  "healthbench-opus48-length-adjusted": PERCENT_0_100("HealthBench length-adjusted rubric score 0–100%"),
  "healthbench-professional-opus48-length-adjusted": PERCENT_0_100(
    "HealthBench Professional length-adjusted rubric score 0–100%",
  ),
  "bfcl-format-sensitivity": PERCENT_0_100(
    "BFCL Format Sensitivity percentage-point delta 0–100 (lower is better)",
    true,
  ),

  // CapArena pairwise battle net wins (-100 to +100) and caption length (unbounded tokens)
  "caparena-auto": CAPARENA_NET_WINS,
  "caparena-vs-gpt-4o": CAPARENA_NET_WINS,
  "caparena-vs-cogvlm-19b": CAPARENA_NET_WINS,
  "caparena-vs-minicpm-8b": CAPARENA_NET_WINS,
  "caparena-caption-length": UNBOUNDED_LENGTH,

  // Explicitly unbounded benchmark primary scores (never invent a fake cap)
  "agent-poker-bench": {
    kind: "unbounded",
    min: null,
    max: null,
    unit: "Elo",
    lowerIsBetter: false,
    label: "unbounded (TrueSkill/Elo)",
    displayStyle: "plain",
    source: "Vals AI Agent Poker Bench normalized TrueSkill rating × 40 anchored at 1000 (vals.ai)",
  },
  codeforces: {
    kind: "unbounded",
    min: null,
    max: null,
    unit: "Elo",
    lowerIsBetter: false,
    label: "unbounded (Elo)",
    displayStyle: "plain",
    source: "Codeforces Elo-style competitive programming rating (codeforces.com)",
  },
  cfeval: {
    kind: "unbounded",
    min: null,
    max: null,
    unit: "Elo",
    lowerIsBetter: false,
    label: "unbounded (Elo)",
    displayStyle: "plain",
    source: "CFEval Codeforces Elo rating",
  },
  "qwen-svg": {
    kind: "unbounded",
    min: null,
    max: null,
    unit: "Elo",
    lowerIsBetter: false,
    label: "unbounded (Elo)",
    displayStyle: "plain",
    source: "Qwen-SVG Arena Elo rating",
  },
  "frontier-cs-2": {
    kind: "unbounded",
    min: null,
    max: null,
    unit: "points",
    lowerIsBetter: false,
    label: "unbounded (FCI logit)",
    displayStyle: "plain",
    source: "FrontierCS Capabilities Index (logit-based IRT scale, arXiv:2512.15699)",
  },
  "foodtruck-bench": {
    kind: "unbounded",
    min: null,
    max: null,
    unit: "USD",
    lowerIsBetter: false,
    label: "unbounded (USD)",
    displayStyle: "plain",
    source: "FoodTruck Bench 30-day final net worth in USD (foodtruckbench.com)",
  },
  "smb-bench-v1": UNBOUNDED_USD_SIGNED,
  "smb-bench-v1-customer-quarters": UNBOUNDED_USD_SIGNED,
  "smb-bench-v1-normal-quarters": UNBOUNDED_USD_SIGNED,
  "smb-bench-v1-supplier-quarters": UNBOUNDED_USD_SIGNED,
  "yc-bench": UNBOUNDED_USD_SIGNED,
}

/**
 * Benchmarks where raw point totals are published by some sources while other
 * sources publish 0–1 proportions. Only applied when observed scores exceed 1.
 */
const RAW_TOTAL_BENCHMARK_SCALES: Readonly<Record<string, CanonicalMetricScale>> = {
  mme: {
    kind: "bounded",
    min: 0,
    max: 2800,
    unit: "points",
    lowerIsBetter: false,
    label: "0–2800",
    displayStyle: "points",
    source: "MME total score: 2000 perception + 800 cognition (Fu et al., arXiv:2306.13394)",
  },
  "imo-2025": {
    kind: "bounded",
    min: 0,
    max: 42,
    unit: "points",
    lowerIsBetter: false,
    label: "0–42",
    displayStyle: "points",
    source: "International Mathematical Olympiad official scoring: 6 problems × 7 points = 42",
  },
}

/** Prefix-matched benchmark families with uniform authoritative scales. */
function matchBenchmarkPrefixScale(benchKey: string): CanonicalMetricScale | null {
  if (benchKey.startsWith("chrfpp-")) {
    return {
      kind: "bounded",
      min: 0,
      max: 100,
      unit: "index",
      lowerIsBetter: false,
      label: "0–100",
      displayStyle: "index",
      source: "chrF++ character+word n-gram F-score 0–100 (Popović 2017 / WMT25)",
    }
  }
  if (benchKey.startsWith("esa-")) {
    return {
      kind: "bounded",
      min: 0,
      max: 100,
      unit: "index",
      lowerIsBetter: false,
      label: "0–100",
      displayStyle: "index",
      source: "Error Span Annotation (ESA) human translation quality score 0–100 (WMT24/WMT25)",
    }
  }
  if (
    benchKey.startsWith("geopotential-") ||
    benchKey.startsWith("surface-pressure-") ||
    benchKey.startsWith("temperature-2m-") ||
    benchKey.startsWith("temperature-850hpa-") ||
    benchKey.startsWith("humidity-700hpa-") ||
    benchKey.startsWith("wind-850hpa-") ||
    benchKey.startsWith("wind-speed-")
  ) {
    return {
      kind: "unbounded",
      min: 0,
      max: null,
      lowerIsBetter: true,
      label: "≥ 0 (unbounded)",
      displayStyle: "plain",
      source: "WeatherBench 2 forecast error (RMSE / CRPS, lower is better)",
    }
  }
  return null
}

function observedRangeFrom(query: MetricScaleQuery): { lo: number | null; hi: number | null } {
  const vals: number[] = []
  if (typeof query.observedScore === "number" && Number.isFinite(query.observedScore)) {
    vals.push(query.observedScore)
  }
  if (typeof query.observedMin === "number" && Number.isFinite(query.observedMin)) {
    vals.push(query.observedMin)
  }
  if (typeof query.observedMax === "number" && Number.isFinite(query.observedMax)) {
    vals.push(query.observedMax)
  }
  if (vals.length === 0) return { lo: null, hi: null }
  return { lo: Math.min(...vals), hi: Math.max(...vals) }
}

/**
 * Resolve the authoritative canonical scale for a benchmark / metric pair.
 *
 * Returns null only when no authoritative scale can be determined (callers
 * may keep their existing fallback). Never invents fake upper caps for
 * genuinely unbounded metrics.
 */
export function resolveMetricScale(query: MetricScaleQuery): CanonicalMetricScale | null {
  const benchKey =
    normalizeScaleKey(query.benchmarkId) || normalizeScaleKey(query.evaluationId)
  const metricIdKey = normalizeMetricKey(query.metricId)
  const metricKeyNorm = normalizeMetricKey(query.metricKey)
  const metricNameKey = normalizeMetricKey(query.metricName)
  const primaryMetricKey = metricIdKey || metricKeyNorm || metricNameKey
  const unitNorm = (query.unit ?? "").trim().toLowerCase()
  const { lo: obsLo, hi: obsHi } = observedRangeFrom(query)
  // Layers 1 and 2 speak for a metric only where its own declaration does
  // not fix another scale: declared bounds, or a fraction or percent unit, win.
  const applies = (table: CanonicalMetricScale | undefined): table is CanonicalMetricScale =>
    table != null && !declaresOtherScale(table, query, unitNorm)

  // Layer 1a: Explicit unbounded canonical metric id (always takes precedence over bogus [0, 1]).
  for (const key of [metricIdKey, metricKeyNorm, metricNameKey]) {
    const table = key ? UNBOUNDED_METRIC_SCALES[key] : undefined
    if (applies(table)) return table
  }

  // Layer 1b: Explicit bounded canonical metric id (e.g. moralbench-human-weighted-score, AA index).
  for (const key of [metricIdKey, metricKeyNorm, metricNameKey]) {
    const table = key ? BOUNDED_METRIC_SCALES[key] : undefined
    if (applies(table)) return table
  }

  // Layer 2: Authoritative benchmark-level scale (only when metric is catch-all `score`
  // or matches the benchmark id / format-sensitivity delta). Never overrides a distinct
  // secondary metric like `accuracy`, `success-rate`, or `prefix-exact-match`.
  const allowBenchmarkScale =
    isGenericCatchAllMetric(primaryMetricKey) ||
    primaryMetricKey === benchKey ||
    (benchKey === "bfcl-format-sensitivity" && primaryMetricKey === "max-delta")

  if (benchKey && allowBenchmarkScale) {
    const exact = BENCHMARK_METRIC_SCALES[benchKey]
    if (applies(exact)) {
      // Special guard for MT-Bench: if a source normalized to [0, 1] fraction (e.g. 0.0899..0.95),
      // don't force [1, 10] when every observed value is strictly <= 1.
      if (exact === MT_BENCH_1_10 && obsHi != null && obsHi <= 1.0001) {
        return null
      }
      return exact
    }

    const rawTotal = RAW_TOTAL_BENCHMARK_SCALES[benchKey]
    if (applies(rawTotal) && obsHi != null && obsHi > 1.0001 && obsHi <= (rawTotal.max ?? Infinity) + 1e-6) {
      return rawTotal
    }

    const prefixed = matchBenchmarkPrefixScale(benchKey) ?? undefined
    if (applies(prefixed)) return prefixed
  }

  // Layer 3: Physical / unbounded units (seconds, ms, USD, tokens/sec, words, Elo).
  if (unitNorm === "elo" || unitNorm === "elo_rating" || unitNorm === "elo-rating") {
    return UNBOUNDED_ELO
  }
  if (unitNorm === "usd" || unitNorm === "dollars") {
    return UNBOUNDED_USD_SIGNED
  }
  if (unitNorm === "usd_per_1m_tokens" || unitNorm === "usd_per_trajectory") {
    return UNBOUNDED_USD_COST
  }
  if (isPhysicalQuantityUnit(unitNorm) && unitNorm !== "pairwise_battle_net_wins") {
    return {
      kind: "unbounded",
      min: 0,
      max: null,
      unit: query.unit ?? unitNorm,
      lowerIsBetter: query.lowerIsBetter,
      label: "≥ 0 (unbounded)",
      displayStyle: "plain",
      source: `Physical quantity unit (${unitNorm})`,
    }
  }

  // Layer 4: Declared bounds check — honour explicit infinities and catch bogus [0, 1] defaults.
  const dMin = query.declaredMin
  const dMax = query.declaredMax
  const minIsInf = typeof dMin === "number" && !Number.isFinite(dMin)
  const maxIsInf = typeof dMax === "number" && !Number.isFinite(dMax)
  if (minIsInf || maxIsInf) {
    const finMin = typeof dMin === "number" && Number.isFinite(dMin) ? dMin : null
    const finMax = typeof dMax === "number" && Number.isFinite(dMax) ? dMax : null
    return {
      kind: "unbounded",
      min: finMin,
      max: finMax,
      unit: query.unit,
      lowerIsBetter: query.lowerIsBetter,
      label: formatScaleBounds({ min_score: finMin, max_score: finMax, scale_kind: "unbounded" }),
      displayStyle: "plain",
      source: "Registry unbounded declaration",
    }
  }

  const hasFiniteBounds =
    typeof dMin === "number" &&
    Number.isFinite(dMin) &&
    typeof dMax === "number" &&
    Number.isFinite(dMax) &&
    dMax > dMin

  if (hasFiniteBounds) {
    // Detect EEE default [0, 1] bounds violated by percentage scores (e.g. aiXamine, Epoch LMCA).
    const isBogusUnitBounds =
      dMin === 0 &&
      dMax === 1 &&
      ((obsHi != null && obsHi > 1.0001) || (obsLo != null && obsLo < -0.0001))

    if (isBogusUnitBounds) {
      if (
        (isPercentUnit(unitNorm) || unitNorm === "percentage_points") &&
        (obsLo == null || obsLo >= -1e-6) &&
        (obsHi == null || obsHi <= 100.0001)
      ) {
        return PERCENT_0_100("Explicit percent unit with 0–100 observed range", Boolean(query.lowerIsBetter))
      }
      // Violated default [0, 1] without a verified replacement: do not trust [0, 1].
      return null
    }

    return {
      kind: "bounded",
      min: dMin,
      max: dMax,
      unit: query.unit,
      lowerIsBetter: query.lowerIsBetter,
      label: `${dMin}–${dMax}`,
      displayStyle:
        dMin === 0 && dMax === 1
          ? "percent"
          : dMin === 0 && dMax === 100 && isPercentUnit(unitNorm)
            ? "percent"
            : "points",
      source: "Declared metric bounds",
    }
  }

  // Layer 5: Missing bounds + explicit percent unit (e.g. evals_view for aiXamine, ResearchGym).
  if (
    (dMin == null && dMax == null) &&
    (isPercentUnit(unitNorm) || unitNorm === "percentage_points") &&
    (obsLo == null || obsLo >= -1e-6) &&
    (obsHi == null || obsHi <= 100.0001)
  ) {
    // If every observed value sits in [0, 1] and unit is not explicitly percentage_points,
    // leave it to the caller unless max > 1 (some sources label 0..1 fractions as "percent").
    if (obsHi == null || obsHi > 1.0001) {
      return PERCENT_0_100("Explicit percent unit (0–100)", Boolean(query.lowerIsBetter))
    }
  }

  return null
}

/**
 * Whether a metric's own declaration fixes a scale other than `table`'s:
 * declared bounds (an infinite one is an open side), else a unit that fixes
 * the fraction or the percent scale.
 */
function declaresOtherScale(
  table: CanonicalMetricScale,
  query: MetricScaleQuery,
  unitNorm: string,
): boolean {
  const { declaredMin: dMin, declaredMax: dMax } = query
  const isInf = (v: number | null | undefined) => typeof v === "number" && Math.abs(v) === Infinity
  const finite = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v)
  if (isInf(dMin) || isInf(dMax) || (finite(dMin) && finite(dMax) && dMax > dMin)) {
    const side = (v: number | null | undefined) => (finite(v) ? v : null)
    return side(dMin) !== table.min || side(dMax) !== table.max
  }
  if (unitNorm === "proportion") return !(table.min === 0 && table.max === 1)
  if (isPercentUnit(unitNorm) || unitNorm === "percentage_points") {
    return !(table.min === 0 && table.max === 100)
  }
  return false
}

/**
 * Enrich / repair a `MetricConfig` using the canonical metric scale registry.
 * Fixes missing bounds (e.g. AA Intelligence Index null → 0–100), bogus [0, 1]
 * defaults on unbounded/non-unit metrics, and stamps `scale_kind`.
 */
export function applyMetricScaleToConfig(
  config: MetricConfig,
  query: Omit<MetricScaleQuery, "declaredMin" | "declaredMax">,
): MetricConfig {
  const resolved = resolveMetricScale({
    ...query,
    unit: query.unit ?? config.unit,
    lowerIsBetter: query.lowerIsBetter ?? config.lower_is_better,
    declaredMin: config.min_score,
    declaredMax: config.max_score,
  })

  if (!resolved) {
    // If declared [0, 1] is violated by observed values and no authoritative scale matched,
    // clear the bogus [0, 1] bounds rather than clamping scores to 100%.
    const { lo, hi } = observedRangeFrom(query)
    const violatedDefault01 =
      config.min_score === 0 &&
      config.max_score === 1 &&
      ((hi != null && hi > 1.0001) || (lo != null && lo < -0.0001))
    if (violatedDefault01) {
      const { min_score: _min, max_score: _max, ...rest } = config
      return rest
    }
    return config
  }

  if (resolved.kind === "unbounded") {
    const next: MetricConfig = {
      ...config,
      scale_kind: "unbounded",
      lower_is_better:
        config.lower_is_better ?? resolved.lowerIsBetter ?? null,
    }
    if (resolved.min != null && Number.isFinite(resolved.min)) {
      next.min_score = resolved.min
    } else {
      delete next.min_score
    }
    if (resolved.max != null && Number.isFinite(resolved.max)) {
      next.max_score = resolved.max
    } else {
      delete next.max_score
    }
    if (!next.unit && resolved.unit) next.unit = resolved.unit
    return next
  }

  return {
    ...config,
    scale_kind: "bounded",
    min_score: resolved.min ?? config.min_score,
    max_score: resolved.max ?? config.max_score,
    lower_is_better: config.lower_is_better ?? resolved.lowerIsBetter ?? null,
    unit: config.unit ?? resolved.unit ?? undefined,
  }
}

/**
 * Normalize a raw score onto [0, 1] using finite bounded `[min, max]`.
 * Returns null for unbounded or invalid scales (never invents a cap).
 */
export function normalizeScoreToUnit(
  score: number,
  scale: {
    min?: number | null
    max?: number | null
    kind?: MetricScaleKind | null
  } | null | undefined,
): number | null {
  if (!Number.isFinite(score) || !scale) return null
  if (scale.kind === "unbounded") return null
  const lo = scale.min
  const hi = scale.max
  if (
    typeof lo !== "number" ||
    typeof hi !== "number" ||
    !Number.isFinite(lo) ||
    !Number.isFinite(hi) ||
    hi <= lo
  ) {
    return null
  }
  const normalized = (score - lo) / (hi - lo)
  return Math.max(0, Math.min(1, normalized))
}

/**
 * Human-readable scale label for headers, spec tables, and tooltips.
 * Distinguishes finite bounds ("0 – 100"), one-sided unbounded ("≥ 0 (unbounded)"),
 * fully unbounded ("unbounded"), and genuinely missing ("not reported").
 */
export function formatScaleBounds(cfg: {
  min_score?: number | null
  max_score?: number | null
  scale_kind?: MetricScaleKind | null
}): string {
  const minRaw = cfg.min_score
  const maxRaw = cfg.max_score
  const minFinite = typeof minRaw === "number" && Number.isFinite(minRaw) ? minRaw : null
  const maxFinite = typeof maxRaw === "number" && Number.isFinite(maxRaw) ? maxRaw : null
  const explicitlyUnbounded =
    cfg.scale_kind === "unbounded" ||
    (typeof minRaw === "number" && !Number.isFinite(minRaw)) ||
    (typeof maxRaw === "number" && !Number.isFinite(maxRaw))

  if (explicitlyUnbounded) {
    if (minFinite != null && maxFinite == null) return `≥ ${minFinite} (unbounded)`
    if (minFinite == null && maxFinite != null) return `≤ ${maxFinite} (unbounded below)`
    return "unbounded"
  }
  if (minFinite != null && maxFinite != null) {
    return `${minFinite} – ${maxFinite}`
  }
  if (minFinite != null) return `≥ ${minFinite}`
  if (maxFinite != null) return `≤ ${maxFinite}`
  return "not reported"
}

/**
 * Format a numeric score on a resolved bounded scale for display in cards/tables.
 */
export function formatBoundedScaleScore(score: number, scale: CanonicalMetricScale): string {
  if (!Number.isFinite(score)) return "—"
  if (scale.displayStyle === "percent") {
    if (scale.min === 0 && scale.max === 1) {
      return `${(score * 100).toFixed(1)}%`
    }
    return `${score.toFixed(1)}%`
  }
  if (scale.displayStyle === "index") {
    return score.toFixed(1)
  }
  if (scale.displayStyle === "points") {
    if (scale.max != null && scale.max >= 100) {
      return score.toFixed(1)
    }
    return Number(score.toFixed(2)).toString()
  }
  return Number(score.toFixed(2)).toString()
}

/**
 * Known bounded higher-is-better benchmarks whose raw scores sit on a non-[0, 1]
 * scale in the warehouse, exported for `comparableReadingsSql` and saturation
 * queries in `lib/view-data.ts`.
 *
 * Each entry lists the exact warehouse `benchmark_id` spellings and `[min, max]`.
 */
export const WAREHOUSE_BOUNDED_SCALE_OVERRIDES: ReadonlyArray<{
  benchmarkIds: readonly string[]
  min: number
  max: number
}> = [
  {
    benchmarkIds: [
      "artificial-analysis-intelligence-index",
      "artificial-analysis-coding-index",
      "artificial-analysis-math-index",
      "artificial analysis agentic index",
      "artificial-analysis-agentic-index",
      "artificial analysis decision index",
      "artificial-analysis-decision-index",
      "epoch-ai lmca",
      "parsebench 2",
      "mmeb-v2",
      "mmeb v3",
      "frontiercode main",
      "frontiercode extended",
      "frontiercode 2 0",
      "frontiercode diamond",
      "la-leaderboard",
      "humanitys first exam hfe",
      "healthbench professional",
      "healthbench opus48 length adjusted",
      "healthbench professional opus48 length adjusted",
      "chrfpp_en-bho-IN",
      "chrfpp_en-mas-KE",
      "esa_en-bho-IN",
      "esa_en-mas-KE",
    ],
    min: 0,
    max: 100,
  },
  {
    benchmarkIds: ["aa-omniscience-index"],
    min: -100,
    max: 100,
  },
  {
    benchmarkIds: ["mt-bench", "mt-bench-turn-1", "mt-bench-turn-2"],
    min: 1,
    max: 10,
  },
  {
    benchmarkIds: [
      "caparena-auto",
      "caparena-vs-gpt-4o",
      "caparena-vs-cogvlm-19b",
      "caparena-vs-minicpm-8b",
    ],
    min: -100,
    max: 100,
  },
]

/**
 * Unbounded metric ids and physical units that must NEVER enter 0–1 comparable
 * standings or saturation calculations even when raw EEE rows stamped bogus
 * `min_score = 0, max_score = 1`.
 */
export const WAREHOUSE_UNBOUNDED_METRIC_IDS: readonly string[] = Object.keys(
  UNBOUNDED_METRIC_SCALES,
)

export const WAREHOUSE_UNBOUNDED_UNITS: readonly string[] = [
  "usd",
  "usd_per_1m_tokens",
  "usd_per_trajectory",
  "seconds",
  "second",
  "ms",
  "milliseconds",
  "millisecond",
  "tokens",
  "token",
  "tokens_per_second",
  "words",
  "word",
  "characters",
  "character",
  "attempts",
  "attempt",
  "guesses",
  "guess",
  "positions",
  "position",
  "ranks",
  "rank",
  "elo",
]
