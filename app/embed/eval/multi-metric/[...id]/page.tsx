"use client"

import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useParams, useSearchParams } from "next/navigation"

import { TradeoffScatterChart } from "@/components/charts/tradeoff-scatter-chart"
import { EmbedSourcePicker, useEmbedEvalSummary } from "@/components/embed-eval-source"
import { safeStorage } from "@/lib/safe-storage"
import { buildTradeoffDataset, type TradeoffMetaPayload, type XAxisMode } from "@/lib/tradeoff-data"
import { routeIdFromSegments, routeIdToPath } from "@/lib/utils"

function parseThemeParam(raw: string | null): "light" | "dark" | null {
  const v = raw?.trim().toLowerCase()
  return v === "light" || v === "dark" ? v : null
}

function themeWrapperStyle(theme: "light" | "dark" | null): CSSProperties | undefined {
  if (theme === "dark") {
    return {
      ["--bg" as string]: "#111110",
      ["--bg-warm" as string]: "#141412",
      ["--bg-subtle" as string]: "#1a1916",
      ["--fg" as string]: "#f0ede8",
      ["--fg-muted" as string]: "#a09d97",
      ["--fg-subtle" as string]: "#5c5a55",
      ["--border-soft" as string]: "#2e2c28",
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
      ["--fg" as string]: "#1a1916",
      ["--fg-muted" as string]: "#5c5a55",
      ["--fg-subtle" as string]: "#9c9a95",
      ["--border-soft" as string]: "#e8e6e1",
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

/**
 * Embed-only render of the Synchronized Small-Multiples Grid (2×2 / 3-across)
 * for multi-metric benchmarks (e.g., BFCL, Tau-Bench, Vectara, HarmBench, AlpacaEval).
 *
 * Query params:
 *   ?x=auto|cost|speed|latency|params|date
 *   ?metrics=<k1,k2,k3,k4> (max 4, defaults to top orthogonal metrics)
 *   ?cols=2|3
 *   ?source=<slug>
 *   ?highlight=<model_route_id>
 *   ?theme=light|dark
 */
function EmbedEvalMultiMetricInner() {
  const params = useParams()
  const searchParams = useSearchParams()
  const evalId = routeIdFromSegments(params.id)

  const theme = parseThemeParam(searchParams.get("theme"))
  const initialX = parseXAxis(searchParams.get("x"))
  const colsParam = Number(searchParams.get("cols"))
  const initialCols: 2 | 3 = colsParam === 3 ? 3 : 2
  const highlightModelId = searchParams.get("highlight")?.trim() || null
  const requestedMetrics = useMemo(() => {
    const raw = searchParams.get("metrics")
    if (!raw) return null
    const list = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4)
    return list.length > 0 ? list : null
  }, [searchParams])

  const { summary, error, sources, activeSource, setActiveSource } = useEmbedEvalSummary(evalId, {
    sourceParam: searchParams.get("source"),
  })

  const [meta, setMeta] = useState<TradeoffMetaPayload | null>(null)

  useEffect(() => {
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

  const previewDataset = useMemo(
    () => (summary ? buildTradeoffDataset(summary, { meta, requestedX: initialX }) : null),
    [summary, meta, initialX],
  )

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
          Unable to load multi-metric grid: {error}
        </div>
      ) : !summary ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading multi-metric grid…
        </div>
      ) : previewDataset && !previewDataset.supportsSmallMultiples ? (
        <div
          className="rounded-sm border p-5"
          style={{
            background: "var(--bg-warm)",
            borderColor: "var(--border-soft)",
            color: "var(--fg)",
          }}
        >
          <div
            className="font-mono uppercase"
            style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
          >
            Multi-metric grid · {summary.canonical_display_name || summary.evaluation_name}
          </div>
          <p className="mt-2 mb-0 text-sm" style={{ color: "var(--fg-muted)" }}>
            This evaluation reports a single root capability metric, so a small-multiples grid is
            not applicable.{" "}
            <a
              href={`/embed/eval/tradeoff/${routeIdToPath(summary.evaluation_id)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              style={{ color: "var(--fg)" }}
            >
              Open the single-metric Pareto tradeoff view instead
            </a>
            .
          </p>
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
              {summary.canonical_display_name || summary.evaluation_name} — Multi-Metric Grid
            </a>
            <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
              Linked hover across {previewDataset?.yMetrics.length ?? 0} metrics
            </span>
          </div>

          <TradeoffScatterChart
            summary={summary}
            meta={meta}
            initialX={initialX}
            initialFacetMetrics={requestedMetrics}
            initialCols={initialCols}
            highlightModelId={highlightModelId}
            lockedMode="multiples"
            embedded
            height={360}
          />
        </>
      )}
    </div>
  )
}

export default function EmbedEvalMultiMetricPage() {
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
      <EmbedEvalMultiMetricInner />
    </Suspense>
  )
}
