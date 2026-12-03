"use client"

import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { ChevronDown, Search } from "lucide-react"

import { BenchmarkTable, categoryLabel, type BenchmarkSection } from "@/components/benchmark-table"
import { EvaluatorTable, type EvaluatorTableSortCol } from "@/components/evaluator-table"
import { InfiniteScrollSentinel } from "@/components/infinite-scroll"
import { Navigation } from "@/components/navigation"
import { useOrgMetadata } from "@/components/org-metadata-provider"
import { PageLoadingState, type PageLoadingStage } from "@/components/page-loading-state"
import {
  BENCHMARK_SORTS,
  collapseRelated,
  DEFAULT_BENCHMARK_SORT,
  compareBenchmarks,
  DEFAULT_HIDE_DORMANT,
  DEFAULT_HIDE_SATURATED,
  DORMANT_AFTER_MONTHS,
  groupByCategory,
  groupByInitial,
  isSaturated,
  matchesBenchmarkQuery,
  SATURATED_AT,
  type BenchmarkIndexEntry,
  type BenchmarkSort,
} from "@/lib/benchmark-index"
import { fetchBenchmarkIndex, fetchEvalList } from "@/lib/dashboard-data-client"
import type { BenchmarkEvalListItem } from "@/lib/eval-processing"
import { groupEvalsByEvaluator, isRecognizedEvaluator } from "@/lib/evaluators"

const PAGE_SIZE = 80

type Tab = "benchmarks" | "evaluators"
type GroupBy = "none" | "category" | "az"
type AgentMode = "all" | "agentic" | "non-agentic"

const GROUPINGS: Array<{ id: GroupBy; label: string }> = [
  { id: "none", label: "No grouping" },
  { id: "category", label: "By category" },
  { id: "az", label: "A–Z" },
]

const SORT_IDS = new Set<string>(BENCHMARK_SORTS.map((s) => s.id))

function flag(value: string | null, fallback: boolean): boolean {
  if (value == null) return fallback
  return value === "1" || value === "true"
}

/** A <details> dropdown that closes on outside click and Escape. */
function FilterMenu({
  label,
  active,
  children,
}: {
  label: string
  active?: boolean
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (event: Event) => {
      const el = ref.current
      if (!el?.open) return
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !el.contains(event.target as Node)) {
        el.open = false
      }
    }
    document.addEventListener("mousedown", close)
    document.addEventListener("keydown", close)
    return () => {
      document.removeEventListener("mousedown", close)
      document.removeEventListener("keydown", close)
    }
  }, [])
  return (
    <details ref={ref} className={`ec-filter${active ? " active" : ""}`}>
      <summary>
        {label}
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </summary>
      <div className="ec-filter-menu">{children}</div>
    </details>
  )
}

