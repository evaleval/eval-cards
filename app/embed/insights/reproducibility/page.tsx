"use client"

import { Suspense, useEffect, useState, type CSSProperties } from "react"
import { useSearchParams } from "next/navigation"

import { ReproducibilityGapStrip } from "@/components/charts/reproducibility-gap-strip"
import { fetchEvalSummary } from "@/lib/dashboard-data-client"
import { isHeadlineResult, type BenchmarkEvalSummary } from "@/lib/eval-processing"
import { safeStorage } from "@/lib/safe-storage"
import { SETUP_ITEMS, setupItemLabel, setupItemState } from "@/lib/setup-items"
import type { ReproducibilityPayload, TradeoffMetaPayload } from "@/lib/tradeoff-data"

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

function buildSingleBenchmarkReproducibility(
  summary: BenchmarkEvalSummary,
): ReproducibilityPayload {
  const rows = (summary.model_results ?? []).filter(isHeadlineResult)
  const totalTriples = rows.length
  let triplesWithGap = 0
  const missingCounts: Record<string, number> = {}
  const denomCounts: Record<string, number> = {}
  for (const item of SETUP_ITEMS) {
    missingCounts[item.id] = 0
    denomCounts[item.id] = 0
  }

  for (const row of rows) {
    const gap = row.result?.evalcards?.annotations?.reproducibility_gap
    if (gap?.has_reproducibility_gap) triplesWithGap += 1
    for (const item of SETUP_ITEMS) {
      const st = setupItemState(gap, item.id)
      if (st === "missing") {
        missingCounts[item.id] += 1
        denomCounts[item.id] += 1
      } else if (st === "disclosed") {
        denomCounts[item.id] += 1
      }
    }
  }

  const items = SETUP_ITEMS.map((item) => {
    const denom = denomCounts[item.id] || totalTriples
    const missing = missingCounts[item.id]
    const rate = denom > 0 ? missing / denom : 0
    return {
      id: item.id,
      label: setupItemLabel(item.id),
      hint: item.hint,
      missingCount: missing,
      missingRate: rate,
      disclosedRate: Math.max(0, 1 - rate),
      denominator: "all_triples" as const,
      denominatorCount: denom,
    }
  }).sort((a, b) => b.missingRate - a.missingRate)

  return {
    generatedAt: new Date().toISOString(),
    overall: {
      totalTriples,
      triplesWithGap,
      gapRate: totalTriples > 0 ? triplesWithGap / totalTriples : 0,
      items,
    },
    byCategory: {},
  }
}

/**
 * Embed-only render of the Reproducibility Setup-Item Gap Strip.
 *
 * Query params:
 *   ?category=<tag> (optional corpus slice; omitted = overall)
 *   ?benchmark=<id> (optional single-benchmark view)
 *   ?theme=light|dark
 */
function EmbedReproducibilityInner() {
  const searchParams = useSearchParams()
  const theme = parseThemeParam(searchParams.get("theme"))
  const category = searchParams.get("category")?.trim() || null
  const benchmarkId = searchParams.get("benchmark")?.trim() || null

  const [data, setData] = useState<ReproducibilityPayload | null>(null)
  const [benchmarkLabel, setBenchmarkLabel] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    safeStorage().getItem("evaleval:embed:probe")
    let cancelled = false
    setLoading(true)
    if (benchmarkId) {
      fetchEvalSummary(benchmarkId)
        .then((summary) => {
          if (cancelled) return
          setBenchmarkLabel(summary.canonical_display_name || summary.evaluation_name || benchmarkId)
          setData(buildSingleBenchmarkReproducibility(summary))
          setError(null)
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    } else {
      fetch("/api/tradeoff-meta")
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.json() as Promise<TradeoffMetaPayload>
        })
        .then((payload) => {
          if (!cancelled) {
            setBenchmarkLabel(null)
            setData(payload.reproducibility ?? null)
            setError(null)
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : String(err))
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }
    return () => {
      cancelled = true
    }
  }, [benchmarkId])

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
          Unable to load reproducibility disclosure strip: {error}
        </div>
      ) : loading ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading reproducibility cliff…
        </div>
      ) : (
        <ReproducibilityGapStrip
          data={data}
          initialCategory={category}
          benchmarkLabel={benchmarkLabel}
          embedded
        />
      )}
    </div>
  )
}

export default function EmbedReproducibilityPage() {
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
      <EmbedReproducibilityInner />
    </Suspense>
  )
}
