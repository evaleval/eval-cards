"use client"

import { Suspense, useEffect, useMemo, type CSSProperties } from "react"
import { useParams, useSearchParams } from "next/navigation"

import { EmbedSourcePicker, useEmbedEvalSummary } from "@/components/embed-eval-source"
import { isHeadlineResult, type BenchmarkEvalSummary } from "@/lib/eval-processing"
import { safeStorage } from "@/lib/safe-storage"
import { computeSaturationMetrics } from "@/lib/saturation"
import { testSetSizeFromCard } from "@/lib/test-set-size"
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
      ["--fg" as string]: "#f0ede8",
      ["--fg-muted" as string]: "#a09d97",
      ["--fg-subtle" as string]: "#5c5a55",
      ["--border-soft" as string]: "#2e2c28",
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
      ["--fg" as string]: "#1a1916",
      ["--fg-muted" as string]: "#5c5a55",
      ["--fg-subtle" as string]: "#9c9a95",
      ["--border-soft" as string]: "#e8e6e1",
      background: "#ffffff",
      color: "#1a1916",
    }
  }
  return undefined
}

interface SignalCardData {
  glyph: "R" | "S" | "P" | "C" | "X"
  name: string
  cssKey: string
  value: string
  detail: string
}

/**
 * Compute the 5 R·S·P·C·X signals for one benchmark summary, using the unified
 * model-deduplicated S_index calculation (deduplicating by model_route_id so
 * multi-source merged benchmarks like HLE never inflate saturation).
 */
function deriveEvalSignals(summary: BenchmarkEvalSummary): SignalCardData[] {
  const headlines = (summary.model_results ?? []).filter(isHeadlineResult)

  // R · Reproducibility
  const repro = summary.reproducibility_summary
  const reproValue =
    repro && repro.results_total > 0
      ? `${Math.round(((repro.results_total - repro.has_reproducibility_gap_count) / repro.results_total) * 100)}%`
      : "—"
  const reproDetail =
    repro && repro.results_total > 0
      ? `${repro.results_total - repro.has_reproducibility_gap_count}/${repro.results_total} results disclose every setup item that applies`
      : "No reproducibility annotations"

  // S · Saturation (deduplicated per distinct model!)
  const minS = summary.metric_config?.min_score
  const maxS = summary.metric_config?.max_score
  const hasBounds =
    typeof minS === "number" &&
    typeof maxS === "number" &&
    Number.isFinite(minS) &&
    Number.isFinite(maxS) &&
    maxS > minS
  const lowerIsBetter = Boolean(summary.metric_config?.lower_is_better)
  const sampleSizeFromRows = headlines
    .map((r) => r.score_details?.sample_size ?? r.result?.score_details?.sample_size)
    .find((n): n is number => typeof n === "number" && Number.isFinite(n) && n > 0)
  const testSetSize =
    sampleSizeFromRows ??
    testSetSizeFromCard(summary.benchmark_card?.data?.size) ??
    summary.source_data?.samples_number ??
    null

  let satValue = "—"
  let satDetail = "Needs test-set size & ≥5 models"
  if (hasBounds && headlines.length >= 5) {
    const bestByModel = new Map<string, number>()
    for (const row of headlines) {
      const key = row.model_route_id ?? row.model_info?.id ?? row.model_info?.name
      if (!key || !Number.isFinite(row.score)) continue
      const norm = Math.max(0, Math.min(1, (row.score - minS) / (maxS - minS)))
      const aligned = lowerIsBetter ? 1 - norm : norm
      const prev = bestByModel.get(key)
      if (prev === undefined || aligned > prev) {
        bestByModel.set(key, aligned)
      }
    }
    const dedupedScores = [...bestByModel.values()].sort((a, b) => b - a)
    if (dedupedScores.length >= 5 && testSetSize && testSetSize > 0) {
      try {
        const sat = computeSaturationMetrics(dedupedScores, testSetSize, 5)
        if (sat && Number.isFinite(sat.sIndex)) {
          satValue = `${Math.round(sat.sIndex * 100)}%`
          satDetail = `${sat.category.replace(/_/g, " ")} · top ${(dedupedScores[0] * 100).toFixed(1)}%`
        }
      } catch {
        // leave as declared absence
      }
    } else if (dedupedScores.length > 0) {
      satValue = `${Math.round(dedupedScores[0] * 100)}%`
      satDetail = `Top score (${Math.max(0, 100 - Math.round(dedupedScores[0] * 100))} pts headroom)`
    }
  }

  // P · Provenance
  const tpRatio = summary.third_party_ratio
  const provValue = Number.isFinite(tpRatio) ? `${Math.round(tpRatio * 100)}%` : "—"
  const provDetail = `${summary.evaluator_names?.length ?? 0} reporting org${(summary.evaluator_names?.length ?? 0) === 1 ? "" : "s"}`

  // C · Completeness
  const compScore = summary.evalcards?.annotations?.reporting_completeness?.completeness_score
  const compValue =
    typeof compScore === "number" && Number.isFinite(compScore)
      ? `${Math.round(compScore * 100)}%`
      : "—"
  const compDetail = summary.benchmark_card ? "Benchmark card attached" : "No benchmark card"

  // X · Comparability
  const cmp = summary.comparability_summary
  const checks = (cmp?.groups_with_variant_check ?? 0) + (cmp?.groups_with_cross_party_check ?? 0)
  const divs = (cmp?.variant_divergent_count ?? 0) + (cmp?.cross_party_divergent_count ?? 0)
  const cmpValue = checks > 0 ? `${Math.round((divs / checks) * 100)}%` : "—"
  const cmpDetail = checks > 0 ? `${divs}/${checks} divergent groups` : "Not yet assessable"

  return [
    { glyph: "R", name: "Reproducibility", cssKey: "reproducibility", value: reproValue, detail: reproDetail },
    { glyph: "S", name: "Saturation", cssKey: "saturation", value: satValue, detail: satDetail },
    { glyph: "P", name: "Provenance", cssKey: "provenance", value: provValue, detail: provDetail },
    { glyph: "C", name: "Completeness", cssKey: "completeness", value: compValue, detail: compDetail },
    { glyph: "X", name: "Comparability", cssKey: "comparability", value: cmpValue, detail: cmpDetail },
  ]
}

