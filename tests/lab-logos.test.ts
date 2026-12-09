import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { monogramFor, normalizeOrgKey, resolveOrgLogoSrc } from "@/lib/evaluator-logo"
import { OFFICIAL_DEVELOPER_NAMES } from "@/lib/known-developers"
import { labLogoSrc, LOGO_FILES } from "@/lib/lab-logos"

const ROOT = process.cwd()
const ORG_LOGOS_DIR = join(ROOT, "public", "org-logos")

describe("organization & lab logo registry", () => {
  it("maps every LOGO_FILES entry to an existing non-empty file under public/org-logos/", () => {
    const missing: string[] = []
    for (const [key, file] of Object.entries(LOGO_FILES)) {
      const fullPath = join(ORG_LOGOS_DIR, file)
      if (!existsSync(fullPath) || statSync(fullPath).size === 0) {
        missing.push(`${key} -> ${file}`)
      }
    }
    expect(missing).toEqual([])
  })

  it("ensures every SVG in public/org-logos/ has an explicit viewBox and valid vector geometry", () => {
    const svgFiles = readdirSync(ORG_LOGOS_DIR).filter((f) => f.endsWith(".svg"))
    expect(svgFiles.length).toBeGreaterThan(40)

    const invalid: string[] = []
    for (const file of svgFiles) {
      const content = readFileSync(join(ORG_LOGOS_DIR, file), "utf8")
      if (!/<svg\b/i.test(content) || !/<\/svg>/i.test(content)) {
        invalid.push(`${file}: missing <svg> wrapper`)
        continue
      }
      if (!/\bviewBox="[^"]+"/i.test(content)) {
        invalid.push(`${file}: missing viewBox`)
      }
      if (!/<(path|circle|rect|ellipse|polygon|line)\b/i.test(content)) {
        invalid.push(`${file}: no vector geometry elements`)
      }
    }
    expect(invalid).toEqual([])
  })

  it("covers 100% of OFFICIAL_DEVELOPER_NAMES with an on-disk logo asset", () => {
    const missing: string[] = []
    for (const dev of OFFICIAL_DEVELOPER_NAMES) {
      const src = labLogoSrc(dev)
      if (!src) {
        missing.push(dev)
        continue
      }
      const fullPath = join(ROOT, "public", src.replace(/^\/+/, ""))
      if (!existsSync(fullPath)) {
        missing.push(`${dev} -> ${src} (missing on disk)`)
      }
    }
    expect(missing).toEqual([])
  })

  it("matches case-insensitively with collapsed whitespace and avoids partial-substring false matches", () => {
    expect(labLogoSrc("  Google   DeepMind ")).toBe("/org-logos/google-deepmind.svg")
    expect(labLogoSrc("Google-Research")).toBe("/org-logos/google-research.svg")
    expect(labLogoSrc("X-AI")).toBe("/org-logos/lh-xai.svg")
    expect(labLogoSrc(null)).toBeNull()
    expect(labLogoSrc("")).toBeNull()
    expect(labLogoSrc("Metaculus")).toBeNull()
    expect(labLogoSrc("Googleplex")).toBeNull()
    expect(labLogoSrc("OpenAI-clone")).toBeNull()
    expect(labLogoSrc("jaspionjader")).toBeNull()
  })

  it("resolves evaluator logos by preferring registry metadata and falling back to labLogoSrc", () => {
    const orgMeta = {
      [normalizeOrgKey("Writer")]: { logo: "/org-logos/writer.svg" },
      [normalizeOrgKey("OpenAI")]: {},
      [normalizeOrgKey("Unknown Evaluation Collective")]: {},
    }

    // Registry logo wins when present (preserves full wordmark on EvaluatorLetterhead)
    expect(resolveOrgLogoSrc("Writer", orgMeta)).toBe("/org-logos/writer.svg")
    // Falls back to local logo registry when organizations.json omits `logo`
    expect(resolveOrgLogoSrc("OpenAI", orgMeta)).toBe("/org-logos/lh-openai.svg")
    // Unknown org with no canonical logo falls back cleanly to null (-> monogram)
    expect(resolveOrgLogoSrc("Unknown Evaluation Collective", orgMeta)).toBeNull()
    expect(monogramFor("Unknown Evaluation Collective")).toBe("UE")
  })
})
