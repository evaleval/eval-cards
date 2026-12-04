"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"

import type { TradeoffMetaPayload } from "@/lib/tradeoff-data"

function VizLoadingSkeleton({ label }: { label: string }) {
  return (
    <div
      className="rounded-sm border p-6 font-mono text-xs"
      style={{
        background: "var(--bg-warm)",
        borderColor: "var(--border-soft)",
        color: "var(--fg-muted)",
      }}
    >
      {label}
    </div>
  )
}

const CostAdjustedFrontierChart = dynamic(
  () =>
    import("@/components/charts/cost-adjusted-frontier").then(
      (mod) => mod.CostAdjustedFrontierChart,
    ),
  {
    ssr: false,
    loading: () => <VizLoadingSkeleton label="Loading cost-adjusted frontier chart…" />,
  },
)

const CoverageBlindSpotMatrix = dynamic(
  () =>
    import("@/components/charts/coverage-blindspot-matrix").then(
      (mod) => mod.CoverageBlindSpotMatrix,
    ),
  {
    ssr: false,
    loading: () => <VizLoadingSkeleton label="Loading coverage & blind-spot matrix…" />,
  },
)

const ReproducibilityGapStrip = dynamic(
  () =>
    import("@/components/charts/reproducibility-gap-strip").then(
      (mod) => mod.ReproducibilityGapStrip,
    ),
  {
    ssr: false,
    loading: () => <VizLoadingSkeleton label="Loading reproducibility disclosure strip…" />,
  },
)

export interface InsightsNewVizSectionProps {
  /** Optional server-prefetched payload; fetches `/api/tradeoff-meta` when omitted. */
  initialData?: TradeoffMetaPayload | null
}

/**
 * Composite section bundling EvalEval's three flagship visualizations:
 * 1. Evaluation Coverage & Blind-Spot Matrix
 * 2. Cost-Adjusted Frontier Trajectory
 * 3. Reproducibility Setup-Item Disclosure Cliff
 *
 * Ready to mount directly on `/insights`.
 */
export function InsightsNewVizSection({ initialData = null }: InsightsNewVizSectionProps) {
  const [data, setData] = useState<TradeoffMetaPayload | null>(initialData)
  const [loading, setLoading] = useState<boolean>(!initialData)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (initialData) return
    let cancelled = false
    setLoading(true)
    fetch("/api/tradeoff-meta")
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load visualization metadata (${res.status})`)
        return res.json() as Promise<TradeoffMetaPayload>
      })
      .then((payload) => {
        if (cancelled) return
        setData(payload)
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
  }, [initialData])

  if (loading) {
    return (
      <section className="mt-14 space-y-6" aria-label="Additional corpus visualizations">
        <div
          className="rounded-sm border p-6 font-mono text-xs"
          style={{
            background: "var(--bg-warm)",
            borderColor: "var(--border-soft)",
            color: "var(--fg-muted)",
          }}
        >
          Loading coverage matrix, cost-adjusted frontier, and reproducibility disclosure data…
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className="mt-14" aria-label="Additional corpus visualizations">
        <div
          className="rounded-sm border p-5 text-sm"
          style={{
            background: "var(--bg-warm)",
            borderColor: "var(--border-soft)",
            color: "var(--fg-muted)",
          }}
        >
          Unable to load cross-joined insights visualizations: {error}
        </div>
      </section>
    )
  }

  return (
    <section className="mt-16 space-y-14" aria-label="Coverage, cost frontier, and reproducibility">
      <div>
        <div className="kicker">Coverage & Blind Spots</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight" style={{ color: "var(--fg)" }}>
          Where frontier testing is concentrated — and what goes unreported
        </h2>
        <p className="mt-1.5 mb-5 max-w-3xl text-sm" style={{ color: "var(--fg-muted)" }}>
          Leaderboards show scores that exist; they hide the empty cells. Each hatched square marks
          a flagship benchmark where a frontier model has no published result, while solid vs hollow
          dots distinguish independent third-party runs from lab self-reports.
        </p>
        <CoverageBlindSpotMatrix data={data?.coverageMatrix ?? null} />
      </div>

      <div>
        <div className="kicker">Cost-Adjusted Frontier</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight" style={{ color: "var(--fg)" }}>
          How fast capability becomes affordable
        </h2>
        <p className="mt-1.5 mb-5 max-w-3xl text-sm" style={{ color: "var(--fg-muted)" }}>
          Best score achieved by models released up to each month under fixed Artificial Analysis
          blended token-price ceilings (&lt;$1, &lt;$5, &lt;$20 per 1M tokens) compared against the
          unconstrained frontier.
        </p>
        <CostAdjustedFrontierChart data={data?.costFrontier ?? null} />
      </div>

      <div>
        <div className="kicker">Reproducibility Gap</div>
        <h2 className="mt-1 text-xl font-semibold tracking-tight" style={{ color: "var(--fg)" }}>
          Which evaluation setup details are missing most often
        </h2>
        <p className="mt-1.5 mb-5 max-w-3xl text-sm" style={{ color: "var(--fg-muted)" }}>
          Across the corpus, disclosure drops sharply on decoding parameters, output limits, harness
          versions, and exact test-set splits — the details required for independent replication.
        </p>
        <ReproducibilityGapStrip data={data?.reproducibility ?? null} />
      </div>
    </section>
  )
}
