import { ImageResponse } from "next/og"

import { OgMetricPair, OgMinimalFrame, OgOrgMark } from "@/app/api/og/_card"
import {
  OG_AREA_HEX,
  OG_CONTENT_TYPE,
  OG_PALETTE,
  ellipsize,
  formatOgModelName,
  formatOgScore,
  formatParamsChip,
  headlineFontSize,
  loadOrgLogoDataUri,
  ogImageOptions,
} from "@/app/api/og/_shared"
import { areaOf, type AreaId } from "@/lib/benchmark-areas"
import {
  getBenchmarkIndex,
  getModelStandings,
  getModelSummaryById,
} from "@/lib/data-backend"
import { normalizeDeveloperName } from "@/lib/known-developers"
import { resolveMetricScale } from "@/lib/metric-scales"
import { inferMissingDeveloper } from "@/lib/model-display-name"
import { resolveOpenModelParamsBillions } from "@/lib/model-params"
import { routeIdFromSegments } from "@/lib/utils"

export const runtime = "nodejs"

interface OgModelBenchmarkBar {
  id: string
  familyKey: string
  name: string
  area: AreaId
  scoreLabel: string
  fraction: number
  priority: number
}

/**
 * Curated recognizability boosts for widely cited frontier benchmarks so a model's
 * OG card surfaces scores readers immediately know how to interpret.
 */
const FLAGSHIP_BOOST: Readonly<Record<string, number>> = {
  hle: 120,
  "humanitys-last-exam": 120,
  gpqa: 115,
  "gpqa-diamond": 115,
  "swe-bench-verified": 115,
  "swe-bench": 110,
  "mmlu-pro": 108,
  "aime-2026": 108,
  "aime-2025": 106,
  "aime-2024": 98,
  "livecodebench-v6": 105,
  livecodebench: 102,
  "terminalbench-hard": 102,
  "terminal-bench-2.0": 102,
  "terminal-bench": 98,
  "arc-agi-2": 102,
  "arc-agi": 96,
  "tau2-bench": 96,
  "mmmu-pro": 96,
  mmmu: 92,
  frontiermath: 98,
  simpleqa: 94,
  ifbench: 90,
  ifeval: 88,
  osworld: 92,
  scicode: 88,
  "math-500": 84,
  humaneval: 80,
  gsm8k: 72,
  mmlu: 76,
}

/** Telemetry / composite pricing rows that are not capability benchmarks. */
const SKIP_BENCHMARKS = new Set([
  "artificial-analysis-llms",
  "artificial-analysis",
])

function canonicalFamilyKey(id: string, groupKey?: string | null): string {
  const norm = (groupKey || id).toLowerCase().trim()
  if (norm.startsWith("gpqa")) return "gpqa"
  if (norm.startsWith("swe-bench") || norm.startsWith("swebench")) return "swe-bench"
  if (norm.startsWith("aime")) return "aime"
  if (norm.startsWith("livecodebench")) return "livecodebench"
  if (norm.startsWith("terminalbench") || norm.startsWith("terminal-bench")) return "terminal-bench"
  if (norm.startsWith("arc-agi")) return "arc-agi"
  if (norm.startsWith("mmmu")) return "mmmu"
  if (norm.startsWith("mmlu-pro")) return "mmlu-pro"
  if (norm.startsWith("hle")) return "hle"
  return norm
}

function cleanBenchmarkTitle(raw: string, id: string): string {
  const normId = id.toLowerCase()
  if (normId === "hle") return "Humanity's Last Exam"
  if (normId === "gpqa" || normId === "gpqa-diamond") return "GPQA Diamond"
  if (normId === "mmlu-pro") return "MMLU-Pro"
  if (normId === "swe-bench-verified") return "SWE-bench Verified"
  if (normId === "terminalbench-hard") return "Terminal-Bench Hard"
  if (normId === "tau2-bench") return "Tau2-Bench"
  if (normId === "ifbench") return "IFBench"
  return raw.trim()
}

