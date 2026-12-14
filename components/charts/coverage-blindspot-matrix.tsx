"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Plus, Search, X } from "lucide-react"

import { EmbedButton } from "@/components/embed-button"
import { usePanelParam } from "@/components/expandable-panel"
import { LabLogo } from "@/components/lab-logo"
import { AREAS, areaColor, areaLabel, areaOf, type AreaId } from "@/lib/benchmark-areas"
import type {
  CoverageMatrixBenchmarkCol,
  CoverageMatrixCell,
  CoverageMatrixModelRow,
  CoverageMatrixPayload,
} from "@/lib/tradeoff-data"
import { routeIdToPath } from "@/lib/utils"

export type MatrixProvenanceFilter = "all" | "third_party" | "first_party"
export type MatrixReaderMode = "research" | "policy"

export interface CoverageBlindSpotMatrixProps {
  data: CoverageMatrixPayload | null
  initialTop?: number
  initialPerArea?: number
  pinnedModels?: string[] | null
  initialAreas?: AreaId[] | null
  initialBenchmarks?: string[] | null
  initialProvenance?: MatrixProvenanceFilter
  initialMode?: MatrixReaderMode
  embedded?: boolean
}

interface SearchableModelOption {
  modelId: string
  name: string
  developer: string
  benchmarksCount: number
  aaIntelligenceIndex?: number | null
}

interface SearchableBenchmarkOption {
  id: string
  name: string
  area: AreaId
  category: string
  modelsCount: number
}

const PROVENANCE_FILTERS: readonly MatrixProvenanceFilter[] = ["all", "third_party", "first_party"]

