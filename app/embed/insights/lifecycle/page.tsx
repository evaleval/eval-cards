"use client"

import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useSearchParams } from "next/navigation"

import { LifecycleChart, type LifecycleRow } from "@/components/lifecycle-chart"
import { areaOf } from "@/lib/benchmark-areas"
import type { BenchmarkIndexPayload } from "@/lib/benchmark-index"
import { fetchBenchmarkIndex } from "@/lib/dashboard-data-client"
import { safeStorage } from "@/lib/safe-storage"

interface InsightsLifecycleItem {
  benchmark_id: string
  month: string
  models: number
  best: number
  best_model: string | null
  best_developer: string | null
}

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

function monthRange(start: string, endDate: Date): string[] {
  const [sy, sm] = start.split("-").map(Number)
  const ey = endDate.getUTCFullYear()
  const em = endDate.getUTCMonth() + 1
  const out: string[] = []
  for (let y = sy, m = sm; y < ey || (y === ey && m <= em); ) {
    out.push(`${y}-${String(m).padStart(2, "0")}`)
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

/**
 * Embed-only render of the Benchmark Lifecycle ridgeline chart.
 *
 * Query params:
 *   ?benchmarks=<id1,id2,...>
 *   ?measure=best|models
 *   ?sort=first|recent|models|status
 *   ?theme=light|dark
 */
function EmbedInsightsLifecycleInner() {
  const searchParams = useSearchParams()
  const theme = parseThemeParam(searchParams.get("theme"))
  const measureParam = searchParams.get("measure")?.trim().toLowerCase() || null
  const sortParam = searchParams.get("sort")?.trim().toLowerCase() || null
  const benchmarkFilter = useMemo(() => {
    const raw = searchParams.get("benchmarks")
    if (!raw) return null
    const list = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    return list.length > 0 ? new Set(list) : null
  }, [searchParams])

  const [lifecycle, setLifecycle] = useState<InsightsLifecycleItem[] | null>(null)
  const [index, setIndex] = useState<BenchmarkIndexPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    safeStorage().getItem("evaleval:embed:probe")
    let cancelled = false
    Promise.all([
      fetch("/api/insights").then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<{ lifecycle: InsightsLifecycleItem[] }>
      }),
      fetchBenchmarkIndex(),
    ])
      .then(([ins, idx]) => {
        if (cancelled) return
        setLifecycle(ins.lifecycle ?? [])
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

  const { months, rows } = useMemo(() => {
    if (!lifecycle || !index) return { months: [] as string[], rows: [] as LifecycleRow[] }
    const asOf = index.asOf ? new Date(index.asOf.replace(" ", "T")) : new Date()
    // From the first month any model with a reading was released, so every
    // curve starts at its benchmark's first use.
    const firstMonth = lifecycle.reduce((min, l) => (l.month < min ? l.month : min), lifecycle[0]?.month ?? "2023-01")
    const visibleMonths = monthRange(firstMonth, asOf)
    const preMonths = monthRange("2018-01", asOf)

    const byId = new Map<string, InsightsLifecycleItem[]>()
    for (const item of lifecycle) {
      const list = byId.get(item.benchmark_id) ?? []
      list.push(item)
      byId.set(item.benchmark_id, list)
    }

    const candidates = index.entries
      .filter(
        (e) =>
          byId.has(e.id) &&
          (benchmarkFilter ? benchmarkFilter.has(e.id) : e.modelsCount >= 20),
      )
      .sort((a, b) => b.modelsCount - a.modelsCount)
      .slice(0, benchmarkFilter ? 50 : 200)

    const built: LifecycleRow[] = candidates.map((entry, rank) => {
      const cells = new Map(byId.get(entry.id)!.map((l) => [l.month, l]))
      let running: number | null = null
      let leader: { model: string; developer: string | null } | null = null
      const take = (cell: InsightsLifecycleItem) => {
        if (running == null || cell.best > running) {
          running = cell.best
          if (cell.best_model) {
            leader = { model: cell.best_model, developer: cell.best_developer }
          }
        }
      }
      for (const m of preMonths) {
        if (m >= visibleMonths[0]) break
        const cell = cells.get(m)
        if (cell) take(cell)
      }
      let passed85: number | null = running != null && running >= 0.85 ? -1 : null
      let passed95: number | null = running != null && running >= 0.95 ? -1 : null
      const best: Array<number | null> = []
      const leaders: LifecycleRow["leaders"] = []
      visibleMonths.forEach((m, i) => {
        const cell = cells.get(m)
        if (cell) take(cell)
        best.push(running)
        leaders.push(leader)
        if (passed85 == null && running != null && running >= 0.85) passed85 = i
        if (passed95 == null && running != null && running >= 0.95) passed95 = i
      })
      const models = visibleMonths.map((m) => cells.get(m)?.models ?? 0)
      const recent = models.slice(-6).reduce((t, v) => t + v, 0)
      const lastYear = models.slice(-12).reduce((t, v) => t + v, 0)
      return {
        id: entry.id,
        rank,
        name: entry.name,
        href: entry.href,
        area: areaOf(entry.category),
        totalModels: entry.modelsCount,
        models,
        best,
        leaders,
        passed85,
        passed95,
        firstMonth: Math.max(0, models.findIndex((v) => v > 0)),
        status: recent >= 2 ? "In use" : lastYear > 0 ? "Fading" : "Dropped",
      }
    })

    return { months: visibleMonths, rows: built }
  }, [lifecycle, index, benchmarkFilter])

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
          Unable to load benchmark lifecycles: {error}
        </div>
      ) : loading ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading benchmark lifecycles…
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
            Benchmark Lifecycles
          </div>
          <p className="mt-2 mb-0 text-sm">
            No benchmark lifecycle history found for the requested selection.
          </p>
        </div>
      ) : (
        <div>
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <a
              href="https://eval.cards/insights"
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold hover:underline"
              style={{ color: "var(--fg)" }}
            >
              Benchmark Lifecycles Over Time
            </a>
            {(measureParam || sortParam) && (
              <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
                {measureParam ? `Measure: ${measureParam}` : ""}
                {measureParam && sortParam ? " · " : ""}
                {sortParam ? `Sort: ${sortParam}` : ""}
              </span>
            )}
          </div>
          <LifecycleChart months={months} rows={rows} />
        </div>
      )}
    </div>
  )
}

export default function EmbedInsightsLifecyclePage() {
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
      <EmbedInsightsLifecycleInner />
    </Suspense>
  )
}