function EvalsPageInner() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const initial = useRef(searchParams).current

  const [entries, setEntries] = useState<BenchmarkIndexEntry[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [evalList, setEvalList] = useState<BenchmarkEvalListItem[] | null>(null)

  const [tab, setTab] = useState<Tab>(
    initial.get("tab") === "evaluators" || initial.get("groupBy") === "evaluator"
      ? "evaluators"
      : "benchmarks",
  )
  const [searchQuery, setSearchQuery] = useState(initial.get("q") ?? "")
  const [categories, setCategories] = useState<string[]>(
    (initial.get("cat") ?? "").split(",").filter(Boolean),
  )
  // `?family=` is the retired hierarchy's deep link. A family was, in
  // practice, a reporting source, so it resolves to the source filter.
  const [source, setSource] = useState<string>(initial.get("source") ?? initial.get("family") ?? "")
  const [agentMode, setAgentMode] = useState<AgentMode>(
    initial.get("style") === "agentic" || initial.get("style") === "non-agentic"
      ? (initial.get("style") as AgentMode)
      : "all",
  )
  const [groupBy, setGroupBy] = useState<GroupBy>(
    initial.get("group") === "category" || initial.get("group") === "az"
      ? (initial.get("group") as GroupBy)
      : "none",
  )
  const [sort, setSort] = useState<BenchmarkSort>(
    SORT_IDS.has(initial.get("sort") ?? "") ? (initial.get("sort") as BenchmarkSort) : DEFAULT_BENCHMARK_SORT,
  )
  const [hideDormant, setHideDormant] = useState(flag(initial.get("hideDormant"), DEFAULT_HIDE_DORMANT))
  const [hideSaturated, setHideSaturated] = useState(
    flag(initial.get("hideSaturated"), DEFAULT_HIDE_SATURATED),
  )
  const [multiSourceOnly, setMultiSourceOnly] = useState(flag(initial.get("multi"), false))
  const [groupVersions, setGroupVersions] = useState(flag(initial.get("versions"), true))
  const [verifiedOnly, setVerifiedOnly] = useState(flag(initial.get("verified"), false))
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const [evaluatorSortCol, setEvaluatorSortCol] = useState<EvaluatorTableSortCol>("evals")
  const [evaluatorSortDir, setEvaluatorSortDir] = useState<"asc" | "desc">("desc")
  // In verified-only mode the Verified column is hidden (it equals
  // Evaluations reported), so a stale "verified" sort would sit active on a
  // column the reader can no longer see. Clamp it to "evals".
  const effectiveEvaluatorSortCol: EvaluatorTableSortCol =
    verifiedOnly && evaluatorSortCol === "verified" ? "evals" : evaluatorSortCol

  const deferredQuery = useDeferredValue(searchQuery)

  useEffect(() => {
    fetchBenchmarkIndex()
      .then((payload) => setEntries(payload.entries))
      .catch((err) => {
        console.error(err)
        setLoadError(true)
      })
  }, [])

  // The evaluator tab is the only reader of the full evaluation list,
  // which is two orders of magnitude heavier than the benchmark index, so
  // it loads when that tab is first opened rather than on every visit.
  useEffect(() => {
    if (tab !== "evaluators" || evalList) return
    fetchEvalList()
      .then((list) => setEvalList(list.evals))
      .catch(console.error)
  }, [tab, evalList])

  // Mirror the controls into the URL so a filtered index is a link.
  useEffect(() => {
    const params = new URLSearchParams()
    if (tab === "evaluators") params.set("tab", "evaluators")
    if (deferredQuery.trim()) params.set("q", deferredQuery.trim())
    if (categories.length) params.set("cat", categories.join(","))
    if (source) params.set("source", source)
    if (agentMode !== "all") params.set("style", agentMode)
    if (groupBy !== "none") params.set("group", groupBy)
    if (sort !== DEFAULT_BENCHMARK_SORT) params.set("sort", sort)
    if (hideDormant !== DEFAULT_HIDE_DORMANT) params.set("hideDormant", hideDormant ? "1" : "0")
    if (hideSaturated !== DEFAULT_HIDE_SATURATED) params.set("hideSaturated", hideSaturated ? "1" : "0")
    if (multiSourceOnly) params.set("multi", "1")
    if (!groupVersions) params.set("versions", "0")
    if (verifiedOnly) params.set("verified", "1")
    const qs = params.toString()
    router.replace(qs ? `/evals?${qs}` : "/evals", { scroll: false })
  }, [
    router, tab, deferredQuery, categories, source, agentMode, groupBy, sort,
    hideDormant, hideSaturated, multiSourceOnly, groupVersions, verifiedOnly,
  ])

  const all = useMemo(() => entries ?? [], [entries])

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of all) {
      for (const tag of entry.tags) {
        if (tag === "agentic") continue
        counts.set(tag, (counts.get(tag) ?? 0) + 1)
      }
    }
    return [...counts.entries()].sort((a, b) =>
      a[0] === "general" ? 1 : b[0] === "general" ? -1 : b[1] - a[1] || a[0].localeCompare(b[0]),
    )
  }, [all])

  const sourceOptions = useMemo(() => {
    const bySlug = new Map<string, { name: string; count: number }>()
    for (const entry of all) {
      for (const s of entry.sources) {
        const hit = bySlug.get(s.slug)
        if (hit) hit.count += 1
        else bySlug.set(s.slug, { name: s.name, count: 1 })
      }
    }
    return [...bySlug.entries()]
      .map(([slug, v]) => ({ slug, ...v }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  }, [all])

  // A legacy `?family=` key that names no source narrows nothing; fall
  // back to searching for it so the link still lands somewhere sensible.
  useEffect(() => {
    if (!entries || !source) return
    if (sourceOptions.some((s) => s.slug === source)) return
    setSearchQuery((current) => current || source)
    setSource("")
  }, [entries, source, sourceOptions])

  // Everything except the two "hide" toggles, so their counts can say how
  // many rows each one would remove from the current selection.
  const scoped = useMemo(() => {
    const cats = new Set(categories)
    return all.filter((entry) => {
      if (!matchesBenchmarkQuery(entry, deferredQuery)) return false
      if (cats.size > 0 && !entry.tags.some((t) => cats.has(t))) return false
      if (source && !entry.sources.some((s) => s.slug === source)) return false
      if (agentMode === "agentic" && !entry.agentic) return false
      if (agentMode === "non-agentic" && entry.agentic) return false
      if (multiSourceOnly && entry.sources.length < 2) return false
      if (verifiedOnly && !(entry.verified || entry.evaluators.some((e) => isRecognizedEvaluator(e)))) {
        return false
      }
      return true
    })
  }, [all, deferredQuery, categories, source, agentMode, multiSourceOnly, verifiedOnly])

  const dormantCount = useMemo(() => scoped.filter((e) => e.activity === "dormant").length, [scoped])
  const saturatedCount = useMemo(() => scoped.filter(isSaturated).length, [scoped])

  const filtered = useMemo(
    () =>
      scoped
        .filter((e) => !(hideDormant && e.activity === "dormant"))
        .filter((e) => !(hideSaturated && isSaturated(e)))
        .sort(compareBenchmarks(groupBy === "az" ? "name" : sort)),
    [scoped, hideDormant, hideSaturated, sort, groupBy],
  )

  const groups = useMemo(() => {
    if (groupBy === "category") return groupByCategory(filtered)
    if (groupBy === "az") return groupByInitial(filtered)
    return undefined
  }, [filtered, groupBy])

  // Rows, section by section: versions of one benchmark fold into a single
  // row (unless the reader turns that off), and paging counts rows in the
  // order they appear on screen.
  const allSections = useMemo<BenchmarkSection[]>(() => {
    const toRows = (list: BenchmarkIndexEntry[]) =>
      groupVersions
        ? collapseRelated(list)
        : list.map((entry) => ({ entry, members: [] }))
    if (!groups) {
      const rows = toRows(filtered)
      return [{ key: null, total: rows.length, rows }]
    }
    return groups.map((group) => {
      const rows = toRows(group.entries)
      return { key: group.key, total: rows.length, rows }
    })
  }, [filtered, groups, groupVersions])
  const rowCount = useMemo(
    () => allSections.reduce((total, section) => total + section.rows.length, 0),
    [allSections],
  )
  const visibleSections = useMemo(() => {
    let remaining = visibleCount
    return allSections.map((section) => {
      const rows = section.rows.slice(0, Math.max(0, remaining))
      remaining -= rows.length
      return { ...section, rows }
    })
  }, [allSections, visibleCount])

  // Evaluator tab ---------------------------------------------------------
  const orgMeta = useOrgMetadata()
  const evaluatorGroups = useMemo(
    () => groupEvalsByEvaluator(evalList ?? [], { verifiedOnly, orgMeta }),
    [evalList, verifiedOnly, orgMeta],
  )
  const filteredEvaluators = useMemo(() => {
    const query = deferredQuery.trim().toLowerCase()
    const list = query
      ? evaluatorGroups.filter((g) => g.name.toLowerCase().includes(query))
      : evaluatorGroups
    const dir = evaluatorSortDir === "asc" ? 1 : -1
    return list.slice().sort((a, b) => {
      let cmp = 0
      if (effectiveEvaluatorSortCol === "name") cmp = a.name.localeCompare(b.name)
      else if (effectiveEvaluatorSortCol === "verified") cmp = a.verifiedCount - b.verifiedCount
      else cmp = a.evalCount - b.evalCount
      return (cmp || a.name.localeCompare(b.name)) * dir
    })
  }, [evaluatorGroups, deferredQuery, effectiveEvaluatorSortCol, evaluatorSortDir])

  const handleEvaluatorSort = useCallback((col: EvaluatorTableSortCol) => {
    setEvaluatorSortCol((current) => {
      if (current === col) {
        setEvaluatorSortDir((dir) => (dir === "asc" ? "desc" : "asc"))
        return current
      }
      setEvaluatorSortDir(col === "name" ? "asc" : "desc")
      return col
    })
  }, [])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [
    tab, deferredQuery, categories, source, agentMode, groupBy, sort, hideDormant,
    hideSaturated, multiSourceOnly, groupVersions, verifiedOnly, evaluatorSortCol, evaluatorSortDir,
  ])

  const totalRows = tab === "evaluators" ? filteredEvaluators.length : rowCount
  const hasMore = visibleCount < totalRows
  const handleLoadMore = useCallback(() => {
    setVisibleCount((current) => Math.min(current + PAGE_SIZE, totalRows))
  }, [totalRows])

  const filtersActive =
    Boolean(deferredQuery.trim()) || categories.length > 0 || Boolean(source) ||
    agentMode !== "all" || multiSourceOnly || verifiedOnly || !groupVersions ||
    hideDormant !== DEFAULT_HIDE_DORMANT || hideSaturated !== DEFAULT_HIDE_SATURATED
  const resetFilters = () => {
    setSearchQuery("")
    setCategories([])
    setSource("")
    setAgentMode("all")
    setMultiSourceOnly(false)
    setGroupVersions(true)
    setVerifiedOnly(false)
    setHideDormant(DEFAULT_HIDE_DORMANT)
    setHideSaturated(DEFAULT_HIDE_SATURATED)
  }

  const loading = tab === "evaluators" ? evalList == null : entries == null && !loadError
  const loadingStages = useMemo<PageLoadingStage[]>(
    () =>
      tab === "evaluators"
        ? [{ label: "Evaluation index", done: evalList != null }]
        : [{ label: "Benchmark index", done: entries != null }],
    [tab, evalList, entries],
  )

  const sourceName = sourceOptions.find((s) => s.slug === source)?.name
  const sortLabel = BENCHMARK_SORTS.find((s) => s.id === sort)?.label ?? ""
  const hiddenNotes = [
    hideDormant && dormantCount > 0 ? `${dormantCount.toLocaleString()} dormant` : null,
    hideSaturated && saturatedCount > 0 ? `${saturatedCount.toLocaleString()} saturated` : null,
  ].filter(Boolean)

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="mx-auto w-full max-w-[96rem] px-4 pt-12 pb-24 sm:px-8">
        <div className="kicker">Index</div>
        <h1 className="ec-page-h1">Benchmarks</h1>
        <p className="ec-page-lede">
          {tab === "evaluators" ? (
            <>
              The <strong>organizations that report results</strong>. A verified evaluator
              submitted the results from the org that ran the evaluation.
            </>
          ) : (
            <>
              Every benchmark in the corpus, one row each. Where several sources report the
              same benchmark their results are <strong>combined on one leaderboard</strong>, and
              each row names the sources behind it.
            </>
          )}
        </p>

        <div className="ec-tabs" role="tablist" aria-label="Index view">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "benchmarks"}
            className={tab === "benchmarks" ? "on" : ""}
            onClick={() => setTab("benchmarks")}
          >
            Benchmarks
            {entries && <span className="n">{entries.length.toLocaleString()}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "evaluators"}
            className={tab === "evaluators" ? "on" : ""}
            onClick={() => setTab("evaluators")}
          >
            Evaluators
            {evalList && <span className="n">{evaluatorGroups.length.toLocaleString()}</span>}
          </button>
        </div>

        {/* FILTER ROW ------------------------------------------------ */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:max-w-[380px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--fg-subtle)]" />
            <input
              className="ec-input pl-9"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={
                tab === "evaluators" ? "Search evaluator…" : "Search benchmark, source or category…"
              }
              aria-label="Search"
            />
          </div>

          {tab === "benchmarks" && (
            <>
              <FilterMenu
                label={categories.length ? `Category · ${categories.length}` : "Category"}
                active={categories.length > 0}
              >
                {categoryOptions.map(([tag, count]) => (
                  <label key={tag}>
                    <input
                      type="checkbox"
                      checked={categories.includes(tag)}
                      onChange={() =>
                        setCategories((current) =>
                          current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag],
                        )
                      }
                    />
                    {categoryLabel(tag)}
                    <span className="count">{count.toLocaleString()}</span>
                  </label>
                ))}
              </FilterMenu>

              <FilterMenu label={sourceName ? `Source · ${sourceName}` : "Source"} active={Boolean(source)}>
                <button type="button" className={`opt${source ? "" : " on"}`} onClick={() => setSource("")}>
                  Any source
                </button>
                {sourceOptions.map((option) => (
                  <button
                    key={option.slug}
                    type="button"
                    className={`opt${source === option.slug ? " on" : ""}`}
                    onClick={() => setSource(option.slug)}
                  >
                    {option.name}
                    <span className="count">{option.count.toLocaleString()}</span>
                  </button>
                ))}
              </FilterMenu>

              <FilterMenu
                label={
                  agentMode === "all"
                    ? "Interaction style"
                    : agentMode === "agentic"
                      ? "Style · Agent"
                      : "Style · Non-agent"
                }
                active={agentMode !== "all"}
              >
                {(
                  [
                    ["all", "Any style"],
                    ["non-agentic", "Non-agent (single-turn)"],
                    ["agentic", "Agent (multi-step, tool use)"],
                  ] as Array<[AgentMode, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`opt${agentMode === id ? " on" : ""}`}
                    onClick={() => setAgentMode(id)}
                  >
                    {label}
                  </button>
                ))}
              </FilterMenu>

              <FilterMenu
                label="Show"
                active={hideDormant || hideSaturated || multiSourceOnly || verifiedOnly || !groupVersions}
              >
                <label>
                  <input
                    type="checkbox"
                    checked={hideDormant}
                    onChange={(e) => setHideDormant(e.target.checked)}
                  />
                  <span>
                    Hide dormant
                    <span className="hint">
                      No new model or run in {DORMANT_AFTER_MONTHS} months
                    </span>
                  </span>
                  <span className="count">{dormantCount.toLocaleString()}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={hideSaturated}
                    onChange={(e) => setHideSaturated(e.target.checked)}
                  />
                  <span>
                    Hide saturated
                    <span className="hint">
                      Saturation index ≥ {SATURATED_AT}: top models indistinguishable
                    </span>
                  </span>
                  <span className="count">{saturatedCount.toLocaleString()}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={multiSourceOnly}
                    onChange={(e) => setMultiSourceOnly(e.target.checked)}
                  />
                  <span>
                    Multi-source only
                    <span className="hint">Reported by two or more sources</span>
                  </span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={groupVersions}
                    onChange={(e) => setGroupVersions(e.target.checked)}
                  />
                  <span>
                    Group related
                    <span className="hint">One row for ARC-AGI 1, 2, 3 and other benchmarks sharing a name</span>
                  </span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={verifiedOnly}
                    onChange={(e) => setVerifiedOnly(e.target.checked)}
                  />
                  <span>
                    Verified evaluators only
                    <span className="hint">Reported by the org that ran the evaluation</span>
                  </span>
                </label>
              </FilterMenu>

              <span className="mx-1 hidden h-6 w-px bg-[color:var(--border-strong)] lg:block" aria-hidden />

              <FilterMenu
                label={GROUPINGS.find((g) => g.id === groupBy)?.label ?? "No grouping"}
                active={groupBy !== "none"}
              >
                {GROUPINGS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={`opt${groupBy === option.id ? " on" : ""}`}
                    onClick={() => setGroupBy(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </FilterMenu>

              {groupBy !== "az" && (
                <FilterMenu label={`Sort · ${sortLabel}`} active={sort !== DEFAULT_BENCHMARK_SORT}>
                  {BENCHMARK_SORTS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`opt${sort === option.id ? " on" : ""}`}
                      onClick={() => setSort(option.id)}
                    >
                      <span>
                        {option.label}
                        <span className="hint">{option.hint}</span>
                      </span>
                    </button>
                  ))}
                </FilterMenu>
              )}
            </>
          )}

          {tab === "evaluators" && (
            <div className="ec-mode-toggle" role="group" aria-label="Verified only filter">
              <button type="button" className={!verifiedOnly ? "on" : ""} onClick={() => setVerifiedOnly(false)}>
                All
              </button>
              <button type="button" className={verifiedOnly ? "on" : ""} onClick={() => setVerifiedOnly(true)}>
                Verified only
              </button>
            </div>
          )}
        </div>

        {/* SCOPE LINE: what the table below is, in one sentence. -------- */}
        {tab === "benchmarks" && entries && (
          <div className="ec-scope">
            <span className="tagbox">Scope</span>
            <span>
              <strong className="text-[color:var(--fg)]">{filtered.length.toLocaleString()}</strong> of{" "}
              {all.length.toLocaleString()} benchmarks
              {rowCount !== filtered.length && <> in {rowCount.toLocaleString()} rows (related benchmarks share a row)</>}
              {groupBy === "category"
                ? ", grouped by category"
                : groupBy === "az"
                  ? ", A–Z"
                  : `, ${sortLabel.toLowerCase()} first`}
              .
              {hiddenNotes.length > 0 && <> {hiddenNotes.join(" and ")} hidden.</>}
              {!hideDormant && !hideSaturated && (dormantCount > 0 || saturatedCount > 0) && (
                <>
                  {" "}Includes {dormantCount.toLocaleString()} dormant
                  {saturatedCount > 0 && <> and {saturatedCount.toLocaleString()} saturated</>}, labelled
                  and ranked lower.
                </>
              )}
            </span>
            {filtersActive && (
              <button type="button" onClick={resetFilters}>
                Reset filters
              </button>
            )}
          </div>
        )}
        {tab === "evaluators" && <div className="mb-4" />}

        {/* TABLE ---------------------------------------------------- */}
        {loadError && tab === "benchmarks" ? (
          <div className="border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] py-16 text-center">
            <p className="text-base text-[color:var(--fg-muted)]">
              The benchmark index could not be loaded. Reload the page to try again.
            </p>
          </div>
        ) : loading ? (
          <PageLoadingState
            title={tab === "evaluators" ? "Loading evaluators" : "Loading benchmarks"}
            description="Reading the current snapshot."
            stages={loadingStages}
            className="py-14"
          />
        ) : totalRows === 0 ? (
          <div className="border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] py-12 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/branding/show_me_the_traces.svg" alt="" aria-hidden className="ec-empty-sticker" />
            <p className="mb-4 text-base text-[color:var(--fg-muted)]">
              {tab === "evaluators"
                ? "No evaluators match your filters."
                : "No benchmarks match your filters."}
            </p>
            <button type="button" className="btn-ec outline" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : tab === "evaluators" ? (
          <EvaluatorTable
            rows={filteredEvaluators.slice(0, visibleCount)}
            sortCol={effectiveEvaluatorSortCol}
            sortDir={evaluatorSortDir}
            onSort={handleEvaluatorSort}
            verifiedOnly={verifiedOnly}
          />
        ) : (
          <BenchmarkTable
            sections={visibleSections}
            expandVariants={deferredQuery.trim().length > 0}
            groupLabel={groupBy === "category" ? categoryLabel : undefined}
            highlightTags={new Set(categories)}
          />
        )}

        {!loading && (
          <InfiniteScrollSentinel
            hasMore={hasMore}
            onLoadMore={handleLoadMore}
            loadingLabel="Loading more…"
            endLabel={`Showing ${Math.min(visibleCount, totalRows).toLocaleString()} of ${totalRows.toLocaleString()} ${tab === "evaluators" ? "evaluators" : "rows"}`}
          />
        )}
      </main>
    </div>
  )
}

export default function EvalsPage() {
  return (
    <Suspense fallback={null}>
      <EvalsPageInner />
    </Suspense>
  )
}
