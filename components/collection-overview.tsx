"use client"

/**
 * Unified Curated Study / Collection Overview (`/collections/[id]`).
 *
 * Works generically for any curated collection (both single-score small-N
 * matrices and multi-protocol / large-N paper studies like UK AISI),
 * strictly reusing EvalCards' native page classes from
 * `components/evaluator/evaluator-detail-view.tsx` (`ec-page-h1`,
 * `ec-page-lede`, `ec-page-meta`, `ec-page-meta-item`, `ec-card`, `ec-htable`).
 */

import { Fragment, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import { useAudienceMode } from "@/components/audience-mode-provider"
import type {
  CollectionOverviewModelColumn,
  CollectionOverviewOrgResolved,
  CollectionOverviewPayload,
  CollectionOverviewRowData,
} from "@/lib/collections"
import { sortModelsConsistently } from "@/lib/entity-palette"
import { formatMetricScore, isProportionUnit } from "@/lib/score-format"
import { routeIdToPath } from "@/lib/utils"

function OrgLink({ org }: { org: CollectionOverviewOrgResolved }) {
  if (org.evaluator_href) {
    return (
      <Link
        href={org.evaluator_href}
        className="underline underline-offset-2 hover:text-[color:var(--accent)]"
        style={{ color: "var(--fg)", fontWeight: 500 }}
      >
        {org.display_name}
      </Link>
    )
  }
  if (org.external_url && /^https?:\/\//.test(org.external_url)) {
    return (
      <a
        href={org.external_url}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 hover:text-[color:var(--accent)]"
        style={{ color: "var(--fg)", fontWeight: 500 }}
      >
        {org.display_name}
      </a>
    )
  }
  return <span style={{ color: "var(--fg)", fontWeight: 500 }}>{org.display_name}</span>
}

function RoleLockup({ organizations }: { organizations: CollectionOverviewOrgResolved[] }) {
  if (organizations.length === 0) return null
  const roleOrder: Array<{ role: CollectionOverviewOrgResolved["role"]; label: string }> = [
    { role: "commissioner", label: "Commissioned by" },
    { role: "evaluator", label: "Evaluated by" },
    { role: "funder", label: "Funded by" },
    { role: "author", label: "Authored by" },
    { role: "publisher", label: "Published by" },
  ]
  const clauses = roleOrder
    .map(({ role, label }) => ({
      role,
      label,
      orgs: organizations.filter((o) => o.role === role),
    }))
    .filter((c) => c.orgs.length > 0)

  if (clauses.length === 0) return null
  return (
    <div
      className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13px]"
      style={{ color: "var(--fg-muted)" }}
      data-collection-role-lockup
    >
      {clauses.map((clause, cIdx) => (
        <span key={clause.role} className="inline-flex flex-wrap items-baseline gap-1">
          {cIdx > 0 && <span style={{ color: "var(--fg-subtle)" }}>·</span>}
          <span>{clause.label}</span>
          {clause.orgs.map((org, oIdx) => (
            <span key={`${clause.role}-${org.org_id}`}>
              <OrgLink org={org} />
              {oIdx < clause.orgs.length - 1 ? "," : null}
            </span>
          ))}
        </span>
      ))}
    </div>
  )
}

