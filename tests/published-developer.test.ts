import { fileURLToPath } from "node:url"
import { DuckDBConnection } from "@duckdb/node-api"
import type { ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

// A model's developer comes from the registry through the snapshot. Each
// surface shows the developer the snapshot publishes for the model, and the
// OG card names the same developer as the model page. These read every model
// of a real warehouse snapshot (SNAPSHOT_URL); skipped when none is set.
const SNAPSHOT = (process.env.SNAPSHOT_URL || "").replace(/\/+$/, "")

const og = vi.hoisted(() => ({ rendered: [] as unknown[] }))
vi.mock("next/og", () => ({
  ImageResponse: class extends Response {
    constructor(element: unknown) {
      super("png", { headers: { "content-type": "image/png" } })
      og.rendered.push(element)
    }
  },
}))

/** Every model the snapshot publishes, with its published developer. */
async function publishedModels(): Promise<Array<{ routeId: string; developer: string | null }>> {
  const file = fileURLToPath(`${SNAPSHOT}/models_view.parquet`).replaceAll("'", "''")
  const connection = await DuckDBConnection.create()
  const reader = await connection.runAndReadAll(
    `SELECT route_id, developer FROM read_parquet('${file}') ORDER BY route_id`,
  )
  return (reader.getRows() as Array<[string, string | null]>).map(([routeId, developer]) => ({
    routeId,
    developer: developer || null,
  }))
}

/** The OG card's kicker: the developer (or "Model"), then open weights and size, joined by " · ". */
function ogKicker(element: unknown): string {
  const markup = renderToStaticMarkup(element as ReactElement)
  const kicker = markup.match(/letter-spacing:-0\.015em">([^<]*)</)
  if (!kicker) throw new Error("no kicker in the OG card")
  const text = kicker[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
  return text.split("  ·  ")[0]
}

const tally = (rows: Array<{ surface: string }>) =>
  rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.surface]: (acc[r.surface] ?? 0) + 1 }), {})

describe.skipIf(!SNAPSHOT.startsWith("file://"))("a model's developer as the snapshot publishes it", () => {
  it("shows no developer the snapshot does not publish for the model", async () => {
    const backend = await import("@/lib/data-backend")
    const { getModelMetadataById } = await import("@/lib/view-data")
    const models = await publishedModels()
    const cards = new Map((await backend.getModelCards()).map((c) => [c.route_id, c.developer ?? null]))
    const lite = new Map((await backend.getModelCardsLite()).map((c) => [c.route_id, c.developer ?? null]))
    const missing: Array<{ routeId: string; surface: string }> = []
    const wrong: Array<{ routeId: string; surface: string; published: string | null; shows: string | null }> = []
    const check = (routeId: string, surface: string, published: string | null, found: boolean, shows: string | null | undefined) => {
      if (!found) missing.push({ routeId, surface })
      else if ((shows ?? null) !== published) wrong.push({ routeId, surface, published, shows: shows ?? null })
    }
    for (const { routeId, developer } of models) {
      check(routeId, "model card", developer, cards.has(routeId), cards.get(routeId))
      check(routeId, "model card (lite)", developer, lite.has(routeId), lite.get(routeId))
      const summary = await backend.getModelSummaryById(routeId)
      check(routeId, "model page", developer, summary != null, summary?.model_info.developer)
      const metadata = await getModelMetadataById(routeId)
      check(routeId, "page title", developer, metadata != null, metadata?.developer)
    }
    expect({ missing: tally(missing), examples: missing.slice(0, 10) }).toEqual({ missing: {}, examples: [] })
    expect({ wrong: tally(wrong), examples: wrong.slice(0, 10) }).toEqual({ wrong: {}, examples: [] })
  }, 3_600_000)

  it("names the model page's developer on every model's OG card", async () => {
    const backend = await import("@/lib/data-backend")
    const { GET } = await import("@/app/api/og/models/[...id]/route")
    const models = await publishedModels()
    const wrong: Array<{ routeId: string; surface: string; page: string | null; card: string }> = []
    for (const { routeId } of models) {
      // The model page header prints model_info.developer, trimmed; the OG
      // card prints "Model" where it has no developer.
      const summary = await backend.getModelSummaryById(routeId)
      if (!summary) {
        wrong.push({ routeId, surface: "model page missing", page: null, card: "" })
        continue
      }
      const page = summary.model_info.developer?.trim() || null
      og.rendered.length = 0
      await GET(new Request("http://localhost/"), { params: Promise.resolve({ id: decodeURIComponent(routeId).split("/") }) })
      const card = ogKicker(og.rendered[0])
      if (card !== (page ?? "Model")) wrong.push({ routeId, surface: "OG card", page, card })
    }
    expect({ models: models.length, wrong: wrong.length, examples: wrong.slice(0, 10) }).toEqual({
      models: models.length,
      wrong: 0,
      examples: [],
    })
  }, 3_600_000)
})
