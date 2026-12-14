"use client"

import { useEffect, useState } from "react"
import dynamic from "next/dynamic"

import { ExpandablePanel } from "@/components/expandable-panel"
import type { TradeoffMetaPayload } from "@/lib/tradeoff-data"

function VizLoadingSkeleton({ label }: { label: string }) {
  return (
    <div
      className="rounded-[6px] border p-6 font-mono text-xs"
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
    loading: () => <VizLoadingSkeleton label="Loading undisclosed setup items…" />,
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
 * 3. Undisclosed setup items (reproducibility)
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
      <section className="ins-section" aria-label="Additional corpus visualizations">
        <div
          className="rounded-[6px] border p-6 font-mono text-xs"
          style={{
            background: "var(--bg-warm)",
            borderColor: "var(--border-soft)",
            color: "var(--fg-muted)",
          }}
        >
          Loading coverage matrix, cost-adjusted frontier, and setup-item disclosure…
        </div>
      </section>
    )
  }

  if (error) {
    return (
      <section className="ins-section" aria-label="Additional corpus visualizations">
        <div
          className="rounded-[6px] border p-5 text-sm"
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
    <div aria-label="Coverage, cost frontier, and reproducibility">
      <section className="ins-section">
        <div className="section-head">
          <h2>Where frontier testing is concentrated — and what goes unreported</h2>
          <span className="ee-section-tag">Coverage &amp; blind spots</span>
        </div>
        <p className="ins-note">
          Leaderboards show scores that exist; they hide the empty cells. Each hatched square marks
          a selected benchmark where a lab&apos;s top model has no published result, while solid vs
          hollow dots distinguish independent third-party runs from lab self-reports.
        </p>
        <ExpandablePanel
          id="coverage"
          title="Where frontier testing is concentrated"
          description="Opens on 20 labs and all eight loaded benchmarks per area, with room to show every lab. Labs, benchmarks per area and provenance are kept in the link."
          expanded={<CoverageBlindSpotMatrix data={data?.coverageMatrix ?? null} initialTop={20} initialPerArea={8} />}
        >
          <CoverageBlindSpotMatrix data={data?.coverageMatrix ?? null} />
        </ExpandablePanel>
      </section>

      <section className="ins-section">
        <div className="section-head">
          <h2>How fast capability becomes affordable</h2>
          <span className="ee-section-tag">Cost-adjusted frontier</span>
        </div>
        <p className="ins-note">
          Best score achieved by models released up to each month under fixed Artificial Analysis
          blended token-price ceilings (&lt;$1, &lt;$5, &lt;$20 per 1M tokens) compared against the
          unconstrained frontier.
        </p>
        <CostAdjustedFrontierChart data={data?.costFrontier ?? null} />
      </section>

      <section className="ins-section">
        <div className="section-head">
          <h2>Which setup items are left undisclosed most often</h2>
          <span className="ee-section-tag">Reproducibility</span>
        </div>
        <p className="ins-note">
          Across the corpus, disclosure drops sharply on decoding parameters, output limits, harness
          versions, and exact test-set splits — the details required for independent replication.
        </p>
        <ReproducibilityGapStrip data={data?.reproducibility ?? null} />
      </section>
    </div>
  )
}
