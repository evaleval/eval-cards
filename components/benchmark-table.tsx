"use client"

import { Fragment, useMemo, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { SignalSquares, SignalSquaresHeader } from "@/components/signals/signal-squares"
import { SignalTooltip } from "@/components/signals/signal-tooltip"
import {
  isSaturated,
  signalReadings,
  type BenchmarkIndexEntry,
  type BenchmarkRow,
} from "@/lib/benchmark-index"
import { areaColor, areaOf } from "@/lib/benchmark-areas"
import { categoryLabel } from "@/lib/benchmark-tags"

const BASIS_WORD: Record<string, string> = {
  name: "name",
  metric: "metric",
  card: "declared domains and tasks",
  dataset: "dataset",
  description: "description",
  source: "source",
  group: "related benchmarks",
}

const SOURCES_INLINE = 2
const MEMBERS_INLINE = 4
const GLYPHS = ["R", "S", "P", "C", "X"]

export { categoryLabel }

function formatMonth(date: string | null): string | null {
  if (!date) return null
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

export interface BenchmarkSection {
  /** Group heading; null for an ungrouped table. */
  key: string | null
  /** How many rows the whole group has, before paging. */
  total: number
  rows: BenchmarkRow[]
}

/**
 * The flat benchmark list: one row per benchmark, one click to its
 * leaderboard. Sources are a column, not a level — each row names who
 * reports the benchmark instead of making the reader drill through them.
 */
export function BenchmarkTable({
  sections,
  groupLabel,
  highlightTags,
  expandVariants = false,
}: {
  /** Rows to show, already filtered, ordered and paged. */
  sections: BenchmarkSection[]
  /** Open every group's accordion (a search is active, so the matches
   *  inside them should be visible). A row's own toggle still wins. */
  expandVariants?: boolean
  groupLabel?: (key: string) => string
  highlightTags?: Set<string>
}) {
  // Bars compare rows on screen, on a log scale: model counts span four
  // orders of magnitude and a linear bar would be empty for all but a few.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const maxLogModels = useMemo(
    () =>
      Math.max(
        1,
        ...sections.flatMap((section) =>
          section.rows.map((row) => Math.log10(1 + row.entry.modelsCount)),
        ),
      ),
    [sections],
  )

  return (
    <div className="overflow-x-auto">
      <table className="ec-htable bench-table">
        <thead>
          <tr>
            <th style={{ minWidth: 300, width: "38%" }}>Benchmark</th>
            <th className="hidden md:table-cell">Category</th>
            <th style={{ minWidth: 200 }}>Sources</th>
            <th className="num" style={{ width: 110 }}>Models</th>
            <th className="hidden lg:table-cell" style={{ width: 200 }}>Newest model</th>
            <th style={{ width: 110 }}>
              <SignalSquaresHeader glyphs={GLYPHS} />
            </th>
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => (
            <Fragment key={section.key ?? "__all__"}>
              {section.key != null && section.rows.length > 0 && (
                <tr className="bench-group-head">
                  <td colSpan={6}>
                    <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-[color:var(--fg)]">
                      {groupLabel && section.key !== "general" && (
                        <span
                          className="area-dot"
                          style={{ width: 10, height: 10, background: areaColor(areaOf(section.key)) }}
                          aria-hidden
                        />
                      )}
                      {groupLabel ? groupLabel(section.key) : section.key}
                    </span>
                    <span className="ml-3 font-mono text-[11px] text-[color:var(--fg-subtle)]">
                      {section.total.toLocaleString()} {section.total === 1 ? "benchmark" : "benchmarks"}
                    </span>
                  </td>
                </tr>
              )}
              {section.rows.map((row) => {
                const open = toggled[row.entry.id] ?? expandVariants
                return (
                  <Fragment key={row.entry.id}>
                    <BenchmarkRowView
                      entry={row.entry}
                      members={row.members}
                      maxLogModels={maxLogModels}
                      highlightTags={highlightTags}
                      membersOpen={open}
                      onToggleMembers={() =>
                        setToggled((current) => ({ ...current, [row.entry.id]: !open }))
                      }
                    />
                    {open &&
                      // Inside the accordion members read in name order
                      // (numeric-aware, so versions run 1, 2, 3).
                      [...row.members]
                        .sort((x, y) =>
                          x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: "base" }),
                        )
                        .map((member) => (
                          <BenchmarkRowView
                            key={member.id}
                            entry={member}
                            members={[]}
                            maxLogModels={maxLogModels}
                            highlightTags={highlightTags}
                            isMember
                          />
                        ))}
                  </Fragment>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function BenchmarkRowView({
  entry,
  members,
  maxLogModels,
  highlightTags,
  membersOpen = false,
  onToggleMembers,
  isMember = false,
}: {
  entry: BenchmarkIndexEntry
  /** Lead first; empty unless this row stands for a group of related
   *  benchmarks. */
  members: BenchmarkIndexEntry[]
  maxLogModels: number
  highlightTags?: Set<string>
  membersOpen?: boolean
  onToggleMembers?: () => void
  /** True for a row shown inside its group's accordion. */
  isMember?: boolean
}) {
  const router = useRouter()
  const saturated = isSaturated(entry)
  const dormant = entry.activity === "dormant"
  const newest = formatMonth(entry.newestModelDate)
  const lastRun = formatMonth(entry.lastRunDate)
  const extraSources = entry.sources.length - SOURCES_INLINE
  const readings = useMemo(() => signalReadings(entry), [entry])
  const isGroup = members.length > 1

  return (
    <tr
      className={`bench-row${dormant || saturated ? " quiet" : ""}${isMember ? " variant" : ""}`}
      onClick={(event) => {
        // The name is a real link (open-in-new-tab, keyboard); the rest of
        // the row is a bigger target for the same destination.
        if ((event.target as HTMLElement).closest("a, button, [role='listitem']")) return
        router.push(entry.href)
      }}
    >
      <td>
        {isMember && (
          <span className="mr-2 font-mono text-[10px] text-[color:var(--fg-subtle)]" aria-hidden>
            └
          </span>
        )}
        <Link href={entry.href} className="bench-name" title={isMember ? entry.name : undefined}>
          {isMember && entry.group
            ? entry.group.memberLabel
            : isGroup && entry.group
              ? entry.group.label
              : entry.name}
        </Link>
        {isGroup && (
          // A group is one row, never one leaderboard: each chip opens a
          // member's own. The row's numbers are the highlighted member's.
          <span className="ml-2 inline-flex flex-wrap items-center gap-1 align-middle">
            {members.slice(0, MEMBERS_INLINE).map((member, index) => (
              <Link
                key={member.id}
                href={member.href}
                className={`bench-version${index === 0 ? " on" : ""}`}
                title={`${member.name} · ${member.modelsCount.toLocaleString()} models${index === 0 ? " · shown on this row" : ""}`}
              >
                {member.group?.memberLabel ?? member.name}
              </Link>
            ))}
            <button
              type="button"
              className="bench-variants-toggle"
              aria-expanded={membersOpen}
              onClick={onToggleMembers}
              style={{ marginLeft: 0 }}
            >
              {membersOpen ? (
                <ChevronDown className="h-3 w-3" aria-hidden />
              ) : (
                <ChevronRight className="h-3 w-3" aria-hidden />
              )}
              all {members.length}
            </button>
          </span>
        )}
        {entry.description && <div className="bench-desc">{entry.description}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {entry.metric && (
            <span className="font-mono text-[10px] tracking-[0.04em] text-[color:var(--fg-subtle)]">
              {entry.metric}
            </span>
          )}
          {entry.slicesCount > 0 && (
            <span className="font-mono text-[10px] tracking-[0.04em] text-[color:var(--fg-subtle)]">
              · {entry.slicesCount} {entry.slicesCount === 1 ? "split" : "splits"}
            </span>
          )}
          {dormant && (
            <span
              className="bench-chip state"
              title="Nothing new in 12 months: no newly released model reported on it, and no new evaluation run."
            >
              Dormant
            </span>
          )}
          {saturated && (
            <span
              className="bench-chip state warn"
              title="Saturation index at or above 0.7: the top five models are largely indistinguishable on this benchmark."
            >
              Saturated
            </span>
          )}
        </div>
      </td>

      <td className="hidden md:table-cell">
        <div className="flex flex-wrap gap-1">
          {entry.tags.slice(0, 3).map((tag) => {
            const on = highlightTags?.has(tag)
            return (
              <span
                key={tag}
                className="bench-chip tag"
                title={
                  tag === "general"
                    ? "Not yet categorised"
                    : entry.tagsInferred
                      ? `Inferred from the benchmark's ${BASIS_WORD[entry.tagsBasis ?? "name"]}; not yet curated`
                      : undefined
                }
                style={
                  on
                    ? { background: "var(--fg)", color: "var(--bg)", borderColor: "var(--fg)" }
                    : tag === "general"
                      ? { borderStyle: "dashed", color: "var(--fg-subtle)" }
                      : entry.tagsInferred
                        ? { borderStyle: "dashed" }
                        : undefined
                }
              >
                {tag !== "general" && (
                  <span className="area-dot" style={{ background: areaColor(areaOf(tag)) }} aria-hidden />
                )}
                {categoryLabel(tag)}
              </span>
            )
          })}
        </div>
      </td>

      <td>
        <div className="bench-sources">
          {entry.sources.slice(0, SOURCES_INLINE).map((source) => (
            <span key={source.slug} className="bench-chip" title={`${source.name} · ${source.models.toLocaleString()} models`}>
              {source.name}
            </span>
          ))}
          {extraSources > 0 && (
            <SignalTooltip
              content={
                <span>
                  <strong className="block font-semibold">
                    All {entry.sources.length} sources
                  </strong>
                  {entry.sources.map((source) => (
                    <span key={source.slug} className="flex justify-between gap-4">
                      <span>{source.name}</span>
                      <span className="font-mono tabular-nums">{source.models.toLocaleString()}</span>
                    </span>
                  ))}
                </span>
              }
            >
              <span role="listitem" tabIndex={0} className="bench-chip more" style={{ cursor: "help", borderStyle: "dashed" }}>
                +{extraSources}
              </span>
            </SignalTooltip>
          )}
        </div>
        <div className="mt-1 font-mono text-[10px] text-[color:var(--fg-subtle)]">
          {entry.sources.length === 1
            ? "1 source"
            : entry.merged
              ? `${entry.sources.length} sources, combined`
              : `${entry.sources.length} sources, not yet combined`}
        </div>
      </td>

      <td className="num">
        <span className="bench-models font-mono text-[13px] tabular-nums">
          {entry.modelsCount.toLocaleString()}
        </span>
        <div className="bench-bar" aria-hidden>
          <span style={{ width: `${(Math.log10(1 + entry.modelsCount) / maxLogModels) * 100}%` }} />
        </div>
      </td>

      <td className="hidden lg:table-cell">
        {newest ? (
          <>
            {entry.newestModelName && (
              <div
                className="truncate text-[13px] text-[color:var(--fg)]"
                style={{ maxWidth: 190 }}
                title={entry.newestModelName}
              >
                {entry.newestModelName}
              </div>
            )}
            <span className="font-mono text-[11px] tabular-nums text-[color:var(--fg-muted)]">{newest}</span>
          </>
        ) : lastRun ? (
          <span
            className="font-mono text-[11px] tabular-nums text-[color:var(--fg-muted)]"
            title="No model here has a release date in the registry; this is when the results were last run."
          >
            run {lastRun}
          </span>
        ) : (
          <span
            className="font-mono text-[11px] text-[color:var(--fg-subtle)]"
            title="Neither the models' release dates nor the evaluation dates are recorded."
          >
            not dated
          </span>
        )}
      </td>

      <td>
        <SignalSquares readings={readings} />
      </td>
    </tr>
  )
}