function EvaluationRow({
  row,
  models,
  isMatrixMode,
  isResearchView,
}: {
  row: CollectionOverviewRowData
  models: CollectionOverviewModelColumn[]
  isMatrixMode: boolean
  isResearchView: boolean
}) {
  const isReportOnly = row.status === "not_in_logs"
  const evalHref = !isReportOnly && row.evaluation_id ? `/evals/${routeIdToPath(row.evaluation_id)}` : null
  const directionMark =
    row.lower_is_better === true ? "↓" : row.lower_is_better === false ? "↑" : "·"
  const directionTitle =
    row.lower_is_better === true
      ? "Lower is better"
      : row.lower_is_better === false
        ? "Higher is better"
        : "Non-monotonic scale"
  const fmt = (value: number) =>
    isProportionUnit(row.unit)
      ? formatMetricScore(value, "proportion")
      : formatMetricScore(value, row.unit, { scaleFractionToPercent: false })

  const rowModelsCount = row.models_count ?? Object.keys(row.cells).length
  const rowRunsCount = row.runs_count ?? rowModelsCount

  return (
    <tr
      data-collection-eval-row={row.benchmark_id}
      data-collection-eval-status={isReportOnly ? "report-only" : "live"}
    >
      <td>
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-baseline gap-x-2">
            {evalHref ? (
              <Link
                href={evalHref}
                className="font-medium hover:text-[color:var(--accent)] hover:underline underline-offset-2"
                style={{ color: "var(--fg)" }}
              >
                {row.display_name}
              </Link>
            ) : (
              <span
                className="font-medium"
                style={{ color: isReportOnly ? "var(--fg-muted)" : "var(--fg)" }}
              >
                {row.display_name}
              </span>
            )}
            {row.evaluator_display_name && (
              <span
                className="font-mono"
                style={{ fontSize: 10.5, color: "var(--fg-subtle)" }}
              >
                {row.evaluator_display_name}
              </span>
            )}
          </div>
          {row.description && (
            <div className="text-[12px] leading-snug" style={{ color: "var(--fg-muted)" }}>
              {row.description}
            </div>
          )}
        </div>
      </td>
      <td>
        {isReportOnly ? (
          <span
            className="font-mono text-[11px]"
            style={{ color: "var(--fg-subtle)" }}
            title="Included in the published study report; open evaluation runs are not part of this dataset release yet."
          >
            {row.primary_metric_label ?? "Report only"}
          </span>
        ) : (
          <div
            className="inline-flex items-baseline gap-1.5 text-[12px]"
            style={{ color: "var(--fg-muted)" }}
            title={directionTitle}
          >
            <span>{row.primary_metric_label ?? "—"}</span>
            <span
              className="font-mono"
              style={{ fontSize: 11, color: "var(--fg-subtle)" }}
              aria-label={directionTitle}
            >
              {directionMark}
            </span>
          </div>
        )}
      </td>
      {isMatrixMode ? (
        models.map((m) => {
          const cell = row.cells[m.model_key]
          const ci = isResearchView ? cell?.confidence_interval : null
          return (
            <td key={m.model_key} className="text-right font-mono tabular-nums">
              <div
                style={{
                  fontSize: 13,
                  color: cell?.score != null ? "var(--fg)" : "var(--fg-subtle)",
                  fontWeight: cell?.score != null ? 500 : 400,
                }}
              >
                {cell?.score != null ? fmt(cell.score) : "—"}
              </div>
              {ci && (
                <div style={{ fontSize: 10, color: "var(--fg-subtle)", marginTop: 1 }}>
                  [{fmt(ci.lower)}, {fmt(ci.upper)}]
                </div>
              )}
            </td>
          )
        })
      ) : (
        <>
          <td className="text-right font-mono tabular-nums" style={{ fontSize: 13, color: "var(--fg)" }}>
            {rowModelsCount.toLocaleString()}
          </td>
          <td className="text-right font-mono tabular-nums" style={{ fontSize: 13, color: "var(--fg-muted)" }}>
            {rowRunsCount.toLocaleString()}
          </td>
        </>
      )}
    </tr>
  )
}

