"use client"

import { useEffect, useMemo, useState, type ReactNode } from "react"
import { AlertTriangle, Check, ExternalLink, FlaskConical, HelpCircle, Minus } from "lucide-react"
import { Term } from "@/components/term"
import { SignalTooltip } from "@/components/signals/signal-tooltip"
import {
  formatNotAssessableReason,
  formatNotAssessableTooltip,
  resolveNotAssessableKind,
} from "@/components/signals/signal-utils"
import type { ModelResultForBenchmark } from "@/lib/eval-processing"
import type { GenerationConfig, ScoreDetails } from "@/lib/benchmark-schema"
import type { ComparabilityStatus, EvalRowReproducibility, RowAnnotations } from "@/lib/backend-artifacts"
import { SETUP_ITEMS, setupItemState, type SetupItem, type SetupItemState } from "@/lib/setup-items"

export interface RowMetricComparability {
  label: string
  status?: ComparabilityStatus | null
  annotations?: RowAnnotations | null
}

interface ResearcherReproducibilityCardProps {
  modelResult: ModelResultForBenchmark
  /**
   * Benchmark identifier used to pick the right per-eval row when fetching
   * enrichment from the model's full record. The eval-detail endpoint
   * synthesizes leaderboard rows without `generation_config`, so we top up
   * lazily on row expand from /api/eval-row-config.
   */
  benchmarkKey?: string
  evalName?: string
  /** The snapshot the page's rows came from (`summary.snapshot_id`). */
  snapshotId?: string | null
  /** Per-metric comparability verdicts for multi-metric rows. When omitted,
   *  falls back to `modelResult.comparability_status` and its annotations. */
  comparabilityByMetric?: readonly RowMetricComparability[]
}

const KNOWN_DECODING_KEYS = ["temperature", "top_p", "top_k", "max_tokens", "seed", "reasoning"] as const

// Keys that belong to agentic eval setups, surfaced in their own group rather
// than dumped under "decoding" extras as raw JSON.
const KNOWN_AGENT_KEYS = [
  "agentic_eval_config",
  "max_attempts",
  "eval_limits",
  "eval_plan",
  "sandbox",
  "max_turns",
  "message_limit",
] as const

const KEY_LABEL: Record<string, string> = {
  temperature: "temperature",
  top_p: "top-p",
  top_k: "top-k",
  max_tokens: "max tokens",
  seed: "seed",
  reasoning: "reasoning mode",
  n: "samples per prompt",
  best_of: "best-of-N",
  num_samples: "samples per prompt",
  num_runs: "runs",
  n_shot: "n-shot",
  num_fewshot: "few-shot examples",
  fewshot: "few-shot examples",
  agentic_eval_config: "tools available",
  max_attempts: "max attempts",
  eval_limits: "eval limits",
  eval_plan: "eval plan",
  sandbox: "sandbox",
  max_turns: "max turns",
  message_limit: "message limit",
}

/**
 * Try to render a structured agentic config object as a short, readable
 * string. Falls back to null so the caller can use the generic formatter.
 */
function formatAgentValue(key: string, value: unknown): string | null {
  if (value == null) return null
  if (typeof value !== "object") return null

  if (key === "agentic_eval_config") {
    const tools = (value as { available_tools?: unknown }).available_tools
    if (Array.isArray(tools)) {
      const names = tools
        .map((t) => (t && typeof t === "object" ? (t as { name?: unknown }).name : null))
        .filter((n): n is string => typeof n === "string" && n.length > 0)
      if (names.length === 0) return "no tools"
      if (names.length <= 4) return `${names.length} tools: ${names.join(", ")}`
      return `${names.length} tools: ${names.slice(0, 4).join(", ")} +${names.length - 4}`
    }
  }

  if (key === "eval_limits") {
    const obj = value as Record<string, unknown>
    const parts: string[] = []
    for (const k of ["message_limit", "max_messages", "token_limit", "max_tokens"]) {
      if (typeof obj[k] === "number") parts.push(`${k.replace(/_/g, " ")}: ${obj[k]}`)
    }
    if (parts.length > 0) return parts.join(", ")
  }

  if (key === "eval_plan") {
    const name = (value as { name?: unknown }).name
    const steps = (value as { steps?: unknown }).steps
    if (typeof name === "string" && Array.isArray(steps)) return `${name} (${steps.length} step${steps.length === 1 ? "" : "s"})`
    if (typeof name === "string") return name
  }

  if (key === "sandbox") {
    const keys = Object.keys(value as Record<string, unknown>)
    if (keys.length === 0) return "default"
    return keys.join(", ")
  }

  return null
}

