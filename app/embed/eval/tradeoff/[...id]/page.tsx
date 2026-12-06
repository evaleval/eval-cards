"use client"

import { Suspense, useEffect, useState, type CSSProperties } from "react"
import { useParams, useSearchParams } from "next/navigation"

import {
  TradeoffScatterChart,
  type TradeoffColorBy,
  type TradeoffScaleMode,
  type TradeoffViewMode,
} from "@/components/charts/tradeoff-scatter-chart"
import { EmbedSourcePicker, useEmbedEvalSummary } from "@/components/embed-eval-source"
import { EmbedStudyContext } from "@/components/embed-study-context"
import { safeStorage } from "@/lib/safe-storage"
import type { TradeoffMetaPayload, XAxisMode } from "@/lib/tradeoff-data"
import { routeIdFromSegments, routeIdToPath } from "@/lib/utils"

function parseThemeParam(raw: string | null): "light" | "dark" | null {
  const v = raw?.trim().toLowerCase()
  if (v === "light" || v === "dark") return v
  return null
}

function themeWrapperStyle(theme: "light" | "dark" | null): CSSProperties | undefined {
  if (theme === "dark") {
    return {
      ["--bg" as string]: "#111110",
      ["--bg-warm" as string]: "#141412",
      ["--bg-subtle" as string]: "#1a1916",
      ["--bg-surface" as string]: "#252420",
      ["--fg" as string]: "#f0ede8",
      ["--fg-muted" as string]: "#a09d97",
      ["--fg-subtle" as string]: "#5c5a55",
      ["--border-soft" as string]: "#2e2c28",
      ["--border-strong" as string]: "#484540",
      ["--accent" as string]: "#7dc3e0",
      background: "#111110",
      color: "#f0ede8",
      padding: 8,
      borderRadius: 4,
    }
  }
  if (theme === "light") {
    return {
      ["--bg" as string]: "#ffffff",
      ["--bg-warm" as string]: "#faf9f6",
      ["--bg-subtle" as string]: "#f5f4f1",
      ["--bg-surface" as string]: "#eeece8",
      ["--fg" as string]: "#1a1916",
      ["--fg-muted" as string]: "#5c5a55",
      ["--fg-subtle" as string]: "#9c9a95",
      ["--border-soft" as string]: "#e8e6e1",
      ["--border-strong" as string]: "#c8c6c0",
      ["--accent" as string]: "#5bacd1",
      background: "#ffffff",
      color: "#1a1916",
    }
  }
  return undefined
}

function parseXAxis(raw: string | null): XAxisMode {
  const v = raw?.trim().toLowerCase()
  if (v === "cost" || v === "speed" || v === "latency" || v === "params" || v === "date") return v
  return "auto"
}

function parseMode(raw: string | null): TradeoffViewMode {
  const v = raw?.trim().toLowerCase()
  if (v === "spread") return "spread"
  if (v === "multiples") return "multiples"
  return "pareto"
}

function parseColorBy(raw: string | null): TradeoffColorBy {
  const v = raw?.trim().toLowerCase()
  if (v === "developer" || v === "provenance") return v
  return "openness"
}

function parseScale(raw: string | null): TradeoffScaleMode | null {
  const v = raw?.trim().toLowerCase()
  if (v === "log" || v === "linear") return v
  return null
}

/**
 * Embed-only render of the Metric vs Cost / Speed / Fallback Pareto Tradeoff Scatter.
 *
 * Query params:
 *   ?x=auto|cost|speed|latency|params|date
 *   ?metric=<col_key>
 *   ?mode=pareto|spread
 *   ?color=openness|developer|provenance
 *   ?scale=log|linear
 *   ?source=<slug>
 *   ?slice=<key>
 *   ?highlight=<model_route_id>
 *   ?theme=light|dark
 */
function EmbedEvalTradeoffInner() {
  const params = useParams()
  const searchParams = useSearchParams()
  const evalId = routeIdFromSegments(params.id)

  const theme = parseThemeParam(searchParams.get("theme"))
  const initialX = parseXAxis(searchParams.get("x"))
  const initialMetric = searchParams.get("metric")?.trim() || null
  const initialMode = parseMode(searchParams.get("mode"))
  const initialColorBy = parseColorBy(searchParams.get("color"))
  const initialScale = parseScale(searchParams.get("scale"))
  const highlightModelId = searchParams.get("highlight")?.trim() || null

  const { summary, error, sources, activeSource, setActiveSource, scaleNotes } =
    useEmbedEvalSummary(evalId, {
      metricParam: initialMetric,
      sourceParam: searchParams.get("source"),
    })

  const [meta, setMeta] = useState<TradeoffMetaPayload | null>(null)

  useEffect(() => {
    // Probe safe storage only (never raw window.localStorage)
    safeStorage().getItem("evaleval:embed:probe")
    let cancelled = false
    fetch("/api/tradeoff-meta")
      .then((res) => (res.ok ? (res.json() as Promise<TradeoffMetaPayload>) : null))
      .then((payload) => {
        if (!cancelled && payload) setMeta(payload)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div
      className={theme === "dark" ? "dark" : undefined}
      data-embed-theme={theme ?? "auto"}
      style={themeWrapperStyle(theme)}
    >
      <EmbedSourcePicker sources={sources} value={activeSource} onChange={setActiveSource} />

      {error ? (
        <div
          className="rounded-sm border p-4 font-mono"
          style={{
            fontSize: 12,
            borderColor: "var(--border-soft)",
            background: "var(--bg-warm)",
            color: "var(--fg-muted)",
          }}
        >
          Unable to load evaluation tradeoff plot: {error}
        </div>
      ) : !summary ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading tradeoff scatter…
        </div>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <a
              href={`/evals/${routeIdToPath(summary.evaluation_id)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold hover:underline"
              style={{ color: "var(--fg)" }}
            >
              {summary.canonical_display_name || summary.evaluation_name}
            </a>
            <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
              {summary.models_count.toLocaleString()} models reported
            </span>
          </div>

          <EmbedStudyContext summary={summary} />

          <TradeoffScatterChart
            summary={summary}
            meta={meta}
            initialX={initialX}
            initialMetric={initialMetric}
            initialMode={initialMode}
            initialColorBy={initialColorBy}
            initialScale={initialScale}
            highlightModelId={highlightModelId}
            embedded
            height={330}
          />

          {scaleNotes.length > 0 && (
            <p
              className="mt-2 mb-0 font-mono"
              style={{ fontSize: 10, color: "var(--fg-subtle)" }}
            >
              Scale note: {scaleNotes.join(" · ")}
            </p>
          )}
        </>
      )}
    </div>
  )
}

export default function EmbedEvalTradeoffPage() {
  return (
    <Suspense
      fallback={
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading…
        </div>
      }
    >
      <EmbedEvalTradeoffInner />
    </Suspense>
  )
}
