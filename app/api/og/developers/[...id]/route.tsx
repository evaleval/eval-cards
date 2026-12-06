import { ImageResponse } from "next/og"

import { OgMetricPair, OgMinimalFrame, OgOrgMark } from "@/app/api/og/_card"
import {
  OG_CONTENT_TYPE,
  OG_PALETTE,
  ellipsize,
  headlineFontSize,
  loadOrgLogoDataUri,
  ogImageOptions,
} from "@/app/api/og/_shared"
import { getDeveloperSummaryById } from "@/lib/data-backend"
import { routeIdFromSegments } from "@/lib/utils"

export const runtime = "nodejs"

/**
 * Dynamic OpenGraph image for a developer page (`/api/og/developers/<id>`).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string | string[] }> },
) {
  const { id } = await context.params
  const routeId = routeIdFromSegments(id)

  let developerName = "Developer"
  let modelCount: number | null = null
  let evaluationCount: number | null = null

  try {
    // The developer page's header: its name, its model list and the sum
    // of those models' results. An id the page cannot resolve gets the
    // generic card.
    const summary = await getDeveloperSummaryById(routeId).catch(() => null)
    if (summary) {
      developerName = summary.developer || developerName
      modelCount = summary.models.length
      evaluationCount = summary.models.reduce((sum, m) => sum + (m.evaluations_count ?? 0), 0)
    }
  } catch {
    // Fall through to generic developer card.
  }

  const displayName = ellipsize(developerName, 36)
  const titleSize = headlineFontSize(displayName, 96, 58)
  const logoDataUri = loadOrgLogoDataUri(developerName) ?? loadOrgLogoDataUri(routeId)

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
              Developer
            </span>

            <div
              style={{
                fontSize: `${titleSize}px`,
                lineHeight: 1.02,
                letterSpacing: "-0.04em",
                fontWeight: 700,
                color: OG_PALETTE.ink,
                maxWidth: "760px",
                wordBreak: "break-word",
              }}
            >
              {displayName}
            </div>

            <div style={{ display: "flex", alignItems: "flex-end", gap: "44px", paddingTop: "8px" }}>
              {modelCount != null && (
                <OgMetricPair
                  value={modelCount.toLocaleString("en-US")}
                  label={modelCount === 1 ? "model" : "models"}
                />
              )}
              {evaluationCount != null && (
                <OgMetricPair
                  value={evaluationCount.toLocaleString("en-US")}
                  label="results"
                  accent
                />
              )}
            </div>
          </div>

          {/* Right prominent developer emblem */}
          <OgOrgMark name={developerName} logoDataUri={logoDataUri} size={252} />
        </div>
      </OgMinimalFrame>
    ),
    ogImageOptions(),
  )
  response.headers.set("content-type", OG_CONTENT_TYPE)
  response.headers.set("cache-control", "public, max-age=3600, s-maxage=86400")
  return response
}
