"use client"

import { Fragment, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronDown, ChevronRight, ChevronUp, ChevronsUpDown } from "lucide-react"

import { LabLogo } from "@/components/lab-logo"
import type { BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import { AREAS, areaColor, areaOf, type AreaId } from "@/lib/benchmark-areas"
import { normalizeDeveloperName } from "@/lib/known-developers"
import { modelOpenness } from "@/lib/model-openness"
import {
  stripDeveloperPrefix,
  type ModelVariantGroup,
  type ModelVariantModifiers,
} from "@/lib/model-variant-parser"
import { cn, routeIdToPath } from "@/lib/utils"

export type ModelTableSortCol =
  | "name"
  | "developer"
  | "released"
  | "params"
  | "results"

export type ModelTableExtendedSortCol =
  | ModelTableSortCol
  | "coverage"
  | "verified"
  | "repro"

interface ModelTableProps<TSort extends ModelTableExtendedSortCol = ModelTableSortCol> {
  rows: BenchmarkEvaluationCardData[]
  /** Optional grouped variant families from `groupModelVariants()`. When provided,
   *  each group renders as one parent row with an inline `+N configs` expander. */
  groups?: ModelVariantGroup<BenchmarkEvaluationCardData>[]
  selectedIds: string[]
  onToggleSelect: (id: string) => void
  maxCompare: number
  sortCol: TSort
  sortDir: "asc" | "desc"
  onSort: (col: TSort) => void
  /** Enable sorting on the extended Coverage / Verified / Repro columns. */
  sortableExtras?: boolean
}

function buildModifierPills(modifiers: ModelVariantModifiers): Array<{ key: string; label: string; tone: "scaffold" | "effort" | "thinking" | "meta" }> {
  const pills: Array<{ key: string; label: string; tone: "scaffold" | "effort" | "thinking" | "meta" }> = []
  if (modifiers.scaffold) {
    for (const part of modifiers.scaffold.split(/,\s*/).filter(Boolean)) {
      pills.push({ key: `sc-${part}`, label: part, tone: "scaffold" })
    }
  }
  if (modifiers.thinking) {
    pills.push({ key: `th-${modifiers.thinking}`, label: modifiers.thinking, tone: "thinking" })
  }
  if (modifiers.effort) {
    pills.push({ key: `ef-${modifiers.effort}`, label: `${modifiers.effort} effort`, tone: "effort" })
  }
  if (modifiers.budget) {
    pills.push({ key: `bg-${modifiers.budget}`, label: modifiers.budget, tone: "thinking" })
  }
  if (modifiers.precision) {
    pills.push({ key: `pr-${modifiers.precision}`, label: modifiers.precision, tone: "meta" })
  }
  if (modifiers.snapshot) {
    for (const snap of modifiers.snapshot.split(/,\s*/).filter(Boolean)) {
      pills.push({ key: `sn-${snap}`, label: snap, tone: "meta" })
    }
  }
  return pills
}

function formatDateShort(value: string | undefined) {
  if (!value) return "—"
  const numeric = Number(value)
  const date =
    !Number.isNaN(numeric) && !value.includes("-")
      ? new Date(numeric * 1000)
      : new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString("en-US", { year: "numeric", month: "short" })
}

function formatParams(row: BenchmarkEvaluationCardData) {
  if (row.params_billions != null && Number.isFinite(row.params_billions)) {
    if (row.params_billions >= 1000) return `${(row.params_billions / 1000).toFixed(1)}T`
    if (row.params_billions >= 100) return `${Math.round(row.params_billions)}B`
    if (row.params_billions >= 10) return `${row.params_billions.toFixed(0)}B`
    if (row.params_billions >= 1) return `${row.params_billions.toFixed(1)}B`
    return `${(row.params_billions * 1000).toFixed(0)}M`
  }
  if (row.params && row.params !== "Not specified") return row.params
  return "—"
}

interface AreaSlice {
  id: AreaId
  label: string
  count: number
}

function areaBreakdown(tagStats: Record<string, number> | undefined): AreaSlice[] {
  if (!tagStats) return []
  const counts = new Map<AreaId, number>()
  for (const [tag, rawCount] of Object.entries(tagStats)) {
    if (typeof rawCount !== "number" || rawCount <= 0) continue
    const area = areaOf(tag)
    if (area === "other") continue
    counts.set(area, (counts.get(area) ?? 0) + rawCount)
  }
  const slices: AreaSlice[] = []
  for (const area of AREAS) {
    const count = counts.get(area.id) ?? 0
    if (count > 0) slices.push({ id: area.id, label: area.label, count })
  }
  return slices
}

function clamp01(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null
  return Math.max(0, Math.min(1, value))
}

export function ModelTable<TSort extends ModelTableExtendedSortCol = ModelTableSortCol>({
  rows,
  groups,
  selectedIds,
  onToggleSelect,
  maxCompare,
  sortCol,
  sortDir,
  onSort,
  sortableExtras = false,
}: ModelTableProps<TSort>) {
  const router = useRouter()
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set())

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(groupKey)) next.delete(groupKey)
      else next.add(groupKey)
      return next
    })
  }

  function SortIcon({ col }: { col: ModelTableExtendedSortCol }) {
    if (sortCol !== col) return <ChevronsUpDown className="h-3 w-3 opacity-35" aria-hidden />
    return sortDir === "asc"
      ? <ChevronUp className="h-3 w-3" aria-hidden />
      : <ChevronDown className="h-3 w-3" aria-hidden />
  }

  function SortTh({
    col,
    children,
    className,
    style,
    title,
    disabled = false,
  }: {
    col: ModelTableExtendedSortCol
    children: React.ReactNode
    className?: string
    style?: React.CSSProperties
    title?: string
    disabled?: boolean
  }) {
    const active = sortCol === col
    return (
      <th
        className={className}
        style={{
          ...style,
          cursor: disabled ? undefined : "pointer",
          userSelect: disabled ? undefined : "none",
          color: active ? "var(--fg)" : undefined,
        }}
        onClick={disabled ? undefined : () => onSort(col as TSort)}
        title={title}
      >
        <span className={cn("inline-flex items-center gap-1", className?.includes("num") && "justify-end")}>
          {children}
          {!disabled && <SortIcon col={col} />}
        </span>
      </th>
    )
  }

  return (
    <div className="ec-table-wrap">
      <table className="ec-htable ec-htable-tight model-table">
        <colgroup>
          <col className="model-col-name" />
          <col className="model-col-developer" />
          <col className="model-col-released" />
          <col className="model-col-params" />
          <col className="model-col-coverage hidden md:table-column" />
          <col className="model-col-verified hidden lg:table-column" />
          <col className="model-col-repro hidden xl:table-column" />
          <col className="model-col-results" />
        </colgroup>
        <thead>
          <tr>
            <SortTh col="name">Model</SortTh>
            <SortTh col="developer">Developer</SortTh>
            <SortTh col="released">Released</SortTh>
            <SortTh col="params" className="num">Params</SortTh>
            <SortTh
              col="coverage"
              className="num hidden md:table-cell"
              title="Distinct benchmarks covered across the 7 evaluation areas"
              disabled={!sortableExtras}
            >
              Coverage
            </SortTh>
            <SortTh
              col="verified"
              className="num hidden lg:table-cell"
              title="Share of evaluations reported by independent third parties (blue) vs labs (slate)"
              disabled={!sortableExtras}
            >
              Verified
            </SortTh>
            <SortTh
              col="repro"
              className="num hidden xl:table-cell"
              title="Average share of applicable setup fields disclosed"
              disabled={!sortableExtras}
            >
              Repro
            </SortTh>
            <SortTh col="results" className="num">Results</SortTh>
          </tr>
        </thead>
        <tbody>
          {(() => {
            const renderDataCells = (row: BenchmarkEvaluationCardData) => {
              const areas = areaBreakdown(row.tag_stats)
              const benchmarksCount = row.benchmarks_count ?? 0
              const evaluationsCount = row.evaluations_count ?? 0
              const developerName = normalizeDeveloperName(row.developer) || row.developer?.trim() || "Unknown"
              const coverageTitle =
                areas.length > 0
                  ? `${benchmarksCount.toLocaleString()} benchmarks · ${areas.map((a) => `${a.label}: ${a.count}`).join(", ")}`
                  : `${benchmarksCount.toLocaleString()} benchmarks`

              const verifiedRatio = clamp01(row.independent_verification_ratio)
              const verifiedPct = verifiedRatio != null ? Math.round(verifiedRatio * 100) : null
              const crossDivergent = row.comparability_summary?.cross_party_divergent_count ?? 0
              const verifiedTitle =
                verifiedPct != null
                  ? `${verifiedPct}% third-party verified · ${100 - verifiedPct}% lab/other` +
                    (crossDivergent > 0
                      ? ` · ${crossDivergent} cross-party divergent`
                      : "")
                  : "No provenance ratio recorded"

              const reproRatio = clamp01(row.reproducibility_summary?.populated_ratio_avg)
              const reproPct = reproRatio != null ? Math.round(reproRatio * 100) : null

              return (
                <>
                  <td className="text-[12.5px] text-[color:var(--fg-muted)]">
                    <span className="flex items-center gap-1.5 min-w-0 max-w-full" title={developerName}>
                      <LabLogo developer={row.developer} className="shrink-0" />
                      <span className="truncate">{developerName}</span>
                    </span>
                  </td>

                  <td className="font-mono text-[11.5px] tabular-nums text-[color:var(--fg-muted)] whitespace-nowrap">
                    {formatDateShort(row.release_date)}
                  </td>

                  <td className="num font-mono text-[11.5px] text-[color:var(--fg-muted)] whitespace-nowrap">
                    {formatParams(row)}
                  </td>

                  <td className="num hidden md:table-cell" title={coverageTitle}>
                    <div className="inline-flex items-center justify-end gap-2.5 max-w-full">
                      <span className="model-cov-bar" aria-hidden>
                        {areas.length > 0 ? (
                          areas.map((slice) => (
                            <span
                              key={slice.id}
                              style={{
                                flexGrow: slice.count,
                                background: areaColor(slice.id),
                              }}
                            />
                          ))
                        ) : (
                          <span style={{ flexGrow: 1, background: "var(--border-soft)" }} />
                        )}
                      </span>
                      <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--fg)] min-w-[2.25rem] text-right shrink-0">
                        {benchmarksCount.toLocaleString()}
                      </span>
                    </div>
                  </td>

                  <td className="num hidden lg:table-cell" title={verifiedTitle}>
                    {verifiedPct != null ? (
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {crossDivergent > 0 && (
                          <span
                            className="model-div-dot"
                            aria-label={`${crossDivergent} cross-party divergent`}
                          />
                        )}
                        <span
                          className="font-mono text-[11.5px] tabular-nums text-right"
                          style={{
                            color:
                              verifiedPct >= 75
                                ? "var(--accent-hover)"
                                : verifiedPct >= 30
                                  ? "var(--fg)"
                                  : "var(--fg-muted)",
                            fontWeight: verifiedPct >= 75 ? 500 : 400,
                          }}
                        >
                          {verifiedPct}%
                        </span>
                      </div>
                    ) : (
                      <span className="font-mono text-[11px] text-[color:var(--fg-subtle)]">—</span>
                    )}
                  </td>

                  <td className="num hidden xl:table-cell">
                    {reproPct != null ? (
                      <span
                        className="font-mono text-[11.5px] tabular-nums text-[color:var(--fg-muted)]"
                        title={`Average ${reproPct}% of applicable setup fields disclosed`}
                      >
                        {reproPct}%
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] text-[color:var(--fg-subtle)]">—</span>
                    )}
                  </td>

                  <td className="num">
                    <span className="font-mono text-[12.5px] font-semibold tabular-nums text-[color:var(--fg)]">
                      {evaluationsCount.toLocaleString()}
                    </span>
                  </td>
                </>
              )
            }

            const renderCheckbox = (row: BenchmarkEvaluationCardData) => {
              const isSelected = selectedIds.includes(row.id)
              const cantSelect = !isSelected && selectedIds.length >= maxCompare
              return (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={(event) => {
                    event.stopPropagation()
                    if (cantSelect) return
                    onToggleSelect(row.id)
                  }}
                  disabled={cantSelect}
                  title={
                    cantSelect
                      ? `Compare list full (max ${maxCompare}).`
                      : isSelected
                        ? "Remove from compare"
                        : "Add to compare"
                  }
                  className={cn(
                    "shrink-0 h-3.5 w-3.5 border transition-colors",
                    isSelected
                      ? "bg-[color:var(--accent)] border-[color:var(--accent)]"
                      : cantSelect
                        ? "border-[color:var(--border-soft)] cursor-not-allowed opacity-40"
                        : "border-[color:var(--border-strong)] hover:border-[color:var(--fg)]",
                  )}
                >
                  <span className="sr-only">
                    {isSelected ? "Selected for compare" : "Add to compare"}
                  </span>
                </button>
              )
            }

            if (groups) {
              return groups.map((group) => {
                const row = group.primary
                const isSelected = selectedIds.includes(row.id)
                const href = `/models/${routeIdToPath(row.route_id)}`
                const openness = modelOpenness(row.open_weights)
                const isExpanded = group.hasVariants && expandedGroups.has(group.groupKey)
                const primaryPills = group.hasVariants
                  ? buildModifierPills(group.primaryParsed.modifiers)
                  : []
                const parentLabel =
                  group.hasVariants && group.baseDisplayName
                    ? stripDeveloperPrefix(group.baseDisplayName, row.developer)
                    : stripDeveloperPrefix(row.model_name, row.developer)

                return (
                  <Fragment key={group.groupKey}>
                    <tr
                      className={isSelected ? "selected-row" : undefined}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest("a, button, [role='checkbox']")) return
                        router.push(href)
                      }}
                    >
                      <td>
                        <div className="flex items-center gap-2 min-w-0">
                          {renderCheckbox(row)}
                          <Link
                            href={href}
                            prefetch={false}
                            className="min-w-0 truncate font-semibold text-[13.5px] text-[color:var(--fg)] hover:text-[color:var(--accent-hover)] transition-colors"
                            title={
                              row.canonical_model_name && row.canonical_model_name !== row.model_name
                                ? `${row.model_name} (${row.canonical_model_name})`
                                : row.model_name
                            }
                          >
                            {parentLabel}
                          </Link>
                          {primaryPills.slice(0, 2).map((pill) => (
                            <span
                              key={pill.key}
                              className="shrink-0 inline-flex items-center px-1.5 py-0.5 font-mono text-[10px] leading-none border border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] text-[color:var(--fg-muted)] whitespace-nowrap"
                            >
                              {pill.label}
                            </span>
                          ))}
                          {group.hasVariants && (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={(event) => {
                                event.stopPropagation()
                                toggleGroup(group.groupKey)
                              }}
                              className={cn(
                                "shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 font-mono text-[10px] leading-none border transition-colors whitespace-nowrap cursor-pointer",
                                isExpanded
                                  ? "border-[color:var(--fg)] bg-[color:var(--fg)] text-[color:var(--bg)]"
                                  : "border-[color:var(--border-strong)] bg-[color:var(--bg-warm)] text-[color:var(--fg-muted)] hover:border-[color:var(--fg)] hover:text-[color:var(--fg)]",
                              )}
                              title={`Show ${group.variants.length} related run configuration${group.variants.length === 1 ? "" : "s"}`}
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-2.5 w-2.5" aria-hidden />
                              ) : (
                                <ChevronRight className="h-2.5 w-2.5" aria-hidden />
                              )}
                              +{group.variants.length} config{group.variants.length === 1 ? "" : "s"}
                            </button>
                          )}
                          {openness === "open" && (
                            <span className="model-weights-badge open" title="Open weights">
                              Open
                            </span>
                          )}
                          {openness === "closed" && (
                            <span className="model-weights-badge closed" title="Closed weights">
                              Closed
                            </span>
                          )}
                        </div>
                      </td>
                      {renderDataCells(row)}
                    </tr>

                    {isExpanded &&
                      group.variants.map((variant) => {
                        const child = variant.item
                        const childSelected = selectedIds.includes(child.id)
                        const childHref = `/models/${routeIdToPath(child.route_id)}`
                        const pills = buildModifierPills(variant.parsed.modifiers)
                        return (
                          <tr
                            key={`${group.groupKey}::${child.id}`}
                            className={cn(
                              "bg-[color:var(--bg-warm)]/60",
                              childSelected && "selected-row",
                            )}
                            onClick={(event) => {
                              if ((event.target as HTMLElement).closest("a, button, [role='checkbox']")) return
                              router.push(childHref)
                            }}
                          >
                            <td
                              style={{
                                paddingLeft: 26,
                                borderLeft: "2px solid var(--border-strong)",
                              }}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                {renderCheckbox(child)}
                                <Link
                                  href={childHref}
                                  prefetch={false}
                                  className="min-w-0 truncate text-[12.5px] font-medium text-[color:var(--fg)] hover:text-[color:var(--accent-hover)] transition-colors"
                                  title={child.model_name}
                                >
                                  {stripDeveloperPrefix(child.model_name, child.developer)}
                                </Link>
                                {pills.map((pill) => (
                                  <span
                                    key={pill.key}
                                    className="inline-flex items-center px-1.5 py-0.5 font-mono text-[10px] leading-none border whitespace-nowrap"
                                    style={{
                                      borderColor:
                                        pill.tone === "scaffold"
                                          ? "color-mix(in srgb, var(--accent) 45%, var(--border-soft))"
                                          : "var(--border-soft)",
                                      background:
                                        pill.tone === "scaffold"
                                          ? "color-mix(in srgb, var(--accent) 8%, var(--bg))"
                                          : "var(--bg)",
                                      color:
                                        pill.tone === "scaffold"
                                          ? "var(--accent-hover)"
                                          : "var(--fg-muted)",
                                    }}
                                  >
                                    {pill.label}
                                  </span>
                                ))}
                              </div>
                            </td>
                            {renderDataCells(child)}
                          </tr>
                        )
                      })}
                  </Fragment>
                )
              })
            }

            return rows.map((row) => {
              const isSelected = selectedIds.includes(row.id)
              const href = `/models/${routeIdToPath(row.route_id)}`
              const openness = modelOpenness(row.open_weights)
              return (
                <tr
                  key={row.id}
                  className={isSelected ? "selected-row" : undefined}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest("a, button, [role='checkbox']")) return
                    router.push(href)
                  }}
                >
                  <td>
                    <div className="flex items-center gap-2 min-w-0">
                      {renderCheckbox(row)}
                      <Link
                        href={href}
                        prefetch={false}
                        className="min-w-0 truncate font-semibold text-[13.5px] text-[color:var(--fg)] hover:text-[color:var(--accent-hover)] transition-colors"
                        title={
                          row.canonical_model_name && row.canonical_model_name !== row.model_name
                            ? `${row.model_name} (${row.canonical_model_name})`
                            : row.model_name
                        }
                      >
                        {stripDeveloperPrefix(row.model_name, row.developer)}
                      </Link>
                      {openness === "open" && (
                        <span className="model-weights-badge open" title="Open weights">
                          Open
                        </span>
                      )}
                      {openness === "closed" && (
                        <span className="model-weights-badge closed" title="Closed weights">
                          Closed
                        </span>
                      )}
                    </div>
                  </td>
                  {renderDataCells(row)}
                </tr>
              )
            })
          })()}
        </tbody>
      </table>
    </div>
  )
}
