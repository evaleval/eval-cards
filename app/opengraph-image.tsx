import { ImageResponse } from "next/og"

import { OgMinimalFrame } from "@/app/api/og/_card"
import {
  OG_CONTENT_TYPE,
  OG_PALETTE,
  OG_SIZE,
  loadEvalooDataUri,
  ogImageOptions,
} from "@/app/api/og/_shared"
import { getBenchmarkIndex, getDeveloperList, getModelCardsLite } from "@/lib/data-backend"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const alt = "Evaluation Cards — every reported AI benchmark result, in one place"
export const size = OG_SIZE
export const contentType = OG_CONTENT_TYPE

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise.catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ])
}

export default async function OpenGraphImage() {
  let benchmarksCount: number | null = null
  let modelsCount: number | null = null
  let resultsCount: number | null = null

  try {
    const [index, developers] = await Promise.all([
      withTimeout(getBenchmarkIndex(), 5000),
      withTimeout(getDeveloperList(), 5000),
    ])
    if (index?.entries?.length) {
      benchmarksCount = index.entries.length
    }
    if (developers?.length) {
      let models = 0
      let results = 0
      for (const dev of developers) {
        models += dev.model_count ?? 0
        results += dev.evaluation_count ?? 0
      }
      if (models > 0) modelsCount = models
      if (results > 0) resultsCount = results
    }
    if (modelsCount == null || resultsCount == null) {
      const cards = await withTimeout(getModelCardsLite(), 5000)
      if (cards?.length) {
        modelsCount = modelsCount ?? cards.length
        const totalEvalRows = cards.reduce((acc, c) => acc + (c.evaluations_count ?? 0), 0)
        if (totalEvalRows > 0) resultsCount = resultsCount ?? totalEvalRows
      }
    }
  } catch {
    // Graceful static fallback.
  }

  const evaloo = loadEvalooDataUri()
  const statLine = [
    benchmarksCount != null ? `${benchmarksCount.toLocaleString("en-US")} benchmarks` : null,
    modelsCount != null ? `${modelsCount.toLocaleString("en-US")} models` : null,
    resultsCount != null ? `${resultsCount.toLocaleString("en-US")} results` : null,
  ]
    .filter(Boolean)
    .join("  ·  ")

  const response = new ImageResponse(
    (
      <OgMinimalFrame>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "54px",
          }}
        >
          {evaloo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={evaloo}
              width={248}
              height={332}
              alt=""
              style={{ objectFit: "contain", flexShrink: 0 }}
            />
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
            <div
              style={{
                fontSize: "76px",
                lineHeight: 1.03,
                letterSpacing: "-0.04em",
                fontWeight: 700,
                display: "flex",
                flexDirection: "column",
              }}
            >
              <span>Every reported AI</span>
              <span>benchmark,</span>
              <span style={{ color: OG_PALETTE.accent }}>in one place.</span>
            </div>

            {statLine && (
              <div
                style={{
                  fontFamily: "Geist Mono, monospace",
                  fontSize: "24px",
                  fontWeight: 400,
                  color: OG_PALETTE.muted,
                  letterSpacing: "-0.015em",
                }}
              >
                {statLine}
              </div>
            )}
          </div>
        </div>
      </OgMinimalFrame>
    ),
    ogImageOptions(),
  )
  response.headers.set("content-type", OG_CONTENT_TYPE)
  response.headers.set("cache-control", "public, max-age=3600, s-maxage=86400")
  return response
}