export function CollectionOverview({
  data,
  defaultView = "all",
}: {
  data: CollectionOverviewPayload
  defaultView?: "all" | "scenarios"
}) {
  const { mode } = useAudienceMode()
  const isResearchView = mode === "research"
  const [view, setView] = useState<"all" | "scenarios">(defaultView)

  const orderedModels = useMemo(() => sortModelsConsistently(data.models), [data.models])
  const populatedGroups = useMemo(
    () => data.groups.filter((g) => g.rows.length > 0),
    [data.groups],
  )
  const evaluatorCount = useMemo(() => {
    const evaluators = data.organizations.filter((o) => o.role === "evaluator")
    return evaluators.length > 0 ? evaluators.length : data.organizations.length
  }, [data.organizations])

  const isMatrixMode =
    orderedModels.length > 0 && orderedModels.length <= 5 && !data.has_multi_protocol
  const showScenarioToggle = populatedGroups.length > 1
  const effectiveView = showScenarioToggle ? view : "all"
  const totalColSpan = 2 + (isMatrixMode ? orderedModels.length : 2)

  const resourceUrl = data.url && /^https?:\/\//.test(data.url) ? data.url : null
  const resourceLabel =
    data.resource_label?.trim() || (data.kind === "paper_study" ? "paper" : "report")

  return (
    <div data-collection-overview={data.collection_id} data-table-mode={isMatrixMode ? "matrix" : "list"}>
      <header className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="ec-page-h1">{data.display_name}</h1>
            <div className="mt-2">
              <RoleLockup organizations={data.organizations} />
            </div>
          </div>
          {resourceUrl && (
            <a
              href={resourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ec-pill inline-flex shrink-0 items-center gap-1 whitespace-nowrap uppercase tracking-wider hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
              style={{ fontSize: 10.5 }}
            >
              <span>{resourceLabel}</span>
              <ArrowUpRight className="h-3 w-3 shrink-0" />
            </a>
          )}
        </div>

        <p className="ec-page-lede mt-3">
          {data.summary ? (
            data.summary
          ) : (
            <>
              Reported <strong>{data.evaluations.length.toLocaleString()}</strong>{" "}
              {data.evaluations.length === 1 ? "evaluation" : "evaluations"} across{" "}
              <strong>{orderedModels.length.toLocaleString()}</strong>{" "}
              {orderedModels.length === 1 ? "model" : "models"}.
            </>
          )}
        </p>

        <div className="ec-page-meta mt-2">
          <div className="ec-page-meta-item">
            <span className="ec-page-meta-item-l">Evaluations</span>
            <span className="ec-page-meta-item-v">
              {data.evaluations.length.toLocaleString()}
            </span>
          </div>
          <div className="ec-page-meta-item">
            <span className="ec-page-meta-item-l">Models</span>
            <span className="ec-page-meta-item-v">
              {orderedModels.length.toLocaleString()}
            </span>
          </div>
          {evaluatorCount > 0 && (
            <div className="ec-page-meta-item">
              <span className="ec-page-meta-item-l">Evaluators</span>
              <span className="ec-page-meta-item-v">{evaluatorCount.toLocaleString()}</span>
            </div>
          )}
        </div>

        {data.caution_banner && (
          <div
            className="mt-4 px-4 py-2.5 text-[12.5px] leading-relaxed"
            style={{
              border: "1px solid var(--border-soft)",
              borderLeft: "2px solid var(--fg-muted)",
              background: "var(--bg-warm)",
              color: "var(--fg-muted)",
            }}
            data-collection-caution-banner
          >
            <span style={{ color: "var(--fg)", fontWeight: 600 }}>Study scope.</span>{" "}
            {data.caution_banner}
          </div>
        )}
      </header>

      <section aria-label="Evaluations">
        {showScenarioToggle && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex items-center gap-1 rounded-[7px] p-0.5"
              style={{
                border: "1px solid var(--border-soft)",
                background: "var(--bg-subtle)",
              }}
              role="tablist"
              aria-label="Evaluation grouping"
            >
              {(
                [
                  { id: "all" as const, label: `All Evaluations (${data.evaluations.length})` },
                  { id: "scenarios" as const, label: `By Risk Scenario (${populatedGroups.length})` },
                ] as const
              ).map((tab) => {
                const active = effectiveView === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setView(tab.id)}
                    className="cursor-pointer rounded-[5px] px-3 py-1.5 font-mono transition-colors"
                    style={{
                      fontSize: 11,
                      fontWeight: active ? 600 : 400,
                      color: active ? "var(--fg)" : "var(--fg-muted)",
                      background: active ? "var(--bg)" : "transparent",
                      boxShadow: active ? "0 1px 2px rgba(0, 0, 0, 0.05)" : "none",
                    }}
                  >
                    {tab.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="ec-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="ec-htable">
              <thead>
                <tr>
                  <th style={{ width: isMatrixMode ? "42%" : "50%" }}>Evaluation</th>
                  <th style={{ width: isMatrixMode ? "22%" : "28%" }}>Metric</th>
                  {isMatrixMode ? (
                    orderedModels.map((m) => (
                      <th key={m.model_key} className="text-right">
                        {m.display_name}
                      </th>
                    ))
                  ) : (
                    <>
                      <th className="text-right" style={{ width: "11%" }}>Models</th>
                      <th className="text-right" style={{ width: "11%" }}>Runs</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {effectiveView === "all"
                  ? data.evaluations.map((row) => (
                      <EvaluationRow
                        key={row.benchmark_id}
                        row={row}
                        models={orderedModels}
                        isMatrixMode={isMatrixMode}
                        isResearchView={isResearchView}
                      />
                    ))
                  : populatedGroups.map((group) => (
                      <Fragment key={group.id}>
                        <tr data-collection-scenario-header={group.id}>
                          <td
                            colSpan={totalColSpan}
                            style={{
                              background: "var(--bg-subtle)",
                              paddingTop: 10,
                              paddingBottom: 8,
                              fontWeight: 600,
                              fontSize: 12.5,
                              color: "var(--fg)",
                            }}
                          >
                            {group.number != null ? `${group.number}. ${group.title}` : group.title}
                          </td>
                        </tr>
                        {group.rows.map((row) => (
                          <EvaluationRow
                            key={`${group.id}-${row.benchmark_id}`}
                            row={row}
                            models={orderedModels}
                            isMatrixMode={isMatrixMode}
                            isResearchView={isResearchView}
                          />
                        ))}
                      </Fragment>
                    ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  )
}
