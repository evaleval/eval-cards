"use client"

import { type CSSProperties, Fragment, useMemo, useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { AuditChip, FoldedAuditsHint, useBenchmarkAudits } from "@/components/benchmark-audits"
import { SignalSquares, SignalSquaresHeader } from "@/components/signals/signal-squares"
import { SignalTooltip } from "@/components/signals/signal-tooltip"
import {
  isSaturated,
  signalReadings,
  type BenchmarkIndexEntry,
  type BenchmarkRow,
} from "@/lib/benchmark-index"
import { areaColor, areaOf } from "@/lib/benchmark-areas"
import { foldedAudits, type BenchmarkAuditWithSource } from "@/lib/benchmark-audits"
import { categoryLabel, isInferredBasis } from "@/lib/benchmark-tags"
import { SATURATION_CATEGORY_DESCRIPTION, SATURATION_CATEGORY_LABEL } from "@/lib/saturation-display"

const BASIS_WORD: Record<string, string> = {
  model: "description",
  name: "name",
  metric: "metric",
  card: "declared domains and tasks",
  dataset: "dataset",
  description: "description",
  source: "source",
  tasks: "task titles",
}

const SOURCES_INLINE = 2
const MEMBERS_INLINE = 2
const GLYPHS = ["R", "S", "P", "C", "X"]

export { categoryLabel }

/**
 * Clean label for an inline variant pill inside a grouped benchmark row:
 * when a member's label merely repeats the parent group title verbatim
 * (e.g. "Humanity's Last Exam" next to "Humanity's Last Exam", or "CritPt"
 * next to "CritPt"), shorten the pill to "Base" to avoid visual duplication.
 */
export function formatGroupMemberPillLabel(
  memberLabel: string,
  groupTitle: string,
): string {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ")
  if (memberLabel.trim() && norm(memberLabel) === norm(groupTitle)) {
    return "Base"
  }
  return memberLabel
}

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
 * The flat benchmark list: compact 52–58px rows with clean left alignment
 * (no redundant left color stripe since Category already carries the area badge),
 * max 2 inline version chips + drawer toggle, capability pills, soft area-tinted
 * sentence-case category pill, single-line sources, and color-coded R·S·P·C·X squares.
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

  const audits = useBenchmarkAudits()

  return (
    <div className="ec-table-wrap">
      <table className="ec-htable bench-table">
        <colgroup>
          <col className="bench-col-name" />
          <col className="bench-col-category hidden md:table-column" />
          <col className="bench-col-sources hidden sm:table-column" />
          <col className="bench-col-models" />
          <col className="bench-col-newest hidden lg:table-column" />
          <col className="bench-col-signals hidden sm:table-column" />
        </colgroup>
        <thead>
          <tr>
            <th>Benchmark</th>
            <th className="hidden md:table-cell">Category</th>
            <th className="hidden sm:table-cell">Sources</th>
            <th className="num">Models</th>
            <th className="hidden lg:table-cell">Newest model</th>
            <th className="hidden sm:table-cell">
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
                    <span className="inline-flex items-center gap-2 text-[14.5px] font-semibold text-[color:var(--fg)]">
                      {groupLabel && section.key !== "general" && (
                        <span
                          className="area-dot"
                          style={{ width: 9, height: 9, background: areaColor(areaOf(section.key)) }}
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
                      audits={audits[row.entry.id]}
                      folded={
                        open
                          ? undefined
                          : foldedAudits(row.entry.id, row.members, audits).map((member) => ({
                              id: member.id,
                              name: member.name,
                              audits: audits[member.id],
                            }))
                      }
                      maxLogModels={maxLogModels}
                      highlightTags={highlightTags}
                      membersOpen={open}
                      onToggleMembers={() =>
                        setToggled((current) => ({ ...current, [row.entry.id]: !open }))
                      }
                    />
                    {open &&
                      [...row.members]
                        .sort((x, y) =>
                          x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: "base" }),
                        )
                        .map((member) => (
                          <BenchmarkRowView
                            key={member.id}
                            entry={member}
                            members={[]}
                            audits={audits[member.id]}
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
  audits,
  folded,
  maxLogModels,
  highlightTags,
  membersOpen = false,
  onToggleMembers,
  isMember = false,
}: {
  entry: BenchmarkIndexEntry
  members: BenchmarkIndexEntry[]
  /** Reviews of this row's own benchmark, not of the versions under it. */
  audits: BenchmarkAuditWithSource[] | undefined
  /** The audited versions a collapsed group row does not show. */
  folded?: { id: string; name: string; audits: BenchmarkAuditWithSource[] }[]
  maxLogModels: number
  highlightTags?: Set<string>
  membersOpen?: boolean
  onToggleMembers?: () => void
  isMember?: boolean
}) {
  const router = useRouter()
  const saturated = isSaturated(entry)
  const saturationCategory = entry.signals.saturation?.category
  const dormant = entry.activity === "dormant"
  const newest = formatMonth(entry.newestModelDate)
  const lastRun = formatMonth(entry.lastRunDate)
  const extraSources = entry.sources.length - SOURCES_INLINE
  const readings = useMemo(() => signalReadings(entry), [entry])
  const isGroup = members.length > 1
  const hiddenMembers = isGroup ? Math.max(0, members.length - MEMBERS_INLINE) : 0

  const rowArea = areaOf(entry.category)
  const rowAccent = rowArea === "other" ? "var(--accent)" : areaColor(rowArea)
  const primaryTag = entry.category
  const extraTags = entry.tags.filter((tag) => tag !== primaryTag)
  const inferred = isInferredBasis(entry.tagsBasis)
  const primaryTagArea = areaOf(primaryTag)
  const primaryTagOn = Boolean(highlightTags?.has(primaryTag))
  const displayTitle =
    isMember && entry.group
      ? formatGroupMemberPillLabel(entry.group.memberLabel, entry.group.label)
      : isGroup && entry.group
        ? entry.group.label
        : entry.name

  const opLabel =
    entry.hasCostMetric && entry.hasLatencyMetric
      ? "$/ms"
      : entry.hasCostMetric
        ? "$"
        : entry.hasLatencyMetric
          ? "ms"
          : null

  return (
    <tr
      className={`bench-row${dormant || saturated ? " quiet" : ""}${isMember ? " variant" : ""}`}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a, button, [role='listitem']")) return
        router.push(entry.href)
      }}
    >
      <td className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-snug min-w-0">
          {isMember && (
            <span className="font-mono text-[10px] text-[color:var(--fg-subtle)]" aria-hidden>
              └
            </span>
          )}
          <Link
            href={entry.href}
            prefetch={false}
            className="bench-name"
            title={isMember ? entry.name : undefined}
          >
            {displayTitle}
          </Link>

          {isGroup && (
            <span className="inline-flex flex-wrap items-center gap-1 align-middle min-w-0 max-w-full">
              {members.slice(0, MEMBERS_INLINE).map((member, index) => {
                const rawPill = member.group?.memberLabel ?? member.name
                const pillLabel = formatGroupMemberPillLabel(rawPill, displayTitle)
                return (
                  <Link
                    key={member.id}
                    href={member.href}
                    prefetch={false}
                    className={`bench-version${index === 0 ? " on" : ""}`}
                    title={`${member.name} · ${member.modelsCount.toLocaleString()} models${index === 0 ? " · shown on this row" : ""}`}
                  >
                    {pillLabel}
                  </Link>
                )
              })}
              <button
                type="button"
                className="bench-variants-toggle"
                aria-expanded={membersOpen}
                onClick={onToggleMembers}
                title={membersOpen ? "Collapse variants" : `Show all ${members.length} related benchmarks`}
              >
                {membersOpen ? (
                  <ChevronDown className="h-3 w-3" aria-hidden />
                ) : (
                  <ChevronRight className="h-3 w-3" aria-hidden />
                )}
                {hiddenMembers > 0 ? `+${hiddenMembers}` : `${members.length}`}
              </button>
            </span>
          )}

          {(entry.metricsCount ?? 0) > 1 && (
            <span
              className="bench-cap-pill"
              title={`Multi-metric benchmark (${entry.metricsCount} distinct metrics reported)`}
            >
              {entry.metricsCount} metrics
            </span>
          )}
          {opLabel && (
            <span
              className="bench-cap-pill"
              title={
                entry.hasCostMetric && entry.hasLatencyMetric
                  ? "Reports native cost and latency/speed metrics"
                  : entry.hasCostMetric
                    ? "Reports native cost metrics"
                    : "Reports native latency or throughput metrics"
              }
            >
              {opLabel}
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
          {saturated && saturationCategory && (
            <span
              className="bench-chip state warn"
              title={`${SATURATION_CATEGORY_LABEL[saturationCategory]} saturation: ${SATURATION_CATEGORY_DESCRIPTION[saturationCategory]} on this benchmark.`}
            >
              Saturated
            </span>
          )}
          <AuditChip audits={audits} />
          {folded && (
            <FoldedAuditsHint
              versions={folded}
              alsoOnRow={Boolean(audits?.length)}
              onOpen={onToggleMembers}
            />
          )}
        </div>

        <div className="mt-0.5 flex items-center gap-1.5 min-w-0 max-w-full overflow-hidden">
          {entry.metric && (
            <span
              className="shrink-0 max-w-[140px] truncate font-mono text-[10.5px] tracking-[0.02em] text-[color:var(--fg-subtle)]"
              title={entry.metric}
            >
              {entry.metric}
            </span>
          )}
          {entry.slicesCount > 0 && (
            <span className="shrink-0 font-mono text-[10.5px] text-[color:var(--fg-subtle)]">
              · {entry.slicesCount} {entry.slicesCount === 1 ? "split" : "splits"}
            </span>
          )}
          {entry.description && (
            <span
              className="min-w-0 flex-1 truncate text-[11.5px] text-[color:var(--fg-muted)]"
              title={entry.description}
            >
              {entry.metric || entry.slicesCount > 0 ? "· " : ""}
              {entry.description}
            </span>
          )}
        </div>

        {/* Compact mobile metadata strip (category · source count · R·S·P·C·X) */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 sm:hidden">
          <span
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--fg-muted)]"
          >
            {primaryTag !== "general" && (
              <span
                className="area-dot shrink-0"
                style={{ width: 6, height: 6, background: areaColor(primaryTagArea) }}
                aria-hidden
              />
            )}
            <span className="truncate max-w-[130px]">{categoryLabel(primaryTag)}</span>
          </span>
          {entry.sources.length > 0 && (
            <span className="font-mono text-[10.5px] text-[color:var(--fg-subtle)] truncate max-w-[130px]">
              · {entry.sources.length === 1 ? entry.sources[0].name : `${entry.sources.length} sources`}
            </span>
          )}
          <span className="ml-auto shrink-0">
            <SignalSquares readings={readings} />
          </span>
        </div>
      </td>

      <td className="hidden md:table-cell min-w-0">
        <div className="flex items-center gap-1 flex-nowrap min-w-0 max-w-full">
          <span
            className={`bench-cat-pill${primaryTag === "general" ? " general" : ""}${inferred ? " inferred" : ""}${primaryTagOn ? " on" : ""}`}
            style={
              primaryTag !== "general"
                ? ({ "--pill-area": areaColor(primaryTagArea) } as CSSProperties)
                : undefined
            }
            title={
              primaryTag === "general"
                ? "Not yet categorised"
                : inferred
                  ? `Inferred from the benchmark's ${BASIS_WORD[entry.tagsBasis ?? "name"]}; not yet curated`
                  : categoryLabel(primaryTag)
            }
          >
            {primaryTag !== "general" && (
              <span
                className="area-dot shrink-0"
                style={{ background: areaColor(primaryTagArea) }}
                aria-hidden
              />
            )}
            <span className="truncate">{categoryLabel(primaryTag)}</span>
          </span>
          {extraTags.length > 0 && (
            <SignalTooltip
              content={
                <span>
                  <strong className="block font-semibold">Also tagged</strong>
                  {extraTags.map((tag) => categoryLabel(tag)).join(" · ")}
                </span>
              }
            >
              <span
                role="listitem"
                tabIndex={0}
                className="bench-chip more"
                style={{ cursor: "help" }}
              >
                +{extraTags.length}
              </span>
            </SignalTooltip>
          )}
        </div>
      </td>

      <td className="hidden sm:table-cell min-w-0">
        <div className="bench-sources">
          {entry.sources.slice(0, SOURCES_INLINE).map((source) => (
            <span
              key={source.slug}
              className="bench-chip"
              title={
                `${source.name} · ${source.models.toLocaleString()} models` +
                (entry.sources.length > 1
                  ? entry.merged
                    ? ` (combined across ${entry.sources.length} sources)`
                    : ` (${entry.sources.length} sources)`
                  : "")
              }
            >
              <span className="truncate">{source.name}</span>
            </span>
          ))}
          {extraSources > 0 && (
            <SignalTooltip
              content={
                <span>
                  <strong className="block font-semibold">
                    {entry.sources.length} sources{entry.merged ? " (combined)" : ""}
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
              <span
                role="listitem"
                tabIndex={0}
                className="bench-chip more"
                style={{ cursor: "help" }}
              >
                +{extraSources}
              </span>
            </SignalTooltip>
          )}
        </div>
      </td>

      <td className="num">
        <span className="bench-models font-mono text-[12.5px] font-medium tabular-nums">
          {entry.modelsCount.toLocaleString()}
        </span>
        <div className="bench-bar" aria-hidden>
          <span
            style={{
              width: `${Math.max(4, (Math.log10(1 + entry.modelsCount) / maxLogModels) * 100)}%`,
              background: rowAccent,
            }}
          />
        </div>
      </td>

      <td className="hidden lg:table-cell min-w-0">
        {newest ? (
          <div className="min-w-0 max-w-full leading-tight">
            {entry.newestModelName && (
              <div
                className="truncate max-w-full text-[12.5px] text-[color:var(--fg)]"
                title={entry.newestModelName}
              >
                {entry.newestModelName}
              </div>
            )}
            <div className="flex items-center gap-1.5 min-w-0 max-w-full overflow-hidden font-mono text-[10.5px] tabular-nums text-[color:var(--fg-muted)]">
              <span className="shrink-0 whitespace-nowrap">{newest}</span>
              {entry.topScore != null && Number.isFinite(entry.topScore) && (
                <span
                  className="truncate text-[color:var(--fg-subtle)]"
                  title={`Top normalized score: ${(entry.topScore * 100).toFixed(1)}%`}
                >
                  · top {Math.round(entry.topScore * 100)}%
                </span>
              )}
            </div>
          </div>
        ) : lastRun ? (
          <span
            className="block truncate font-mono text-[11px] tabular-nums text-[color:var(--fg-muted)]"
            title="No model here has a release date in the registry; this is when the results were last run."
          >
            run {lastRun}
          </span>
        ) : (
          <span
            className="block truncate font-mono text-[11px] text-[color:var(--fg-subtle)]"
            title="Neither the models' release dates nor the evaluation dates are recorded."
          >
            not dated
          </span>
        )}
      </td>

      <td className="hidden sm:table-cell">
        <SignalSquares readings={readings} />
      </td>
    </tr>
  )
}
