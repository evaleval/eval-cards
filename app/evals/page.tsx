"use client"

import { type CSSProperties, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { ChevronDown, Search } from "lucide-react"

import { BenchmarkTable, categoryLabel, type BenchmarkSection } from "@/components/benchmark-table"
import { CollectionList } from "@/components/collection-list"
import { EvaluatorTable, type EvaluatorTableSortCol } from "@/components/evaluator-table"
import { InfiniteScrollSentinel } from "@/components/infinite-scroll"
import { Navigation } from "@/components/navigation"
import { PageHeader, type PageHeaderMetaItem } from "@/components/page-header"
import { PageLoadingState, type PageLoadingStage } from "@/components/page-loading-state"
import { VerifiedBadge } from "@/components/signals/verified-badge"
import { AREAS, areaColor, areaOf, type AreaId } from "@/lib/benchmark-areas"
import {
  BENCHMARK_SORTS,
  collapseRelated,
  DEFAULT_BENCHMARK_SORT,
  compareBenchmarks,
  DEFAULT_HIDE_DORMANT,
  DEFAULT_HIDE_LOW_SIGNAL,
  DEFAULT_HIDE_SATURATED,
  DORMANT_AFTER_MONTHS,
  groupByCategory,
  groupByInitial,
  isLowSignal,
  isSaturated,
  LOW_SIGNAL_MIN_KNOWN_DEV_MODELS,
  matchesBenchmarkQuery,
  type BenchmarkIndexEntry,
  type BenchmarkSort,
} from "@/lib/benchmark-index"
import type { CollectionIndexEntry } from "@/lib/collections"
import { fetchBenchmarkIndex, fetchCollectionIndex, fetchEvaluators } from "@/lib/dashboard-data-client"
import { isRecognizedEvaluator, type EvaluatorGroup } from "@/lib/evaluators"

const PAGE_SIZE = 80

type Tab = "benchmarks" | "evaluators" | "collections"
type GroupBy = "none" | "category" | "az"
type AgentMode = "all" | "agentic" | "non-agentic"

const GROUPINGS: Array<{ id: GroupBy; label: string }> = [
  { id: "none", label: "No grouping" },
  { id: "category", label: "By category" },
  { id: "az", label: "A–Z" },
]

const SORT_IDS = new Set<string>(BENCHMARK_SORTS.map((s) => s.id))
const AREA_IDS = new Set<string>(AREAS.map((a) => a.id))

function flag(value: string | null, fallback: boolean): boolean {
  if (value == null) return fallback
  return value === "1" || value === "true"
}

function filtersFromUrl(params: { get(name: string): string | null }) {
  const style = params.get("style")
  const group = params.get("group")
  return {
    tab: (params.get("tab") === "evaluators" || params.get("groupBy") === "evaluator"
      ? "evaluators"
      : params.get("tab") === "collections"
        ? "collections"
        : "benchmarks") as Tab,
    searchQuery: params.get("q") ?? "",
    selectedArea: AREA_IDS.has(params.get("area") ?? "") ? (params.get("area") as AreaId) : null,
    categories: (params.get("cat") ?? "").split(",").filter(Boolean),
    source: params.get("source") ?? params.get("family") ?? "",
    agentMode: (style === "agentic" || style === "non-agentic" ? style : "all") as AgentMode,
    groupBy: (group === "category" || group === "az" ? group : "none") as GroupBy,
    sort: SORT_IDS.has(params.get("sort") ?? "") ? (params.get("sort") as BenchmarkSort) : DEFAULT_BENCHMARK_SORT,
    hideDormant: flag(params.get("hideDormant"), DEFAULT_HIDE_DORMANT),
    hideSaturated: flag(params.get("hideSaturated"), DEFAULT_HIDE_SATURATED),
    hideLowSignal: flag(params.get("hideLowSignal"), DEFAULT_HIDE_LOW_SIGNAL),
    multiSourceOnly: flag(params.get("multi"), false),
    groupVersions: flag(params.get("versions"), true),
    verifiedOnly: flag(params.get("verified"), false),
  }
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
  const urlString = searchParams.toString()
  const [initial] = useState(() => filtersFromUrl(searchParams))

  const [entries, setEntries] = useState<BenchmarkIndexEntry[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [evaluatorGroups, setEvaluatorGroups] = useState<EvaluatorGroup[] | null>(null)
  const [collections, setCollections] = useState<CollectionIndexEntry[] | null>(null)

  const [tab, setTab] = useState<Tab>(initial.tab)
  const [searchQuery, setSearchQuery] = useState(initial.searchQuery)
  const [selectedArea, setSelectedArea] = useState<AreaId | null>(initial.selectedArea)
  const [categories, setCategories] = useState<string[]>(initial.categories)
  const [source, setSource] = useState<string>(initial.source)
  const [agentMode, setAgentMode] = useState<AgentMode>(initial.agentMode)
  const [groupBy, setGroupBy] = useState<GroupBy>(initial.groupBy)
  const [sort, setSort] = useState<BenchmarkSort>(initial.sort)
  const [hideDormant, setHideDormant] = useState(initial.hideDormant)
  const [hideSaturated, setHideSaturated] = useState(initial.hideSaturated)
  const [hideLowSignal, setHideLowSignal] = useState(initial.hideLowSignal)
  const [multiSourceOnly, setMultiSourceOnly] = useState(initial.multiSourceOnly)
  const [groupVersions, setGroupVersions] = useState(initial.groupVersions)
  const [verifiedOnly, setVerifiedOnly] = useState(initial.verifiedOnly)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const [evaluatorSortCol, setEvaluatorSortCol] = useState<EvaluatorTableSortCol>("evals")
  const [evaluatorSortDir, setEvaluatorSortDir] = useState<"asc" | "desc">("desc")

  const deferredQuery = useDeferredValue(searchQuery)

  useEffect(() => {
    fetchBenchmarkIndex()
      .then((payload) => setEntries(payload.entries))
      .catch((err) => {
        console.error(err)
        setLoadError(true)
      })
  }, [])

  // Loaded with the page, not on first open, so the tab can show its count.
  useEffect(() => {
    let active = true
    fetchCollectionIndex()
      .then((rows) => {
        if (active) setCollections(rows)
      })
      .catch((err) => {
        console.error(err)
        if (active) setCollections([])
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (tab !== "evaluators") return
    let active = true
    fetchEvaluators({ verifiedOnly })
      .then((groups) => {
        if (active) setEvaluatorGroups(groups)
      })
      .catch(console.error)
    return () => {
      active = false
    }
  }, [tab, verifiedOnly])

  // A same-route navigation (link, back/forward) changes only the URL: load
  // its filters. URLs this page wrote itself are skipped, so their late
  // arrival does not overwrite newer typing.
  const seenUrl = useRef(urlString)
  const ownWrites = useRef<string[]>([])
  useEffect(() => {
    if (urlString === seenUrl.current) return
    seenUrl.current = urlString
    const own = ownWrites.current.indexOf(urlString)
    if (own !== -1) {
      ownWrites.current.splice(0, own + 1)
      return
    }
    ownWrites.current = []
    const next = filtersFromUrl(new URLSearchParams(urlString))
    setTab(next.tab)
    setSearchQuery(next.searchQuery)
    setSelectedArea(next.selectedArea)
    setCategories((current) => (current.join(",") === next.categories.join(",") ? current : next.categories))
    setSource(next.source)
    setAgentMode(next.agentMode)
    setGroupBy(next.groupBy)
    setSort(next.sort)
    setHideDormant(next.hideDormant)
    setHideSaturated(next.hideSaturated)
    setHideLowSignal(next.hideLowSignal)
    setMultiSourceOnly(next.multiSourceOnly)
    setGroupVersions(next.groupVersions)
    setVerifiedOnly(next.verifiedOnly)
  }, [urlString])

  // Mirror controls into the URL so any filtered view is shareable.
  useEffect(() => {
    const params = new URLSearchParams()
    if (tab !== "benchmarks") params.set("tab", tab)
    if (deferredQuery.trim()) params.set("q", deferredQuery.trim())
    if (selectedArea) params.set("area", selectedArea)
    if (categories.length) params.set("cat", categories.join(","))
    if (source) params.set("source", source)
    if (agentMode !== "all") params.set("style", agentMode)
    if (groupBy !== "none") params.set("group", groupBy)
    if (sort !== DEFAULT_BENCHMARK_SORT) params.set("sort", sort)
    if (hideDormant !== DEFAULT_HIDE_DORMANT) params.set("hideDormant", hideDormant ? "1" : "0")
    if (hideSaturated !== DEFAULT_HIDE_SATURATED) params.set("hideSaturated", hideSaturated ? "1" : "0")
    if (hideLowSignal !== DEFAULT_HIDE_LOW_SIGNAL) params.set("hideLowSignal", hideLowSignal ? "1" : "0")
    if (multiSourceOnly) params.set("multi", "1")
    if (!groupVersions) params.set("versions", "0")
    if (verifiedOnly) params.set("verified", "1")
    const qs = params.toString()
    ownWrites.current.push(qs)
    router.replace(qs ? `/evals?${qs}` : "/evals", { scroll: false })
  }, [
    router, tab, deferredQuery, selectedArea, categories, source, agentMode, groupBy, sort,
    hideDormant, hideSaturated, hideLowSignal, multiSourceOnly, groupVersions, verifiedOnly,
  ])

  const all = useMemo(() => entries ?? [], [entries])

  const areaBase = useMemo(
    () => (hideLowSignal ? all.filter((entry) => !isLowSignal(entry)) : all),
    [all, hideLowSignal],
  )

  const areaCounts = useMemo(() => {
    const counts = new Map<AreaId, number>()
    for (const entry of areaBase) {
      const seen = new Set<AreaId>()
      const primary = areaOf(entry.category)
      if (primary !== "other") seen.add(primary)
      for (const tag of entry.tags) {
        const a = areaOf(tag)
        if (a !== "other") seen.add(a)
      }
      for (const a of seen) counts.set(a, (counts.get(a) ?? 0) + 1)
    }
    return counts
  }, [areaBase])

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

  useEffect(() => {
    if (!entries || !source) return
    if (sourceOptions.some((s) => s.slug === source)) return
    setSearchQuery((current) => current || source)
    setSource("")
  }, [entries, source, sourceOptions])

  const scoped = useMemo(() => {
    const cats = new Set(categories)
    return all.filter((entry) => {
      if (!matchesBenchmarkQuery(entry, deferredQuery)) return false
      if (
        selectedArea &&
        areaOf(entry.category) !== selectedArea &&
        !entry.tags.some((t) => areaOf(t) === selectedArea)
      ) {
        return false
      }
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
  }, [all, deferredQuery, selectedArea, categories, source, agentMode, multiSourceOnly, verifiedOnly])

  const dormantCount = useMemo(() => scoped.filter((e) => e.activity === "dormant").length, [scoped])
  const saturatedCount = useMemo(() => scoped.filter(isSaturated).length, [scoped])
  const lowSignalCount = useMemo(() => scoped.filter(isLowSignal).length, [scoped])

  const filtered = useMemo(
    () =>
      scoped
        .filter((e) => !(hideLowSignal && isLowSignal(e)))
        .filter((e) => !(hideDormant && e.activity === "dormant"))
        .filter((e) => !(hideSaturated && isSaturated(e)))
        .sort(compareBenchmarks(groupBy === "az" ? "name" : sort)),
    [scoped, hideLowSignal, hideDormant, hideSaturated, sort, groupBy],
  )

  const groups = useMemo(() => {
    if (groupBy === "category") return groupByCategory(filtered)
    if (groupBy === "az") return groupByInitial(filtered)
    return undefined
  }, [filtered, groupBy])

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

  // Evaluator tab — powered by lightweight `/api/evaluators` (vs 17.2 MB eval-list-lite)
  const filteredEvaluators = useMemo(() => {
    const groups = evaluatorGroups ?? []
    const query = deferredQuery.trim().toLowerCase()
    const list = query
      ? groups.filter(
          (g) =>
            g.name.toLowerCase().includes(query) ||
            (g.topics ?? []).some((t) => categoryLabel(t.category).toLowerCase().includes(query)),
        )
      : groups
    const dir = evaluatorSortDir === "asc" ? 1 : -1
    return list.slice().sort((a, b) => {
      let cmp = 0
      if (evaluatorSortCol === "name") cmp = a.name.localeCompare(b.name)
      else if (evaluatorSortCol === "models") cmp = (a.modelsCount ?? 0) - (b.modelsCount ?? 0)
      else cmp = a.evalCount - b.evalCount
      return (cmp || a.name.localeCompare(b.name)) * dir
    })
  }, [evaluatorGroups, deferredQuery, evaluatorSortCol, evaluatorSortDir])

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
    tab, deferredQuery, selectedArea, categories, source, agentMode, groupBy, sort, hideDormant,
    hideSaturated, hideLowSignal, multiSourceOnly, groupVersions, verifiedOnly, evaluatorSortCol, evaluatorSortDir,
  ])

  const filteredCollections = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase()
    if (!q) return collections ?? []
    return (collections ?? []).filter((row) =>
      [row.display_name, row.summary ?? "", ...row.organizations.map((o) => o.display_name)]
        .join(" ")
        .toLowerCase()
        .includes(q),
    )
  }, [collections, deferredQuery])

  const totalRows =
    tab === "evaluators"
      ? filteredEvaluators.length
      : tab === "collections"
        ? filteredCollections.length
        : rowCount
  const hasMore = visibleCount < totalRows
  const handleLoadMore = useCallback(() => {
    setVisibleCount((current) => Math.min(current + PAGE_SIZE, totalRows))
  }, [totalRows])

  const filtersActive =
    Boolean(deferredQuery.trim()) ||
    selectedArea != null ||
    categories.length > 0 ||
    Boolean(source) ||
    agentMode !== "all" ||
    multiSourceOnly ||
    verifiedOnly ||
    !groupVersions ||
    hideDormant !== DEFAULT_HIDE_DORMANT ||
    hideSaturated !== DEFAULT_HIDE_SATURATED ||
    hideLowSignal !== DEFAULT_HIDE_LOW_SIGNAL

  const resetFilters = () => {
    setSearchQuery("")
    setSelectedArea(null)
    setCategories([])
    setSource("")
    setAgentMode("all")
    setMultiSourceOnly(false)
    setGroupVersions(true)
    setVerifiedOnly(false)
    setHideDormant(DEFAULT_HIDE_DORMANT)
    setHideSaturated(DEFAULT_HIDE_SATURATED)
    setHideLowSignal(DEFAULT_HIDE_LOW_SIGNAL)
  }

  const loading =
    tab === "evaluators"
      ? evaluatorGroups == null
      : tab === "collections"
        ? collections == null
        : entries == null && !loadError
  const loadingStages = useMemo<PageLoadingStage[]>(
    () =>
      tab === "evaluators"
        ? [{ label: "Evaluators index", done: evaluatorGroups != null }]
        : tab === "collections"
          ? [{ label: "Collections index", done: collections != null }]
          : [{ label: "Benchmark index", done: entries != null }],
    [tab, evaluatorGroups, entries, collections],
  )

  const sourceName = sourceOptions.find((s) => s.slug === source)?.name
  const sortLabel = BENCHMARK_SORTS.find((s) => s.id === sort)?.label ?? ""

  const headerMetaItems = useMemo<PageHeaderMetaItem[]>(() => {
    if (tab === "benchmarks" && entries) {
      return [
        {
          value: filtered.length,
          label:
            filtered.length !== all.length
              ? `of ${all.length.toLocaleString()} benchmarks`
              : "benchmarks",
          suffix:
            rowCount !== filtered.length ? `· ${rowCount.toLocaleString()} rows` : undefined,
        },
      ]
    }
    if (tab === "evaluators" && evaluatorGroups) {
      return [
        {
          value: filteredEvaluators.length,
          label: "evaluators",
        },
      ]
    }
    if (tab === "collections" && collections) {
      return [
        {
          value: filteredCollections.length,
          label: filteredCollections.length === 1 ? "collection" : "collections",
        },
      ]
    }
    return []
  }, [
    tab, entries, filtered.length, all.length, rowCount, evaluatorGroups, filteredEvaluators.length,
    collections, filteredCollections.length,
  ])

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="ee-page-shell">
        <PageHeader
          variant="compact"
          title={tab === "evaluators" ? "Evaluators" : tab === "collections" ? "Collections" : "Evals"}
          description={
            tab === "evaluators"
              ? "Organizations that ran or published evaluations across the corpus."
              : tab === "collections"
                ? "Studies and papers whose evaluations are published together, each with its own overview."
                : "Every evaluation combined across sources on one comparable leaderboard."
          }
          metaItems={headerMetaItems}
        >
          <div className="ec-mode-toggle" role="tablist" aria-label="Index view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "benchmarks"}
              className={tab === "benchmarks" ? "on" : ""}
              onClick={() => setTab("benchmarks")}
            >
              Evals
              {entries && (
                <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-75">
                  {entries.length.toLocaleString()}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "evaluators"}
              className={tab === "evaluators" ? "on" : ""}
              onClick={() => setTab("evaluators")}
            >
              Evaluators
              {evaluatorGroups && (
                <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-75">
                  {evaluatorGroups.length.toLocaleString()}
                </span>
              )}
            </button>
            {collections && collections.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === "collections"}
                className={tab === "collections" ? "on" : ""}
                onClick={() => setTab("collections")}
              >
                Collections
                <span className="ml-1.5 font-mono text-[11px] tabular-nums opacity-75">
                  {collections.length.toLocaleString()}
                </span>
              </button>
            )}
          </div>
        </PageHeader>

        {/* 1-ROW HORIZONTAL AREA QUICK-FILTER PILL BAR -------------- */}
        {tab === "benchmarks" && (
          <div className="ec-area-bar" role="group" aria-label="Filter by evaluation area">
            <button
              type="button"
              aria-pressed={selectedArea == null}
              className={`ec-area-pill${selectedArea == null ? " on" : ""}`}
              onClick={() => setSelectedArea(null)}
            >
              <span>All areas</span>
              {entries && <span className="n">{areaBase.length.toLocaleString()}</span>}
            </button>
            {AREAS.map((area) => {
              const active = selectedArea === area.id
              const count = areaCounts.get(area.id) ?? 0
              return (
                <button
                  key={area.id}
                  type="button"
                  aria-pressed={active}
                  className={`ec-area-pill${active ? " on" : ""}`}
                  style={{ "--pill-accent": areaColor(area.id) } as CSSProperties}
                  onClick={() => setSelectedArea(active ? null : area.id)}
                >
                  <span className="area-dot" style={{ background: areaColor(area.id) }} aria-hidden />
                  <span>{area.label}</span>
                  {entries && <span className="n">{count.toLocaleString()}</span>}
                </button>
              )
            })}
          </div>
        )}

        {/* STICKY SOLID FILTER BAR ---------------------------------- */}
        <div className="ec-dir-toolbar">
          <div className="relative w-full sm:w-auto sm:min-w-[200px] sm:flex-1 sm:max-w-[300px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--fg-subtle)]" />
            <input
              className="ec-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={
                tab === "evaluators"
                  ? "Search evaluator or topic…"
                  : tab === "collections"
                    ? "Search collection or organization…"
                    : "Search benchmark, source or category…"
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
                    ? "Style"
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
                active={hideSaturated || multiSourceOnly || verifiedOnly || !groupVersions}
              >
                <label>
                  <input
                    type="checkbox"
                    checked={hideSaturated}
                    onChange={(e) => setHideSaturated(e.target.checked)}
                  />
                  <span>
                    Hide saturated
                    <span className="hint">
                      Marked saturated by the saturation index: top models indistinguishable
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

              <span className="hidden h-5 w-px bg-[color:var(--border-soft)] lg:block" aria-hidden />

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

              <label
                className="inline-flex h-[34px] shrink-0 cursor-pointer select-none items-center gap-2 rounded-[5px] border border-[color:var(--border-soft)] bg-[color:var(--bg-surface)] px-2.5 text-[12.5px] font-medium text-[color:var(--fg)] transition-colors hover:border-[color:var(--border-strong)]"
                title={`Hide benchmarks with only 1 model or fewer than ${LOW_SIGNAL_MIN_KNOWN_DEV_MODELS} models from known developers`}
              >
                <input
                  type="checkbox"
                  checked={hideLowSignal}
                  onChange={(e) => setHideLowSignal(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--accent)]"
                />
                <span className="whitespace-nowrap">Hide low-signal benchmarks</span>
                {lowSignalCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[color:var(--fg-subtle)]">
                    {lowSignalCount.toLocaleString()}
                  </span>
                )}
              </label>

              <label
                className="inline-flex h-[34px] shrink-0 cursor-pointer select-none items-center gap-2 rounded-[5px] border border-[color:var(--border-soft)] bg-[color:var(--bg-surface)] px-2.5 text-[12.5px] font-medium text-[color:var(--fg)] transition-colors hover:border-[color:var(--border-strong)]"
                title={`Hide benchmarks with no new model or run in ${DORMANT_AFTER_MONTHS} months`}
              >
                <input
                  type="checkbox"
                  checked={hideDormant}
                  onChange={(e) => setHideDormant(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer accent-[color:var(--accent)]"
                />
                <span className="whitespace-nowrap">Hide inactive benchmarks</span>
                {dormantCount > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[color:var(--fg-subtle)]">
                    {dormantCount.toLocaleString()}
                  </span>
                )}
              </label>

              {filtersActive && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="ml-auto font-mono text-[10.5px] uppercase tracking-[0.08em] text-[color:var(--accent-hover)] hover:underline cursor-pointer px-1"
                >
                  Reset
                </button>
              )}
            </>
          )}

          {tab === "evaluators" && (
            <>
              <div className="ec-mode-toggle" role="group" aria-label="Verified only filter">
                <button type="button" className={!verifiedOnly ? "on" : ""} onClick={() => setVerifiedOnly(false)}>
                  All
                </button>
                <button type="button" className={verifiedOnly ? "on" : ""} onClick={() => setVerifiedOnly(true)}>
                  Verified &amp; API
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[color:var(--fg-muted)] sm:ml-auto">
                <span className="inline-flex items-center gap-1.5">
                  <VerifiedBadge verified size="sm" withTooltip={false} />
                  <span>Direct submission</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <VerifiedBadge recognized size="sm" withTooltip={false} />
                  <span>Adapter API</span>
                </span>
              </div>
            </>
          )}
        </div>

        {/* TABLE ---------------------------------------------------- */}
        {loadError && tab === "benchmarks" ? (
          <div className="rounded-[6px] border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] py-16 text-center">
            <p className="text-base text-[color:var(--fg-muted)]">
              The benchmark index could not be loaded. Reload the page to try again.
            </p>
          </div>
        ) : loading ? (
          <PageLoadingState
            title={
              tab === "evaluators"
                ? "Loading evaluators"
                : tab === "collections"
                  ? "Loading collections"
                  : "Loading benchmarks"
            }
            description="Reading the current snapshot."
            stages={loadingStages}
            className="py-14"
          />
        ) : totalRows === 0 ? (
          <div className="rounded-[6px] border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] py-12 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/branding/show_me_the_traces.svg" alt="" aria-hidden className="ec-empty-sticker" />
            <p className="mb-4 text-base text-[color:var(--fg-muted)]">
              {tab === "evaluators"
                ? "No evaluators match your filters."
                : tab === "collections"
                  ? "No collections match your search."
                  : "No benchmarks match your filters."}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {tab === "benchmarks" && hideLowSignal && lowSignalCount > 0 && (
                <button
                  type="button"
                  className="btn-ec outline"
                  onClick={() => setHideLowSignal(false)}
                >
                  Show low-signal benchmarks ({lowSignalCount.toLocaleString()})
                </button>
              )}
              <button type="button" className="btn-ec outline" onClick={resetFilters}>
                Reset filters
              </button>
            </div>
          </div>
        ) : tab === "collections" ? (
          <CollectionList rows={filteredCollections} />
        ) : tab === "evaluators" ? (
          <EvaluatorTable
            rows={filteredEvaluators.slice(0, visibleCount)}
            sortCol={evaluatorSortCol}
            sortDir={evaluatorSortDir}
            onSort={handleEvaluatorSort}
          />
        ) : (
          <BenchmarkTable
            sections={visibleSections}
            expandVariants={deferredQuery.trim().length > 0}
            groupLabel={groupBy === "category" ? categoryLabel : undefined}
            highlightTags={new Set(categories)}
          />
        )}

        {!loading && tab !== "collections" && (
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
