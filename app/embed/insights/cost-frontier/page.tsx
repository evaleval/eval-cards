"use client"

import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useSearchParams } from "next/navigation"

import { CostAdjustedFrontierChart } from "@/components/charts/cost-adjusted-frontier"
import { safeStorage } from "@/lib/safe-storage"
import type { TradeoffMetaPayload } from "@/lib/tradeoff-data"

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

/**
 * Embed-only render of the Cost-Adjusted Frontier Trajectory chart.
 *
 * Query params:
 *   ?benchmark=<id> (curated default if omitted)
 *   ?tiers=1,5,20 (USD/1M iso-cost thresholds)
 *   ?since=YYYY-MM
 *   ?source=<slug>
 *   ?theme=light|dark
 */
function EmbedCostFrontierInner() {
  const searchParams = useSearchParams()
  const theme = parseThemeParam(searchParams.get("theme"))
  const benchmark = searchParams.get("benchmark")?.trim() || null
  const since = searchParams.get("since")?.trim() || "2023-06"
  const tiers = useMemo(() => {
    const raw = searchParams.get("tiers")
    if (!raw) return [1, 5, 20]
    const parsed = raw
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0)
    return parsed.length > 0 ? parsed : [1, 5, 20]
  }, [searchParams])

  const [data, setData] = useState<TradeoffMetaPayload["costFrontier"] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    safeStorage().getItem("evaleval:embed:probe")
    let cancelled = false
    fetch("/api/tradeoff-meta")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<TradeoffMetaPayload>
      })
      .then((payload) => {
        if (!cancelled) {
          setData(payload.costFrontier ?? null)
          setError(null)
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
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
          Unable to load cost-adjusted frontier: {error}
        </div>
      ) : loading ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading cost-adjusted frontier…
        </div>
      ) : (
        <CostAdjustedFrontierChart
          data={data}
          initialBenchmarkId={benchmark}
          initialTiers={tiers}
          initialSince={since}
          embedded
          height={310}
        />
      )}
    </div>
  )
}

export default function EmbedCostFrontierPage() {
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
      <EmbedCostFrontierInner />
    </Suspense>
  )
}
