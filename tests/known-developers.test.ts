import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { DuckDBConnection } from "@duckdb/node-api"
import { describe, expect, it } from "vitest"

import type { DeveloperListEntry } from "@/lib/backend-artifacts"
import { isOfficialDeveloper, OFFICIAL_DEVELOPER_NAMES } from "@/lib/known-developers"
import { routeIdFromSegments } from "@/lib/utils"

// A developer's name, and which spellings belong to it, are the registry's:
// the snapshot publishes each developer under its registry display name and
// lists the old spellings as that developer's `aliases`. The frontend shows
// the published developer. These read a real warehouse snapshot
// (SNAPSHOT_URL); skipped when none is set.
const SNAPSHOT = (process.env.SNAPSHOT_URL || "").replace(/\/+$/, "")

function publishedDevelopers(): DeveloperListEntry[] {
  const file = fileURLToPath(`${SNAPSHOT}/headline.json`)
  return JSON.parse(readFileSync(file, "utf8")).developers
}

/** The models the snapshot publishes, by developer, as route ids. */
async function modelsByDeveloper() {
  const file = fileURLToPath(`${SNAPSHOT}/models_view.parquet`).replaceAll("'", "''")
  const connection = await DuckDBConnection.create()
  const reader = await connection.runAndReadAll(`SELECT developer, route_id FROM read_parquet('${file}')`)
  const byDeveloper = new Map<string, string[]>()
  for (const [developer, routeId] of reader.getRows() as Array<[string | null, string]>) {
    if (developer == null) continue
    const list = byDeveloper.get(developer) ?? byDeveloper.set(developer, []).get(developer)!
    list.push(routeId)
  }
  return byDeveloper
}

const page = async (address: string) => {
  const backend = await import("@/lib/data-backend")
  return backend.getDeveloperSummaryById(routeIdFromSegments(address.split("/")))
}

describe.skipIf(!SNAPSHOT.startsWith("file://"))("developers as the snapshot publishes them", () => {
  it("lists every published developer once, under its published name", async () => {
    const backend = await import("@/lib/data-backend")
    const listed = await backend.getDeveloperList()
    const key = (d: DeveloperListEntry) => [d.developer, d.route_id, d.model_count]
    expect(listed.map(key).sort()).toEqual(publishedDevelopers().map(key).sort())
  })

  it("opens each developer's page on exactly the models published under its name", async () => {
    const byDeveloper = await modelsByDeveloper()
    const wrong: Array<{ developer: string; listed: number; published: number }> = []
    for (const developer of publishedDevelopers()) {
      const summary = await page(decodeURIComponent(developer.route_id))
      const listed = (summary?.models ?? []).map((m) => m.route_id).sort()
      const published = (byDeveloper.get(developer.developer) ?? []).sort()
      if (summary?.developer !== developer.developer || listed.join("\n") !== published.join("\n")) {
        wrong.push({ developer: developer.developer, listed: listed.length, published: published.length })
      }
    }
    expect(wrong).toEqual([])
  }, 600_000)

  it("opens a developer's page at each of its published aliases", async (ctx) => {
    const developers = publishedDevelopers()
    const routes = new Set(developers.map((d) => decodeURIComponent(d.route_id)))
    const pairs = developers.flatMap((d) => (d.aliases ?? []).map((alias) => ({ alias, developer: d.developer })))
    if (pairs.length === 0) ctx.skip()
    const wrong: Array<{ alias: string; developer: string; opened: string | null }> = []
    for (const { alias, developer } of pairs) {
      // An alias spelled like another developer's address opens that developer.
      if (routes.has(alias)) continue
      const opened = (await page(alias))?.developer ?? null
      if (opened !== developer) wrong.push({ alias, developer, opened })
    }
    expect(wrong).toEqual([])
  }, 600_000)

  it("names each known lab by a published developer name", (ctx) => {
    const developers = publishedDevelopers()
    // A snapshot without aliases predates registry display names: its
    // developers are raw spellings, which the known-labs list does not use.
    if (!developers.some((d) => d.aliases?.length)) ctx.skip()
    const names = new Set(developers.map((d) => d.developer))
    // Labs the registry lists that publish no model: Stanford CRFM is an
    // evaluator (HELM) with no model of its own.
    const labsWithoutModels = new Set(["Stanford CRFM"])
    const unpublished = [...OFFICIAL_DEVELOPER_NAMES].filter((name) => !names.has(name) && !labsWithoutModels.has(name))
    expect(unpublished).toEqual([])
  })
})

describe("known-labs membership", () => {
  it("handles null, undefined, and blank developer names safely without throwing", () => {
    expect(isOfficialDeveloper(null)).toBe(false)
    expect(isOfficialDeveloper(undefined)).toBe(false)
    expect(isOfficialDeveloper("")).toBe(false)
    expect(isOfficialDeveloper("   ")).toBe(false)
  })
})
