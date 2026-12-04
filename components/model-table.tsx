"use client"

import { useMemo } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react"

import { LabLogo } from "@/components/lab-logo"
import type { BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import { AREAS, areaColor, areaOf, type AreaId } from "@/lib/benchmark-areas"
import { modelOpenness } from "@/lib/model-openness"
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
  selectedIds: string[]
  onToggleSelect: (id: string) => void
  maxCompare: number
  sortCol: TSort
  sortDir: "asc" | "desc"
  onSort: (col: TSort) => void
  /** Enable sorting on the extended Coverage / Verified / Repro columns. */
  sortableExtras?: boolean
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
  selectedIds,
  onToggleSelect,
  maxCompare,
  sortCol,
  sortDir,
  onSort,
  sortableExtras = false,
}: ModelTableProps<TSort>) {
  const router = useRouter()

  const maxLogResults = useMemo(
    () => Math.max(1, ...rows.map((r) => Math.log10(1 + Math.max(0, r.evaluations_count)))),
    [rows],
  )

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
    <div className="overflow-x-auto">
      <table className="ec-htable ec-htable-tight model-table">
        <thead>
          <tr>
            <SortTh col="name" style={{ minWidth: 230, width: "26%" }}>Model</SortTh>
            <SortTh col="developer" style={{ minWidth: 140 }}>Developer</SortTh>
            <SortTh col="released" className="num" style={{ width: 92 }}>Released</SortTh>
            <SortTh col="params" className="num" style={{ width: 76 }}>Params</SortTh>
            <SortTh
              col="coverage"
              className="num hidden md:table-cell"
              style={{ width: 132 }}
              title="Distinct benchmarks covered across the 7 evaluation areas"
              disabled={!sortableExtras}
            >
              Coverage
            </SortTh>
            <SortTh
              col="verified"
              className="num hidden lg:table-cell"
              style={{ width: 126 }}
              title="Share of evaluations reported by independent third parties (blue) vs labs (slate)"
              disabled={!sortableExtras}
            >
              Verified
            </SortTh>
            <SortTh
              col="repro"
              className="num hidden xl:table-cell"
              style={{ width: 108 }}
              title="Average share of applicable setup fields disclosed"
              disabled={!sortableExtras}
            >
              Repro
            </SortTh>
            <SortTh col="results" className="num" style={{ width: 98 }}>Results</SortTh>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isSelected = selectedIds.includes(row.id)
            const cantSelect = !isSelected && selectedIds.length >= maxCompare
            const href = `/models/${routeIdToPath(row.route_id)}`
            const openness = modelOpenness(row.open_weights)
            const areas = areaBreakdown(row.tag_stats)
            const coverageTitle =
              areas.length > 0
                ? `${row.benchmarks_count.toLocaleString()} benchmarks · ${areas.map((a) => `${a.label}: ${a.count}`).join(", ")}`
                : `${row.benchmarks_count.toLocaleString()} benchmarks`

            const verifiedRatio = clamp01(row.independent_verification_ratio)
            const verifiedPct = verifiedRatio != null ? Math.round(verifiedRatio * 100) : null
            const crossDivergent = row.comparability_summary?.cross_party_divergent_count ?? 0
            const variantDivergent = row.comparability_summary?.variant_divergent_count ?? 0
            const hasDivergence = crossDivergent > 0 || variantDivergent > 0
            const verifiedTitle =
              verifiedPct != null
                ? `${verifiedPct}% third-party verified · ${100 - verifiedPct}% lab/other` +
                  (crossDivergent > 0
                    ? ` · ${crossDivergent} cross-party divergent`
                    : variantDivergent > 0
                      ? ` · ${variantDivergent} variant divergent`
                      : "")
                : "No provenance ratio recorded"

            const reproRatio = clamp01(row.reproducibility_summary?.populated_ratio_avg)
            const reproPct = reproRatio != null ? Math.round(reproRatio * 100) : null
            const resultsShare =
              (Math.log10(1 + Math.max(0, row.evaluations_count)) / maxLogResults) * 100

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
                      {row.model_name}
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

                <td className="text-[12.5px] text-[color:var(--fg-muted)]">
                  <span className="inline-flex items-center gap-1.5 min-w-0 max-w-[180px]">
                    <LabLogo developer={row.developer} />
                    <span className="truncate">{row.developer}</span>
                  </span>
                </td>

                <td className="num font-mono text-[11.5px] text-[color:var(--fg-muted)] whitespace-nowrap">
                  {formatDateShort(row.release_date)}
                </td>

                <td className="num font-mono text-[11.5px] text-[color:var(--fg-muted)] whitespace-nowrap">
                  {formatParams(row)}
                </td>

                <td className="num hidden md:table-cell" title={coverageTitle}>
                  <div className="inline-flex items-center justify-end gap-2">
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
                    <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--fg)] w-8 text-right">
                      {row.benchmarks_count.toLocaleString()}
                    </span>
                  </div>
                </td>

                <td className="num hidden lg:table-cell" title={verifiedTitle}>
                  {verifiedPct != null ? (
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {hasDivergence && (
                        <span
                          className="model-div-dot"
                          aria-label="Divergence flagged"
                        />
                      )}
                      <span className="who-bar thin w-[44px] shrink-0" aria-hidden>
                        {verifiedPct > 0 && (
                          <span
                            style={{
                              flexGrow: verifiedPct,
                              background: "var(--accent)",
                            }}
                          />
                        )}
                        {verifiedPct < 100 && (
                          <span
                            style={{
                              flexGrow: 100 - verifiedPct,
                              background: "var(--ink-active)",
                            }}
                          />
                        )}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[color:var(--fg-muted)] w-8 text-right">
                        {verifiedPct}%
                      </span>
                    </div>
                  ) : (
                    <span className="font-mono text-[11px] text-[color:var(--fg-subtle)]">—</span>
                  )}
                </td>

                <td className="num hidden xl:table-cell">
                  {reproPct != null ? (
                    <div
                      className="inline-flex items-center justify-end gap-1.5"
                      title={`Average ${reproPct}% of applicable setup fields disclosed`}
                    >
                      <span className="model-repro-bar" aria-hidden>
                        <span style={{ width: `${reproPct}%` }} />
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[color:var(--fg-muted)] w-8 text-right">
                        {reproPct}%
                      </span>
                    </div>
                  ) : (
                    <span className="font-mono text-[11px] text-[color:var(--fg-subtle)]">—</span>
                  )}
                </td>

                <td className="num">
                  <div className="font-mono text-[12.5px] font-medium tabular-nums text-[color:var(--fg)] leading-tight">
                    {row.evaluations_count.toLocaleString()}
                  </div>
                  <div className="model-res-bar" aria-hidden>
                    <span style={{ width: `${Math.max(4, Math.min(100, resultsShare))}%` }} />
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