function pickFromAdditional(value: unknown, keys: string[]): unknown | undefined {
  if (!value || typeof value !== "object") return undefined
  const obj = value as Record<string, unknown>
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null) return obj[k]
  }
  return undefined
}

/**
 * Renders any value as a short string for the parameter cards. Returns null
 * when the value is empty so the caller can render "Not disclosed" instead.
 */
function formatValue(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value === "boolean") return value ? "yes" : "no"
  if (typeof value === "number") return Number.isInteger(value) ? value.toString() : value.toFixed(3)
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed.length === 0 ? null : trimmed
  }
  try {
    return JSON.stringify(value)
  } catch {
    return null
  }
}

function notCountedReason(item: SetupItem & { state: SetupItemState }): string | undefined {
  return item.state === "not_applicable" ? item.notApplicableReason : item.unknownReason
}

/** The backend sends each disclosed value as JSON text. */
function formatEvidenceValue(value: string | null): string | null {
  if (value === null) return null
  try {
    return formatValue(JSON.parse(value))
  } catch {
    return formatValue(value)
  }
}

/** "protocol.reasoning_effort" -> "reasoning effort". The namespace is
 *  plumbing; the reader wants the field. */
export function fieldNameOf(path: string): string {
  return path.slice(path.lastIndexOf(".") + 1).replace(/_/g, " ")
}

/** Deduplicate human-readable accepted schema field names while preserving order. */
export function dedupeFieldNames(paths: readonly string[]): string[] {
  return Array.from(new Set(paths.map(fieldNameOf).filter(Boolean)))
}

function ParamRow({
  label,
  value,
  termKey,
  hint,
  notApplicable,
}: {
  label: string
  value: ReactNode | null
  termKey?: string
  hint?: string
  notApplicable?: boolean
}) {
  const isMissing = value === null || value === undefined
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-[color:var(--border-soft)] py-1.5 text-[13px] last:border-0">
      <span style={{ color: "var(--fg-muted)" }}>
        {termKey ? <Term term={termKey}>{label}</Term> : label}
      </span>
      {isMissing && notApplicable ? (
        <SignalTooltip content="This run has no such control, so it is not counted against the source.">
          <span className="cursor-help text-xs font-medium" style={{ color: "var(--fg-subtle)" }}>
            —
          </span>
        </SignalTooltip>
      ) : isMissing ? (
        <SignalTooltip
          content={
            hint ??
            "This parameter wasn't reported by the source. Without it, the result may not be exactly reproducible."
          }
        >
          <span className="inline-flex cursor-help items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3 w-3" /> Not disclosed
          </span>
        </SignalTooltip>
      ) : (
        <span className="font-mono text-[12.5px] font-medium tabular-nums" style={{ color: "var(--fg)" }}>
          {value}
        </span>
      )}
    </div>
  )
}

interface FieldSpec {
  label: string
  value: string | null
  termKey?: string
  hint?: string
  notApplicable?: boolean
}

interface FieldGroup {
  title: string
  fields: FieldSpec[]
}

/**
 * Compact, scannable reproducibility drawer for researcher mode.
 * Replaces the duplicated pill strip + full-width list with a single
 * breathable 4×2 hairline-bordered tile grid and deduplicated tooltips.
 */
