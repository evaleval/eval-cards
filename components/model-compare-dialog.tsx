"use client"

import { Fragment, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  AlertTriangle,
  ChevronDown,
  ExternalLink,
  Loader2,
  RotateCw,
} from "lucide-react"

import type { BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import { LabLogo } from "@/components/lab-logo"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import type { ComparisonIndex } from "@/lib/backend-artifacts"
import type { ModelEvaluationSummary } from "@/lib/benchmark-schema"
import { fetchComparisonIndexForModel, fetchModelSummary } from "@/lib/dashboard-data-client"
import {
  buildModelComparisonData,
  resolveModelSummaryLookupId,
} from "@/lib/model-compare"
import { comparisonRouteIdOf } from "@/lib/model-identity"
import { cn, routeIdToPath } from "@/lib/utils"

function formatDate(isoString: string | null | undefined) {
  if (!isoString) return "—"
  const numeric = Number(isoString)
  const parsedDate =
    !Number.isNaN(numeric) && !isoString.includes("-")
      ? new Date(numeric * 1000)
      : new Date(isoString)

  if (Number.isNaN(parsedDate.getTime())) return isoString

  try {
    return parsedDate.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    })
  } catch {
    return isoString
  }
}

const CONTEXT_ROWS = [
  { key: "developer", label: "Developer" },
  { key: "params", label: "Parameter range" },
  { key: "benchmarks", label: "Benchmark coverage" },
  { key: "variants", label: "Versions" },
  { key: "score_summary", label: "Score range" },
  { key: "reproducibility", label: "Re-runnability" },
  { key: "latest", label: "Latest summary" },
  { key: "updated", label: "Updated" },
] as const

interface FailedModelFetch {
  id: string
  name: string
  message: string
}

