"use client"

import Link from "next/link"
import { ArrowUpRight, ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react"

import { OrgLogo } from "@/components/evaluator/org-logo"
import { useOrgMetadata } from "@/components/org-metadata-provider"
import { VerifiedBadge } from "@/components/signals/verified-badge"
import { areaColor, areaOf } from "@/lib/benchmark-areas"
import { categoryLabel } from "@/lib/benchmark-tags"
import { jointEvaluatorParts, resolveOrgLogoSrc } from "@/lib/evaluator-logo"
import { isRecognizedEvaluator, type EvaluatorGroup, type EvaluatorTopic } from "@/lib/evaluators"
import { cn } from "@/lib/utils"

export type EvaluatorTableSortCol = "name" | "evals" | "models"

interface EvaluatorTableProps {
  rows: EvaluatorGroup[]
  sortCol: EvaluatorTableSortCol
  sortDir: "asc" | "desc"
  onSort: (col: EvaluatorTableSortCol) => void
}

const MAX_VISIBLE_TOPICS = 3

function TopicPills({ topics, max = MAX_VISIBLE_TOPICS }: { topics?: EvaluatorTopic[]; max?: number }) {
  if (!topics || topics.length === 0) {
    return <span className="text-[color:var(--fg-subtle)]">—</span>
  }
  const visible = topics.slice(0, max)
  const overflow = topics.slice(max)
  const overflowTitle = overflow
    .map((t) => `${categoryLabel(t.category)} (${t.count})`)
    .join(", ")

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {visible.map((topic) => (
        <span
          key={topic.category}
          className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] px-2 py-0.5 text-[11.5px] leading-[1.3] text-[color:var(--fg-muted)]"
          title={`${categoryLabel(topic.category)} · ${topic.count.toLocaleString()} ${topic.count === 1 ? "benchmark" : "benchmarks"}`}
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: areaColor(areaOf(topic.category)) }}
            aria-hidden
          />
          <span className="truncate max-w-[140px]">{categoryLabel(topic.category)}</span>
        </span>
      ))}
      {overflow.length > 0 && (
        <span
          className="inline-flex items-center rounded-full border border-[color:var(--border-soft)] px-1.5 py-0.5 font-mono text-[10.5px] leading-[1.3] text-[color:var(--fg-subtle)]"
          title={overflowTitle}
        >
          +{overflow.length}
        </span>
      )}
    </div>
  )
}

export function EvaluatorTable({ rows, sortCol, sortDir, onSort }: EvaluatorTableProps) {
  const orgMeta = useOrgMetadata()

  function SortIcon({ col }: { col: EvaluatorTableSortCol }) {
    if (sortCol !== col) return <ChevronsUpDown className="h-3 w-3 opacity-30" aria-hidden />
    return sortDir === "asc"
      ? <ChevronUp className="h-3 w-3" aria-hidden />
      : <ChevronDown className="h-3 w-3" aria-hidden />
  }

  function SortTh({
    col,
    children,
    className,
    style,
  }: {
    col: EvaluatorTableSortCol
    children: React.ReactNode
    className?: string
    style?: React.CSSProperties
  }) {
    const active = sortCol === col
    return (
      <th
        className={className}
        style={{
          ...style,
          cursor: "pointer",
          userSelect: "none",
          color: active ? "var(--fg)" : undefined,
        }}
        onClick={() => onSort(col)}
      >
        <span className={cn("inline-flex items-center gap-1", className?.includes("num") && "justify-end")}>
          {children}
          <SortIcon col={col} />
        </span>
      </th>
    )
  }

  // The detail route always shows the org's full profile — the verified-only
  // list filter is intentionally not carried across.
  const hrefFor = (slug: string) => `/evaluators/${slug}`

  return (
    <div className="min-w-0">
      <table className="ec-htable w-full table-fixed md:table-auto">
        <thead>
          <tr>
            <SortTh col="name">Evaluator</SortTh>
            <th className="hidden md:table-cell">Topics</th>
            <SortTh col="evals" className="num w-[98px] sm:w-[112px]">Benchmarks</SortTh>
            <SortTh col="models" className="num hidden sm:table-cell w-[96px]">Models</SortTh>
            <th className="hidden sm:table-cell w-[76px]" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const logoSrc = resolveOrgLogoSrc(row.name, orgMeta)
            const jointParts = jointEvaluatorParts(row.name, orgMeta)
            const hasTopics = (row.topics?.length ?? 0) > 0
            return (
              <tr key={row.slug}>
                <td className="min-w-0">
                  <Link href={hrefFor(row.slug)} className="block min-w-0 group py-0.5">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      {!jointParts && (
                        <OrgLogo
                          name={row.name}
                          src={logoSrc}
                          className="[--logo-size:28px] shadow-none mt-0.5 sm:mt-0"
                          rounded="rounded-[5px]"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
                          {jointParts ? (
                            jointParts.map((part, i) => (
                              <span key={part.name} className="inline-flex items-center gap-2 min-w-0">
                                {i > 0 && <span className="text-[color:var(--fg-subtle)]">/</span>}
                                <OrgLogo
                                  name={part.name}
                                  src={part.logoSrc}
                                  className="[--logo-size:28px] shadow-none"
                                  rounded="rounded-[5px]"
                                />
                                <span className="font-semibold text-[14px] text-[color:var(--fg)] group-hover:text-[color:var(--accent)] transition-colors break-words">
                                  {part.name}
                                </span>
                              </span>
                            ))
                          ) : (
                            <span className="font-semibold text-[14px] text-[color:var(--fg)] group-hover:text-[color:var(--accent)] transition-colors break-words">
                              {row.name}
                            </span>
                          )}
                          <VerifiedBadge
                            verified={row.isVerified}
                            recognized={isRecognizedEvaluator(row.name)}
                            size="sm"
                          />
                        </div>
                        {hasTopics && (
                          <div className="mt-1.5 md:hidden">
                            <TopicPills topics={row.topics} max={2} />
                          </div>
                        )}
                      </div>
                    </div>
                  </Link>
                </td>
                <td className="hidden md:table-cell">
                  <TopicPills topics={row.topics} />
                </td>
                <td className="num font-mono text-[13px] tabular-nums whitespace-nowrap">
                  {row.evalCount.toLocaleString()}
                </td>
                <td className="num hidden sm:table-cell font-mono text-[13px] tabular-nums whitespace-nowrap text-[color:var(--fg-muted)]">
                  {row.modelsCount != null && row.modelsCount > 0 ? (
                    row.modelsCount.toLocaleString()
                  ) : (
                    <span className="text-[color:var(--fg-subtle)]">—</span>
                  )}
                </td>
                <td className="hidden sm:table-cell text-right whitespace-nowrap">
                  <Link
                    href={hrefFor(row.slug)}
                    className="font-mono text-[10px] tracking-[0.12em] uppercase text-[color:var(--accent)] hover:text-[color:var(--accent-hover)] inline-flex items-center gap-1"
                  >
                    Open
                    <ArrowUpRight className="h-3 w-3" aria-hidden />
                  </Link>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
