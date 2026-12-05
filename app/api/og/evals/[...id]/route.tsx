import { ImageResponse } from "next/og"

import { OgMinimalFrame, OgOrgMark } from "@/app/api/og/_card"
import {
  OG_CONTENT_TYPE,
  OG_PALETTE,
  areaHexForTag,
  distinctLeaderLabels,
  ellipsize,
  formatCategoryLabel,
  formatOgScore,
  headlineFontSize,
  loadOrgLogoDataUri,
  ogImageOptions,
} from "@/app/api/og/_shared"
import { getBenchmarkIndex, getEvalSummaryById, getMergedBenchmarkSummary } from "@/lib/data-backend"
import {
  isAssistedResult,
  isHeadlineResult,
  modelGroupKey,
  type ModelResultForBenchmark,
} from "@/lib/eval-processing"
import { isOfficialDeveloper, normalizeDeveloperName } from "@/lib/known-developers"
import { mergedSummaryToEvalSummary } from "@/lib/merged-adapter"
import { stripDeveloperPrefix } from "@/lib/model-variant-parser"
import { getEvalMetadataById } from "@/lib/view-data"
import { isMergedEvalId, routeIdFromSegments } from "@/lib/utils"

export const runtime = "nodejs"

interface OgLeaderboardEntry {
  id: string
  name: string
  developer: string | null
  logoDataUri: string | null
  scoreLabel: string
  rawScore: number
  fraction: number | null
}

