"use client"

import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react"
import { useSearchParams } from "next/navigation"

import type { CorpusAggregates } from "@/lib/backend-artifacts"
import type { BenchmarkIndexPayload } from "@/lib/benchmark-index"
import { fetchBenchmarkIndex, fetchCorpusAggregates } from "@/lib/dashboard-data-client"
import { safeStorage } from "@/lib/safe-storage"
import { isSaturatedRecord, SATURATION_NOT_PUBLISHED } from "@/lib/saturation-display"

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

function pctStr(rate: number | null | undefined): string {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "—"
  return `${Math.round(rate * 100)}%`
}

/**
 * Embed-only render of the corpus-wide 5-Signal R · S · P · C · X trust strip.
 *
 * Query params:
 *   ?layout=row|compact
 *   ?category=<tag>
 *   ?theme=light|dark
 */
function EmbedCorpusSignalsInner() {
  const searchParams = useSearchParams()
  const theme = parseThemeParam(searchParams.get("theme"))
  const compact = searchParams.get("layout")?.trim().toLowerCase() === "compact"
  const category = searchParams.get("category")?.trim() || null

  const [aggregates, setAggregates] = useState<CorpusAggregates | null>(null)
  const [index, setIndex] = useState<BenchmarkIndexPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    safeStorage().getItem("evaleval:embed:probe")
    let cancelled = false
    Promise.all([
      fetchCorpusAggregates(),
      fetchBenchmarkIndex().catch(() => null),
    ])
      .then(([agg, idx]) => {
        if (cancelled) return
        setAggregates(agg)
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

  const cards = useMemo(() => {
    if (!aggregates) return []
    const repro =
      (category ? aggregates.reproducibility?.by_tag?.[category] : null) ??
      aggregates.reproducibility?.overall
    const comp =
      (category ? aggregates.completeness?.by_tag?.[category] : null) ??
      aggregates.completeness?.overall
    const prov =
      (category ? aggregates.provenance?.by_tag?.[category] : null) ??
      aggregates.provenance?.overall
    const cmp =
      (category ? aggregates.comparability?.by_tag?.[category] : null) ??
      aggregates.comparability?.overall

    const reproDoc =
      repro?.reproducibility_gap_rate != null ? Math.max(0, 1 - repro.reproducibility_gap_rate) : null

    const provMulti =
      prov && prov.total_triples > 0 ? prov.multi_source_triples / prov.total_triples : null
    const provTp =
      prov && prov.total_triples > 0 && prov.source_type_distribution?.third_party != null
        ? prov.source_type_distribution.third_party / prov.total_triples
        : null

    const cmpDiv =
      cmp && cmp.groups_with_variant_check > 0
        ? cmp.variant_divergent_count / cmp.groups_with_variant_check
        : null

    // Published saturation records of the benchmarks shown (null = the
    // snapshot publishes none for that benchmark).
    const relevantBenchmarks = (index?.entries ?? []).filter(
      (e) => !category || e.category === category || e.tags.includes(category),
    )
    const satPublished = relevantBenchmarks.filter((e) => e.signals?.saturation != null)
    // Counts of the published flags over the benchmarks shown.
    const satComputed = satPublished.filter((e) => e.signals.saturation?.is_saturated != null)
    const satHigh = satComputed.filter((e) => isSaturatedRecord(e.signals.saturation))

    return [
      {
        glyph: "R",
        cssKey: "reproducibility",
        name: "Reproducibility",
        value: pctStr(reproDoc),
        detail: `${pctStr(repro?.reproducibility_gap_rate)} of results leave at least one setup item undisclosed`,
        anchor: "reproducibility",
      },
      {
        glyph: "S",
        cssKey: "saturation",
        name: "Saturation",
        value: satComputed.length > 0 ? `${satHigh.length} of ${satComputed.length}` : "—",
        detail:
          satComputed.length > 0
            ? `${satHigh.length} of ${satComputed.length} benchmarks with a saturation index are saturated`
            : satPublished.length > 0
              ? "No benchmark here has a saturation index"
              : SATURATION_NOT_PUBLISHED,
        anchor: "saturation",
      },
      {
        glyph: "P",
        cssKey: "provenance",
        name: "Provenance",
        value: pctStr(provMulti),
        detail: `${pctStr(provTp)} 3rd-party across ${(prov?.total_triples ?? 0).toLocaleString()} triples`,
        anchor: "provenance",
      },
      {
        glyph: "C",
        cssKey: "completeness",
        name: "Completeness",
        value: pctStr(comp?.completeness_avg),
        detail: `Mean card completeness across ${(comp?.total_triples ?? 0).toLocaleString()} triples`,
        anchor: "reporting-completeness",
      },
      {
        glyph: "X",
        cssKey: "comparability",
        name: "Comparability",
        value: pctStr(cmpDiv),
        detail:
          cmp && cmp.groups_with_variant_check > 0
            ? `${cmp.variant_divergent_count.toLocaleString()}/${cmp.groups_with_variant_check.toLocaleString()} divergent`
            : "Insufficient multi-variant checks",
        anchor: "comparability",
      },
    ]
  }, [aggregates, index, category])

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
          Unable to load corpus signals: {error}
        </div>
      ) : loading ? (
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading corpus signals…
        </div>
      ) : cards.length === 0 ? (
        <div
          className="rounded-sm border p-4 text-sm"
          style={{
            borderColor: "var(--border-soft)",
            background: "var(--bg-warm)",
            color: "var(--fg-muted)",
          }}
        >
          Corpus signal aggregates are unavailable for this snapshot.
        </div>
      ) : (
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span
              className="font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
            >
              Corpus Trust Signals · R · S · P · C · X
              {category ? ` · ${category.replace(/_/g, " ")}` : ""}
            </span>
          </div>

          <div
            className="grid gap-2"
            style={{
              gridTemplateColumns: compact
                ? "repeat(5, minmax(0, 1fr))"
                : "repeat(auto-fit, minmax(150px, 1fr))",
            }}
          >
            {cards.map((card) => (
              <a
                key={card.glyph}
                href={`https://eval.cards/help/how-signals-are-computed#${card.anchor}`}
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
                    className={`sig-glyph sig-${card.cssKey} font-mono font-semibold`}
                    style={{ fontSize: 11 }}
                  >
                    {card.glyph}
                  </span>
                  <span
                    className="font-mono uppercase truncate"
                    style={{ fontSize: 9, letterSpacing: "0.1em", color: "var(--fg-subtle)" }}
                  >
                    {card.name}
                  </span>
                </div>
                <div
                  className="mt-1.5 font-mono font-semibold tabular-nums"
                  style={{ fontSize: compact ? 16 : 22, color: "var(--fg)" }}
                >
                  {card.value}
                </div>
                {!compact && (
                  <div
                    className="mt-1 font-mono"
                    style={{ fontSize: 10, color: "var(--fg-muted)", lineHeight: 1.35 }}
                  >
                    {card.detail}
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

export default function EmbedCorpusSignalsPage() {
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
      <EmbedCorpusSignalsInner />
    </Suspense>
  )
}
