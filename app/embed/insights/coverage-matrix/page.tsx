"use client"

import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useSearchParams } from "next/navigation"

import {
  CoverageBlindSpotMatrix,
  type MatrixProvenanceFilter,
  type MatrixReaderMode,
} from "@/components/charts/coverage-blindspot-matrix"
import { AREAS, type AreaId } from "@/lib/benchmark-areas"
import { safeStorage } from "@/lib/safe-storage"
import type { TradeoffMetaPayload } from "@/lib/tradeoff-data"

const VALID_AREAS = new Set<string>(AREAS.map((a) => a.id))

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

function parseCsv(raw: string | null): string[] | null {
  if (!raw) return null
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  return list.length > 0 ? list : null
}

/**
 * Embed-only render of the Evaluation Coverage & Blind-Spot Matrix.
 *
 * Query params:
 *   ?models=<id1,id2,...>
 *   ?top=15|20|25 (default 20)
 *   ?areas=<comma AreaId>
 *   ?benchmarks=<id1,id2,...>
 *   ?provenance=all|third_party|first_party
 *   ?mode=research|policy
 *   ?theme=light|dark
 */
function EmbedCoverageMatrixInner() {
  const searchParams = useSearchParams()
  const theme = parseThemeParam(searchParams.get("theme"))

  const pinnedModels = useMemo(() => parseCsv(searchParams.get("models")), [searchParams])
  const initialBenchmarks = useMemo(() => parseCsv(searchParams.get("benchmarks")), [searchParams])
  const initialAreas = useMemo(() => {
    const raw = parseCsv(searchParams.get("areas"))
    if (!raw) return null
    const valid = raw.filter((a): a is AreaId => VALID_AREAS.has(a))
    return valid.length > 0 ? valid : null
  }, [searchParams])

  const topRaw = Number(searchParams.get("top"))
  const initialTop = Number.isFinite(topRaw) && topRaw >= 5 ? Math.min(45, Math.round(topRaw)) : 10

  const perAreaRaw = Number(searchParams.get("perArea"))
  const initialPerArea =
    Number.isFinite(perAreaRaw) && perAreaRaw >= 1 ? Math.min(8, Math.round(perAreaRaw)) : 3

  const provRaw = searchParams.get("provenance")?.trim().toLowerCase()
  const initialProvenance: MatrixProvenanceFilter =
    provRaw === "third_party" || provRaw === "first_party" ? provRaw : "all"

  const modeRaw = searchParams.get("mode")?.trim().toLowerCase()
  const initialMode: MatrixReaderMode = modeRaw === "policy" ? "policy" : "research"

  const [data, setData] = useState<TradeoffMetaPayload["coverageMatrix"] | null>(null)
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
          setData(payload.coverageMatrix ?? null)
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
          Unable to load coverage matrix: {error}
        </div>
      ) : loading ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading coverage matrix…
        </div>
      ) : (
        <CoverageBlindSpotMatrix
          data={data}
          initialTop={initialTop}
          initialPerArea={initialPerArea}
          pinnedModels={pinnedModels}
          initialAreas={initialAreas}
          initialBenchmarks={initialBenchmarks}
          initialProvenance={initialProvenance}
          initialMode={initialMode}
          embedded
        />
      )}
    </div>
  )
}

export default function EmbedCoverageMatrixPage() {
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
      <EmbedCoverageMatrixInner />
    </Suspense>
  )
}