/**
 * Dynamic OpenGraph image for a benchmark page (`/api/og/evals/<id>`).
 * Vals.ai-inspired minimal layout: category kicker, bold benchmark title,
 * and a clean top-3 horizontal score bar leaderboard with lab logos.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string | string[] }> },
) {
  const { id } = await context.params
  const evalId = routeIdFromSegments(id)

  let evalName = "Benchmark"
  let category: string | null = null
  let modelsCount: number | null = null
  let sourcesCount: number | null = null
  let scaleHint: string | null = null
  let lowerIsBetter: boolean | null = null
  const leaders: OgLeaderboardEntry[] = []

  try {
    const [merged, meta, index] = await Promise.all([
      isMergedEvalId(evalId) ? getMergedBenchmarkSummary(evalId).catch(() => null) : Promise.resolve(null),
      getEvalMetadataById(evalId).catch(() => null),
      getBenchmarkIndex().catch(() => null),
    ])

    if (meta?.category) category = meta.category
    if (!category && index?.entries?.length) {
      const targetLower = evalId.toLowerCase()
      const idxEntry = index.entries.find(
        (e) =>
          e.id.toLowerCase() === targetLower ||
          (merged?.benchmark_id && e.id.toLowerCase() === merged.benchmark_id.toLowerCase()),
      )
      if (idxEntry?.category && idxEntry.category !== "general") {
        category = idxEntry.category
      }
    }

    // The leaders are the board's first three ranked models as the page
    // opens: headline readings sorted by score in the metric's direction
    // (ties keep payload order), assisted runs unranked, developers off the
    // known-lab list hidden when known labs are on the board too, and no
    // standings at all when the direction is not stated. A model listed
    // twice (two sources) is drawn once, at its higher row.
    const pickLeaders = (
      results: ModelResultForBenchmark[],
      lowerIsBetter: boolean | null | undefined,
      format: (score: number) => ReturnType<typeof formatOgScore>,
    ) => {
      if (lowerIsBetter == null) return
      const official = (r: ModelResultForBenchmark) => isOfficialDeveloper(r.model_info?.developer ?? "")
      const otherCount = results.filter((r) => !official(r)).length
      const hideOther = otherCount > 0 && otherCount < results.length
      const ranked = results
        .filter(
          (r) =>
            Number.isFinite(r.score) &&
            isHeadlineResult(r) &&
            !isAssistedResult(r.protocol_condition) &&
            (!hideOther || official(r)),
        )
        .sort((a, b) => (lowerIsBetter ? a.score - b.score : b.score - a.score))
      const seen = new Set<string>()
      for (const row of ranked) {
        if (leaders.length >= 3) break
        const key = modelGroupKey(row)
        if (!key || seen.has(key)) continue
        seen.add(key)
        const rawDev = row.model_info?.developer
        const developer = rawDev && rawDev !== "unknown" ? normalizeDeveloperName(rawDev) : null
        const formatted = format(row.score)
        if (!scaleHint && formatted.scaleHint) scaleHint = formatted.scaleHint
        leaders.push({
          id: key,
          name: stripDeveloperPrefix(row.model_info?.name ?? key, rawDev) || key,
          developer,
          logoDataUri: loadOrgLogoDataUri(developer),
          scoreLabel: formatted.label,
          rawScore: row.score,
          fraction: formatted.fraction,
        })
      }
    }

    // The page's title: the benchmark index's name for the benchmark, else
    // the leaderboard's own name.
    const indexName = (benchmarkId: string | null | undefined) =>
      (benchmarkId ? index?.entries.find((e) => e.id === benchmarkId)?.name : null) ?? null

    if (merged) {
      const lb = mergedSummaryToEvalSummary(merged)
      evalName = indexName(merged.benchmark_id) ?? lb.evaluation_name
      modelsCount = lb.models_count ?? null
      sourcesCount = merged.all_sources_count ?? merged.sources_count ?? null
      lowerIsBetter = lb.metric_config.lower_is_better ?? null
      pickLeaders(lb.model_results, lowerIsBetter, (score) =>
        formatOgScore(score, {
          benchmarkId: merged.benchmark_id,
          evaluationId: merged.evaluation_id,
          metricId: merged.preferred_metric_id,
          metricName: merged.preferred_metric_display_name,
          unit: lb.metric_config.unit ?? null,
          minScore: lb.metric_config.min_score,
          maxScore: lb.metric_config.max_score,
        }),
      )
    } else {
      const summary = await getEvalSummaryById(evalId)
      if (summary) {
        evalName = (summary.is_slice ? null : indexName(summary.benchmark_id)) ?? summary.evaluation_name ?? evalName
        category = category ?? summary.derived_tags?.[0] ?? null
        modelsCount = summary.models_count ?? null
        sourcesCount = 1
        lowerIsBetter = summary.metric_config?.lower_is_better ?? null
        pickLeaders(summary.model_results ?? [], lowerIsBetter, (score) =>
          formatOgScore(score, {
            benchmarkId: summary.benchmark_id ?? summary.evaluation_id,
            evaluationId: summary.evaluation_id,
            metricName: summary.metric_names?.[0] ?? summary.metric_config?.evaluation_description,
            unit: summary.metric_config?.unit,
            minScore: summary.metric_config?.min_score,
            maxScore: summary.metric_config?.max_score,
          }),
        )
      }
    }
  } catch {
    // Fall through to generic benchmark card.
  }

  const displayName = ellipsize(evalName, 44)
  const titleSize = headlineFontSize(displayName, 76, 52)
  const categoryLabel = formatCategoryLabel(category)
  const areaHex = areaHexForTag(category)

  // For unbounded scores (e.g. Elo), compute relative bar widths against the top leader.
  const maxRaw = leaders.reduce((m, l) => Math.max(m, Math.abs(l.rawScore)), 0)
  const leaderLabels = distinctLeaderLabels(leaders.map((l) => l.name), 20)
  const metaRight = [
    modelsCount != null ? `${modelsCount.toLocaleString("en-US")} models` : null,
    sourcesCount != null && sourcesCount >= 2 ? `${sourcesCount} sources` : null,
    scaleHint,
    lowerIsBetter === true ? "Lower scores rank higher" : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const response = new ImageResponse(
    (
      <OgMinimalFrame footerRight={metaRight || "eval.cards"}>
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          {/* Quiet category kicker (no pill border) */}
          {categoryLabel && (
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div
                style={{
                  width: "14px",
                  height: "14px",
                  borderRadius: "4px",
                  background: areaHex,
                  display: "flex",
                }}
              />
              <span
                style={{
                  fontFamily: "Geist Mono, monospace",
                  fontSize: "22px",
                  fontWeight: 600,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: OG_PALETTE.muted,
                }}
              >
                {categoryLabel}
              </span>
            </div>
          )}

          {/* Bold benchmark title */}
          <div
            style={{
              fontSize: `${titleSize}px`,
              lineHeight: 1.04,
              letterSpacing: "-0.04em",
              fontWeight: 700,
              color: OG_PALETTE.ink,
              maxWidth: "1060px",
              wordBreak: "break-word",
            }}
          >
            {displayName}
          </div>

          {/* Clean Vals.ai-style top-3 horizontal score bars (no nested boxes) */}
          {leaders.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "20px", paddingTop: "8px" }}>
              {leaders.map((leader, idx) => {
                const frac =
                  leader.fraction != null
                    ? leader.fraction
                    : maxRaw > 0
                      ? Math.abs(leader.rawScore) / maxRaw
                      : 0.5
                const pctWidth = Math.max(6, Math.min(100, Math.round(frac * 100)))
                const isFirst = idx === 0
                return (
                  <div
                    key={leader.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "20px",
                    }}
                  >
                    {/* Model identity column */}
                    <div
                      style={{
                        width: "396px",
                        display: "flex",
                        alignItems: "center",
                        gap: "14px",
                        flexShrink: 0,
                      }}
                    >
                      <OgOrgMark
                        name={leader.developer ?? leader.name}
                        logoDataUri={leader.logoDataUri}
                        size={42}
                      />
                      <span
                        style={{
                          fontSize: "27px",
                          fontWeight: isFirst ? 700 : 600,
                          letterSpacing: "-0.02em",
                          color: isFirst ? OG_PALETTE.ink : OG_PALETTE.inkSoft,
                        }}
                      >
                        {leaderLabels[idx]}
                      </span>
                    </div>

                    {/* Filled score bar track */}
                    <div
                      style={{
                        flex: 1,
                        height: "30px",
                        borderRadius: "8px",
                        background: OG_PALETTE.track,
                        overflow: "hidden",
                        display: "flex",
                      }}
                    >
                      <div
                        style={{
                          width: `${pctWidth}%`,
                          height: "100%",
                          borderRadius: "8px",
                          background: isFirst ? areaHex : OG_PALETTE.accentSoft,
                          opacity: isFirst ? 1 : idx === 1 ? 0.65 : 0.45,
                          display: "flex",
                        }}
                      />
                    </div>

                    {/* Score value */}
                    <div
                      style={{
                        width: "126px",
                        textAlign: "right",
                        fontFamily: "Geist Mono, monospace",
                        fontSize: "31px",
                        fontWeight: 600,
                        letterSpacing: "-0.02em",
                        color: isFirst ? OG_PALETTE.ink : OG_PALETTE.muted,
                        flexShrink: 0,
                        display: "flex",
                        justifyContent: "flex-end",
                      }}
                    >
                      {leader.scoreLabel}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </OgMinimalFrame>
    ),
    ogImageOptions(),
  )
  response.headers.set("content-type", OG_CONTENT_TYPE)
  response.headers.set("cache-control", "public, max-age=3600, s-maxage=86400")
  return response
}
