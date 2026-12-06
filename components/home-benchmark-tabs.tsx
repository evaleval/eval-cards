"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { areaColor, type AreaId } from "@/lib/benchmark-areas"

export interface SpotlightMostReportedItem {
  id: string
  name: string
  href: string
  area: AreaId
  modelsCount: number
}

export interface SpotlightIndependentItem {
  id: string
  name: string
  href: string
  area: AreaId
  sourcesCount: number
}

export interface SpotlightDisagreementItem {
  id: string
  name: string
  href: string
  area: AreaId
  ratePct: number
  checks: number
}

export type BenchmarkTabId = "reported" | "independent" | "disagreements"

const TABS: Array<{
  id: BenchmarkTabId
  label: string
  description: string
  ctaLabel: string
  ctaHref: string
}> = [
  {
    id: "reported",
    label: "Most reported",
    description:
      "Benchmarks scored on the widest set of models—the broadest basis for cross-model comparison.",
    ctaLabel: "Sort all by models",
    ctaHref: "/evals?sort=models",
  },
  {
    id: "independent",
    label: "Most independent",
    description:
      "Benchmarks reported by the most independent sources so scores can be cross-checked.",
    ctaLabel: "All multi-source benchmarks",
    ctaHref: "/evals?multi=1&sort=sources",
  },
  {
    id: "disagreements",
    label: "Disagreements",
    description:
      "Where repeated measurements of the same model diverge most—indicating setup sensitivity.",
    ctaLabel: "Who checks the labs' numbers?",
    ctaHref: "/insights",
  },
]

function n(value: number): string {
  return value.toLocaleString("en-US")
}

export function HomeBenchmarkTabs({
  mostReported,
  mostIndependent,
  disagreements,
  multiSourceCount,
  totalBenchmarks,
  minChecks = 20,
}: {
  mostReported: SpotlightMostReportedItem[]
  mostIndependent: SpotlightIndependentItem[]
  disagreements: SpotlightDisagreementItem[]
  multiSourceCount: number
  totalBenchmarks: number
  minChecks?: number
}) {
  const [activeTab, setActiveTab] = useState<BenchmarkTabId>("reported")
  const tabMeta = TABS.find((t) => t.id === activeTab) ?? TABS[0]
  const multiPct = totalBenchmarks > 0 ? Math.round((multiSourceCount / totalBenchmarks) * 100) : 0

  return (
    <article className="hp-card hp-spotlight-card">
      <div className="hp-card-head">
        <h3 className="hp-card-title">Benchmark spotlight</h3>
        <span className="hp-card-count">Top 7</span>
      </div>

      <div className="hp-tab-pills" role="tablist" aria-label="Benchmark spotlight views">
        {TABS.map((tab) => {
          const selected = activeTab === tab.id
          return (
            <button
              key={tab.id}
              id={`hp-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`hp-tabpanel-${tab.id}`}
              className={`hp-tab-pill${selected ? " is-active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      <p className="hp-card-desc">
        {activeTab === "independent"
          ? `${n(multiSourceCount)} benchmarks (${multiPct}%) have 2+ independent sources so scores can be cross-checked.`
          : tabMeta.description}
      </p>

      <div
        id={`hp-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`hp-tab-${activeTab}`}
        className="hp-card-body"
      >
        {activeTab === "reported" && (
          <div className="hp-list">
            {mostReported.map((entry, idx) => (
              <Link key={entry.id} href={entry.href} className="hp-list-row">
                <span className="hp-list-left">
                  <span className="hp-rank">{String(idx + 1).padStart(2, "0")}</span>
                  <span
                    className="hp-area-dot"
                    style={{ background: areaColor(entry.area) }}
                    aria-hidden
                  />
                  <span className="hp-list-name">{entry.name}</span>
                </span>
                <span className="hp-list-right">
                  {n(entry.modelsCount)} <span className="hp-list-unit">models</span>
                </span>
              </Link>
            ))}
          </div>
        )}

        {activeTab === "independent" && (
          <div className="hp-list">
            {mostIndependent.map((entry, idx) => (
              <Link key={entry.id} href={entry.href} className="hp-list-row">
                <span className="hp-list-left">
                  <span className="hp-rank">{String(idx + 1).padStart(2, "0")}</span>
                  <span
                    className="hp-area-dot"
                    style={{ background: areaColor(entry.area) }}
                    aria-hidden
                  />
                  <span className="hp-list-name">{entry.name}</span>
                </span>
                <span className="hp-badge-pill">{entry.sourcesCount} sources</span>
              </Link>
            ))}
          </div>
        )}

        {activeTab === "disagreements" && (
          <>
            {disagreements.length === 0 ? (
              <p className="hp-card-note">No benchmark has enough repeated measurements yet.</p>
            ) : (
              <div className="hp-list">
                {disagreements.map((entry, idx) => (
                  <Link key={entry.id} href={entry.href} className="hp-list-row">
                    <span className="hp-list-left">
                      <span className="hp-rank">{String(idx + 1).padStart(2, "0")}</span>
                      <span
                        className="hp-area-dot"
                        style={{ background: areaColor(entry.area) }}
                        aria-hidden
                      />
                      <span className="hp-list-name">{entry.name}</span>
                    </span>
                    <span className="hp-list-right">
                      <span className="hp-badge-warn">{entry.ratePct}%</span>
                      <span className="hp-list-unit">of {n(entry.checks)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
            <p className="hp-card-note">
              Benchmarks with at least {minChecks} repeated model measurements.
            </p>
          </>
        )}
      </div>

      <div className="hp-card-foot">
        <Link href={tabMeta.ctaHref} className="hp-card-cta">
          {tabMeta.ctaLabel}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    </article>
  )
}
