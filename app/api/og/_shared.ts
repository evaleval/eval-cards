import fs from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"

import { areaOf, type AreaId } from "@/lib/benchmark-areas"
import { monogramFor, monogramHue, resolveOrgLogoSrc } from "@/lib/evaluator-logo"
import { labLogoSrc } from "@/lib/lab-logos"
import {
  formatBoundedScaleScore,
  normalizeScoreToUnit,
  resolveMetricScale,
  type MetricScaleQuery,
} from "@/lib/metric-scales"
import { cleanModelDisplayName } from "@/lib/model-display-name"
import { formatNormalizedLeaderboardName, parseModelVariant } from "@/lib/model-variant-parser"

export const OG_SIZE = { width: 1200, height: 630 } as const
export const OG_CONTENT_TYPE = "image/png"

/**
 * EvalEval editorial palette (light specimen) for 1200x630 OpenGraph cards.
 */
export const OG_PALETTE = {
  bg: "#F7F6F2",
  surface: "#FFFFFF",
  track: "#E7E4DC",
  ink: "#14161B",
  inkSoft: "#2E323C",
  muted: "#5C606B",
  subtle: "#7E828D",
  border: "#E2DFD7",
  accent: "#2A82C4",
  accentSoft: "#4B9AD4",
} as const

/** Exact light-mode `--area-*` hex tokens from `app/globals.css`. */
export const OG_AREA_HEX: Readonly<Record<AreaId, string>> = {
  knowledge: "#0f8cbc",
  safety: "#a81032",
  reasoning: "#7f2ec7",
  code: "#0a9d8f",
  agents: "#4b7018",
  multimodal: "#bb2da8",
  work: "#c87c33",
  other: "#8a8882",
}

const PUBLIC_DIR = path.join(process.cwd(), "public")
const nodeRequire = createRequire(import.meta.url)

export interface OgFontSpec {
  name: string
  data: Buffer
  weight: 400 | 500 | 600 | 700
  style: "normal"
}

let cachedFonts: OgFontSpec[] | undefined
let cachedBrandLockup: string | null | undefined
let cachedEvaloo: string | null | undefined
const orgLogoCache = new Map<string, string | null>()

function tryLoadFont(relPath: string): Buffer | null {
  try {
    const direct = path.join(process.cwd(), "node_modules", relPath)
    if (fs.existsSync(direct)) return fs.readFileSync(direct)
    const resolved = nodeRequire.resolve(relPath)
    return fs.readFileSync(resolved)
  } catch {
    return null
  }
}

/**
 * Load bundled Geist Sans (400/600/700) and Geist Mono (400/600) from
 * `node_modules/geist` once and cache in memory. Works identically on
 * macOS and Linux (HF Spaces) with zero external network calls.
 */
export function loadOgFonts(): OgFontSpec[] {
  if (cachedFonts !== undefined) return cachedFonts
  const specs: Array<{ name: string; file: string; weight: 400 | 500 | 600 | 700 }> = [
    { name: "Geist", file: "geist/dist/fonts/geist-sans/Geist-Regular.ttf", weight: 400 },
    { name: "Geist", file: "geist/dist/fonts/geist-sans/Geist-SemiBold.ttf", weight: 600 },
    { name: "Geist", file: "geist/dist/fonts/geist-sans/Geist-Bold.ttf", weight: 700 },
    { name: "Geist Mono", file: "geist/dist/fonts/geist-mono/GeistMono-Regular.ttf", weight: 400 },
    { name: "Geist Mono", file: "geist/dist/fonts/geist-mono/GeistMono-SemiBold.ttf", weight: 600 },
  ]
  const loaded: OgFontSpec[] = []
  for (const s of specs) {
    const data = tryLoadFont(s.file)
    if (data) {
      loaded.push({ name: s.name, data, weight: s.weight, style: "normal" })
    }
  }
  cachedFonts = loaded
  return loaded
}

