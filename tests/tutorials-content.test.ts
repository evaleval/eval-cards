import fs from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { getTutorialSlugs, readTutorial } from "@/lib/tutorials"

const SCREENSHOTS_DIR = path.join(process.cwd(), "public", "tutorials", "screenshots")
const slugs = getTutorialSlugs()
const rendered = new Map(slugs.map((slug) => [slug, readTutorial(slug)]))

describe("guides and docs under /help", () => {
  it.each(slugs)("%s has every screenshot it names", (slug) => {
    const source = rendered.get(slug)
    expect(source).not.toBeNull()
    expect(source!.match(/\(placeholder:[^)]+\)/g) ?? []).toEqual([])
  })

  it.each(slugs)("%s links only to guides and pages that exist", (slug) => {
    const targets = [...rendered.get(slug)!.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1])
    const guideLinks = targets.filter((t) => t.endsWith(".md")).map((t) => t.replace(/\.md$/, ""))
    expect(guideLinks.filter((t) => !slugs.includes(t))).toEqual([])
    // /help has no index page and /feedback is a redirect: link the About section.
    expect(targets.filter((t) => /^\/(help|feedback)(#|$)/.test(t))).toEqual([])
  })

  it("has no screenshot that no guide uses", () => {
    const all = [...rendered.values()].join("\n")
    const unused = fs.readdirSync(SCREENSHOTS_DIR).filter((file) => !all.includes(`/tutorials/screenshots/${file}#`))
    expect(unused).toEqual([])
  })

  it("gives each signal the section its home-page tile links to", () => {
    const ids = [...rendered.get("how-signals-are-computed")!.matchAll(/^## (.+)$/gm)].map((m) =>
      m[1].toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    )
    expect(ids).toEqual(
      expect.arrayContaining(["reproducibility", "saturation", "provenance", "reporting-completeness", "comparability"]),
    )
  })
})
