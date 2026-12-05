"use client"

import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useSearchParams } from "next/navigation"

import { ClaimsChart, type ClaimRow } from "@/components/claims-chart"
import { areaOf } from "@/lib/benchmark-areas"
import type { BenchmarkIndexPayload } from "@/lib/benchmark-index"
import { fetchBenchmarkIndex } from "@/lib/dashboard-data-client"
import { safeStorage } from "@/lib/safe-storage"

interface InsightsApiPayload {
  claims: Array<{
    benchmark_id: string
    model_key: string
    model: string
    lab: number
    others: number
    sources: string[]
  }>
  lifecycle: Array<{
    benchmark_id: string
    month: string
    models: number
    best: number
    best_model: string | null
    best_developer: string | null
  }>
}

const SAME = 0.0005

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
 * Embed-only render of the Lab vs Third-Party Claims divergence chart.
 *
 * Query params:
 *   ?benchmarks=<id1,id2,...>
 *   ?clip=15|30|60
 *   ?model=<model_name>
 *   ?theme=light|dark
 */
function EmbedInsightsClaimsInner() {
  const searchParams = useSearchParams()
  const theme = parseThemeParam(searchParams.get("theme"))
  const modelFilter = searchParams.get("model")?.trim() || null
  const clipParam = searchParams.get("clip")?.trim() || null
  const benchmarkFilter = useMemo(() => {
    const raw = searchParams.get("benchmarks")
    if (!raw) return null
    const list = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    return list.length > 0 ? new Set(list) : null
  }, [searchParams])

  const [insights, setInsights] = useState<InsightsApiPayload | null>(null)
  const [index, setIndex] = useState<BenchmarkIndexPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    safeStorage().getItem("evaleval:embed:probe")
    let cancelled = false
    Promise.all([
      fetch("/api/insights").then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<InsightsApiPayload>
      }),
      fetchBenchmarkIndex(),
    ])
      .then(([ins, idx]) => {
        if (cancelled) return
        setInsights(ins)
        setIndex(idx)
        setError(null)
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

  const rows: ClaimRow[] = useMemo(() => {
    if (!insights || !index) return []
    const byId = new Map(index.entries.map((e) => [e.id, e]))
    const asOf = index.asOf ? new Date(index.asOf.replace(" ", "T")) : new Date()
    const yearAgo = `${asOf.getUTCFullYear() - 1}-${String(asOf.getUTCMonth() + 1).padStart(2, "0")}`

    const useById = new Map<string, { first: string; last: string }>()
    for (const cell of insights.lifecycle ?? []) {
      const cur = useById.get(cell.benchmark_id)
      if (!cur) useById.set(cell.benchmark_id, { first: cell.month, last: cell.month })
      else {
        if (cell.month < cur.first) cur.first = cell.month
        if (cell.month > cur.last) cur.last = cell.month
      }
    }

    const grouped = new Map<string, InsightsApiPayload["claims"]>()
    for (const c of insights.claims ?? []) {
      if (!byId.has(c.benchmark_id)) continue
      if (benchmarkFilter && !benchmarkFilter.has(c.benchmark_id)) continue
      const list = grouped.get(c.benchmark_id) ?? []
      list.push(c)
      grouped.set(c.benchmark_id, list)
    }

    return [...grouped.entries()]
      .filter(([, list]) =>
        benchmarkFilter
          ? list.length > 0
          : list.filter((c) => Math.abs(c.lab - c.others) >= SAME).length >= 6,
      )
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 20)
      .map(([id, list]) => {
        const entry = byId.get(id)!
        const use = useById.get(id)
        const filteredPairs = modelFilter
          ? list.filter((p) => p.model.toLowerCase().includes(modelFilter.toLowerCase()))
          : list
        return {
          id,
          name: entry.name,
          href: entry.href,
          area: areaOf(entry.category),
          firstUsed: use?.first ?? null,
          usedLastYear: (use?.last ?? "") >= yearAgo,
          pairs: (filteredPairs.length > 0 ? filteredPairs : list).map((c) => ({
            model: c.model,
            lab: c.lab,
            others: c.others,
            sources: c.sources,
          })),
        }
      })
  }, [insights, index, benchmarkFilter, modelFilter])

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
          Unable to load claims chart: {error}
        </div>
      ) : loading ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading claims chart…
        </div>
      ) : rows.length === 0 ? (
        <div
          className="rounded-sm border p-5"
          style={{
            borderColor: "var(--border-soft)",
            background: "var(--bg-warm)",
            color: "var(--fg-muted)",
          }}
        >
          <div
            className="font-mono uppercase"
            style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
          >
            Lab vs Third-Party Claims
          </div>
          <p className="mt-2 mb-0 text-sm">
            No matching lab vs third-party paired evaluations found for the selected filter.
          </p>
        </div>
      ) : (
        <div>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <a
              href="https://evalcards.evalevalai.com/insights"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold hover:underline"
              style={{ color: "var(--fg)" }}
            >
              Lab vs Third-Party Score Gaps
            </a>
            {(clipParam || modelFilter) && (
              <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
                {modelFilter ? `Model: ${modelFilter}` : ""}
                {modelFilter && clipParam ? " · " : ""}
                {clipParam ? `Range: ±${clipParam} pts` : ""}
              </span>
            )}
          </div>
          <ClaimsChart rows={rows} />
        </div>
      )}
    </div>
  )
}

export default function EmbedInsightsClaimsPage() {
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
      <EmbedInsightsClaimsInner />
    </Suspense>
  )
}