export function ogImageOptions() {
  const fonts = loadOgFonts()
  return fonts.length > 0 ? { ...OG_SIZE, fonts } : { ...OG_SIZE }
}

function readPublicFile(relPath: string): Buffer | null {
  try {
    const clean = relPath.replace(/^\/+/, "")
    const resolved = path.resolve(PUBLIC_DIR, clean)
    if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return null
    if (!fs.existsSync(resolved)) return null
    return fs.readFileSync(resolved)
  } catch {
    return null
  }
}

/** Official transparent Eval Cards horizontal lockup as embedded PNG data URI. */
export function loadBrandLockupDataUri(): string | null {
  if (cachedBrandLockup !== undefined) return cachedBrandLockup
  const bytes = readPublicFile("branding/evalcards-logo-light.png")
  cachedBrandLockup = bytes ? `data:image/png;base64,${bytes.toString("base64")}` : null
  return cachedBrandLockup
}

/** Pure-vector transparent Evaloo mascot as embedded SVG data URI. */
export function loadEvalooDataUri(): string | null {
  if (cachedEvaloo !== undefined) return cachedEvaloo
  const bytes = readPublicFile("branding/evalcards-avatar.svg")
  cachedEvaloo = bytes ? `data:image/svg+xml;base64,${bytes.toString("base64")}` : null
  return cachedEvaloo
}

/**
 * Sanitize an SVG string so Satori (`next/og`) renders it reliably:
 * - Reject unsupported constructs (`<style>`, `<foreignObject>`, `<filter>`, `<script>`, `<image>`, `<text>`).
 * - Replace `currentColor` with EvalEval ink `#14161B`.
 * - Strip harmless Figma whole-canvas `<clipPath>` wrappers.
 * - Ensure explicit `width` and `height` attributes derived from `viewBox`.
 */
export function sanitizeSvgForSatori(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith("<svg") && !trimmed.includes("<svg")) return null
  if (/<(style|foreignObject|filter|script|image|text)\b|@import/i.test(trimmed)) {
    return null
  }
  if (/url\(#/i.test(trimmed) && !/<clipPath\b/i.test(trimmed)) {
    return null
  }

  let svg = trimmed.replace(/currentColor/g, OG_PALETTE.ink)
  if (/<clipPath\b/i.test(svg) && !/<(linearGradient|radialGradient|mask|pattern)\b/i.test(svg)) {
    svg = svg
      .replace(/\s+clip-path\s*=\s*["']url\(#[^"']+\)["']/gi, "")
      .replace(/<defs>[\s\S]*?<\/defs>/gi, "")
  }
  const openTagMatch = svg.match(/<svg\b[^>]*>/i)
  if (!openTagMatch) return null
  const openTag = openTagMatch[0]

  const hasWidth = /\bwidth\s*=/i.test(openTag)
  const hasHeight = /\bheight\s*=/i.test(openTag)
  if (!hasWidth || !hasHeight) {
    const vbMatch = openTag.match(
      /\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i,
    )
    const w = vbMatch ? Math.max(1, Math.round(Number(vbMatch[1]))) : 24
    const h = vbMatch ? Math.max(1, Math.round(Number(vbMatch[2]))) : 24
    const extra = `${hasWidth ? "" : ` width="${w}"`}${hasHeight ? "" : ` height="${h}"`}`
    svg = svg.replace(openTag, openTag.replace(/<svg\b/i, `<svg${extra}`))
  }

  return svg
}