export interface ModelCompareDialogProps {
  models: BenchmarkEvaluationCardData[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Optional preloaded summaries keyed by `model.id` (used in tests or callers that already hold them). */
  initialSummaries?: Record<string, ModelEvaluationSummary>
}

export interface ModelCompareContentProps {
  models: BenchmarkEvaluationCardData[]
  summariesByModelId: Readonly<Record<string, ModelEvaluationSummary | undefined>>
  /** Each model's comparison-index slice: its merged-board cells lead its cells. */
  comparisonByModelId?: Readonly<Record<string, ComparisonIndex | null | undefined>>
  loadingModelIds: readonly string[]
  failedModels: readonly FailedModelFetch[]
  sharedOnly: boolean
  onSharedOnlyChange: (next: boolean) => void
  diveDeeperOpen: boolean
  onDiveDeeperOpenChange: (next: boolean) => void
  onRetry: () => void
  /** Render the dialog header inside plain markup when used outside Radix DialogContent (e.g. static tests). */
  standalone?: boolean
}

export function ModelCompareContent({
  models,
  summariesByModelId,
  comparisonByModelId,
  loadingModelIds,
  failedModels,
  sharedOnly,
  onSharedOnlyChange,
  diveDeeperOpen,
  onDiveDeeperOpenChange,
  onRetry,
  standalone = false,
}: ModelCompareContentProps) {
  const loadingSet = useMemo(() => new Set(loadingModelIds), [loadingModelIds])
  const isLoading = loadingModelIds.length > 0

  const comparison = useMemo(
    () => buildModelComparisonData(models, summariesByModelId, comparisonByModelId),
    [models, summariesByModelId, comparisonByModelId],
  )

  const visibleBenchmarkSections = useMemo(() => {
    if (!sharedOnly) {
      return comparison.sections
    }

    return comparison.sections
      .map((group) => ({
        ...group,
        rows: group.rows.filter((row) => row.coverageCount === models.length),
      }))
      .filter((group) => group.rows.length > 0)
  }, [comparison.sections, models.length, sharedOnly])

  const showInitialSkeleton = isLoading && comparison.rows.length === 0

  return (
    <div className="flex h-full min-h-0 flex-col">
      {standalone ? (
        <div className="shrink-0 space-y-1.5 border-b border-[color:var(--border-soft)] bg-[color:var(--bg)] px-5 py-4 pr-12 text-left sm:px-6 sm:py-5">
          <div className="kicker">Side-By-Side Comparison</div>
          <h1 className="text-xl font-bold tracking-tight text-[color:var(--fg)] sm:text-2xl">
            Compare Selected Models
          </h1>
          <p className="text-[13px] leading-relaxed text-[color:var(--fg-muted)]">
            Start with the benchmark table. Use the context table when you need coverage breadth, version spread, or score range detail.
          </p>
        </div>
      ) : (
        <DialogHeader className="shrink-0 space-y-1.5 border-b border-[color:var(--border-soft)] bg-[color:var(--bg)] px-5 py-4 pr-12 text-left sm:px-6 sm:py-5">
          <div className="kicker">Side-By-Side Comparison</div>
          <DialogTitle className="text-xl font-bold tracking-tight text-[color:var(--fg)] sm:text-2xl">
            Compare Selected Models
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed text-[color:var(--fg-muted)]">
            Start with the benchmark table. Use the context table when you need coverage breadth, version spread, or score range detail.
          </DialogDescription>
        </DialogHeader>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-5 sm:px-6 sm:py-6">
        <div className="space-y-8">
          <section>
            <div className="section-head flex-wrap gap-3">
              <h2>Benchmark comparison</h2>
              <div className="flex flex-wrap items-center gap-2.5">
                {isLoading && (
                  <span
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[color:var(--fg-muted)]"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[color:var(--accent)]" aria-hidden />
                    Loading {loadingModelIds.length} model{loadingModelIds.length === 1 ? "" : "s"}…
                  </span>
                )}
                <button
                  type="button"
                  aria-pressed={sharedOnly}
                  onClick={() => onSharedOnlyChange(!sharedOnly)}
                  disabled={showInitialSkeleton}
                  className={`btn-ec ${sharedOnly ? "" : "outline"} disabled:opacity-50`}
                  style={{ padding: "7px 14px", fontSize: 11 }}
                >
                  {sharedOnly
                    ? `Showing shared only (${comparison.sharedCount})`
                    : `Show shared only (${comparison.sharedCount})`}
                </button>
              </div>
            </div>

            <p className="mb-3 max-w-[60rem] text-[13px] leading-[1.65] text-[color:var(--fg-muted)]">
              Rows are drawn from the surfaced lead-metric benchmarks across the selected models, with shared benchmarks prioritized at the top of each section.
            </p>

            <div
              data-testid="compare-summary-counts"
              className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] uppercase tracking-[0.14em] tabular-nums text-[color:var(--fg-subtle)]"
            >
              {showInitialSkeleton ? (
                <span>Loading benchmark coverage across {models.length} selected models…</span>
              ) : (
                <>
                  <span>{comparison.rows.length} surfaced benchmarks</span>
                  <span aria-hidden>·</span>
                  <span>{comparison.sharedCount} shared across all selected models</span>
                </>
              )}
            </div>

            {failedModels.length > 0 && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[13px] text-[color:var(--fg)]"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <div className="font-medium">
                      Could not load benchmark results for{" "}
                      {failedModels.map((f) => f.name).join(", ")}.
                    </div>
                    <div className="mt-0.5 text-[12px] text-[color:var(--fg-muted)]">
                      {failedModels.length < models.length
                        ? "Showing available results for the remaining selected models."
                        : failedModels[0]?.message || "Please try again."}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRetry}
                  className="btn-ec outline shrink-0"
                  style={{ padding: "5px 12px", fontSize: 11 }}
                >
                  <RotateCw className="h-3 w-3" aria-hidden />
                  Retry
                </button>
              </div>
            )}

            <div className="overflow-x-auto border border-[color:var(--border-soft)]">
              <table className="ec-htable w-full">
                <thead className="sticky top-0 z-10 bg-[color:var(--bg)] shadow-[0_1px_0_0_var(--border-soft)]">
                  <tr>
                    <th className="w-[30%] min-w-[200px] bg-[color:var(--bg)] align-bottom">
                      Benchmark
                    </th>
                    {models.map((model) => {
                      const ctx = comparison.contextByModelId[model.id]
                      const summary = summariesByModelId[model.id]
                      const detailRoute = model.route_id || summary?.model_route_id || model.id
                      return (
                        <th
                          key={model.id}
                          className="min-w-[140px] bg-[color:var(--bg)] align-top"
                        >
                          <div className="text-[13px] font-semibold leading-snug normal-case tracking-normal text-[color:var(--fg)] break-words">
                            {model.model_name}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 min-w-0">
                            <LabLogo
                              developer={model.developer}
                              size={15}
                              className="shrink-0"
                            />
                            <span className="truncate font-mono text-[10px] uppercase tracking-[0.12em] text-[color:var(--fg-subtle)]">
                              {ctx?.developer || model.developer || "Unknown"}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 normal-case tracking-normal">
                            <span className="ec-tag" style={{ fontSize: 9.5 }}>
                              {ctx?.paramsLabel ?? "Not reported"}
                            </span>
                            <Link
                              href={`/models/${routeIdToPath(detailRoute)}`}
                              prefetch={false}
                              className="font-mono text-[10px] uppercase tracking-[0.12em] text-[color:var(--fg-muted)] transition-colors hover:text-[color:var(--accent-hover)]"
                            >
                              View →
                            </Link>
                          </div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {showInitialSkeleton ? (
                    Array.from({ length: 6 }).map((_, rowIdx) => (
                      <tr key={`skeleton-${rowIdx}`} aria-hidden="true">
                        <td>
                          <div className="h-3.5 w-36 animate-pulse rounded-xs bg-[color:var(--border-soft)]" />
                          <div className="mt-1.5 h-2.5 w-20 animate-pulse rounded-xs bg-[color:var(--bg-warm)]" />
                        </td>
                        {models.map((model) => (
                          <td key={`skeleton-${rowIdx}-${model.id}`}>
                            <div className="h-4 w-16 animate-pulse rounded-xs bg-[color:var(--border-soft)]" />
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : visibleBenchmarkSections.length === 0 ? (
                    <tr>
                      <td
                        colSpan={models.length + 1}
                        className="py-10 text-center text-[13px] text-[color:var(--fg-muted)]"
                      >
                        {sharedOnly && comparison.rows.length > 0 ? (
                          <div className="space-y-3">
                            <p>
                              No benchmarks are shared across all {models.length} selected models.
                            </p>
                            <button
                              type="button"
                              onClick={() => onSharedOnlyChange(false)}
                              className="btn-ec outline"
                              style={{ padding: "6px 14px", fontSize: 11 }}
                            >
                              Show all {comparison.rows.length} benchmarks
                            </button>
                          </div>
                        ) : (
                          <p>
                            No surfaced benchmark results are available for the selected models yet.
                          </p>
                        )}
                      </td>
                    </tr>
                  ) : (
                    visibleBenchmarkSections.map((group) => (
                      <Fragment key={group.section}>
                        <tr>
                          <td
                            colSpan={models.length + 1}
                            style={{
                              borderBottom: "1px solid var(--border-soft)",
                              borderTop: "1px solid var(--border)",
                              background: "var(--bg-warm)",
                              padding: "7px 16px",
                            }}
                            className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--accent-hover)]"
                          >
                            <span className="inline-flex items-center gap-2">
                              <span>{group.section}</span>
                              <span className="font-normal text-[color:var(--fg-subtle)] tabular-nums">
                                ({group.rows.length})
                              </span>
                            </span>
                          </td>
                        </tr>
                        {group.rows.map((row) => {
                          const bestSet = new Set(row.bestModelIds)
                          return (
                            <tr key={row.key}>
                              <td className="whitespace-normal align-middle">
                                <div className="text-[13px] font-medium leading-snug text-[color:var(--fg)]">
                                  {row.benchmark}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-[10.5px] text-[color:var(--fg-subtle)]">
                                  <span>{row.metric}</span>
                                  {row.scaleLabel && (
                                    <>
                                      <span aria-hidden>·</span>
                                      <span>{row.scaleLabel}</span>
                                    </>
                                  )}
                                </div>
                              </td>
                              {models.map((model) => {
                                const value = row.values[model.id]
                                const isBest = bestSet.has(model.id)
                                const cellLoading = !value && loadingSet.has(model.id)

                                const cellTitle = value
                                  ? [
                                      value.sourceLabel
                                        ? `Reported by ${value.sourceLabel}`
                                        : "Reported score",
                                      value.sourceCount > 1
                                        ? `(${value.sourceCount - 1} more ${value.sourceCount === 2 ? "source reports" : "sources report"} this metric)`
                                        : null,
                                      isBest
                                        ? row.lowerIsBetter
                                          ? "· Lowest among selected"
                                          : "· Highest among selected"
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" ")
                                  : undefined

                                return (
                                  <td
                                    key={`${row.key}-${model.id}`}
                                    className="align-middle"
                                    title={cellTitle}
                                  >
                                    {value ? (
                                      <div
                                        className={cn(
                                          "inline-flex items-baseline gap-1.5 font-mono text-[14.5px] tabular-nums",
                                          isBest
                                            ? "font-bold text-[color:var(--accent-hover)]"
                                            : "font-semibold text-[color:var(--fg)]",
                                        )}
                                      >
                                        <span>{value.formatted}</span>
                                        {value.sourceCount > 1 && (
                                          <span className="text-[10px] font-normal text-[color:var(--fg-subtle)]">
                                            +{value.sourceCount - 1}
                                          </span>
                                        )}
                                      </div>
                                    ) : cellLoading ? (
                                      <div className="h-4 w-14 animate-pulse rounded-xs bg-[color:var(--border-soft)]" />
                                    ) : (
                                      <span className="font-mono text-[12px] text-[color:var(--fg-subtle)]">
                                        —
                                      </span>
                                    )}
                                  </td>
                                )
                              })}
                            </tr>
                          )
                        })}
                      </Fragment>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <Collapsible
            open={diveDeeperOpen}
            onOpenChange={onDiveDeeperOpenChange}
            className="border-t border-[color:var(--border-soft)] pt-4"
          >
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 py-2 text-left transition-colors hover:text-[color:var(--accent-hover)]"
              >
                <div>
                  <div className="kicker">Dive deeper</div>
                  <div className="mt-1 text-[14px] font-semibold text-[color:var(--fg)]">
                    Show coverage and score-summary context
                  </div>
                </div>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 shrink-0 text-[color:var(--fg-muted)] transition-transform duration-200",
                    diveDeeperOpen && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="pt-4">
              <div className="overflow-x-auto border border-[color:var(--border-soft)]">
                <table className="ec-htable w-full">
                  <thead>
                    <tr>
                      <th className="w-[180px] min-w-[150px]">Signal</th>
                      {models.map((model) => (
                        <th
                          key={`${model.id}-context`}
                          className="min-w-[160px] align-top"
                        >
                          <div className="flex items-center gap-1.5 text-[13px] font-semibold normal-case tracking-normal text-[color:var(--fg)]">
                            <LabLogo
                              developer={model.developer}
                              size={14}
                              className="shrink-0"
                            />
                            <span className="break-words">{model.model_name}</span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {CONTEXT_ROWS.map((row) => (
                      <tr key={row.key}>
                        <td className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
                          {row.label}
                        </td>
                        {models.map((model) => {
                          const ctx = comparison.contextByModelId[model.id]
                          if (!ctx) {
                            return (
                              <td
                                key={`${model.id}-${row.key}`}
                                className="align-top text-[13px] text-[color:var(--fg-subtle)]"
                              >
                                —
                              </td>
                            )
                          }
                          return (
                            <td
                              key={`${model.id}-${row.key}`}
                              className="align-top whitespace-normal text-[13px] text-[color:var(--fg)]"
                            >
                              {row.key === "developer" ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <LabLogo
                                    developer={model.developer}
                                    size={15}
                                    className="shrink-0"
                                  />
                                  <span>{ctx.developer}</span>
                                </span>
                              ) : null}

                              {row.key === "params" ? (
                                <span className="font-mono text-[12.5px] tabular-nums">
                                  {ctx.paramsLabel}
                                </span>
                              ) : null}

                              {row.key === "benchmarks" ? (
                                <div>
                                  <div className="font-medium tabular-nums">
                                    {ctx.benchmarksCount.toLocaleString()} covered benchmark
                                    {ctx.benchmarksCount === 1 ? "" : "s"}
                                  </div>
                                  <div className="mt-0.5 text-[12px] leading-snug text-[color:var(--fg-muted)]">
                                    {ctx.coveredBenchmarkNames.length > 0 ? (
                                      <>
                                        {ctx.coveredBenchmarkNames.slice(0, 4).join(", ")}
                                        {ctx.coveredBenchmarkNames.length > 4
                                          ? ` +${ctx.coveredBenchmarkNames.length - 4} more`
                                          : ""}
                                      </>
                                    ) : (
                                      `${ctx.evaluationsCount.toLocaleString()} reported result${ctx.evaluationsCount === 1 ? "" : "s"}`
                                    )}
                                  </div>
                                </div>
                              ) : null}

                              {row.key === "variants" ? (
                                <div>
                                  <div className="font-medium tabular-nums">
                                    {ctx.variantCount} version{ctx.variantCount === 1 ? "" : "s"}
                                  </div>
                                  <div className="mt-0.5 text-[12px] text-[color:var(--fg-muted)]">
                                    {ctx.variantLabels.length > 1
                                      ? ctx.variantLabels.slice(0, 3).join(", ") +
                                        (ctx.variantLabels.length > 3
                                          ? ` +${ctx.variantLabels.length - 3} more`
                                          : "")
                                      : ctx.variantCount > 1
                                        ? "Family-level summary spans multiple published variants"
                                        : "Single summarized variant"}
                                  </div>
                                </div>
                              ) : null}

                              {row.key === "score_summary" ? (
                                <div className="text-[12px] leading-snug tabular-nums text-[color:var(--fg-muted)]">
                                  {ctx.scoreSummaryLabel}
                                </div>
                              ) : null}

                              {row.key === "reproducibility" ? (
                                ctx.reproducibilityGapCount > 0 ? (
                                  <div>
                                    <div className="font-medium tabular-nums">
                                      {ctx.reproducibilityGapCount.toLocaleString()} leave at least one setup item undisclosed
                                    </div>
                                    <div className="mt-0.5 text-[12px] tabular-nums text-[color:var(--fg-muted)]">
                                      Out of {ctx.reproducibilityTotal.toLocaleString()} reported scores
                                      {ctx.reproducibilityDisclosurePct != null
                                        ? ` · on average ${ctx.reproducibilityDisclosurePct}% of setup items that apply disclosed`
                                        : ""}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="text-[color:var(--fg-muted)]">
                                    <div>Every result discloses every setup item that applies</div>
                                    {ctx.reproducibilityDisclosurePct != null && (
                                      <div className="mt-0.5 text-[12px] tabular-nums">
                                        on average {ctx.reproducibilityDisclosurePct}% of setup items that apply disclosed
                                      </div>
                                    )}
                                  </div>
                                )
                              ) : null}

                              {row.key === "latest" ? (
                                <div className="flex items-center gap-2">
                                  <span>{ctx.latestSourceName}</span>
                                  {ctx.sourceUrl ? (
                                    <a
                                      href={ctx.sourceUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Open latest source for ${model.model_name}`}
                                      className="shrink-0 text-[color:var(--fg-muted)] transition-colors hover:text-[color:var(--accent-hover)]"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                  ) : null}
                                </div>
                              ) : null}

                              {row.key === "updated" ? (
                                <span className="font-mono text-[12px] tabular-nums text-[color:var(--fg-muted)]">
                                  {formatDate(ctx.latestTimestamp)}
                                </span>
                              ) : null}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </div>
    </div>
  )
}

export function ModelCompareDialog({
  models,
  open,
  onOpenChange,
  initialSummaries,
}: ModelCompareDialogProps) {
  const [sharedOnly, setSharedOnly] = useState(false)
  const [diveDeeperOpen, setDiveDeeperOpen] = useState(false)
  const [summariesByModelId, setSummariesByModelId] = useState<
    Record<string, ModelEvaluationSummary>
  >(() => (initialSummaries ? { ...initialSummaries } : {}))
  const [comparisonByModelId, setComparisonByModelId] = useState<Record<string, ComparisonIndex | null>>({})
  const [loadingModelIds, setLoadingModelIds] = useState<string[]>([])
  const [failedModels, setFailedModels] = useState<FailedModelFetch[]>([])
  const [retryNonce, setRetryNonce] = useState(0)

  // Keep preloaded summaries synced if caller supplies them.
  useEffect(() => {
    if (!initialSummaries) return
    setSummariesByModelId((prev) => ({ ...prev, ...initialSummaries }))
  }, [initialSummaries])

  const modelSpecs = useMemo(
    () =>
      models.map((model) => ({
        id: model.id,
        name: model.model_name,
        lookupId: resolveModelSummaryLookupId(model),
      })),
    [models],
  )

  const modelSpecsKey = useMemo(
    () => modelSpecs.map((spec) => `${spec.id}::${spec.lookupId}`).join("|"),
    [modelSpecs],
  )

  // Fetch full `/api/model-summary?id=<encodedId>` payloads on demand in parallel
  // whenever the modal is open, keeping `/api/model-cards-lite` lean.
  useEffect(() => {
    if (!open || modelSpecs.length === 0) {
      setLoadingModelIds([])
      return
    }

    const pending = modelSpecs.filter(
      (spec) => spec.lookupId && !summariesByModelId[spec.id],
    )
    if (pending.length === 0) {
      setLoadingModelIds([])
      setFailedModels([])
      return
    }

    const controller = new AbortController()
    setLoadingModelIds(pending.map((spec) => spec.id))
    setFailedModels([])

    let active = true

    Promise.allSettled(
      pending.map(async (spec) => {
        const summary = await fetchModelSummary(spec.lookupId, {
          signal: controller.signal,
        })
        // The model's merged-board cells; without them a cell leads by the
        // backend's order alone, as the model page does.
        const comparison = await fetchComparisonIndexForModel(comparisonRouteIdOf(summary)).catch(() => null)
        return { spec, summary, comparison }
      }),
    ).then((results) => {
      if (!active || controller.signal.aborted) return

      const loaded: Record<string, ModelEvaluationSummary> = {}
      const comparisons: Record<string, ComparisonIndex | null> = {}
      const failures: FailedModelFetch[] = []

      results.forEach((outcome, index) => {
        const spec = pending[index]
        if (outcome.status === "fulfilled") {
          loaded[spec.id] = outcome.value.summary
          comparisons[spec.id] = outcome.value.comparison
        } else {
          const reason = outcome.reason
          if (
            reason instanceof DOMException &&
            reason.name === "AbortError"
          ) {
            return
          }
          if (
            reason &&
            typeof reason === "object" &&
            "name" in reason &&
            (reason as { name?: unknown }).name === "AbortError"
          ) {
            return
          }
          failures.push({
            id: spec.id,
            name: spec.name,
            message:
              reason instanceof Error ? reason.message : "Failed to load model summary",
          })
        }
      })

      if (Object.keys(loaded).length > 0) {
        setComparisonByModelId((prev) => ({ ...prev, ...comparisons }))
        setSummariesByModelId((prev) => ({ ...prev, ...loaded }))
      }
      setFailedModels(failures)
      setLoadingModelIds([])
    })

    return () => {
      active = false
      controller.abort()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, modelSpecsKey, retryNonce])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[86dvh] max-h-[86dvh] w-[min(96vw,1220px)] max-w-[min(96vw,1220px)] flex-col overflow-hidden rounded-none border-[color:var(--border-soft)] bg-[color:var(--bg)] p-0 text-[color:var(--fg)] shadow-[var(--shadow-card)] sm:max-w-[min(96vw,1220px)]">
        <ModelCompareContent
          models={models}
          summariesByModelId={summariesByModelId}
          comparisonByModelId={comparisonByModelId}
          loadingModelIds={loadingModelIds}
          failedModels={failedModels}
          sharedOnly={sharedOnly}
          onSharedOnlyChange={setSharedOnly}
          diveDeeperOpen={diveDeeperOpen}
          onDiveDeeperOpenChange={setDiveDeeperOpen}
          onRetry={() => setRetryNonce((n) => n + 1)}
        />
      </DialogContent>
    </Dialog>
  )
}