function clampInt(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

function formatScorePct(score: number | null): string {
  if (score == null || !Number.isFinite(score)) return "Tested"
  return `${Math.round(score * 100)}%`
}

function cellFillStyle(area: AreaId, score: number | null): string {
  const intensity = score != null && Number.isFinite(score)
    ? Math.max(14, Math.min(78, Math.round(14 + score * 64)))
    : 28
  return `color-mix(in srgb, ${areaColor(area)} ${intensity}%, var(--bg))`
}

const BLINDSPOT_HATCH_BG =
  "repeating-linear-gradient(-45deg, transparent 0 3px, var(--border-soft) 3px 4px)"

export function CoverageBlindSpotMatrix({
  data,
  initialTop = 10,
  initialPerArea = 3,
  pinnedModels = null,
  initialAreas = null,
  initialBenchmarks = null,
  initialProvenance = "all",
  initialMode = "research",
  embedded = false,
}: CoverageBlindSpotMatrixProps) {
  // In the full-screen view these settings are kept in the page's URL;
  // elsewhere they are plain state.
  const defaultTop = clampInt(initialTop, 5, 45)
  const defaultPerArea = clampInt(initialPerArea, 1, 8)
  const [topParam, setTopParam] = usePanelParam<string>("labs", String(defaultTop))
  const [perAreaParam, setPerAreaParam] = usePanelParam<string>("perArea", String(defaultPerArea))
  const topN = clampInt(Number(topParam), 5, 45, defaultTop)
  const perArea = clampInt(Number(perAreaParam), 1, 8, defaultPerArea)
  const setTopN = useCallback((n: number) => setTopParam(String(n)), [setTopParam])
  const setPerArea = useCallback((n: number) => setPerAreaParam(String(n)), [setPerAreaParam])
  const [selectedAreas, setSelectedAreas] = useState<Set<AreaId>>(
    () => new Set(initialAreas ?? []),
  )
  const [provenance, setProvenance] = usePanelParam<MatrixProvenanceFilter>(
    "provenance",
    initialProvenance,
    PROVENANCE_FILTERS,
  )
  const readerMode: MatrixReaderMode = initialMode
  const [hoverCell, setHoverCell] = useState<{
    model: CoverageMatrixModelRow
    benchmark: CoverageMatrixBenchmarkCol
    cell: CoverageMatrixCell | null
  } | null>(null)

  // Custom user-added models and benchmarks (can come from either the preloaded pool
  // or anywhere in the full corpus via /api/coverage-matrix-expand).
  const [addedModelIds, setAddedModelIds] = useState<string[]>([])
  const [addedBenchmarkIds, setAddedBenchmarkIds] = useState<string[]>([])
  const [extraModelsById, setExtraModelsById] = useState<Record<string, CoverageMatrixModelRow>>({})
  const [extraBenchmarksById, setExtraBenchmarksById] = useState<
    Record<string, CoverageMatrixBenchmarkCol>
  >({})
  const [extraCellsByModel, setExtraCellsByModel] = useState<
    Record<string, Record<string, CoverageMatrixCell>>
  >({})
  const [expanding, setExpanding] = useState(false)

  // Interactive "+ Add model" / "+ Add benchmark" popover state + full corpus catalogs
  const [openPicker, setOpenPicker] = useState<"model" | "benchmark" | null>(null)
  const [pickerQuery, setPickerQuery] = useState("")
  const [pickerRenderLimit, setPickerRenderLimit] = useState(60)
  const [modelCatalog, setModelCatalog] = useState<SearchableModelOption[] | null>(null)
  const [benchmarkCatalog, setBenchmarkCatalog] = useState<SearchableBenchmarkOption[] | null>(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const pickerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!openPicker) return
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setOpenPicker(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPicker(null)
    }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [openPicker])

  const ensureModelCatalog = useCallback(async () => {
    if (modelCatalog) return
    setLoadingCatalog(true)
    try {
      const res = await fetch("/api/model-cards-lite/v2")
      if (!res.ok) return
      const payload = (await res.json()) as {
        models?: Array<{
          route_id?: string
          id?: string
          canonical_model_name?: string
          model_name?: string
          developer?: string
          benchmarks_count?: number
        }>
      }
      const list: SearchableModelOption[] = (payload.models ?? [])
        .filter((m) => Boolean(m.route_id || m.id))
        .map((m) => ({
          modelId: m.route_id ?? m.id ?? "",
          name: m.canonical_model_name ?? m.model_name ?? m.id ?? "",
          developer: m.developer ?? "Unknown",
          benchmarksCount: m.benchmarks_count ?? 0,
        }))
        .sort((a, b) => b.benchmarksCount - a.benchmarksCount)
      setModelCatalog(list)
    } catch {
      // fall back to preloaded pool suggestions
    } finally {
      setLoadingCatalog(false)
    }
  }, [modelCatalog])

  const ensureBenchmarkCatalog = useCallback(async () => {
    if (benchmarkCatalog) return
    setLoadingCatalog(true)
    try {
      const res = await fetch("/api/benchmark-index")
      if (!res.ok) return
      const payload = (await res.json()) as {
        entries?: Array<{
          id: string
          name: string
          category: string
          modelsCount: number
        }>
      }
      const list: SearchableBenchmarkOption[] = (payload.entries ?? [])
        .filter((e) => e.id !== "artificial-analysis-llms")
        .map((e) => ({
          id: e.id,
          name: e.name,
          area: areaOf(e.category),
          category: e.category,
          modelsCount: e.modelsCount,
        }))
      setBenchmarkCatalog(list)
    } catch {
      // fall back to preloaded pool suggestions
    } finally {
      setLoadingCatalog(false)
    }
  }, [benchmarkCatalog])

  const openPickerKind = useCallback(
    (kind: "model" | "benchmark") => {
      setPickerQuery("")
      setPickerRenderLimit(60)
      setOpenPicker((prev) => (prev === kind ? null : kind))
      if (kind === "model") void ensureModelCatalog()
      else void ensureBenchmarkCatalog()
    },
    [ensureModelCatalog, ensureBenchmarkCatalog],
  )

  const preloadedBenchById = useMemo(
    () => new Map((data?.benchmarks ?? []).map((b) => [b.id, b])),
    [data],
  )
  const preloadedModelById = useMemo(
    () => new Map((data?.models ?? []).map((m) => [m.modelId, m])),
    [data],
  )

  const visibleBenchmarks = useMemo(() => {
    if (!data) return []
    const areaOrderMap = new Map<AreaId, number>(AREAS.map((a, idx) => [a.id, idx]))
    let baseCols: CoverageMatrixBenchmarkCol[] = []
    if (initialBenchmarks && initialBenchmarks.length > 0) {
      const wanted = new Set(initialBenchmarks)
      const filtered = data.benchmarks.filter((b) => wanted.has(b.id))
      baseCols = filtered.length > 0 ? filtered : data.benchmarks
    } else {
      // Take the top `perArea` densest benchmarks from each capability area
      const countByArea = new Map<AreaId, number>()
      for (const b of data.benchmarks) {
        const count = countByArea.get(b.area) ?? 0
        if (count < perArea) {
          baseCols.push(b)
          countByArea.set(b.area, count + 1)
        }
      }
    }

    const seen = new Set(baseCols.map((b) => b.id))
    const merged = [...baseCols]
    for (const id of addedBenchmarkIds) {
      if (seen.has(id)) continue
      const found = preloadedBenchById.get(id) ?? extraBenchmarksById[id]
      if (found) {
        seen.add(id)
        merged.push(found)
      }
    }

    const filtered =
      selectedAreas.size > 0 ? merged.filter((b) => selectedAreas.has(b.area)) : merged

    // Keep columns grouped cleanly by capability area band
    return [...filtered].sort((a, b) => {
      const ao = areaOrderMap.get(a.area) ?? 99
      const bo = areaOrderMap.get(b.area) ?? 99
      if (ao !== bo) return ao - bo
      return 0
    })
  }, [
    data,
    initialBenchmarks,
    perArea,
    addedBenchmarkIds,
    preloadedBenchById,
    extraBenchmarksById,
    selectedAreas,
  ])

  const areaGroups = useMemo(() => {
    const groups: Array<{ area: AreaId; label: string; cols: CoverageMatrixBenchmarkCol[] }> = []
    for (const col of visibleBenchmarks) {
      const last = groups[groups.length - 1]
      if (last && last.area === col.area) {
        last.cols.push(col)
      } else {
        groups.push({ area: col.area, label: areaLabel(col.area), cols: [col] })
      }
    }
    return groups
  }, [visibleBenchmarks])

  const visibleModels = useMemo(() => {
    if (!data) return []
    let baseRows: CoverageMatrixModelRow[]
    if (pinnedModels && pinnedModels.length > 0) {
      const wanted = new Set(pinnedModels)
      const matched = data.models.filter(
        (m) => wanted.has(m.modelId) || wanted.has(decodeSafe(m.modelId)),
      )
      baseRows = matched.length > 0 ? matched : data.models.slice(0, topN)
    } else {
      baseRows = data.models.slice(0, topN)
    }

    const seen = new Set(baseRows.map((m) => m.modelId))
    const combined = [...baseRows]
    for (const id of addedModelIds) {
      if (seen.has(id)) continue
      const found = preloadedModelById.get(id) ?? extraModelsById[id]
      if (found) {
        seen.add(id)
        combined.push(found)
      }
    }

    // Merge any on-demand fetched cells onto both preloaded and extra model rows
    return combined.map((m) => {
      const extra = extraCellsByModel[m.modelId]
      if (!extra) return m
      return { ...m, cells: { ...m.cells, ...extra } }
    })
  }, [
    data,
    pinnedModels,
    topN,
    addedModelIds,
    preloadedModelById,
    extraModelsById,
    extraCellsByModel,
  ])

  const fetchExpansion = useCallback(
    async (modelIds: string[], benchmarkIds: string[]) => {
      if (modelIds.length === 0 || benchmarkIds.length === 0) return
      setExpanding(true)
      try {
        const params = new URLSearchParams({
          models: modelIds.join(","),
          benchmarks: benchmarkIds.join(","),
        })
        const res = await fetch(`/api/coverage-matrix-expand?${params.toString()}`)
        if (!res.ok) return
        const payload = (await res.json()) as {
          models?: CoverageMatrixModelRow[]
          benchmarks?: CoverageMatrixBenchmarkCol[]
          cellsByModel?: Record<string, Record<string, CoverageMatrixCell>>
        }
        if (payload.models && payload.models.length > 0) {
          setExtraModelsById((prev) => {
            const next = { ...prev }
            for (const m of payload.models!) next[m.modelId] = m
            return next
          })
        }
        if (payload.benchmarks && payload.benchmarks.length > 0) {
          setExtraBenchmarksById((prev) => {
            const next = { ...prev }
            for (const b of payload.benchmarks!) next[b.id] = b
            return next
          })
        }
        if (payload.cellsByModel) {
          setExtraCellsByModel((prev) => {
            const next = { ...prev }
            for (const [mId, cells] of Object.entries(payload.cellsByModel!)) {
              next[mId] = { ...(next[mId] ?? {}), ...cells }
            }
            return next
          })
        }
      } catch {
        // non-fatal
      } finally {
        setExpanding(false)
      }
    },
    [],
  )

  const handleAddModel = useCallback(
    async (modelId: string) => {
      if (!modelId) return
      if (addedModelIds.includes(modelId)) {
        setAddedModelIds((prev) => prev.filter((id) => id !== modelId))
        return
      }
      setAddedModelIds((prev) => [...prev, modelId])
      const isPreloaded = preloadedModelById.has(modelId)
      const benchIdsNeeded = isPreloaded
        ? visibleBenchmarks.filter((b) => !preloadedBenchById.has(b.id)).map((b) => b.id)
        : visibleBenchmarks.map((b) => b.id)
      if (!isPreloaded || benchIdsNeeded.length > 0) {
        await fetchExpansion(
          [modelId],
          benchIdsNeeded.length > 0 ? benchIdsNeeded : visibleBenchmarks.map((b) => b.id),
        )
      }
    },
    [addedModelIds, preloadedModelById, preloadedBenchById, visibleBenchmarks, fetchExpansion],
  )

  const handleAddBenchmark = useCallback(
    async (benchmarkId: string, areaHint?: AreaId) => {
      if (!benchmarkId) return
      if (addedBenchmarkIds.includes(benchmarkId)) {
        setAddedBenchmarkIds((prev) => prev.filter((id) => id !== benchmarkId))
        return
      }
      setAddedBenchmarkIds((prev) => [...prev, benchmarkId])
      // If user has an area filter active, include the added benchmark's area so it's immediately visible
      const resolvedArea = areaHint ?? preloadedBenchById.get(benchmarkId)?.area
      if (resolvedArea) {
        setSelectedAreas((prev) => {
          if (prev.size === 0 || prev.has(resolvedArea)) return prev
          const next = new Set(prev)
          next.add(resolvedArea)
          return next
        })
      }
      const isPreloaded = preloadedBenchById.has(benchmarkId)
      const modelIdsNeeded = isPreloaded
        ? visibleModels.filter((m) => !preloadedModelById.has(m.modelId)).map((m) => m.modelId)
        : visibleModels.map((m) => m.modelId)
      if (!isPreloaded || modelIdsNeeded.length > 0) {
        await fetchExpansion(
          modelIdsNeeded.length > 0 ? modelIdsNeeded : visibleModels.map((m) => m.modelId),
          [benchmarkId],
        )
      }
    },
    [addedBenchmarkIds, preloadedBenchById, preloadedModelById, visibleModels, fetchExpansion],
  )

  // When user increases `topN` or `perArea` while custom extra benchmarks/models exist,
  // hydrate any newly revealed cross-cells seamlessly.
  const handleTopNChange = useCallback(
    (nextTop: number) => {
      setTopN(nextTop)
      if (!data) return
      const customBenches = addedBenchmarkIds.filter((id) => !preloadedBenchById.has(id))
      if (customBenches.length > 0) {
        const revealedModels = data.models.slice(0, nextTop).map((m) => m.modelId)
        void fetchExpansion(revealedModels, customBenches)
      }
    },
    [data, addedBenchmarkIds, preloadedBenchById, fetchExpansion],
  )

  const handlePerAreaChange = useCallback(
    (nextPerArea: number) => {
      setPerArea(nextPerArea)
      if (!data) return
      const customModels = addedModelIds.filter((id) => !preloadedModelById.has(id))
      if (customModels.length > 0) {
        const countByArea = new Map<AreaId, number>()
        const revealedBenches: string[] = []
        for (const b of data.benchmarks) {
          const c = countByArea.get(b.area) ?? 0
          if (c < nextPerArea) {
            revealedBenches.push(b.id)
            countByArea.set(b.area, c + 1)
          }
        }
        void fetchExpansion(customModels, revealedBenches)
      }
    },
    [data, addedModelIds, preloadedModelById, fetchExpansion],
  )

  const visibleModelIdSet = useMemo(() => new Set(visibleModels.map((m) => m.modelId)), [visibleModels])
  const visibleBenchIdSet = useMemo(() => new Set(visibleBenchmarks.map((b) => b.id)), [visibleBenchmarks])
  const addedModelSet = useMemo(() => new Set(addedModelIds), [addedModelIds])
  const addedBenchSet = useMemo(() => new Set(addedBenchmarkIds), [addedBenchmarkIds])

  // Complete deduplicated catalog of every model in the corpus (preloaded lab leaders first)
  const allPickerModels = useMemo(() => {
    const seen = new Set<string>()
    const list: SearchableModelOption[] = []
    for (const m of data?.models ?? []) {
      if (seen.has(m.modelId)) continue
      seen.add(m.modelId)
      list.push({
        modelId: m.modelId,
        name: m.name,
        developer: m.developer,
        benchmarksCount: m.evaluatedCount,
        aaIntelligenceIndex: m.aaIntelligenceIndex,
      })
    }
    for (const m of modelCatalog ?? []) {
      if (seen.has(m.modelId)) continue
      seen.add(m.modelId)
      list.push(m)
    }
    return list
  }, [data, modelCatalog])

  // Complete deduplicated catalog of every benchmark in the corpus (preloaded high-density first)
  const allPickerBenchmarks = useMemo(() => {
    const seen = new Set<string>()
    const list: SearchableBenchmarkOption[] = []
    for (const b of data?.benchmarks ?? []) {
      if (seen.has(b.id)) continue
      seen.add(b.id)
      list.push({
        id: b.id,
        name: b.name,
        area: b.area,
        category: b.category,
        modelsCount: b.modelsCount,
      })
    }
    for (const b of benchmarkCatalog ?? []) {
      if (seen.has(b.id)) continue
      seen.add(b.id)
      list.push(b)
    }
    return list
  }, [data, benchmarkCatalog])

  const pickerModelOptions = useMemo(() => {
    const tokens = pickerQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return allPickerModels
    return allPickerModels.filter((item) => {
      const hay = `${item.name} ${item.developer} ${decodeSafe(item.modelId)}`.toLowerCase()
      return tokens.every((tok) => hay.includes(tok))
    })
  }, [allPickerModels, pickerQuery])

  const pickerBenchmarkOptions = useMemo(() => {
    const tokens = pickerQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return allPickerBenchmarks
    return allPickerBenchmarks.filter((item) => {
      const hay =
        `${item.name} ${item.id} ${item.category.replace(/_/g, " ")} ${areaLabel(item.area)}`.toLowerCase()
      return tokens.every((tok) => hay.includes(tok))
    })
  }, [allPickerBenchmarks, pickerQuery])

  const hasCustomAdditions = addedModelIds.length > 0 || addedBenchmarkIds.length > 0

  const embedPath = useMemo(() => {
    const params = new URLSearchParams()
    if (pinnedModels && pinnedModels.length > 0) {
      params.set("models", pinnedModels.join(","))
    } else {
      params.set("top", String(topN))
    }
    if (perArea !== 3) {
      params.set("perArea", String(perArea))
    }
    if (selectedAreas.size > 0) {
      params.set("areas", [...selectedAreas].join(","))
    }
    if (provenance !== "all") {
      params.set("provenance", provenance)
    }
    if (readerMode !== "research") {
      params.set("mode", readerMode)
    }
    const qs = params.toString()
    return qs ? `/embed/insights/coverage-matrix?${qs}` : "/embed/insights/coverage-matrix"
  }, [pinnedModels, topN, perArea, selectedAreas, provenance, readerMode])

  // Compute observed cell count within the active view (must stay above early return for Rules of Hooks)
  const viewStats = useMemo(() => {
    let observed = 0
    let independent = 0
    const total = visibleModels.length * visibleBenchmarks.length
    for (const m of visibleModels) {
      for (const b of visibleBenchmarks) {
        const cell = m.cells[b.id]
        if (!cell) continue
        if (provenance === "third_party" && cell.provenance !== "third_party") continue
        if (provenance === "first_party" && cell.provenance !== "first_party") continue
        observed += 1
        if (cell.provenance === "third_party") independent += 1
      }
    }
    return {
      total,
      observed,
      blindSpots: Math.max(0, total - observed),
      densityPct: total > 0 ? Math.round((observed / total) * 100) : 0,
      independentPct: observed > 0 ? Math.round((independent / observed) * 100) : 0,
    }
  }, [visibleModels, visibleBenchmarks, provenance])

  const toggleArea = (area: AreaId) => {
    setSelectedAreas((prev) => {
      const next = new Set(prev)
      if (next.has(area)) next.delete(area)
      else next.add(area)
      return next
    })
  }

  if (!data || data.benchmarks.length === 0 || data.models.length === 0) {
    return (
      <div
        className="rounded-sm border p-5"
        style={{
          background: "var(--bg-warm)",
          borderColor: "var(--border-soft)",
          color: "var(--fg-muted)",
        }}
      >
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
        >
          Evaluation Coverage & Blind-Spot Matrix
        </div>
        <p className="mt-2 mb-0 text-sm">
          Coverage matrix data is unavailable for this snapshot.
        </p>
      </div>
    )
  }

  return (
    <div
      className="rounded-sm border"
      style={{
        background: "var(--bg)",
        borderColor: "var(--border-soft)",
        color: "var(--fg)",
      }}
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3"
        style={{ borderColor: "var(--border-soft)", background: "var(--bg-warm)" }}
      >
        <div>
          <div
            className="font-mono uppercase"
            style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
          >
            {readerMode === "policy"
              ? "Where are the evaluation blind spots?"
              : "Coverage & Provenance Matrix"}
          </div>
          <h3 className="m-0 mt-0.5 text-base font-semibold" style={{ color: "var(--fg)" }}>
            {addedModelIds.length > 0
              ? `${visibleModels.length} models`
              : `Top ${visibleModels.length} labs`}{" "}
            × {visibleBenchmarks.length} selected benchmarks
          </h3>
          <p className="m-0 mt-1 font-mono" style={{ fontSize: 11, color: "var(--fg-muted)" }}>
            Best model per lab ranked by Artificial Analysis Intelligence Index · {perArea}{" "}
            most-covered active benchmarks per capability area · View coverage:{" "}
            <strong>{viewStats.densityPct}%</strong> ({viewStats.observed}/{viewStats.total} cells ·{" "}
            {viewStats.blindSpots} blind spots · {viewStats.independentPct}% of filled cells from
            3rd parties) · Corpus density: <strong>{data.globalDensityPct}%</strong> across{" "}
            {data.totalCorpusModels.toLocaleString()} models ×{" "}
            {data.totalCorpusBenchmarks.toLocaleString()} benchmarks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!embedded && (
            <EmbedButton
              embedPath={embedPath}
              label="Coverage & Blind-Spot Matrix"
              defaultHeight={620}
              size="sm"
            />
          )}
        </div>
      </div>

      {/* Filter toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2"
        style={{ borderColor: "var(--border-soft)" }}
      >
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedAreas(new Set())}
            className="rounded-sm border px-2 py-0.5 font-mono"
            style={{
              fontSize: 10,
              background: selectedAreas.size === 0 ? "var(--fg)" : "var(--bg)",
              color: selectedAreas.size === 0 ? "var(--bg)" : "var(--fg-muted)",
              borderColor: selectedAreas.size === 0 ? "var(--fg)" : "var(--border-soft)",
            }}
          >
            All areas
          </button>
          {AREAS.map((area) => {
            const active = selectedAreas.has(area.id)
            return (
              <button
                key={area.id}
                type="button"
                onClick={() => toggleArea(area.id)}
                className="inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono"
                style={{
                  fontSize: 10,
                  background: active ? "var(--fg)" : "var(--bg)",
                  color: active ? "var(--bg)" : "var(--fg-muted)",
                  borderColor: active ? "var(--fg)" : "var(--border-soft)",
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: "50%",
                    background: areaColor(area.id),
                    display: "inline-block",
                  }}
                />
                {area.label.split(" ")[0]}
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!embedded && (
            <div ref={pickerRef} className="relative flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => openPickerKind("model")}
                className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono transition-colors hover:border-[color:var(--border-strong)]"
                style={{
                  fontSize: 10,
                  background: openPicker === "model" ? "var(--fg)" : "var(--bg)",
                  color: openPicker === "model" ? "var(--bg)" : "var(--fg)",
                  borderColor: openPicker === "model" ? "var(--fg)" : "var(--border-soft)",
                }}
              >
                <Plus className="h-3 w-3" aria-hidden />
                Add model
              </button>
              <button
                type="button"
                onClick={() => openPickerKind("benchmark")}
                className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono transition-colors hover:border-[color:var(--border-strong)]"
                style={{
                  fontSize: 10,
                  background: openPicker === "benchmark" ? "var(--fg)" : "var(--bg)",
                  color: openPicker === "benchmark" ? "var(--bg)" : "var(--fg)",
                  borderColor: openPicker === "benchmark" ? "var(--fg)" : "var(--border-soft)",
                }}
              >
                <Plus className="h-3 w-3" aria-hidden />
                Add benchmark
              </button>
              {hasCustomAdditions && (
                <button
                  type="button"
                  onClick={() => {
                    setAddedModelIds([])
                    setAddedBenchmarkIds([])
                  }}
                  className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[color:var(--fg-muted)] hover:text-[color:var(--fg)]"
                  style={{ fontSize: 10, borderColor: "var(--border-soft)", background: "var(--bg)" }}
                  title="Remove custom added models and benchmarks"
                >
                  <X className="h-2.5 w-2.5" aria-hidden />
                  Reset
                </button>
              )}
              {expanding && (
                <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
                  Loading…
                </span>
              )}

              {openPicker && (
                <div
                  className="absolute right-0 top-full z-40 mt-1.5 w-[340px] max-w-[92vw] rounded-sm border shadow-lg"
                  style={{
                    background: "var(--bg-surface, var(--bg))",
                    borderColor: "var(--border-strong)",
                  }}
                >
                  <div
                    className="flex items-center gap-1.5 border-b px-2.5 py-1.5"
                    style={{ borderColor: "var(--border-soft)" }}
                  >
                    <Search className="h-3.5 w-3.5 shrink-0 text-[color:var(--fg-subtle)]" aria-hidden />
                    <input
                      type="text"
                      autoFocus
                      value={pickerQuery}
                      onChange={(e) => {
                        setPickerQuery(e.target.value)
                        setPickerRenderLimit(60)
                      }}
                      placeholder={
                        openPicker === "model"
                          ? `Filter all ${(modelCatalog?.length ?? data.totalCorpusModels).toLocaleString()} models…`
                          : `Filter all ${(benchmarkCatalog?.length ?? data.totalCorpusBenchmarks).toLocaleString()} benchmarks…`
                      }
                      className="w-full bg-transparent text-[12px] outline-none"
                      style={{ color: "var(--fg)" }}
                    />
                    {pickerQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickerQuery("")
                          setPickerRenderLimit(60)
                        }}
                        className="text-[color:var(--fg-subtle)] hover:text-[color:var(--fg)]"
                        aria-label="Clear search"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setOpenPicker(null)}
                      className="ml-0.5 rounded-sm px-1 font-mono text-[10px] text-[color:var(--fg-muted)] hover:bg-[var(--bg-warm)] hover:text-[color:var(--fg)]"
                      aria-label="Close picker"
                    >
                      Done
                    </button>
                  </div>
                  <div
                    className="flex items-center justify-between border-b px-2.5 py-1 font-mono"
                    style={{
                      fontSize: 10,
                      borderColor: "var(--border-soft)",
                      background: "var(--bg-warm)",
                      color: "var(--fg-subtle)",
                    }}
                  >
                    <span>
                      {openPicker === "model"
                        ? `${pickerModelOptions.length.toLocaleString()} ${pickerQuery.trim() ? "matching" : "total"} models`
                        : `${pickerBenchmarkOptions.length.toLocaleString()} ${pickerQuery.trim() ? "matching" : "total"} benchmarks`}
                    </span>
                    {loadingCatalog && <span>Loading full list…</span>}
                  </div>
                  <div
                    className="max-h-[300px] overflow-y-auto py-1"
                    onScroll={(e) => {
                      const el = e.currentTarget
                      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 90) {
                        setPickerRenderLimit((prev) => prev + 80)
                      }
                    }}
                  >
                    {openPicker === "model" ? (
                      pickerModelOptions.length > 0 ? (
                        <>
                          {pickerModelOptions.slice(0, pickerRenderLimit).map((opt) => {
                            const isCustom = addedModelSet.has(opt.modelId)
                            const isDefaultVisible = visibleModelIdSet.has(opt.modelId) && !isCustom
                            return (
                              <button
                                key={opt.modelId}
                                type="button"
                                disabled={isDefaultVisible}
                                onClick={() => void handleAddModel(opt.modelId)}
                                className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-warm)] disabled:cursor-default disabled:opacity-55"
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <LabLogo developer={opt.developer} size={14} className="shrink-0" />
                                  <span className="min-w-0 truncate">
                                    <span
                                      className="font-sans text-[12px] font-medium"
                                      style={{ color: "var(--fg)" }}
                                    >
                                      {opt.name}
                                    </span>
                                    <span
                                      className="ml-1.5 font-mono text-[10px]"
                                      style={{ color: "var(--fg-subtle)" }}
                                    >
                                      {opt.developer}
                                    </span>
                                  </span>
                                </span>
                                <span
                                  className="shrink-0 font-mono text-[10px]"
                                  style={{
                                    color: isCustom ? "var(--accent)" : "var(--fg-subtle)",
                                  }}
                                >
                                  {isCustom
                                    ? "✓ Added"
                                    : isDefaultVisible
                                      ? "In table"
                                      : opt.aaIntelligenceIndex != null
                                        ? `AA ${opt.aaIntelligenceIndex.toFixed(1)}`
                                        : `${opt.benchmarksCount} evals`}
                                </span>
                              </button>
                            )
                          })}
                          {pickerModelOptions.length > pickerRenderLimit && (
                            <button
                              type="button"
                              onClick={() => setPickerRenderLimit((prev) => prev + 100)}
                              className="w-full border-t px-2.5 py-1.5 text-center font-mono text-[10px] hover:bg-[var(--bg-warm)]"
                              style={{
                                borderColor: "var(--border-soft)",
                                color: "var(--fg-muted)",
                              }}
                            >
                              Showing {pickerRenderLimit.toLocaleString()} of{" "}
                              {pickerModelOptions.length.toLocaleString()} · Load more
                            </button>
                          )}
                        </>
                      ) : (
                        <div
                          className="px-3 py-3 text-center font-mono text-[11px]"
                          style={{ color: "var(--fg-subtle)" }}
                        >
                          {loadingCatalog ? "Loading models…" : "No matching models"}
                        </div>
                      )
                    ) : pickerBenchmarkOptions.length > 0 ? (
                      <>
                        {pickerBenchmarkOptions.slice(0, pickerRenderLimit).map((opt) => {
                          const isCustom = addedBenchSet.has(opt.id)
                          const isDefaultVisible = visibleBenchIdSet.has(opt.id) && !isCustom
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={isDefaultVisible}
                              onClick={() => void handleAddBenchmark(opt.id, opt.area)}
                              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-warm)] disabled:cursor-default disabled:opacity-55"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ background: areaColor(opt.area) }}
                                  aria-hidden
                                />
                                <span
                                  className="truncate font-sans text-[12px] font-medium"
                                  style={{ color: "var(--fg)" }}
                                >
                                  {opt.name}
                                </span>
                              </span>
                              <span
                                className="shrink-0 font-mono text-[10px]"
                                style={{
                                  color: isCustom ? "var(--accent)" : "var(--fg-subtle)",
                                }}
                              >
                                {isCustom
                                  ? "✓ Added"
                                  : isDefaultVisible
                                    ? "In table"
                                    : `${areaLabel(opt.area).split(" ")[0]} · ${opt.modelsCount}`}
                              </span>
                            </button>
                          )
                        })}
                        {pickerBenchmarkOptions.length > pickerRenderLimit && (
                          <button
                            type="button"
                            onClick={() => setPickerRenderLimit((prev) => prev + 100)}
                            className="w-full border-t px-2.5 py-1.5 text-center font-mono text-[10px] hover:bg-[var(--bg-warm)]"
                            style={{
                              borderColor: "var(--border-soft)",
                              color: "var(--fg-muted)",
                            }}
                          >
                            Showing {pickerRenderLimit.toLocaleString()} of{" "}
                            {pickerBenchmarkOptions.length.toLocaleString()} · Load more
                          </button>
                        )}
                      </>
                    ) : (
                      <div
                        className="px-3 py-3 text-center font-mono text-[11px]"
                        style={{ color: "var(--fg-subtle)" }}
                      >
                        {loadingCatalog ? "Loading benchmarks…" : "No matching benchmarks"}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {!pinnedModels && (
            <label className="inline-flex items-center gap-1.5 font-mono" style={{ fontSize: 10 }}>
              <span style={{ color: "var(--fg-subtle)" }}>LABS</span>
              <select
                value={topN}
                onChange={(e) => handleTopNChange(Number(e.target.value))}
                className="rounded-sm border px-1.5 py-0.5"
                style={{
                  background: "var(--bg)",
                  color: "var(--fg)",
                  borderColor: "var(--border-soft)",
                }}
              >
                <option value={10}>Top 10</option>
                <option value={15}>Top 15</option>
                <option value={20}>Top 20</option>
                <option value={35}>Top 35</option>
                {data.models.length > 35 && (
                  <option value={data.models.length}>All ({data.models.length})</option>
                )}
              </select>
            </label>
          )}
          {(!initialBenchmarks || initialBenchmarks.length === 0) && (
            <label className="inline-flex items-center gap-1.5 font-mono" style={{ fontSize: 10 }}>
              <span style={{ color: "var(--fg-subtle)" }}>PER AREA</span>
              <select
                value={perArea}
                onChange={(e) => handlePerAreaChange(Number(e.target.value))}
                className="rounded-sm border px-1.5 py-0.5"
                style={{
                  background: "var(--bg)",
                  color: "var(--fg)",
                  borderColor: "var(--border-soft)",
                }}
              >
                <option value={3}>3 / area</option>
                <option value={4}>4 / area</option>
                <option value={6}>6 / area</option>
                <option value={8}>8 / area</option>
              </select>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 font-mono" style={{ fontSize: 10 }}>
            <span style={{ color: "var(--fg-subtle)" }}>PROVENANCE</span>
            <select
              value={provenance}
              onChange={(e) => setProvenance(e.target.value as MatrixProvenanceFilter)}
              className="rounded-sm border px-1.5 py-0.5"
              style={{
                background: "var(--bg)",
                color: "var(--fg)",
                borderColor: "var(--border-soft)",
              }}
            >
              <option value="all">All reports</option>
              <option value="third_party">3rd-party only</option>
              <option value="first_party">Lab self-reported only</option>
            </select>
          </label>
        </div>
      </div>

      {/* Hover readout bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 font-mono"
        style={{
          borderColor: "var(--border-soft)",
          background: "var(--bg-subtle)",
          fontSize: 11,
          minHeight: 30,
        }}
      >
        {hoverCell ? (
          <div>
            <strong>{hoverCell.model.name}</strong> ({hoverCell.model.developer}
            {hoverCell.model.aaIntelligenceIndex != null
              ? ` · AA Index ${hoverCell.model.aaIntelligenceIndex.toFixed(1)}`
              : ""}
            ) on{" "}
            <strong>{hoverCell.benchmark.name}</strong>:{" "}
            {hoverCell.cell ? (
              <>
                <strong>{formatScorePct(hoverCell.cell.score)}</strong> ·{" "}
                {hoverCell.cell.provenance === "third_party"
                  ? "3rd-party independent"
                  : hoverCell.cell.provenance === "first_party"
                    ? "Lab self-reported"
                    : hoverCell.cell.provenance}{" "}
                ({hoverCell.cell.sourceCount} source{hoverCell.cell.sourceCount === 1 ? "" : "s"})
              </>
            ) : (
              <span style={{ color: "var(--fg-muted)" }}>Untested blind spot (no reported score)</span>
            )}
          </div>
        ) : (
          <div style={{ color: "var(--fg-subtle)" }}>
            Hover any cell to inspect score, source count, and reporting provenance.
          </div>
        )}
      </div>

      {/* Scrollable sticky matrix table */}
      <div className="overflow-x-auto">
        <table
          className="w-full border-collapse"
          style={{ fontSize: 11, fontFamily: "var(--font-mono)" }}
        >
          <thead>
            {/* Row 1: 7 --area-* group bands */}
            <tr>
              <th
                className="sticky left-0 z-20 border-b border-r px-3 py-1.5 text-left uppercase"
                style={{
                  background: "var(--bg-warm)",
                  borderColor: "var(--border-soft)",
                  fontSize: 9,
                  letterSpacing: "0.12em",
                  color: "var(--fg-subtle)",
                  minWidth: 230,
                }}
              >
                Model (by AA Index)
              </th>
              <th
                className="border-b border-r px-2 py-1.5 text-right uppercase"
                style={{
                  background: "var(--bg-warm)",
                  borderColor: "var(--border-soft)",
                  fontSize: 9,
                  letterSpacing: "0.1em",
                  color: "var(--fg-subtle)",
                  minWidth: 66,
                }}
              >
                Cov %
              </th>
              {areaGroups.map((g) => (
                <th
                  key={g.area}
                  colSpan={g.cols.length}
                  className="border-b border-r px-2 py-1 text-left uppercase"
                  style={{
                    background: "var(--bg-warm)",
                    borderColor: "var(--border-soft)",
                    borderTop: `3px solid ${areaColor(g.area)}`,
                    fontSize: 9,
                    letterSpacing: "0.1em",
                    color: "var(--fg)",
                  }}
                >
                  {g.label}
                </th>
              ))}
            </tr>

            {/* Row 2: Individual flagship benchmark columns + independent-verification % bar */}
            <tr>
              <th
                className="sticky left-0 z-20 border-b border-r px-3 py-1.5 text-left font-normal"
                style={{
                  background: "var(--bg)",
                  borderColor: "var(--border-soft)",
                  color: "var(--fg-subtle)",
                  fontSize: 9,
                }}
              >
                Ranked by AA Intelligence Index
              </th>
              <th
                className="border-b border-r px-2 py-1.5 text-right font-normal"
                style={{
                  background: "var(--bg)",
                  borderColor: "var(--border-soft)",
                  color: "var(--fg-subtle)",
                  fontSize: 9,
                }}
              >
                3p %
              </th>
              {visibleBenchmarks.map((b) => {
                const isCustomBench = addedBenchSet.has(b.id)
                return (
                  <th
                    key={b.id}
                    className="group border-b border-r px-1.5 py-1.5 text-center align-bottom font-normal"
                    style={{
                      background: "var(--bg)",
                      borderColor: "var(--border-soft)",
                      minWidth: 58,
                      maxWidth: 82,
                    }}
                  >
                    <div className="flex items-center justify-center gap-0.5">
                      <a
                        href={b.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate hover:underline"
                        style={{ color: "var(--fg)", fontSize: 10 }}
                        title={`${b.name} (${b.independentPct}% of its model scores from 3rd parties)`}
                      >
                        {b.name}
                      </a>
                      {isCustomBench && (
                        <button
                          type="button"
                          onClick={() =>
                            setAddedBenchmarkIds((prev) => prev.filter((id) => id !== b.id))
                          }
                          className="shrink-0 text-[color:var(--fg-subtle)] hover:text-[color:var(--fg)]"
                          title={`Remove ${b.name}`}
                          aria-label={`Remove ${b.name}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </div>
                    {/* Column margin bar: independent verification % */}
                    <div
                      className="mt-1 h-1 w-full overflow-hidden rounded-xs"
                      style={{ background: "var(--border-soft)" }}
                      title={`${b.independentPct}% of model scores from 3rd parties`}
                    >
                      <div
                        style={{
                          width: `${b.independentPct}%`,
                          height: "100%",
                          background: areaColor(b.area),
                        }}
                      />
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>

          <tbody>
            {visibleModels.map((m) => {
              const rowObserved = visibleBenchmarks.filter((b) => {
                const c = m.cells[b.id]
                if (!c) return false
                if (provenance === "third_party" && c.provenance !== "third_party") return false
                if (provenance === "first_party" && c.provenance !== "first_party") return false
                return true
              }).length
              const rowCovPct =
                visibleBenchmarks.length > 0
                  ? Math.round((rowObserved / visibleBenchmarks.length) * 100)
                  : 0

              return (
                <tr key={m.modelId} className="hover:bg-[var(--bg-warm)]">
                  <td
                    className="sticky left-0 z-10 border-b border-r px-3 py-1"
                    style={{
                      background: "var(--bg)",
                      borderColor: "var(--border-soft)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <LabLogo developer={m.developer} size={15} className="shrink-0" />
                        <a
                          href={`/models/${routeIdToPath(m.modelId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate font-sans font-medium hover:underline"
                          style={{ color: "var(--fg)", maxWidth: 145, fontSize: 11.5 }}
                          title={`${m.name} (${m.developer})${m.aaIntelligenceIndex != null ? ` · AA Intelligence Index ${m.aaIntelligenceIndex.toFixed(1)}` : ""}`}
                        >
                          {m.name}
                        </a>
                      </div>
                      <span className="flex shrink-0 items-center gap-1">
                        <span
                          style={{ fontSize: 9, color: "var(--fg-subtle)" }}
                          title={
                            m.aaIntelligenceIndex != null
                              ? `${m.developer} · AA Intelligence Index ${m.aaIntelligenceIndex.toFixed(1)}`
                              : m.developer
                          }
                        >
                          {m.developer.slice(0, 10)}
                        </span>
                        {addedModelSet.has(m.modelId) && (
                          <button
                            type="button"
                            onClick={() =>
                              setAddedModelIds((prev) => prev.filter((id) => id !== m.modelId))
                            }
                            className="text-[color:var(--fg-subtle)] hover:text-[color:var(--fg)]"
                            title={`Remove ${m.name}`}
                            aria-label={`Remove ${m.name}`}
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </span>
                    </div>
                  </td>

                  {/* Row coverage margin bar */}
                  <td
                    className="border-b border-r px-2 py-1 text-right tabular-nums"
                    style={{ borderColor: "var(--border-soft)", color: "var(--fg-muted)" }}
                  >
                    <div className="flex items-center justify-end gap-1.5">
                      <div
                        className="h-1.5 w-7 overflow-hidden rounded-xs"
                        style={{ background: "var(--border-soft)" }}
                      >
                        <div
                          style={{
                            width: `${rowCovPct}%`,
                            height: "100%",
                            background: "var(--accent, #5bacd1)",
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 10 }}>{rowCovPct}%</span>
                    </div>
                  </td>

                  {visibleBenchmarks.map((b) => {
                    const rawCell = m.cells[b.id] ?? null
                    const cell =
                      rawCell &&
                      (provenance === "all" ||
                        (provenance === "third_party" && rawCell.provenance === "third_party") ||
                        (provenance === "first_party" && rawCell.provenance === "first_party"))
                        ? rawCell
                        : null

                    if (!cell) {
                      return (
                        <td
                          key={b.id}
                          className="border-b border-r p-0 text-center"
                          style={{
                            borderColor: "var(--border-soft)",
                            background: BLINDSPOT_HATCH_BG,
                            height: 26,
                          }}
                          onMouseEnter={() =>
                            setHoverCell({ model: m, benchmark: b, cell: null })
                          }
                          onMouseLeave={() => setHoverCell(null)}
                          aria-label={`${m.name} untested on ${b.name}`}
                        />
                      )
                    }

                    const isFirstParty = cell.provenance === "first_party"
                    return (
                      <td
                        key={b.id}
                        className="border-b border-r p-0 text-center tabular-nums"
                        style={{
                          borderColor: "var(--border-soft)",
                          background: cellFillStyle(b.area, cell.score),
                          height: 26,
                        }}
                        onMouseEnter={() => setHoverCell({ model: m, benchmark: b, cell })}
                        onMouseLeave={() => setHoverCell(null)}
                      >
                        <div className="flex items-center justify-center gap-1 px-1">
                          <svg width="7" height="7" aria-hidden className="shrink-0">
                            <circle
                              cx="3.5"
                              cy="3.5"
                              r={isFirstParty ? "2.4" : "2.8"}
                              fill={isFirstParty ? "var(--bg)" : areaColor(b.area)}
                              stroke={areaColor(b.area)}
                              strokeWidth={isFirstParty ? "1.4" : "0"}
                            />
                          </svg>
                          <span style={{ fontSize: 10, color: "var(--fg)" }}>
                            {cell.score != null ? `${Math.round(cell.score * 100)}` : "✓"}
                          </span>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Footer legend */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 font-mono"
        style={{
          borderColor: "var(--border-soft)",
          background: "var(--bg-warm)",
          fontSize: 10,
          color: "var(--fg-muted)",
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <svg width="8" height="8" aria-hidden>
              <circle cx="4" cy="4" r="3" fill="var(--accent, #5bacd1)" />
            </svg>
            3rd-party independent
          </span>
          <span className="inline-flex items-center gap-1.5">
            <svg width="8" height="8" aria-hidden>
              <circle
                cx="4"
                cy="4"
                r="2.6"
                fill="var(--bg)"
                stroke="var(--accent, #5bacd1)"
                strokeWidth="1.5"
              />
            </svg>
            Lab self-reported
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              style={{
                display: "inline-block",
                width: 12,
                height: 12,
                border: "1px solid var(--border-soft)",
                background: BLINDSPOT_HATCH_BG,
              }}
            />
            Untested blind spot
          </span>
        </div>
        <span>Cell fill intensity = canonical 0–100% score tinted by benchmark area</span>
      </div>
    </div>
  )
}

function decodeSafe(id: string): string {
  try {
    return decodeURIComponent(id)
  } catch {
    return id
  }
}
