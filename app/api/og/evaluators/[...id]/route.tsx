import { ImageResponse } from "next/og"

import { OgMetricPair, OgMinimalFrame, OgOrgMark, OgVerifiedCheck } from "@/app/api/og/_card"
import {
  OG_CONTENT_TYPE,
  OG_PALETTE,
  ellipsize,
  headlineFontSize,
  loadOrgLogoDataUri,
  ogImageOptions,
} from "@/app/api/og/_shared"
import { getEvaluatorModelCount, getEvaluatorSummaryBySlug } from "@/lib/data-backend"
import { routeIdFromSegments } from "@/lib/utils"

export const runtime = "nodejs"

/**
 * Dynamic OpenGraph image for an evaluator (reporting-org) page.
 * Preserves 404 when the slug does not resolve to an organization.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string | string[] }> },
) {
  const { id } = await context.params
  const slug = routeIdFromSegments(id)

  let evaluatorName = "Evaluator"
  let evalCount: number | null = null
  let modelsCount: number | null = null
  let isVerified = false
  let resolved = true

  try {
    const summary = await getEvaluatorSummaryBySlug(slug)
    if (summary) {
      evaluatorName = summary.name ?? evaluatorName
      evalCount = summary.evalCount ?? null
      modelsCount = await getEvaluatorModelCount(summary.evalIds)
      isVerified = summary.isVerified === true
    } else {
      resolved = false
    }
  } catch {
    // Keep generic card on transient read failure.
  }

  if (!resolved) {
    return new Response("Evaluator not found", { status: 404 })
  }

  const displayName = ellipsize(evaluatorName, 34)
  const titleSize = headlineFontSize(displayName, 88, 56)
  const logoDataUri = loadOrgLogoDataUri(evaluatorName) ?? loadOrgLogoDataUri(slug)

  const response = new ImageResponse(
    (
      <OgMinimalFrame>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "48px",
          }}
        >
          {/* Left editorial column */}
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "26px" }}>
            <span
              style={{
                fontFamily: "Geist Mono, monospace",
                fontSize: "23px",
                fontWeight: 600,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: OG_PALETTE.muted,
              }}
            >
              Evaluator
            </span>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "18px",
                maxWidth: "760px",
              }}
            >
              <div
                style={{
                  fontSize: `${titleSize}px`,
                  lineHeight: 1.04,
                  letterSpacing: "-0.04em",
                  fontWeight: 700,
                  color: OG_PALETTE.ink,
                  wordBreak: "break-word",
                }}
              >
                {displayName}
              </div>
              {isVerified && <OgVerifiedCheck size={48} />}
            </div>

            <div style={{ display: "flex", alignItems: "flex-end", gap: "44px", paddingTop: "8px" }}>
              {evalCount != null && (
                <OgMetricPair
                  value={evalCount.toLocaleString("en-US")}
                  label={evalCount === 1 ? "eval" : "evals"}
                />
              )}
              {modelsCount != null && (
                <OgMetricPair
                  value={modelsCount.toLocaleString("en-US")}
                  label={modelsCount === 1 ? "model" : "models"}
                  accent
                />
              )}
            </div>
          </div>

          {/* Right prominent evaluator emblem */}
          <OgOrgMark name={evaluatorName} logoDataUri={logoDataUri} size={252} />
        </div>
      </OgMinimalFrame>
    ),
    ogImageOptions(),
  )
  response.headers.set("content-type", OG_CONTENT_TYPE)
  response.headers.set("cache-control", "public, max-age=3600, s-maxage=86400")
  return response
}
