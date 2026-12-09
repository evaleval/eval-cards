/**
 * How many leading whole words every split name shares.
 *
 * Splits of one benchmark usually repeat its name ("big bench hard boolean
 * expressions", "big bench hard causal judgement"), so the part that tells
 * them apart comes last. The count lets a list set the shared words back
 * and lead with the rest. It never removes anything: 0 for a single name,
 * and a name made only of the shared words keeps them all.
 */
export function sharedLeadingWordCount(names: string[]): number {
  if (names.length < 2) return 0
  const words = names.map((name) => name.trim().split(/\s+/))
  const shortest = Math.min(...words.map((w) => w.length))
  let count = 0
  while (count < shortest && words.every((w) => w[count].toLowerCase() === words[0][count].toLowerCase())) {
    count += 1
  }
  return count
}

/** A split name cut into the words it shares with its siblings and the rest. */
export function splitSharedPrefix(name: string, sharedWords: number): { shared: string; rest: string } {
  const words = name.trim().split(/\s+/)
  if (sharedWords <= 0 || words.length <= sharedWords) return { shared: "", rest: name.trim() }
  return { shared: words.slice(0, sharedWords).join(" "), rest: words.slice(sharedWords).join(" ") }
}

const SLICE_UPPER_TOKENS = new Set([
  "aita",
  "yta",
  "nta",
  "oeq",
  "ss",
  "qa",
  "mc",
  "mcq",
  "ai",
  "llm",
  "api",
  "en",
  "es",
  "fr",
  "de",
  "hi",
  "zh",
  "ar",
  "pt",
  "ru",
  "ja",
  "ko",
  "it",
  "nl",
  "pl",
  "tr",
])

const SLICE_SPECIAL_TOKENS: Record<string, string> = {
  na: "N/A",
  "n/a": "N/A",
  cot: "CoT",
}

const SLICE_MINOR_WORDS = new Set(["of", "in", "to", "for", "and", "or", "on", "with", "by"])

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Format a subtask slice label for pill/header display:
 *  1. Strip a redundant leading benchmark slug/name prefix when a non-empty
 *     slice remainder follows ("persusafety high" -> "high",
 *     "relationship-seeking na" -> "na").
 *  2. Leave labels that already contain uppercase letters untouched
 *     ("Prior Sets (0.5 weight)", "Medicine (MD)").
 *  3. Humanise raw lowercase slice identifiers cleanly ("high" -> "High",
 *     "na" -> "N/A", "cot" -> "CoT", "aita yta" -> "AITA YTA").
 */
export function formatSubtaskSliceLabel(
  raw: string,
  benchmarkContext: ReadonlyArray<string | null | undefined> = [],
): string {
  const trimmed = raw.trim()
  if (!trimmed) return trimmed

  const prefixes = new Set<string>()
  for (const candidate of benchmarkContext) {
    const c = candidate?.trim()
    if (!c) continue
    prefixes.add(c)
    prefixes.add(c.replace(/[-_]+/g, " "))
    prefixes.add(c.replace(/\s+/g, "-"))
  }

  let text = trimmed
  const orderedPrefixes = [...prefixes].sort((a, b) => b.length - a.length)
  for (const prefix of orderedPrefixes) {
    const re = new RegExp(`^${escapeRegExp(prefix)}[\\s._:/-]+(.+)$`, "i")
    const match = re.exec(text)
    if (match?.[1]?.trim()) {
      text = match[1].trim()
      break
    }
  }

  if (/[A-Z]/.test(text)) {
    return text
  }

  const tokens = text.split(/[\s_-]+/).filter(Boolean)
  if (tokens.length === 0) return text

  return tokens
    .map((tok, idx) => {
      const lower = tok.toLowerCase()
      if (SLICE_SPECIAL_TOKENS[lower]) return SLICE_SPECIAL_TOKENS[lower]
      if (SLICE_UPPER_TOKENS.has(lower)) return lower.toUpperCase()
      if (idx > 0 && SLICE_MINOR_WORDS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(" ")
}