/** Load a developer/evaluator logo from `public/org-logos/` as a Satori-safe data URI. */
export function loadOrgLogoDataUri(orgName: string | null | undefined): string | null {
  const trimmed = orgName?.trim()
  if (!trimmed) return null
  const cacheKey = trimmed.toLowerCase()
  if (orgLogoCache.has(cacheKey)) return orgLogoCache.get(cacheKey) ?? null

  const relSrc = labLogoSrc(trimmed) ?? resolveOrgLogoSrc(trimmed)
  if (!relSrc || !relSrc.startsWith("/")) {
    orgLogoCache.set(cacheKey, null)
    return null
  }

  const bytes = readPublicFile(relSrc)
  if (!bytes) {
    orgLogoCache.set(cacheKey, null)
    return null
  }

  let dataUri: string | null = null
  if (relSrc.endsWith(".png")) {
    dataUri = `data:image/png;base64,${bytes.toString("base64")}`
  } else if (relSrc.endsWith(".svg")) {
    const clean = sanitizeSvgForSatori(bytes.toString("utf8"))
    if (clean) {
      dataUri = `data:image/svg+xml;base64,${Buffer.from(clean, "utf8").toString("base64")}`
    }
  }

  orgLogoCache.set(cacheKey, dataUri)
  return dataUri
}

export function orgMonogramStyle(name: string): {
  letters: string
  bg: string
  ink: string
  border: string
} {
  const hue = monogramHue(name)
  return {
    letters: monogramFor(name),
    bg: `hsl(${hue}, 38%, 93%)`,
    ink: `hsl(${hue}, 48%, 28%)`,
    border: `hsl(${hue}, 32%, 82%)`,
  }
}

export function areaHexForTag(tag: string | null | undefined): string {
  if (!tag) return OG_PALETTE.accent
  const key = tag
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
  const direct = areaOf(key)
  if (direct !== "other") return OG_AREA_HEX[direct]
  if (/code|software|program/.test(key)) return OG_AREA_HEX.code
  if (/agent|tool|computer|os/.test(key)) return OG_AREA_HEX.agents
  if (/math|reason|logic|commonsense/.test(key)) return OG_AREA_HEX.reasoning
  if (/safe|robust|halluc|align|red_team/.test(key)) return OG_AREA_HEX.safety
  if (/vision|image|audio|video|speech|multimodal/.test(key)) return OG_AREA_HEX.multimodal
  if (/finan|law|legal|med|health|work|prof/.test(key)) return OG_AREA_HEX.work
  if (/know|science|lang|lingu|human|qa|read/.test(key)) return OG_AREA_HEX.knowledge
  return OG_PALETTE.accent
}

export function formatCategoryLabel(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  const spaced = raw.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function resolveBrandLogoUrl(request: Request): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "")
  const origin = fromEnv || new URL(request.url).origin
  return `${origin}/logo-square.png`
}

