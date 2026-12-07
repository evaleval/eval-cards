"use client"

import { useMemo, useState } from "react"

import { EmbedButton } from "@/components/embed-button"
import { LabLogo } from "@/components/lab-logo"
import { AREAS, areaColor, areaLabel, type AreaId } from "@/lib/benchmark-areas"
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
  pinnedModels?: string[] | null
  initialAreas?: AreaId[] | null
  initialBenchmarks?: string[] | null
  initialProvenance?: MatrixProvenanceFilter
  initialMode?: MatrixReaderMode
  embedded?: boolean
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
  initialTop = 20,
  pinnedModels = null,
  initialAreas = null,
  initialBenchmarks = null,
  initialProvenance = "all",
  initialMode = "research",
  embedded = false,
}: CoverageBlindSpotMatrixProps) {
  const [topN, setTopN] = useState<number>(Math.max(5, Math.min(35, initialTop)))
  const [selectedAreas, setSelectedAreas] = useState<Set<AreaId>>(
    () => new Set(initialAreas ?? []),
  )
  const [provenance, setProvenance] = useState<MatrixProvenanceFilter>(initialProvenance)
  const readerMode: MatrixReaderMode = initialMode
  const [hoverCell, setHoverCell] = useState<{
    model: CoverageMatrixModelRow
    benchmark: CoverageMatrixBenchmarkCol
    cell: CoverageMatrixCell | null
  } | null>(null)

  const visibleBenchmarks = useMemo(() => {
    if (!data) return []
    let cols = data.benchmarks
    if (initialBenchmarks && initialBenchmarks.length > 0) {
      const wanted = new Set(initialBenchmarks)
      const filtered = cols.filter((b) => wanted.has(b.id))
      if (filtered.length > 0) cols = filtered
    }
    if (selectedAreas.size > 0) {
      cols = cols.filter((b) => selectedAreas.has(b.area))
    }
    return cols
  }, [data, initialBenchmarks, selectedAreas])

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
    if (pinnedModels && pinnedModels.length > 0) {
      const wanted = new Set(pinnedModels)
      const matched = data.models.filter(
        (m) => wanted.has(m.modelId) || wanted.has(decodeSafe(m.modelId)),
      )
      if (matched.length > 0) return matched
    }
    return data.models.slice(0, topN)
  }, [data, pinnedModels, topN])

  const embedPath = useMemo(() => {
    const params = new URLSearchParams()
    if (pinnedModels && pinnedModels.length > 0) {
      params.set("models", pinnedModels.join(","))
    } else {
      params.set("top", String(topN))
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
  }, [pinnedModels, topN, selectedAreas, provenance, readerMode])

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

  // Compute observed cell count within the active view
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
            Top {visibleModels.length} labs × {visibleBenchmarks.length} selected benchmarks
          </h3>
          <p className="m-0 mt-1 font-mono" style={{ fontSize: 11, color: "var(--fg-muted)" }}>
            Best model per lab ranked by Artificial Analysis Intelligence Index · 4 most-covered
            active benchmarks per capability area · View coverage:{" "}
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

        <div className="flex flex-wrap items-center gap-3">
          {!pinnedModels && (
            <label className="inline-flex items-center gap-1.5 font-mono" style={{ fontSize: 10 }}>
              <span style={{ color: "var(--fg-subtle)" }}>ROWS</span>
              <select
                value={topN}
                onChange={(e) => setTopN(Number(e.target.value))}
                className="rounded-sm border px-1.5 py-0.5"
                style={{
                  background: "var(--bg)",
                  color: "var(--fg)",
                  borderColor: "var(--border-soft)",
                }}
              >
                <option value={15}>Top 15</option>
                <option value={20}>Top 20</option>
                <option value={25}>Top 25</option>
                <option value={35}>Top 35</option>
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
                Sorted by frontier coverage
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
              {visibleBenchmarks.map((b) => (
                <th
                  key={b.id}
                  className="border-b border-r px-1.5 py-1.5 text-center align-bottom font-normal"
                  style={{
                    background: "var(--bg)",
                    borderColor: "var(--border-soft)",
                    minWidth: 54,
                    maxWidth: 74,
                  }}
                >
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
              ))}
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
                      <span
                        className="shrink-0"
                        style={{ fontSize: 9, color: "var(--fg-subtle)" }}
                        title={
                          m.aaIntelligenceIndex != null
                            ? `${m.developer} · AA Intelligence Index ${m.aaIntelligenceIndex.toFixed(1)}`
                            : m.developer
                        }
                      >
                        {m.developer.slice(0, 10)}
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