/**
 * Embed-only render of the 5-Signal R · S · P · C · X trust strip for one eval.
 *
 * Query params:
 *   ?layout=row|compact
 *   ?source=<slug>
 *   ?theme=light|dark
 */
function EmbedEvalSignalsInner() {
  const params = useParams()
  const searchParams = useSearchParams()
  const evalId = routeIdFromSegments(params.id)
  const theme = parseThemeParam(searchParams.get("theme"))
  const compact = searchParams.get("layout")?.trim().toLowerCase() === "compact"

  const { summary, error, sources, activeSource, setActiveSource } = useEmbedEvalSummary(evalId, {
    sourceParam: searchParams.get("source"),
  })

  useEffect(() => {
    safeStorage().getItem("evaleval:embed:probe")
  }, [])

  const signals = useMemo(() => (summary ? deriveEvalSignals(summary) : []), [summary])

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
          Unable to load benchmark signals: {error}
        </div>
      ) : !summary ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading signals…
        </div>
      ) : (
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <a
              href={`/evals/${routeIdToPath(summary.evaluation_id)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold hover:underline"
              style={{ color: "var(--fg)" }}
            >
              {summary.canonical_display_name || summary.evaluation_name} — Trust Signals
            </a>
            <span className="font-mono" style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
              {summary.models_count.toLocaleString()} models
            </span>
          </div>

          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: compact
                ? "repeat(5, minmax(0, 1fr))"
                : "repeat(auto-fit, minmax(140px, 1fr))",
            }}
          >
            {signals.map((sig) => (
              <a
                key={sig.glyph}
                href={`/evals/${routeIdToPath(summary.evaluation_id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block rounded-sm border p-2.5 transition-colors hover:border-[var(--fg)]"
                style={{
                  borderColor: "var(--border-soft)",
                  background: "var(--bg-warm)",
                  color: "var(--fg)",
                  textDecoration: "none",
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`sig-glyph sig-${sig.cssKey} font-mono font-semibold`}
                    style={{ fontSize: 11 }}
                  >
                    {sig.glyph}
                  </span>
                  <span
                    className="font-mono uppercase truncate"
                    style={{ fontSize: 9, letterSpacing: "0.1em", color: "var(--fg-subtle)" }}
                  >
                    {sig.name}
                  </span>
                </div>
                <div
                  className="mt-1.5 font-mono font-semibold tabular-nums"
                  style={{ fontSize: compact ? 16 : 20, color: "var(--fg)" }}
                >
                  {sig.value}
                </div>
                {!compact && (
                  <div
                    className="mt-1 font-mono"
                    style={{ fontSize: 10, color: "var(--fg-muted)", lineHeight: 1.35 }}
                  >
                    {sig.detail}
                  </div>
                )}
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function EmbedEvalSignalsPage() {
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
      <EmbedEvalSignalsInner />
    </Suspense>
  )
}