export function ellipsize(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 1).trimEnd()}…`
}

export function headlineFontSize(text: string, maxPx = 76, minPx = 46): number {
  const len = text.length
  if (len <= 18) return maxPx
  if (len <= 28) return Math.max(minPx, maxPx - 10)
  if (len <= 40) return Math.max(minPx, maxPx - 20)
  return minPx
}

export function formatOgModelName(
  rawName: string | null | undefined,
  opts?: { modelId?: string | null; developer?: string | null },
): string {
  if (!rawName?.trim()) return "Model"
  const normalized = formatNormalizedLeaderboardName(
    rawName,
    opts?.developer ?? null,
    opts?.modelId ?? null,
  )
  return cleanModelDisplayName(normalized, opts?.developer ?? null)
}

export function baseModelDedupeKey(rawName: string, developer?: string | null): string {
  const clean = formatOgModelName(rawName, { developer })
  const parsed = parseModelVariant(clean, developer ?? null)
  const stripped = (parsed.baseDisplayName || clean)
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:x?high|max|medium|low|minimal)\s*(?:effort|thinking|reasoning)?\b/gi, "")
    .replace(/\b(?:non[-\s]?reasoning|reasoning|thinking|non[-\s]?thinking|with\s+tools|no\s+tools|adaptive|default|fallback)\b/gi, "")
    .trim()
  const base = (stripped || clean).toLowerCase().replace(/[^a-z0-9]+/g, "")
  return base || rawName.toLowerCase()
}

/** Shortened leader names that stay distinct: when two different names
 *  would read the same after the cut, keep both ends of each name, and
 *  if that still collides show them whole. */
export function distinctLeaderLabels(names: string[], max: number): string[] {
  const half = Math.floor((max - 1) / 2)
  const ends = (n: string) => (n.length <= max ? n : `${n.slice(0, half).trimEnd()}…${n.slice(-half).trimStart()}`)
  const distinct = (labels: string[]) =>
    labels.every((l, i) => labels.every((m, j) => l !== m || names[i] === names[j]))
  for (const shorten of [(n: string) => ellipsize(n, max), ends]) {
    const labels = names.map(shorten)
    if (distinct(labels)) return labels
  }
  return names
}

export interface FormattedOgScore {
  label: string
  fraction: number | null
  scaleHint: string | null
}

export function formatOgScore(
  value: number,
  query: MetricScaleQuery & { minScore?: number | null; maxScore?: number | null },
): FormattedOgScore {
  const canonical = resolveMetricScale({ ...query, observedScore: query.observedScore ?? value })

  if (canonical) {
    if (canonical.kind === "unbounded") {
      const formatted =
        Math.abs(value) >= 100
          ? Math.round(value).toLocaleString("en-US")
          : Number(value.toFixed(2)).toString()
      const suffix =
        canonical.unit && !/score|points|index/i.test(canonical.unit) ? ` ${canonical.unit}` : ""
      return {
        label: `${formatted}${suffix}`,
        fraction: null,
        scaleHint: canonical.unit ? `${canonical.unit}` : "Unbounded",
      }
    }

    const scaledValue =
      canonical.displayStyle === "percent" &&
      canonical.min === 0 &&
      canonical.max === 100 &&
      value > 0 &&
      value <= 1
        ? value * 100
        : value

    const label = formatBoundedScaleScore(scaledValue, canonical)
    const unitFrac = normalizeScoreToUnit(scaledValue, {
      min: canonical.min,
      max: canonical.max,
      kind: "bounded",
    })
    const scaleHint =
      canonical.displayStyle === "percent"
        ? "0–100%"
        : canonical.min != null && canonical.max != null
          ? `${canonical.min}–${canonical.max}`
          : null
    return {
      label,
      fraction: unitFrac != null ? Math.max(0, Math.min(1, unitFrac)) : null,
      scaleHint,
    }
  }

  const min = query.minScore
  const max = query.maxScore
  const unit = query.unit ?? null
  const isPercentish = !unit || /percent|proportion|accuracy|score|pass@|exact|f1|%/i.test(unit)

  if (min != null && max != null && max > min) {
    const frac = Math.max(0, Math.min(1, (value - min) / (max - min)))
    if (min === 0 && max === 1 && isPercentish) {
      return { label: `${(value * 100).toFixed(1)}%`, fraction: frac, scaleHint: "0–100%" }
    }
    if (min === 0 && max === 100 && isPercentish) {
      return { label: `${value.toFixed(1)}%`, fraction: frac, scaleHint: "0–100%" }
    }
    return {
      label: `${Number(value.toFixed(2))}`,
      fraction: frac,
      scaleHint: `${min}–${max}`,
    }
  }

  if (isPercentish && value >= 0 && value <= 1) {
    return { label: `${(value * 100).toFixed(1)}%`, fraction: value, scaleHint: "0–100%" }
  }
  if (isPercentish && value > 1 && value <= 100) {
    return { label: `${value.toFixed(1)}%`, fraction: value / 100, scaleHint: "0–100%" }
  }
  return {
    label: Number(value.toFixed(2)).toLocaleString("en-US"),
    fraction: null,
    scaleHint: unit ?? null,
  }
}

export function formatParamsChip(paramsB: number | null | undefined): string | null {
  if (paramsB == null || !Number.isFinite(paramsB) || paramsB <= 0) return null
  if (paramsB >= 1000) return `${(paramsB / 1000).toFixed(1).replace(/\.0$/, "")}T`
  if (paramsB >= 10) return `${Math.round(paramsB)}B`
  return `${Number(paramsB.toFixed(1))}B`
}
