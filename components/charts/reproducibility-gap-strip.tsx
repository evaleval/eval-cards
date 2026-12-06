"use client"

import { useMemo, useState } from "react"

import { EmbedButton } from "@/components/embed-button"
import type { ReproducibilityPayload, ReproducibilitySlice } from "@/lib/tradeoff-data"

export interface ReproducibilityGapStripProps {
  data: ReproducibilityPayload | null
  initialCategory?: string | null
  benchmarkLabel?: string | null
  embedded?: boolean
}

function formatPct(rate: number): string {
  const pct = rate * 100
  if (pct === 0) return "0%"
  if (pct < 0.1) return `${pct.toFixed(2)}%`
  if (pct < 10) return `${pct.toFixed(1)}%`
  return `${pct.toFixed(1)}%`
}

export function ReproducibilityGapStrip({
  data,
  initialCategory = null,
  benchmarkLabel = null,
  embedded = false,
}: ReproducibilityGapStripProps) {
  const [category, setCategory] = useState<string>(initialCategory ?? "")
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  const categories = useMemo(
    () => (data ? Object.keys(data.byCategory).sort() : []),
    [data],
  )

  const activeSlice: ReproducibilitySlice | null = useMemo(() => {
    if (!data) return null
    if (category && data.byCategory[category]) return data.byCategory[category]
    return data.overall
  }, [data, category])

  const embedPath = useMemo(() => {
    const params = new URLSearchParams()
    if (category) params.set("category", category)
    const qs = params.toString()
    return qs ? `/embed/insights/reproducibility?${qs}` : "/embed/insights/reproducibility"
  }, [category])

  if (!activeSlice || activeSlice.items.length === 0) {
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
          Reproducibility · undisclosed setup items
        </div>
        <p className="mt-2 mb-0 text-sm">
          Setup-item disclosure counts are not available for this snapshot.
        </p>
      </div>
    )
  }

  const hoveredItem = hoveredId
    ? activeSlice.items.find((item) => item.id === hoveredId) ?? null
    : null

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
            R · Reproducibility: undisclosed setup items{benchmarkLabel ? ` · ${benchmarkLabel}` : ""}
          </div>
          <h3 className="m-0 mt-0.5 text-base font-semibold" style={{ color: "var(--fg)" }}>
            {formatPct(activeSlice.gapRate)} of results leave at least one setup item undisclosed
          </h3>
          <p className="m-0 mt-1 font-mono" style={{ fontSize: 11, color: "var(--fg-muted)" }}>
            {activeSlice.triplesWithGap.toLocaleString()} of{" "}
            {activeSlice.totalTriples.toLocaleString()} results, by model, benchmark, split and metric
          </p>
        </div>

        <div className="flex items-center gap-2">
          {categories.length > 0 && !benchmarkLabel && (
            <label className="inline-flex items-center gap-1.5 font-mono" style={{ fontSize: 10 }}>
              <span style={{ color: "var(--fg-subtle)" }}>SLICE</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded-sm border px-1.5 py-0.5"
                style={{
                  background: "var(--bg)",
                  color: "var(--fg)",
                  borderColor: "var(--border-soft)",
                }}
              >
                <option value="">All benchmarks</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!embedded && (
            <EmbedButton
              embedPath={embedPath}
              label="Undisclosed setup items"
              defaultHeight={340}
              size="sm"
            />
          )}
        </div>
      </div>

      {/* Horizontal SVG Lollipop / Bar Strip */}
      <div className="px-4 py-3">
        <div className="space-y-2">
          {activeSlice.items.map((item) => {
            const pct = Math.max(0, Math.min(100, item.missingRate * 100))
            const isSevere = pct >= 50
            const isModerate = pct >= 10 && pct < 50
            const barColor = isSevere
              ? "#b1422f"
              : isModerate
                ? "#c87c33"
                : "var(--accent, #5bacd1)"
            const isHovered = hoveredId === item.id

            return (
              <div
                key={item.id}
                className="grid items-center gap-2 sm:gap-3 rounded-xs px-1.5 py-1 transition-colors"
                style={{
                  gridTemplateColumns: "minmax(96px, 148px) minmax(0, 1fr) 68px",
                  background: isHovered ? "var(--bg-subtle)" : "transparent",
                }}
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() => setHoveredId(null)}
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium" style={{ color: "var(--fg)" }}>
                    {item.label}
                  </div>
                  {item.denominator === "agentic_only" && (
                    <div
                      className="font-mono"
                      style={{ fontSize: 9, color: "var(--fg-subtle)" }}
                    >
                      agentic only
                    </div>
                  )}
                </div>

                {/* Lightweight SVG lollipop track */}
                <svg
                  viewBox="0 0 400 18"
                  className="w-full overflow-visible"
                  style={{ height: 18 }}
                  role="img"
                  aria-label={`${item.label}: undisclosed in ${formatPct(item.missingRate)} of the results it applies to`}
                >
                  {/* Full 0-100% hairline track */}
                  <line
                    x1={0}
                    y1={9}
                    x2={400}
                    y2={9}
                    stroke="var(--border-soft)"
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                  {/* 50% reference tick */}
                  <line
                    x1={200}
                    y1={2}
                    x2={200}
                    y2={16}
                    stroke="var(--border-strong)"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                  {/* Missing rate stem */}
                  <line
                    x1={0}
                    y1={9}
                    x2={Math.max(2, (pct / 100) * 400)}
                    y2={9}
                    stroke={barColor}
                    strokeWidth={5}
                    strokeLinecap="round"
                  />
                  {/* Lollipop head */}
                  <circle
                    cx={Math.max(4, (pct / 100) * 400)}
                    cy={9}
                    r={isHovered ? 6 : 5}
                    fill={pct > 0 ? barColor : "var(--bg)"}
                    stroke={barColor}
                    strokeWidth={1.8}
                  />
                </svg>

                <div className="text-right font-mono tabular-nums" style={{ fontSize: 11 }}>
                  <span style={{ fontWeight: 600, color: isSevere ? "#b1422f" : "var(--fg)" }}>
                    {formatPct(item.missingRate)}
                  </span>
                  <span
                    className="block"
                    style={{ fontSize: 9, color: "var(--fg-subtle)" }}
                  >
                    undisclosed
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Footer detail / hint */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 font-mono"
        style={{
          borderColor: "var(--border-soft)",
          background: "var(--bg-warm)",
          fontSize: 10,
          color: "var(--fg-muted)",
        }}
      >
        <span>
          {hoveredItem
            ? `${hoveredItem.label}: ${hoveredItem.hint} (undisclosed in ${hoveredItem.missingCount.toLocaleString()} of ${hoveredItem.denominatorCount.toLocaleString()} results it applies to)`
            : "Dashed guide marks 50% undisclosed. Hover any setup item for its definition and counts."}
        </span>
      </div>
    </div>
  )
}
