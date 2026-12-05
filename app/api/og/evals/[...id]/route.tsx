import { ImageResponse } from "next/og"

import { OgMinimalFrame, OgOrgMark } from "@/app/api/og/_card"
import {
  OG_CONTENT_TYPE,
  OG_PALETTE,
  areaHexForTag,
  baseModelDedupeKey,
  ellipsize,
  formatCategoryLabel,
  formatOgModelName,
  formatOgScore,
  headlineFontSize,
  loadOrgLogoDataUri,
  ogImageOptions,
} from "@/app/api/og/_shared"
import { getBenchmarkIndex, getEvalSummaryById, getMergedBenchmarkSummary } from "@/lib/data-backend"
import { normalizeDeveloperName } from "@/lib/known-developers"
import { getEvalMetadataById } from "@/lib/view-data"
import { isMergedEvalId, routeIdFromSegments } from "@/lib/utils"

export const runtime = "nodejs"

interface OgLeaderboardEntry {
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

    if (merged) {
      evalName = merged.display_name
      modelsCount = merged.models_count ?? meta?.modelsCount ?? null
      sourcesCount = merged.all_sources_count ?? merged.sources_count ?? null

      const lowerIsBetter = merged.selected_lower_is_better === true
      const sorted = [...(merged.results ?? [])]
        .filter((r) => {
          const sortVal = r.score_canonical ?? r.score
          return sortVal != null && Number.isFinite(sortVal)
        })
        .sort((a, b) => {
          const va = (a.score_canonical ?? a.score) as number
          const vb = (b.score_canonical ?? b.score) as number
          return lowerIsBetter ? va - vb : vb - va
        })

      const seenBase = new Set<string>()
      for (const row of sorted) {
        if (leaders.length >= 3) break
        const rawDev = row.model_info?.developer
        const developer = rawDev && rawDev !== "unknown" ? normalizeDeveloperName(rawDev) : null
        const rawName = row.model_info?.name ?? row.model_key ?? ""
        if (!rawName) continue
        const dedupeKey = baseModelDedupeKey(rawName, developer)
        if (seenBase.has(dedupeKey)) continue
        seenBase.add(dedupeKey)

        const val = (row.score ?? row.score_canonical) as number
        const formatted = formatOgScore(val, {
          benchmarkId: merged.benchmark_id,
          evaluationId: merged.evaluation_id,
          metricId: merged.preferred_metric_id,
          metricName: merged.preferred_metric_display_name,
          unit: null,
        })
        if (!scaleHint && formatted.scaleHint) scaleHint = formatted.scaleHint
        const cleanName = formatOgModelName(rawName, {
          modelId: row.model_key ?? row.model_route_id ?? null,
          developer,
        })
        leaders.push({
          name: cleanName,
          developer,
          logoDataUri: loadOrgLogoDataUri(developer),
          scoreLabel: formatted.label,
          rawScore: val,
          fraction: formatted.fraction,
        })
      }
    } else {
      const summary = await getEvalSummaryById(evalId)
      if (summary) {
        evalName =
          summary.canonical_display_name ??
          summary.evaluation_name ??
          summary.composite_display_name ??
          evalName
        category = category ?? summary.derived_tags?.[0] ?? null
        modelsCount = summary.models_count ?? null
        sourcesCount = 1

        const lowerIsBetter = summary.metric_config?.lower_is_better === true
        const sorted = [...(summary.model_results ?? [])]
          .filter((r) => Number.isFinite(r.score))
          .sort((a, b) => (lowerIsBetter ? a.score - b.score : b.score - a.score))

        const seenBase = new Set<string>()
        for (const row of sorted) {
          if (leaders.length >= 3) break
          const rawDev = row.model_info?.developer
          const developer = rawDev && rawDev !== "unknown" ? normalizeDeveloperName(rawDev) : null
          const rawName = row.model_info?.name ?? ""
          if (!rawName) continue
          const dedupeKey = baseModelDedupeKey(rawName, developer)
          if (seenBase.has(dedupeKey)) continue
          seenBase.add(dedupeKey)

          const formatted = formatOgScore(row.score, {
            benchmarkId: summary.benchmark_id ?? summary.evaluation_id,
            evaluationId: summary.evaluation_id,
            metricName: summary.metric_names?.[0] ?? summary.metric_config?.evaluation_description,
            unit: summary.metric_config?.unit,
            minScore: summary.metric_config?.min_score,
            maxScore: summary.metric_config?.max_score,
          })
          if (!scaleHint && formatted.scaleHint) scaleHint = formatted.scaleHint
          const cleanName = formatOgModelName(rawName, {
            modelId: row.model_info?.id ?? null,
            developer,
          })
          leaders.push({
            name: cleanName,
            developer,
            logoDataUri: loadOrgLogoDataUri(developer),
            scoreLabel: formatted.label,
            rawScore: row.score,
            fraction: formatted.fraction,
          })
        }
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
  const metaRight = [
    modelsCount != null ? `${modelsCount.toLocaleString("en-US")} models` : null,
    sourcesCount != null && sourcesCount >= 2 ? `${sourcesCount} sources` : null,
    scaleHint,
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
                    key={`${leader.name}-${idx}`}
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
                        {ellipsize(leader.name, 20)}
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
