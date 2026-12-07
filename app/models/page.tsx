"use client"

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { ArrowRightLeft, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react"

import { type BenchmarkEvaluationCardData } from "@/components/benchmark-evaluation-card"
import { DeveloperTable, type DeveloperTableSortCol } from "@/components/developer-table"
import { InfiniteScrollSentinel } from "@/components/infinite-scroll"
import { ModelTable, type ModelTableExtendedSortCol } from "@/components/model-table"
import { Navigation } from "@/components/navigation"
import { PageHeader, type PageHeaderMetaItem } from "@/components/page-header"
import { PageLoadingState, type PageLoadingStage } from "@/components/page-loading-state"
import { ParamRangePicker } from "@/components/param-range-picker"
import {
  fetchBenchmarkMetadata,
  fetchDevelopers,
  fetchModelCards,
  type DeveloperListItem,
} from "@/lib/dashboard-data-client"
import { ALL_DEVELOPERS_PARAM, allDevelopersFromUrl, isOfficialDeveloper } from "@/lib/known-developers"
import { groupModelVariants } from "@/lib/model-variant-parser"
import { replaceUrlQueryParam } from "@/lib/metric-selection"
import {
  formatParamRangeLabel,
  PARAM_RANGE_MAX_INDEX,
  PARAM_RANGE_VALUES,
  paramStepToNumeric,
} from "@/lib/param-range"
import {
  MODEL_OPENNESS_DESCRIPTIONS,
  MODEL_OPENNESS_ORDER,
  matchesOpenness,
  modelOpenness,
  type ModelOpenness,
} from "@/lib/model-openness"

const ModelCompareDialog = dynamic(
  () => import("@/components/model-compare-dialog").then((mod) => mod.ModelCompareDialog),
  { ssr: false },
)

const PAGE_SIZE = 50
const MAX_COMPARE_MODELS = 4

type ModelSort = ModelTableExtendedSortCol
type DevSort = DeveloperTableSortCol
type SortDir = "asc" | "desc"
type DevScope = "official" | "community" | "all"
type ParamPreset = "all" | "le10" | "10-70" | "gt70" | "custom"

const MODEL_DEFAULT_DIR: Record<ModelSort, SortDir> = {
  name: "asc",
  developer: "asc",
  released: "desc",
  params: "desc",
  coverage: "desc",
  verified: "desc",
  repro: "desc",
  results: "desc",
}
const DEV_DEFAULT_DIR: Record<DevSort, SortDir> = {
  name: "asc",
  models: "desc",
  benchmarks: "desc",
  results: "desc",
}

const PARAM_PRESETS: Array<{ id: Exclude<ParamPreset, "custom">; label: string }> = [
  { id: "all", label: "All" },
  { id: "le10", label: "≤10B" },
  { id: "10-70", label: "10–70B" },
  { id: "gt70", label: "70B+" },
]

const OPENNESS_SHORT: Record<ModelOpenness, string> = {
  open: "Open",
  closed: "Closed",
  unknown: "Unknown",
}

const STEP_10B = PARAM_RANGE_VALUES.indexOf(10)
const STEP_64B = PARAM_RANGE_VALUES.indexOf(64)

function safeTimestamp(value: string | null | undefined) {
  if (!value) return 0
  const numeric = Number(value)
  if (!Number.isNaN(numeric) && !value.includes("-")) {
    return numeric > 1_000_000_000_000 ? numeric : numeric * 1000
  }
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? 0 : parsed
}

export default function ModelsPage() {
  const [evaluations, setEvaluations] = useState<BenchmarkEvaluationCardData[]>([])
  const [benchmarkNames, setBenchmarkNames] = useState<string[]>([])
  const [developers, setDevelopers] = useState<DeveloperListItem[]>([])
  const [modelsStageDone, setModelsStageDone] = useState(false)
  const [loadingModels, setLoadingModels] = useState(true)
  const [loadingDevelopers, setLoadingDevelopers] = useState(false)
  const [developersReady, setDevelopersReady] = useState(false)
  const [metadataPrefetched, setMetadataPrefetched] = useState(false)
  const [groupByDeveloper, setGroupByDeveloper] = useState(false)
  // Default sort by newest (`released desc`) and filter to Popular developers.
  const [modelSortBy, setModelSortBy] = useState<ModelSort>("released")
  const [modelSortDir, setModelSortDir] = useState<SortDir>("desc")
  const [developerSortBy, setDeveloperSortBy] = useState<DevSort>("models")
  const [developerSortDir, setDeveloperSortDir] = useState<SortDir>("desc")
  const [developerScope, setDeveloperScope] = useState<DevScope>("official")
  const [groupVariants, setGroupVariants] = useState(true)
  const [popularDevelopersOnly, setPopularDevelopersOnlyState] = useState(true)
  useEffect(() => {
    if (allDevelopersFromUrl()) setPopularDevelopersOnlyState(false)
  }, [])
  const setPopularDevelopersOnly = useCallback((popularOnly: boolean) => {
    setPopularDevelopersOnlyState(popularOnly)
    replaceUrlQueryParam(
      window.location.pathname,
      new URLSearchParams(window.location.search),
      ALL_DEVELOPERS_PARAM,
      popularOnly ? null : "all",
    )
  }, [])

  const [searchQuery, setSearchQuery] = useState("")
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([])
  const [compareOpen, setCompareOpen] = useState(false)
  const [compareMounted, setCompareMounted] = useState(false)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  // Compact parameter filter: quick presets + custom dual-handle slider popover.
  const [paramPreset, setParamPreset] = useState<ParamPreset>("all")
  const [minParamStep, setMinParamStep] = useState(0)
  const [maxParamStep, setMaxParamStep] = useState(PARAM_RANGE_MAX_INDEX)
  const [showUnknownSize, setShowUnknownSize] = useState(true)
  const [openness, setOpenness] = useState<ModelOpenness[]>([...MODEL_OPENNESS_ORDER])
  const paramPopoverRef = useRef<HTMLDetailsElement>(null)

  const deferredSearchQuery = useDeferredValue(searchQuery)

  const { numericMinParams, numericMaxParams } = useMemo(() => {
    if (paramPreset === "all") return { numericMinParams: null, numericMaxParams: null }
    if (paramPreset === "le10") return { numericMinParams: null, numericMaxParams: 10 }
    if (paramPreset === "10-70") return { numericMinParams: 10, numericMaxParams: 70 }
    if (paramPreset === "gt70") return { numericMinParams: 70, numericMaxParams: null }
    return {
      numericMinParams: paramStepToNumeric(minParamStep, "min"),
      numericMaxParams: paramStepToNumeric(maxParamStep, "max"),
    }
  }, [paramPreset, minParamStep, maxParamStep])

  // Close the custom param slider popover on outside click or Escape.
  useEffect(() => {
    const close = (event: Event) => {
      const el = paramPopoverRef.current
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

  // Mount: fetch ONLY model cards — skip corpus-aggregates entirely and defer
  // benchmark-metadata until the Compare dialog actually opens.
  useEffect(() => {
    fetchModelCards()
      .then((payload) => {
        setEvaluations(payload.models)
        setBenchmarkNames(payload.benchmark_names)
        setModelsStageDone(true)
      })
      .catch((error) => {
        console.error("Failed to load models:", error)
      })
      .finally(() => setLoadingModels(false))
  }, [])

  // Defer benchmark-metadata fetch until Compare opens.
  useEffect(() => {
    if (!compareOpen || metadataPrefetched) return
    setMetadataPrefetched(true)
    fetchBenchmarkMetadata().catch((error) => {
      console.error("Failed to load benchmark metadata:", error)
    })
  }, [compareOpen, metadataPrefetched])

  useEffect(() => {
    if (!groupByDeveloper || developersReady || loadingDevelopers) return
    setLoadingDevelopers(true)
    fetchDevelopers()
      .then(setDevelopers)
      .catch((error) => {
        console.error("Failed to load developers:", error)
      })
      .finally(() => {
        setLoadingDevelopers(false)
        setDevelopersReady(true)
      })
  }, [developersReady, groupByDeveloper, loadingDevelopers])

  const handleModelSort = useCallback((col: ModelSort) => {
    setModelSortBy((current) => {
      if (current === col) {
        setModelSortDir((dir) => (dir === "asc" ? "desc" : "asc"))
        return current
      }
      setModelSortDir(MODEL_DEFAULT_DIR[col])
      return col
    })
  }, [])

  const handleDeveloperSort = useCallback((col: DevSort) => {
    setDeveloperSortBy((current) => {
      if (current === col) {
        setDeveloperSortDir((dir) => (dir === "asc" ? "desc" : "asc"))
        return current
      }
      setDeveloperSortDir(DEV_DEFAULT_DIR[col])
      return col
    })
  }, [])

  const selectParamPreset = useCallback((preset: Exclude<ParamPreset, "custom">) => {
    setParamPreset(preset)
    if (preset === "all") {
      setMinParamStep(0)
      setMaxParamStep(PARAM_RANGE_MAX_INDEX)
      setShowUnknownSize(true)
    } else if (preset === "le10") {
      setMinParamStep(0)
      setMaxParamStep(STEP_10B)
      setShowUnknownSize(false)
    } else if (preset === "10-70") {
      setMinParamStep(STEP_10B)
      setMaxParamStep(STEP_64B)
      setShowUnknownSize(false)
    } else if (preset === "gt70") {
      setMinParamStep(STEP_64B)
      setMaxParamStep(PARAM_RANGE_MAX_INDEX)
      setShowUnknownSize(false)
    }
  }, [])

  const toggleOpenness = useCallback((bucket: ModelOpenness) => {
    setOpenness((current) =>
      current.includes(bucket)
        ? current.filter((item) => item !== bucket)
        : MODEL_OPENNESS_ORDER.filter((item) => item === bucket || current.includes(item)),
    )
  }, [])

  const loadingStages = useMemo<PageLoadingStage[]>(() => {
    if (groupByDeveloper && !developersReady) {
      return [
        { label: "Model index", done: modelsStageDone },
        { label: "Developer rollups", done: developersReady },
      ]
    }
    return [{ label: "Model index", done: modelsStageDone }]
  }, [developersReady, groupByDeveloper, modelsStageDone])

  // Models — filter + sort
  const sortedEvaluations = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase()
    let filtered = evaluations

    if (popularDevelopersOnly) {
      filtered = filtered.filter((row) => isOfficialDeveloper(row.developer))
    }

    filtered = filtered.filter((row) => matchesOpenness(row.open_weights, openness))

    filtered = filtered.filter((row) => {
      if (row.params_billions == null) return showUnknownSize
      if (numericMinParams != null && row.params_billions < numericMinParams) return false
      if (numericMaxParams != null && row.params_billions > numericMaxParams) return false
      return true
    })

    if (query) {
      filtered = filtered.filter((row) => {
        return (
          (row.model_name ?? "").toLowerCase().includes(query) ||
          (row.canonical_model_name ?? "").toLowerCase().includes(query) ||
          (row.developer ?? "").toLowerCase().includes(query) ||
          (row.benchmark_ids ?? []).some((i) => (benchmarkNames[i] ?? "").toLowerCase().includes(query))
        )
      })
    }

    const dirMul = modelSortDir === "asc" ? 1 : -1
    const nameOf = (row: BenchmarkEvaluationCardData) => row.model_name ?? ""
    const developerOf = (row: BenchmarkEvaluationCardData) => row.developer ?? ""
    return filtered.slice().sort((a, b) => {
      let cmp = 0
      switch (modelSortBy) {
        case "name":
          cmp = nameOf(a).localeCompare(nameOf(b))
          break
        case "developer":
          cmp = developerOf(a).localeCompare(developerOf(b))
          break
        case "released":
          cmp = safeTimestamp(a.release_date) - safeTimestamp(b.release_date)
          break
        case "params":
          cmp = (a.params_billions ?? -1) - (b.params_billions ?? -1)
          break
        case "coverage":
          cmp = (a.benchmarks_count ?? 0) - (b.benchmarks_count ?? 0)
          break
        case "verified":
          cmp = (a.independent_verification_ratio ?? -1) - (b.independent_verification_ratio ?? -1)
          break
        case "repro":
          cmp =
            (a.reproducibility_summary?.populated_ratio_avg ?? -1) -
            (b.reproducibility_summary?.populated_ratio_avg ?? -1)
          break
        case "results":
          cmp = a.evaluations_count - b.evaluations_count
          break
      }
      if (cmp === 0) return nameOf(a).localeCompare(nameOf(b))
      return cmp * dirMul
    })
  }, [
    evaluations,
    benchmarkNames,
    deferredSearchQuery,
    modelSortBy,
    modelSortDir,
    numericMinParams,
    numericMaxParams,
    showUnknownSize,
    openness,
    popularDevelopersOnly,
  ])

  const groupedEvaluations = useMemo(() => {
    if (!groupVariants) return null
    return groupModelVariants(sortedEvaluations, {
      getModelName: (row) => row.model_name ?? "",
      getDeveloper: (row) => row.developer ?? null,
      getModelId: (row) => row.route_id ?? row.id,
      getPriorityScore: (row) => row.evaluations_count ?? 0,
    })
  }, [groupVariants, sortedEvaluations])

  const opennessCounts = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase()
    const tally: Partial<Record<ModelOpenness, number>> = {}
    for (const row of evaluations) {
      if (popularDevelopersOnly && !isOfficialDeveloper(row.developer)) continue
      if (row.params_billions == null) {
        if (!showUnknownSize) continue
      } else {
        if (numericMinParams != null && row.params_billions < numericMinParams) continue
        if (numericMaxParams != null && row.params_billions > numericMaxParams) continue
      }
      if (query) {
        const hit =
          (row.model_name ?? "").toLowerCase().includes(query) ||
          (row.canonical_model_name ?? "").toLowerCase().includes(query) ||
          (row.developer ?? "").toLowerCase().includes(query) ||
          (row.benchmark_ids ?? []).some((i) => (benchmarkNames[i] ?? "").toLowerCase().includes(query))
        if (!hit) continue
      }
      const bucket = modelOpenness(row.open_weights)
      tally[bucket] = (tally[bucket] ?? 0) + 1
    }
    return tally
  }, [evaluations, benchmarkNames, deferredSearchQuery, numericMinParams, numericMaxParams, showUnknownSize, popularDevelopersOnly])

  // Developers — filter + sort
  const sortedDevelopers = useMemo(() => {
    const query = deferredSearchQuery.trim().toLowerCase()
    let filtered = developers

    if (developerScope !== "all") {
      filtered = filtered.filter((dev) => {
        const official = isOfficialDeveloper(dev.developer)
        return developerScope === "official" ? official : !official
      })
    }

    if (query) {
      filtered = filtered.filter(
        (dev) =>
          (dev.developer ?? "").toLowerCase().includes(query) ||
          (dev.popular_evals ?? []).some((ev) => (ev?.benchmark ?? "").toLowerCase().includes(query)),
      )
    }

    const dirMul = developerSortDir === "asc" ? 1 : -1
    return filtered.slice().sort((a, b) => {
      const devA = a.developer ?? ""
      const devB = b.developer ?? ""
      let cmp = 0
      switch (developerSortBy) {
        case "name":
          cmp = devA.localeCompare(devB)
          break
        case "models":
          cmp = a.model_count - b.model_count
          break
        case "benchmarks":
          cmp = a.benchmark_count - b.benchmark_count
          break
        case "results":
          cmp = a.evaluation_count - b.evaluation_count
          break
      }
      if (cmp === 0) return devA.localeCompare(devB)
      return cmp * dirMul
    })
  }, [developers, deferredSearchQuery, developerSortBy, developerSortDir, developerScope])

  useEffect(() => {
    setVisibleCount(PAGE_SIZE)
  }, [
    groupByDeveloper,
    modelSortBy,
    modelSortDir,
    developerSortBy,
    developerSortDir,
    developerScope,
    popularDevelopersOnly,
    groupVariants,
    deferredSearchQuery,
    paramPreset,
    minParamStep,
    maxParamStep,
    showUnknownSize,
    openness,
  ])

  const totalCount = groupByDeveloper
    ? sortedDevelopers.length
    : groupedEvaluations
      ? groupedEvaluations.length
      : sortedEvaluations.length
  const visibleEvaluations = useMemo(
    () => sortedEvaluations.slice(0, visibleCount),
    [sortedEvaluations, visibleCount],
  )
  const visibleGroups = useMemo(
    () => (groupedEvaluations ? groupedEvaluations.slice(0, visibleCount) : undefined),
    [groupedEvaluations, visibleCount],
  )
  const visibleDevelopers = useMemo(
    () => sortedDevelopers.slice(0, visibleCount),
    [sortedDevelopers, visibleCount],
  )
  const hasMore = visibleCount < totalCount
  const handleLoadMore = useCallback(() => {
    setVisibleCount((current) => Math.min(current + PAGE_SIZE, totalCount))
  }, [totalCount])

  const toggleModelSelection = useCallback((id: string) => {
    setSelectedModelIds((current) => {
      if (current.includes(id)) return current.filter((existing) => existing !== id)
      if (current.length >= MAX_COMPARE_MODELS) return current
      return [...current, id]
    })
  }, [])

  const selectedModels = useMemo(
    () =>
      selectedModelIds
        .map((id) => evaluations.find((evaluation) => evaluation.id === id))
        .filter((evaluation): evaluation is BenchmarkEvaluationCardData => Boolean(evaluation)),
    [evaluations, selectedModelIds],
  )

  const loading = loadingModels || (groupByDeveloper && !developersReady)
  const totalResults = useMemo(
    () => sortedEvaluations.reduce((sum, row) => sum + (row.evaluations_count ?? row.evidence_count ?? 0), 0),
    [sortedEvaluations],
  )
  const developerCount = useMemo(
    () => new Set(evaluations.map((row) => row.developer).filter(Boolean)).size,
    [evaluations],
  )

  const customParamActive = paramPreset === "custom"
  const filtersActive =
    Boolean(deferredSearchQuery.trim()) ||
    paramPreset !== "all" ||
    !showUnknownSize ||
    openness.length !== MODEL_OPENNESS_ORDER.length ||
    !popularDevelopersOnly ||
    !groupVariants

  const resetFilters = useCallback(() => {
    setSearchQuery("")
    setParamPreset("all")
    setMinParamStep(0)
    setMaxParamStep(PARAM_RANGE_MAX_INDEX)
    setShowUnknownSize(true)
    setOpenness([...MODEL_OPENNESS_ORDER])
    setPopularDevelopersOnly(true)
    setGroupVariants(true)
    setModelSortBy("released")
    setModelSortDir("desc")
    setDeveloperSortBy("models")
    setDeveloperSortDir("desc")
    setDeveloperScope("official")
  }, [])

  const headerMetaItems = useMemo<PageHeaderMetaItem[]>(() => {
    const items: PageHeaderMetaItem[] = [
      {
        value: totalCount,
        label: groupByDeveloper ? "developers" : "models",
      },
    ]
    if (!groupByDeveloper) {
      items.push(
        { value: totalResults, label: "results" },
        { value: developerCount, label: "developers", className: "hidden sm:inline-flex" },
      )
      if (selectedModels.length > 0) {
        items.push({
          value: `${selectedModels.length}/${MAX_COMPARE_MODELS}`,
          label: "compare",
          accent: true,
        })
      }
    }
    return items
  }, [totalCount, groupByDeveloper, totalResults, developerCount, selectedModels.length])

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="ee-page-shell">
        <PageHeader
          variant="compact"
          title={groupByDeveloper ? "Model developers" : "Models"}
          description={
            groupByDeveloper
              ? "Reporting organizations and the breadth of evaluations they ship."
              : "Capability coverage across seven areas, independent verification share, and the share of setup items disclosed."
          }
          metaItems={headerMetaItems}
        />

        {/* SINGLE STICKY TOOLBAR ------------------------------------ */}
        <div className="ec-dir-toolbar">
          <div className="ec-mode-toggle shrink-0" role="tablist" aria-label="Models view">
            <button
              type="button"
              role="tab"
              aria-selected={!groupByDeveloper}
              className={!groupByDeveloper ? "on" : ""}
              onClick={() => setGroupByDeveloper(false)}
            >
              Models
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={groupByDeveloper}
              className={groupByDeveloper ? "on" : ""}
              onClick={() => setGroupByDeveloper(true)}
            >
              Developers
            </button>
          </div>

          <div className="relative min-w-[170px] flex-1 sm:max-w-[260px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--fg-subtle)]" />
            <input
              className="ec-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={groupByDeveloper ? "Search developers…" : "Search model or developer…"}
              aria-label={groupByDeveloper ? "Search developers" : "Search models"}
            />
          </div>

          {!groupByDeveloper ? (
            <>
              {/* Parameter preset chips + custom slider popover */}
              <div className="inline-flex items-center gap-1" role="group" aria-label="Parameter size">
                <div className="ec-chip-group">
                  {PARAM_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`ec-chip-btn${paramPreset === preset.id ? " on" : ""}`}
                      onClick={() => selectParamPreset(preset.id)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <details
                  ref={paramPopoverRef}
                  className={`ec-filter${customParamActive ? " active" : ""}`}
                >
                  <summary style={{ padding: "4px 8px", fontSize: 11, fontFamily: "var(--font-mono)" }}>
                    <SlidersHorizontal className="h-3 w-3" aria-hidden />
                    {customParamActive
                      ? formatParamRangeLabel(minParamStep, maxParamStep)
                      : "Custom"}
                    <ChevronDown className="h-3 w-3" aria-hidden />
                  </summary>
                  <div
                    className="ec-filter-menu"
                    style={{ minWidth: 420, maxWidth: "90vw", padding: "12px 14px" }}
                  >
                    <ParamRangePicker
                      variant="inline"
                      headline="Params"
                      minStep={minParamStep}
                      maxStep={maxParamStep}
                      onMinChange={(step) => {
                        setMinParamStep(step)
                        setParamPreset("custom")
                      }}
                      onMaxChange={(step) => {
                        setMaxParamStep(step)
                        setParamPreset("custom")
                      }}
                      onReset={() => selectParamPreset("all")}
                      showUnknownSize={showUnknownSize}
                      onShowUnknownSizeChange={setShowUnknownSize}
                    />
                  </div>
                </details>
              </div>

              {/* Inline Weights pills */}
              <div className="ec-chip-group" role="group" aria-label="Model weights">
                {MODEL_OPENNESS_ORDER.map((bucket) => {
                  const active = openness.includes(bucket)
                  const count = opennessCounts[bucket]
                  return (
                    <button
                      key={bucket}
                      type="button"
                      aria-pressed={active}
                      title={MODEL_OPENNESS_DESCRIPTIONS[bucket]}
                      className={`ec-chip-btn ${bucket}${active ? " on" : ""}`}
                      onClick={() => toggleOpenness(bucket)}
                    >
                      <span>{OPENNESS_SHORT[bucket]}</span>
                      {count != null && (
                        <span className="opacity-70 tabular-nums">{count.toLocaleString()}</span>
                      )}
                    </button>
                  )
                })}
              </div>

              {/* Grouped / Flat variant toggle + Popular / All developers toggle */}
              <div className="inline-flex flex-wrap items-center gap-1.5 ml-auto">
                <div className="ec-chip-group" role="group" aria-label="Variant grouping">
                  <button
                    type="button"
                    aria-pressed={groupVariants}
                    className={`ec-chip-btn${groupVariants ? " on" : ""}`}
                    onClick={() => setGroupVariants(true)}
                    title="Group inference/scaffold/effort flavors under each base model"
                  >
                    Grouped
                  </button>
                  <button
                    type="button"
                    aria-pressed={!groupVariants}
                    className={`ec-chip-btn${!groupVariants ? " on" : ""}`}
                    onClick={() => setGroupVariants(false)}
                    title="Show every model configuration as its own row"
                  >
                    Flat
                  </button>
                </div>
                <div className="ec-chip-group" role="group" aria-label="Developer filter">
                  <button
                    type="button"
                    aria-pressed={popularDevelopersOnly}
                    className={`ec-chip-btn${popularDevelopersOnly ? " on" : ""}`}
                    onClick={() => setPopularDevelopersOnly(true)}
                  >
                    Popular developers
                  </button>
                  <button
                    type="button"
                    aria-pressed={!popularDevelopersOnly}
                    className={`ec-chip-btn${!popularDevelopersOnly ? " on" : ""}`}
                    onClick={() => setPopularDevelopersOnly(false)}
                  >
                    All developers
                  </button>
                </div>
              </div>

              {filtersActive && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[color:var(--accent-hover)] hover:underline cursor-pointer px-1"
                >
                  Reset
                </button>
              )}
            </>
          ) : (
            <div className="ec-mode-toggle" role="group" aria-label="Developer scope">
              <button
                type="button"
                className={developerScope === "official" ? "on" : ""}
                onClick={() => setDeveloperScope("official")}
              >
                Popular developers
              </button>
              <button
                type="button"
                className={developerScope === "community" ? "on" : ""}
                onClick={() => setDeveloperScope("community")}
              >
                Community
              </button>
              <button
                type="button"
                className={developerScope === "all" ? "on" : ""}
                onClick={() => setDeveloperScope("all")}
              >
                All developers
              </button>
            </div>
          )}
        </div>

        {/* TABLE ---------------------------------------------------- */}
        {loading ? (
          <PageLoadingState
            title={groupByDeveloper ? "Loading developers" : "Loading models"}
            description={
              groupByDeveloper
                ? "Refreshing the model index and developer rollups."
                : "Refreshing the model index."
            }
            stages={loadingStages}
            className="py-14"
          />
        ) : totalCount === 0 ? (
          <div className="rounded-[6px] py-16 text-center border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)]">
            <p className="mb-4 text-base text-[color:var(--fg-muted)]">
              {groupByDeveloper
                ? "No developers found matching your filters."
                : "No models found matching your filters."}
            </p>
            <div className="inline-flex items-center justify-center gap-2">
              {!groupByDeveloper && popularDevelopersOnly && (
                <button
                  type="button"
                  className="btn-ec"
                  onClick={() => setPopularDevelopersOnly(false)}
                >
                  Show all developers
                </button>
              )}
              <button type="button" className="btn-ec outline" onClick={resetFilters}>
                Reset filters
              </button>
            </div>
          </div>
        ) : groupByDeveloper ? (
          <DeveloperTable
            rows={visibleDevelopers}
            sortCol={developerSortBy}
            sortDir={developerSortDir}
            onSort={handleDeveloperSort}
          />
        ) : (
          <ModelTable
            rows={visibleEvaluations}
            groups={visibleGroups}
            selectedIds={selectedModelIds}
            onToggleSelect={toggleModelSelection}
            maxCompare={MAX_COMPARE_MODELS}
            sortCol={modelSortBy}
            sortDir={modelSortDir}
            onSort={handleModelSort}
            sortableExtras
          />
        )}

        <InfiniteScrollSentinel
          hasMore={hasMore}
          onLoadMore={handleLoadMore}
          loadingLabel="Loading more…"
          endLabel={`Showing ${Math.min(visibleCount, totalCount).toLocaleString()} of ${totalCount.toLocaleString()} ${groupByDeveloper ? "developers" : "models"}`}
        />

        {/* COMPARE TRAY (sticky bottom) ---------------------------- */}
        {!groupByDeveloper && selectedModels.length > 0 && (
          <div className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
            <div className="pointer-events-auto w-full max-w-5xl border border-[color:var(--ink-active)] border-t-2 border-t-[color:var(--accent)] bg-[color:var(--bg)] p-3.5 shadow-[var(--shadow-card)]">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1.5">
                  <div className="kicker">Models selected to compare</div>
                  <div className="flex flex-wrap gap-2">
                    {selectedModels.map((model) => (
                      <span
                        key={model.id}
                        className="inline-flex items-center gap-2 border border-[color:var(--border-soft)] bg-[color:var(--bg-ice)] px-2.5 py-1 text-sm"
                      >
                        <span className="font-medium text-[color:var(--fg)]">
                          {model.model_name}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleModelSelection(model.id)}
                          className="text-[color:var(--fg-muted)] transition-colors hover:text-[color:var(--fg)]"
                          aria-label={`Remove ${model.model_name} from compare`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn-ec ghost"
                    onClick={() => setSelectedModelIds([])}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCompareMounted(true)
                      setCompareOpen(true)
                    }}
                    disabled={selectedModels.length < 2}
                    className="btn-ec disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Compare {selectedModels.length}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {(compareMounted || compareOpen) && (
        <ModelCompareDialog
          models={selectedModels}
          open={compareOpen}
          onOpenChange={setCompareOpen}
        />
      )}
    </div>
  )
}