function pickDiverseTopBenchmarks(candidates: OgModelBenchmarkBar[], limit = 3): OgModelBenchmarkBar[] {
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority)
  const picked: OgModelBenchmarkBar[] = []
  const seenFamilies = new Set<string>()
  const seenAreas = new Set<AreaId>()

  // Pass 1: maximize capability area diversity (1 benchmark per area).
  for (const item of sorted) {
    if (picked.length >= limit) break
    if (seenFamilies.has(item.familyKey)) continue
    if (seenAreas.has(item.area)) continue
    seenFamilies.add(item.familyKey)
    seenAreas.add(item.area)
    picked.push(item)
  }

  // Pass 2: fill any remaining slots from highest-priority distinct benchmark families.
  for (const item of sorted) {
    if (picked.length >= limit) break
    if (seenFamilies.has(item.familyKey)) continue
    seenFamilies.add(item.familyKey)
    picked.push(item)
  }

  return picked
}

/**
 * Dynamic OpenGraph image for a model page (`/api/og/models/<id>`).
 * Vals.ai-inspired minimal layout: developer identity kicker, bold model title,
 * and 3 crisp horizontal flagship benchmark score bars across capability areas.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string | string[] }> },
) {
  const { id } = await context.params
  const routeId = routeIdFromSegments(id)

  let modelName = "Model"
  let developer: string | null = null
  let openWeights: boolean | null = null
  let paramsLabel: string | null = null
  let benchmarkCount: number | null = null
  let resultsCount: number | null = null
  let verifiedPct: number | null = null
  let topBars: OgModelBenchmarkBar[] = []

  try {
    const [summary, standings, index] = await Promise.all([
      getModelSummaryById(routeId).catch(() => null),
      getModelStandings().catch(() => null),
      getBenchmarkIndex().catch(() => null),
    ])

    if (summary) {
      const info = summary.model_info
      const rawDev =
        info?.developer && info.developer !== "unknown"
          ? info.developer
          : inferMissingDeveloper(info?.id ?? routeId, info?.name ?? null)
      developer = rawDev ? normalizeDeveloperName(rawDev) : null
      modelName = formatOgModelName(info?.name ?? modelName, {
        modelId: info?.id ?? routeId,
        developer,
      })
      openWeights = info?.open_weights ?? null
      if (openWeights == null && summary.resolution_source === "hf") {
        openWeights = true
      }
      const resolvedParams = resolveOpenModelParamsBillions({
        paramsBillions: info?.additional_details?.params_billions ?? null,
        openWeights,
        modelId: info?.id ?? routeId,
        modelKey: routeId,
        modelName,
        canonicalModelName: info?.name ?? null,
      })
      // Avoid redundant/conflicting param chip when the model name already states size (e.g. "Qwen3.5 27B").
      const nameMentionsParams = /\b\d+(?:\.\d+)?\s*[bBtTmM]\b/.test(modelName)
      paramsLabel = nameMentionsParams ? null : formatParamsChip(resolvedParams)

      const categories = summary.evaluations_by_tag ?? {}
      const seenBench = new Set<string>()
      const seenEvalRows = new Set<string>()
      let total = 0
      let thirdParty = 0

      for (const items of Object.values(categories)) {
        for (const item of items ?? []) {
          const benchKey = item.parent_benchmark_id ?? item.benchmark ?? item.evaluation_id
          if (benchKey) seenBench.add(benchKey)
          const rowKey = `${item.evaluation_id}|${item.benchmark ?? ""}|${item.composite_slug ?? ""}`
          if (!seenEvalRows.has(rowKey)) {
            seenEvalRows.add(rowKey)
            total += 1
            if (item.source_metadata?.evaluator_relationship === "third_party") {
              thirdParty += 1
            }
          }
        }
      }

      benchmarkCount = seenBench.size > 0 ? seenBench.size : total > 0 ? total : null
      resultsCount = summary.total_evaluations ?? (total > 0 ? total : null)
      const provDist = summary.provenance_summary?.source_type_distribution
      const provTotal = summary.provenance_summary?.total_results ?? 0
      if (provDist && provTotal > 0) {
        verifiedPct = Math.round(((provDist.third_party ?? 0) / provTotal) * 100)
      } else if (total > 0) {
        verifiedPct = Math.round((thirdParty / total) * 100)
      }

      // Primary path: pick 3 recognizable, area-diverse flagship benchmarks from canonical standings.
      const candidates: OgModelBenchmarkBar[] = []
      if (standings && index?.entries?.length) {
        let decoded = routeId
        try {
          decoded = decodeURIComponent(routeId)
        } catch {
          // keep raw routeId
        }
        const matchedKey = [info?.id, routeId, decoded, encodeURIComponent(decoded)]
          .filter((k): k is string => Boolean(k))
          .find((k) => standings.has(k))
        const rows = matchedKey ? standings.get(matchedKey) ?? [] : []
        const byId = new Map(index.entries.map((e) => [e.id, e]))

        for (const row of rows) {
          if (SKIP_BENCHMARKS.has(row.benchmark_id)) continue
          if (!Number.isFinite(row.score) || row.score <= 0 || row.score > 1) continue
          const entry = byId.get(row.benchmark_id)
          if (!entry) continue
          if (entry.modelsCount < 5) continue

          const normId = entry.id.toLowerCase()
          const famKey = canonicalFamilyKey(entry.id, entry.group?.key)
          const flagship =
            FLAGSHIP_BOOST[normId] ??
            FLAGSHIP_BOOST[famKey] ??
            0
          const coverageScore = Math.min(45, Math.log10(Math.max(1, entry.modelsCount)) * 18)
          const sourceBonus = entry.sources.length >= 2 ? 12 : 0
          const thirdPartyBonus = row.third_party ? 10 : 0
          const activeBonus = entry.activity === "active" ? 8 : 0
          const standingRatio =
            row.total > 1 ? 1 - (row.rank - 1) / Math.max(1, row.total - 1) : 0.5
          const standingBonus = standingRatio * 18
          // Avoid surfacing a single broken/truncated harness outlier (e.g. 3.3% bottom-quartile)
          // when the model has normal competitive scores on dozens of other flagship benchmarks.
          const outlierPenalty = row.score < 0.08 && standingRatio < 0.25 ? -60 : 0

          // Standings scores are normalized to [0, 1]; convert to 0–100 for 0–100 canonical indices.
          const canonical = resolveMetricScale({
            benchmarkId: entry.id,
            metricName: entry.metric,
            observedScore: row.score,
          })
          const displayVal =
            canonical && canonical.kind === "bounded" && canonical.min === 0 && canonical.max === 100
              ? row.score * 100
              : row.score
          const formatted = formatOgScore(displayVal, {
            benchmarkId: entry.id,
            metricName: entry.metric,
            minScore: 0,
            maxScore: canonical?.max === 100 ? 100 : 1,
          })

          candidates.push({
            id: entry.id,
            familyKey: famKey,
            name: cleanBenchmarkTitle(entry.name, entry.id),
            area: areaOf(entry.category),
            scoreLabel: formatted.label,
            fraction: Math.max(0, Math.min(1, formatted.fraction ?? row.score)),
            priority:
              flagship +
              coverageScore +
              sourceBonus +
              thirdPartyBonus +
              activeBonus +
              standingBonus +
              outlierPenalty,
          })
        }
      }

      topBars = pickDiverseTopBenchmarks(candidates, 3)

      // Fallback path when standings don't cover this model: read bounded scores from summary.
      if (topBars.length === 0) {
        const fallbackCandidates: OgModelBenchmarkBar[] = []
        for (const [tag, items] of Object.entries(categories)) {
          const area = areaOf(tag)
          for (const item of items ?? []) {
            const benchId = (item.parent_benchmark_id ?? item.benchmark ?? item.evaluation_id ?? "").toLowerCase()
            if (!benchId || SKIP_BENCHMARKS.has(benchId)) continue
            const primary = item.evaluation_results?.[0]
            const score = primary?.score_details?.score
            if (score == null || !Number.isFinite(score) || score <= 0) continue
            if (primary?.metric_config?.lower_is_better === true) continue

            const formatted = formatOgScore(score, {
              benchmarkId: benchId,
              evaluationId: item.evaluation_id,
              metricName: primary?.evaluation_name,
              unit: primary?.metric_config?.unit,
              minScore: primary?.metric_config?.min_score,
              maxScore: primary?.metric_config?.max_score,
            })
            if (formatted.fraction == null) continue

            const famKey = canonicalFamilyKey(benchId)
            const flagship = FLAGSHIP_BOOST[benchId] ?? FLAGSHIP_BOOST[famKey] ?? 0
            const tpBonus = item.source_metadata?.evaluator_relationship === "third_party" ? 10 : 0
            const label = cleanBenchmarkTitle(
              item.canonical_display_name ?? item.display_name ?? item.benchmark ?? benchId,
              benchId,
            )
            fallbackCandidates.push({
              id: benchId,
              familyKey: famKey,
              name: label,
              area,
              scoreLabel: formatted.label,
              fraction: formatted.fraction,
              priority: flagship + tpBonus + formatted.fraction * 10,
            })
          }
        }
        topBars = pickDiverseTopBenchmarks(fallbackCandidates, 3)
      }
    }
  } catch {
    // Fall through to generic model card.
  }

  const displayName = ellipsize(modelName, 40)
  const titleSize = headlineFontSize(displayName, topBars.length > 0 ? 80 : 92, 54)
  const logoDataUri = loadOrgLogoDataUri(developer)

  const subtitleParts = [
    developer ?? "Model",
    openWeights === true ? "Open weights" : openWeights === false ? "Closed" : null,
    paramsLabel,
  ].filter(Boolean)

  const footerMeta = [
    benchmarkCount != null
      ? `${benchmarkCount.toLocaleString("en-US")} ${benchmarkCount === 1 ? "benchmark" : "benchmarks"}`
      : null,
    resultsCount != null ? `${resultsCount.toLocaleString("en-US")} results` : null,
    verifiedPct != null ? `${verifiedPct}% third-party` : null,
  ]
    .filter(Boolean)
    .join(" · ")

  const response = new ImageResponse(
    (
      <OgMinimalFrame footerRight={topBars.length > 0 && footerMeta ? footerMeta : "eval.cards"}>
        <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
          {/* Developer identity + inline model metadata */}
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <OgOrgMark name={developer ?? modelName} logoDataUri={logoDataUri} size={56} />
            <div
              style={{
                fontSize: "28px",
                fontWeight: 600,
                color: OG_PALETTE.muted,
                letterSpacing: "-0.015em",
              }}
            >
              {subtitleParts.join("  ·  ")}
            </div>
          </div>

          {/* Dominant bold model name */}
          <div
            style={{
              fontSize: `${titleSize}px`,
              lineHeight: 1.02,
              letterSpacing: "-0.04em",
              fontWeight: 700,
              color: OG_PALETTE.ink,
              maxWidth: "1060px",
              wordBreak: "break-word",
            }}
          >
            {displayName}
          </div>

          {/* Clean Vals.ai-style flagship benchmark score bars (twin sibling to benchmark OG card) */}
          {topBars.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "20px", paddingTop: "8px" }}>
              {topBars.map((bar) => {
                const pctWidth = Math.max(6, Math.min(100, Math.round(bar.fraction * 100)))
                const color = OG_AREA_HEX[bar.area]
                return (
                  <div
                    key={bar.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "20px",
                    }}
                  >
                    {/* Area dot + benchmark name */}
                    <div
                      style={{
                        width: "396px",
                        display: "flex",
                        alignItems: "center",
                        gap: "14px",
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: "14px",
                          height: "14px",
                          borderRadius: "4px",
                          background: color,
                          flexShrink: 0,
                          display: "flex",
                        }}
                      />
                      <span
                        style={{
                          fontSize: "28px",
                          fontWeight: 600,
                          letterSpacing: "-0.02em",
                          color: OG_PALETTE.ink,
                        }}
                      >
                        {ellipsize(bar.name, 22)}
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
                          background: color,
                          display: "flex",
                        }}
                      />
                    </div>

                    {/* Canonical score value */}
                    <div
                      style={{
                        width: "126px",
                        textAlign: "right",
                        fontFamily: "Geist Mono, monospace",
                        fontSize: "31px",
                        fontWeight: 600,
                        letterSpacing: "-0.02em",
                        color: OG_PALETTE.ink,
                        flexShrink: 0,
                        display: "flex",
                        justifyContent: "flex-end",
                      }}
                    >
                      {bar.scoreLabel}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "flex-end", gap: "44px", paddingTop: "8px" }}>
              {benchmarkCount != null && (
                <OgMetricPair
                  value={benchmarkCount.toLocaleString("en-US")}
                  label={benchmarkCount === 1 ? "benchmark" : "benchmarks"}
                />
              )}
              {resultsCount != null && (
                <OgMetricPair value={resultsCount.toLocaleString("en-US")} label="results" />
              )}
              {verifiedPct != null && (
                <OgMetricPair value={`${verifiedPct}%`} label="third-party" accent />
              )}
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
