"use client"

import { useMemo, useState } from "react"
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

import { EmbedButton } from "@/components/embed-button"
import { areaColor } from "@/lib/benchmark-areas"
import {
  SERIES_DARK,
  SERIES_LIGHT,
  computeIsoCostFrontier,
  type CostFrontierPayload,
} from "@/lib/tradeoff-data"

export interface CostAdjustedFrontierChartProps {
  data: CostFrontierPayload | null
  initialBenchmarkId?: string | null
  initialTiers?: number[]
  initialSince?: string | null
  embedded?: boolean
  height?: number
}

function TierPaletteStyle() {
  return (
    <style>{`
.cost-frontier-palette {${SERIES_LIGHT.map((c, i) => ` --cf-c${i}: ${c};`).join("")} }
.dark .cost-frontier-palette {${SERIES_DARK.map((c, i) => ` --cf-c${i}: ${c};`).join("")} }
`}</style>
  )
}

function formatMonthShort(ym: string): string {
  const d = new Date(`${ym}-01T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return ym
  return d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })
}

export function CostAdjustedFrontierChart({
  data,
  initialBenchmarkId = null,
  initialTiers = [1, 5, 20],
  initialSince = "2023-06",
  embedded = false,
  height = 320,
}: CostAdjustedFrontierChartProps) {
  const [selectedId, setSelectedId] = useState<string>(
    () => initialBenchmarkId || data?.defaultBenchmarkId || data?.benchmarks[0]?.id || "",
  )
  const [since, setSince] = useState<string>(initialSince ?? "")

  const activeBenchmark = useMemo(() => {
    if (!data || data.benchmarks.length === 0) return null
    return (
      data.benchmarks.find((b) => b.id === selectedId) ??
      data.benchmarks.find((b) => b.id === data.defaultBenchmarkId) ??
      data.benchmarks[0]
    )
  }, [data, selectedId])

  const frontier = useMemo(() => {
    if (!activeBenchmark) return { tiers: [], series: [] }
    return computeIsoCostFrontier(activeBenchmark.observations, initialTiers, since || null)
  }, [activeBenchmark, initialTiers, since])

  const chartData = useMemo(
    () =>
      frontier.series.map((pt) => {
        const row: Record<string, unknown> = {
          date: pt.date,
          label: formatMonthShort(pt.date),
          _leaders: pt.leaders,
        }
        for (const tier of frontier.tiers) {
          row[tier.key] = pt.scores[tier.key]
        }
        return row
      }),
    [frontier],
  )

  const embedPath = useMemo(() => {
    const params = new URLSearchParams()
    if (activeBenchmark) params.set("benchmark", activeBenchmark.id)
    params.set("tiers", initialTiers.join(","))
    if (since) params.set("since", since)
    return `/embed/insights/cost-frontier?${params.toString()}`
  }, [activeBenchmark, initialTiers, since])

  if (!activeBenchmark || chartData.length === 0) {
    return (
      <div
        className="rounded-sm border p-5"
        style={{
          background: "var(--bg-warm)",
          borderColor: "var(--border-soft)",
          color: "var(--fg-muted)",
        }}
      >
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
        >
          Cost-Adjusted Frontier Trajectory
        </div>
        <p className="mt-2 mb-0 text-sm">
          No priced frontier trajectory is available for the requested benchmark and date range.
        </p>
      </div>
    )
  }

  return (
    <div
      className="cost-frontier-palette rounded-sm border"
      style={{
        background: "var(--bg)",
        borderColor: "var(--border-soft)",
        color: "var(--fg)",
      }}
    >
      <TierPaletteStyle />

      {/* Header */}
      <div
        className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3"
        style={{ borderColor: "var(--border-soft)", background: "var(--bg-warm)" }}
      >
        <div>
          <div
            className="font-mono uppercase"
            style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
          >
            Iso-cost capability frontier over time
          </div>
          <h3 className="m-0 mt-0.5 flex items-center gap-2 text-base font-semibold">
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: "50%",
                background: areaColor(activeBenchmark.area),
                display: "inline-block",
              }}
            />
            <a
              href={activeBenchmark.href}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
              style={{ color: "var(--fg)" }}
            >
              {activeBenchmark.name}
            </a>
          </h3>
          <p className="m-0 mt-1 font-mono" style={{ fontSize: 11, color: "var(--fg-muted)" }}>
            Best score achievable at each Artificial Analysis blended price ceiling (
            {activeBenchmark.pricedModels} priced / {activeBenchmark.totalModels} dated models)
          </p>
        </div>

        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
          {data && data.benchmarks.length > 1 && (
            <select
              value={activeBenchmark.id}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="Benchmark"
              className="max-w-full min-w-0 rounded-sm border px-2 py-1 font-mono"
              style={{
                fontSize: 11,
                background: "var(--bg)",
                color: "var(--fg)",
                borderColor: "var(--border-soft)",
              }}
            >
              {data.benchmarks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.pricedModels} priced)
                </option>
              ))}
            </select>
          )}

          <select
            value={since}
            onChange={(e) => setSince(e.target.value)}
            aria-label="Since date"
            className="max-w-full min-w-0 rounded-sm border px-2 py-1 font-mono"
            style={{
              fontSize: 11,
              background: "var(--bg)",
              color: "var(--fg)",
              borderColor: "var(--border-soft)",
            }}
          >
            <option value="">All time</option>
            <option value="2023-06">Since Jun 2023</option>
            <option value="2024-01">Since Jan 2024</option>
            <option value="2025-01">Since Jan 2025</option>
          </select>

          {!embedded && (
            <EmbedButton
              embedPath={embedPath}
              label={`${activeBenchmark.name} Cost Frontier`}
              defaultHeight={440}
              size="sm"
            />
          )}
        </div>
      </div>

      {/* Chart */}
      <div className="px-3 pt-4 pb-1" style={{ width: "100%", height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 10, right: 20, bottom: 16, left: 6 }}>
            <CartesianGrid strokeDasharray="2 3" stroke="var(--border-soft)" />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 10, fill: "var(--fg-muted)", fontFamily: "var(--font-mono)" }}
              stroke="var(--border-soft)"
            />
            <YAxis
              domain={[0, 1]}
              tickFormatter={(v) => `${Math.round(Number(v) * 100)}%`}
              tick={{ fontSize: 10, fill: "var(--fg-muted)", fontFamily: "var(--font-mono)" }}
              stroke="var(--border-soft)"
              width={44}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null
                const row = payload[0]?.payload as {
                  date: string
                  _leaders: Record<
                    string,
                    { modelName: string; developer: string; price: number | null } | null
                  >
                } & Record<string, unknown>
                if (!row) return null
                return (
                  <div
                    className="rounded-sm border px-3 py-2 font-mono shadow-sm"
                    style={{
                      background: "var(--fg)",
                      color: "var(--bg)",
                      borderColor: "var(--fg)",
                      fontSize: 11,
                      maxWidth: 320,
                    }}
                  >
                    <div className="font-semibold mb-1">{formatMonthShort(row.date)}</div>
                    <div className="space-y-1">
                      {frontier.tiers.map((tier, idx) => {
                        const score = row[tier.key]
                        const leader = row._leaders?.[tier.key]
                        if (typeof score !== "number") return null
                        return (
                          <div key={tier.key} className="flex items-baseline justify-between gap-3">
                            <span style={{ color: tier.key === "any" ? "#ffffff" : SERIES_DARK[idx % SERIES_DARK.length] }}>
                              {tier.label}
                            </span>
                            <span>
                              <strong>{(score * 100).toFixed(1)}%</strong>
                              {leader ? ` · ${leader.modelName}` : ""}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              }}
            />
            {frontier.tiers.map((tier, idx) => {
              const isAny = tier.key === "any"
              const stroke = isAny ? "var(--fg)" : `var(--cf-c${idx % SERIES_LIGHT.length})`
              return (
                <Line
                  key={tier.key}
                  type="stepAfter"
                  dataKey={tier.key}
                  name={tier.label}
                  stroke={stroke}
                  strokeWidth={isAny ? 2.2 : 1.9}
                  strokeDasharray={isAny ? "5 3" : undefined}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              )
            })}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Legend footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 font-mono"
        style={{
          borderColor: "var(--border-soft)",
          background: "var(--bg-warm)",
          fontSize: 10,
          color: "var(--fg-muted)",
        }}
      >
        <div className="flex flex-wrap items-center gap-4">
          {frontier.tiers.map((tier, idx) => {
            const isAny = tier.key === "any"
            const stroke = isAny ? "var(--fg)" : `var(--cf-c${idx % SERIES_LIGHT.length})`
            return (
              <span key={tier.key} className="inline-flex items-center gap-1.5">
                <span
                  style={{
                    display: "inline-block",
                    width: 14,
                    height: 2,
                    background: isAny ? "transparent" : stroke,
                    borderTop: isAny ? `2px dashed ${stroke}` : undefined,
                  }}
                />
                {tier.label}
              </span>
            )
          })}
        </div>
        <span>Pricing via Artificial Analysis blended USD/1M ($0 sentinels excluded)</span>
      </div>
    </div>
  )
}