export function ResearcherReproducibilityCard({
  modelResult,
  benchmarkKey,
  evalName,
  snapshotId,
  comparabilityByMetric,
}: ResearcherReproducibilityCardProps) {
  const [enrichedGen, setEnrichedGen] = useState<GenerationConfig | null>(null)
  const [enrichedScore, setEnrichedScore] = useState<ScoreDetails | null>(null)
  const [loading, setLoading] = useState(false)
  const [evidence, setEvidence] = useState<EvalRowReproducibility | null>(null)
  const [evidenceLoading, setEvidenceLoading] = useState(false)

  useEffect(() => {
    const inlineGen = modelResult.result.generation_config
    const inlineScoreOk =
      modelResult.score_details.standard_error != null ||
      modelResult.score_details.confidence_interval != null ||
      modelResult.score_details.sample_size != null
    const hasInlineArgs =
      !!inlineGen &&
      typeof inlineGen === "object" &&
      "generation_args" in inlineGen &&
      Object.keys((inlineGen as { generation_args?: Record<string, unknown> }).generation_args ?? {}).length > 0
    if (hasInlineArgs && inlineScoreOk) return

    const modelId = modelResult.model_info.id
    if (!modelId) return

    const params = new URLSearchParams({ model_id: modelId })
    if (benchmarkKey) params.set("benchmark_key", benchmarkKey)
    if (evalName) params.set("eval_name", evalName)

    let cancelled = false
    setLoading(true)
    fetch(`/api/eval-row-config?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return
        if (data.generation_config) setEnrichedGen(data.generation_config as GenerationConfig)
        if (data.score_details) setEnrichedScore(data.score_details as ScoreDetails)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [modelResult, benchmarkKey, evalName])

  useEffect(() => {
    const resultRow = modelResult.result_row
    setEvidence(null)
    if (resultRow == null || !snapshotId) return

    let cancelled = false
    setEvidenceLoading(true)
    const params = new URLSearchParams({ row: String(resultRow), snapshot: snapshotId })
    fetch(`/api/eval-row-reproducibility?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setEvidence(data as EvalRowReproducibility)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setEvidenceLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [modelResult.result_row, snapshotId])

  const gen = modelResult.result.generation_config ?? enrichedGen ?? undefined
  const args = gen?.generation_args ?? {}
  const scoreDetails = {
    ...modelResult.score_details,
    sample_size: modelResult.score_details.sample_size ?? enrichedScore?.sample_size,
    standard_error: modelResult.score_details.standard_error ?? enrichedScore?.standard_error,
    confidence_interval:
      modelResult.score_details.confidence_interval ?? enrichedScore?.confidence_interval,
  }
  const additional =
    typeof gen?.additional_details === "object" && gen?.additional_details !== null
      ? (gen.additional_details as Record<string, unknown>)
      : null

  const argsKeys = Object.keys(args)
  const extraDecodingKeys = argsKeys.filter(
    (k) =>
      !KNOWN_DECODING_KEYS.includes(k as (typeof KNOWN_DECODING_KEYS)[number]) &&
      !KNOWN_AGENT_KEYS.includes(k as (typeof KNOWN_AGENT_KEYS)[number]),
  )
  const agentKeysPresent = KNOWN_AGENT_KEYS.filter((k) => args[k] != null)
  const hasAgentSetup = agentKeysPresent.length > 0

  const shots = pickFromAdditional(additional, ["num_fewshot", "n_shot", "shots", "fewshot"])
  const samplesPerPrompt = pickFromAdditional(additional, ["n", "num_samples", "samples_per_prompt"]) ?? args["n"]
  const bestOf = pickFromAdditional(additional, ["best_of", "best_of_n"]) ?? args["best_of"]
  const numRuns = pickFromAdditional(additional, ["num_runs", "n_runs", "runs"])
  const scoringMethod = pickFromAdditional(additional, ["scoring", "scoring_method", "judge", "evaluator"])
  const evalLibrary = pickFromAdditional(additional, ["eval_library", "harness", "framework"])
  const evalLibraryVersion = pickFromAdditional(additional, ["eval_library_version", "harness_version"])

  const groups: FieldGroup[] = [
    {
      title: "Decoding",
      fields: [
        {
          label: "temperature",
          termKey: "temperature",
          value: formatValue(args.temperature),
          hint: "Temperature controls randomness. Without it, others can't recreate the same outputs.",
        },
        { label: "top-p", termKey: "top-p", value: formatValue(args.top_p) },
        { label: "top-k", termKey: "top-k", value: formatValue(args.top_k) },
        { label: "max tokens", value: formatValue(args.max_tokens) },
        { label: "seed", value: formatValue(args.seed) },
        ...extraDecodingKeys.map((k) => ({
          label: KEY_LABEL[k] ?? k.replace(/_/g, " "),
          value: formatValue(args[k]),
        })),
      ],
    },
    {
      title: "Sampling",
      fields: [
        {
          label: "few-shot examples",
          termKey: "few-shot",
          value: formatValue(shots),
          hint: "How many worked examples were included in the prompt before the question.",
        },
        {
          label: "samples per prompt",
          value: formatValue(samplesPerPrompt),
          hint: "Number of completions generated per question.",
        },
        {
          label: "best-of-N",
          termKey: "best-of-n",
          value: formatValue(bestOf),
          hint: "Whether the score reflects the best of multiple attempts (inflates results vs. single-attempt).",
        },
        {
          label: "runs averaged",
          value: formatValue(numRuns),
          hint: "How many evaluation runs were averaged to produce the reported number.",
        },
        {
          label: "test instances",
          value: formatValue(scoreDetails.sample_size),
          hint: "Number of items in the test set the model was scored on.",
        },
      ],
    },
    ...(hasAgentSetup
      ? [
          {
            title: "Agent setup",
            fields: agentKeysPresent.map((k) => ({
              label: KEY_LABEL[k] ?? k.replace(/_/g, " "),
              value: formatAgentValue(k, args[k]) ?? formatValue(args[k]),
              hint:
                k === "agentic_eval_config"
                  ? "Tools the agent could call during the run."
                  : k === "max_attempts"
                    ? "Maximum independent attempts the agent gets per task."
                    : k === "eval_limits"
                      ? "Hard caps the harness enforced on the run (messages, tokens, etc.)."
                      : k === "eval_plan"
                        ? "Solver/plan the harness used to drive the agent."
                        : k === "sandbox"
                          ? "Environment in which the agent ran (e.g. docker, local)."
                          : undefined,
            })),
          } as FieldGroup,
        ]
      : []),
    {
      title: "Scoring & uncertainty",
      fields: [
        {
          label: "scoring method",
          value: formatValue(scoringMethod),
          hint: "Exact match, LLM-as-judge, human grading, etc. Determines what 'correct' means.",
        },
        { label: "standard error", value: formatValue(scoreDetails.standard_error) },
        {
          label: "confidence interval",
          value: (() => {
            const ci = scoreDetails.confidence_interval
            if (!ci) return null
            const lower = formatValue(ci.lower)
            const upper = formatValue(ci.upper)
            if (lower === null || upper === null) return null
            const level = formatValue(ci.confidence_level)
            return level !== null ? `${lower}–${upper} (${level}%)` : `${lower}–${upper}`
          })(),
        },
        { label: "eval library", value: formatValue(evalLibrary) },
        { label: "library version", value: formatValue(evalLibraryVersion) },
      ],
    },
  ]

  const gap = modelResult.result.evalcards?.annotations?.reproducibility_gap
  const items = useMemo(
    () =>
      SETUP_ITEMS.map((spec) => {
        const found = evidence?.evidence.find((entry) => entry.item === spec.id)
        const acceptedNames = dedupeFieldNames(evidence?.accepted_fields[spec.id] ?? [])
        return {
          ...spec,
          state: setupItemState(gap, spec.id),
          field: found?.field ?? null,
          value: found?.value ?? null,
          acceptedNames,
        }
      }),
    [gap, evidence],
  )

  const disclosedFields = items.filter((item) => item.state === "disclosed").length
  const totalFields = disclosedFields + items.filter((item) => item.state === "missing").length
  const allDisclosed = totalFields > 0 && disclosedFields === totalFields
  const hasGaps = totalFields > 0 && disclosedFields < totalFields

  const otherReportedFields = useMemo(() => {
    if (!evidence) return []
    const scoredLabels = new Set(
      Object.values(evidence.accepted_fields)
        .flat()
        .map((path) => path.slice(path.lastIndexOf(".") + 1).replace(/[^a-z0-9]/gi, "").toLowerCase()),
    )
    return groups
      .flatMap((g) => g.fields)
      .filter(
        (f) =>
          f.value !== null &&
          !scoredLabels.has(f.label.replace(/[^a-z0-9]/gi, "").toLowerCase()),
      )
  }, [groups, evidence])

  const comparabilityEntries = useMemo(() => {
    const raw: readonly RowMetricComparability[] =
      comparabilityByMetric && comparabilityByMetric.length > 0
        ? comparabilityByMetric
        : [
            {
              label: "Divergence check",
              status: modelResult.comparability_status,
              annotations: modelResult.result.evalcards?.annotations,
            },
          ]
    return raw.map((entry) => ({
      label: entry.label,
      naKind: resolveNotAssessableKind(entry.annotations, entry.status),
      hasVariant: entry.annotations?.variant_divergence?.has_variant_divergence === true,
      hasCrossParty: entry.annotations?.cross_party_divergence?.has_cross_party_divergence === true,
    }))
  }, [comparabilityByMetric, modelResult])

  const hasNotAssessableMetric = comparabilityEntries.some((entry) => entry.naKind !== null)

  const badgeStyle =
    loading || evidenceLoading || totalFields === 0
      ? {
          borderColor: "var(--border-soft)",
          background: "var(--bg-warm)",
          color: "var(--fg-muted)",
        }
      : allDisclosed
        ? {
            borderColor: "color-mix(in srgb, var(--sig-reproducibility) 38%, transparent)",
            background: "color-mix(in srgb, var(--sig-reproducibility) 11%, transparent)",
            color: "var(--sig-reproducibility)",
          }
        : {
            borderColor: "color-mix(in srgb, var(--accent-ochre, #d97706) 40%, transparent)",
            background: "color-mix(in srgb, var(--accent-ochre, #d97706) 11%, transparent)",
            color: "var(--fg)",
          }

  return (
    <section
      className="rounded-md"
      style={{
        padding: "16px 18px",
        border: "1px solid var(--border-soft)",
        background: "var(--card, var(--bg))",
      }}
    >
      {/* Compact Header Strip */}
      <header className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <FlaskConical className="h-4 w-4 shrink-0" style={{ color: "var(--sig-reproducibility)" }} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h4 className="m-0 text-[13.5px] font-semibold tracking-tight" style={{ color: "var(--fg)" }}>
                Reproducibility
              </h4>
              <span className="text-[12.5px]" style={{ color: "var(--fg-muted)" }}>
                {disclosedFields === 0 && totalFields > 0
                  ? "No applicable setup items were disclosed by the source."
                  : "Setup items a re-run needs; non-applicable items are excluded from the count."}
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {modelResult.source_metadata.source_url && (
            <a
              href={modelResult.source_metadata.source_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[12px] font-medium underline-offset-4 hover:underline"
              style={{ color: "var(--accent)" }}
            >
              Original source <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <span
            className="inline-flex items-center rounded border px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums"
            style={badgeStyle}
          >
            {loading || evidenceLoading
              ? "Loading…"
              : totalFields > 0
                ? `${disclosedFields}/${totalFields} disclosed`
                : "Not scorable"}
          </span>
        </div>
      </header>

      {/* Comfortable 4×2 hairline-bordered setup grid (no redundant pill row) */}
      <div
        className="grid grid-cols-1 overflow-hidden rounded border sm:grid-cols-2 lg:grid-cols-4"
        style={{
          borderColor: "var(--border-soft)",
          background: "var(--border-soft)",
          gap: "1px",
        }}
      >
        {items.map((item) => {
          const checkedFieldsNote =
            item.acceptedNames.length > 0
              ? `Checked fields: ${item.acceptedNames.join(", ")}.`
              : null

          const tooltipBody =
            item.state === "disclosed"
              ? [
                  item.field ? `Disclosed via ${fieldNameOf(item.field)}.` : "Disclosed by source.",
                  item.hint,
                ].join(" ")
              : item.state === "missing"
                ? ["Applies to this run; the source did not disclose it.", item.hint, checkedFieldsNote].filter(Boolean).join(" ")
                : [notCountedReason(item) ?? "Not counted for this run.", checkedFieldsNote]
                    .filter(Boolean)
                    .join(" ")

          const valueDisplay =
            item.state === "disclosed"
              ? formatEvidenceValue(item.value) ?? "Reported"
              : null

          return (
            <div
              key={item.id}
              className="flex min-w-0 flex-col justify-between gap-2 px-3.5 py-3"
              style={{
                background:
                  item.state === "missing"
                    ? "color-mix(in srgb, var(--accent-ochre, #d97706) 4%, var(--card, var(--bg)))"
                    : "var(--card, var(--bg))",
              }}
              title={tooltipBody}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  {item.state === "disclosed" ? (
                    <Check
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--sig-reproducibility)" }}
                      aria-hidden
                    />
                  ) : item.state === "missing" ? (
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                      aria-hidden
                    />
                  ) : (
                    <Minus
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--fg-subtle)" }}
                      aria-hidden
                    />
                  )}
                  <span
                    className="truncate text-[12px] font-medium"
                    style={{
                      color:
                        item.state === "disclosed" || item.state === "missing"
                          ? "var(--fg-muted)"
                          : "var(--fg-subtle)",
                    }}
                  >
                    {item.label}
                  </span>
                </span>

                <SignalTooltip content={tooltipBody}>
                  <span
                    className="inline-flex shrink-0 cursor-help items-center"
                    style={{ color: "var(--fg-subtle)" }}
                    aria-label={`Details for ${item.label}`}
                  >
                    <HelpCircle className="h-3 w-3 opacity-65 hover:opacity-100" />
                  </span>
                </SignalTooltip>
              </div>

              <div className="min-w-0">
                {item.state === "disclosed" ? (
                  <div className="truncate text-[13.5px] font-semibold tabular-nums" style={{ color: "var(--fg)" }}>
                    {valueDisplay}
                  </div>
                ) : item.state === "missing" ? (
                  <div className="text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
                    Not disclosed
                  </div>
                ) : (
                  <div
                    className="text-[13px] font-medium"
                    style={{ color: "var(--fg-subtle)" }}
                    aria-label={
                      item.state === "not_applicable"
                        ? "Not applicable"
                        : "Applicability not reported"
                    }
                  >
                    —
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {otherReportedFields.length > 0 && (
        <div className="mt-4 border-t border-[color:var(--border-soft)] pt-3">
          <div className="mb-1.5 text-[12px] font-semibold" style={{ color: "var(--fg-muted)" }}>
            Also reported
          </div>
          <div className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {otherReportedFields.map((f) => (
              <ParamRow key={f.label} label={f.label} termKey={f.termKey} value={f.value} hint={f.hint} />
            ))}
          </div>
        </div>
      )}

      {hasNotAssessableMetric && (
        <div className="mt-4 border-t border-[color:var(--border-soft)] pt-3">
          <div className="mb-1.5 text-[12px] font-semibold" style={{ color: "var(--fg-muted)" }}>
            Comparability
          </div>
          <div>
            {comparabilityEntries.map((entry, idx) => (
              <div
                key={`${entry.label}-${idx}`}
                className="flex items-baseline justify-between gap-3 border-b border-[color:var(--border-soft)] py-1.5 text-[13px] last:border-0"
              >
                <span style={{ color: "var(--fg)" }}>{entry.label}</span>
                {entry.naKind ? (
                  <SignalTooltip content={formatNotAssessableTooltip(entry.naKind, "research")}>
                    <span
                      className="shrink-0 cursor-help font-mono text-xs"
                      style={{ color: "var(--fg-subtle)" }}
                    >
                      Not assessable ({formatNotAssessableReason(entry.naKind)})
                    </span>
                  </SignalTooltip>
                ) : entry.hasVariant || entry.hasCrossParty ? (
                  <span className="shrink-0 text-xs font-medium text-rose-700 dark:text-rose-300">
                    {[
                      entry.hasVariant ? "Variant divergence" : null,
                      entry.hasCrossParty ? "Cross-party divergence" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                ) : (
                  <span className="shrink-0 text-xs" style={{ color: "var(--fg-muted)" }}>
                    Assessed · no divergence
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Subtle status note only when gaps exist & no other footer content */}
      {hasGaps && !hasNotAssessableMetric && otherReportedFields.length === 0 && (
        <p className="mt-2.5 mb-0 text-[11.5px]" style={{ color: "var(--fg-subtle)" }}>
          Hover any item&apos;s <span className="font-mono">?</span> icon to see which schema fields were checked.
        </p>
      )}
    </section>
  )
}
