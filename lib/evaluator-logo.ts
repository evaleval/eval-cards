/**
 * Org-logo helpers for the evaluator page.
 *
 * Logos + homepage URLs are sourced from the registry (canonical_orgs) and
 * delivered to the frontend via the organizations.json sidecar — see
 * lib/dashboard-data-client.fetchOrganizations(). The evaluator page looks an
 * org up by normalizeOrgKey(name); the mark is rendered through <OrgLogo/>,
 * which auto-squares + auto-sizes any aspect ratio and falls back to the
 * name-derived monogram when the registry has no logo for the org.
 */

/**
 * Monogram initials for the logo-less fallback. Drops common org-suffix noise
 * ("AI", "Institute", "Inc"…), takes the first letter of up to two significant
 * words, and falls back to the first two characters for single-word names.
 */
const STOP_WORDS = new Set([
  "ai",
  "the",
  "of",
  "for",
  "and",
  "institute",
  "inc",
  "labs",
  "lab",
  "research",
])

export function monogramFor(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
  const significant = words.filter((w) => !STOP_WORDS.has(w.toLowerCase()))
  const pool = significant.length > 0 ? significant : words
  if (pool.length === 0) return "?"
  if (pool.length === 1) {
    return pool[0].slice(0, 2).toUpperCase()
  }
  return (pool[0][0] + pool[1][0]).toUpperCase()
}

/**
 * Deterministic warm hue for a monogram tile, derived from the name so the
 * same org always gets the same colour. Tuned to sit quietly against the warm
 * neutral palette (low saturation, mid lightness).
 */
export function monogramHue(name: string): number {
  let h = 0
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) % 360
  }
  return h
}

import { labLogoSrc } from "@/lib/lab-logos"

/**
 * Normalise an org/evaluator name to the key used by the organizations.json
 * sidecar. MUST stay in sync with the pipeline's `_normalize_org_key`
 * (eval_cards_backend_pipeline/.../sidecars.py) so the frontend's lookup keys
 * match the producer's. The evaluator page uses this to find an org's homepage
 * URL + logo from the sidecar map.
 */
export function normalizeOrgKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ")
}

/**
 * Resolve an evaluator/organization's brand mark path. Prefers the registry
 * `organizations.json` sidecar logo when present, and falls back to the local
 * `public/org-logos/` registry (`labLogoSrc`) when the sidecar omits `logo`
 * (e.g. OpenAI, Google, ByteDance, Scale, Vals.ai, Allen Institute for AI).
 */
export function resolveOrgLogoSrc(
  name: string | null | undefined,
  orgMeta?: Record<string, { logo?: string }>,
): string | null {
  if (!name) return null
  const registryLogo = orgMeta?.[normalizeOrgKey(name)]?.logo?.trim()
  if (registryLogo) return registryLogo
  return labLogoSrc(name)
}

/**
 * The organisations a joint evaluator name stands for ("Equistamp / CeSIA"),
 * each with its own mark, so the name can be shown as two marked names
 * instead of one monogram. Null when the name is treated as one
 * organisation: it has a mark of its own, it has no " / " separator, or one
 * of its parts has no mark (a slash can also be part of a single name).
 */
export function jointEvaluatorParts(
  name: string | null | undefined,
  orgMeta?: Record<string, { logo?: string }>,
): Array<{ name: string; logoSrc: string }> | null {
  if (!name || resolveOrgLogoSrc(name, orgMeta)) return null
  const parts = name
    .split(" / ")
    .map((part) => part.trim())
    .filter(Boolean)
  if (parts.length < 2) return null
  const resolved: Array<{ name: string; logoSrc: string }> = []
  for (const part of parts) {
    const logoSrc = resolveOrgLogoSrc(part, orgMeta)
    if (!logoSrc) return null
    resolved.push({ name: part, logoSrc })
  }
  return resolved
}
