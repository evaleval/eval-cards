// Sources withheld from the site even though the pinned snapshot still
// carries them.
//
// This is a serving-side stopgap: the durable fix is a snapshot built
// without the source, at which point its entry here is dead weight and
// should be deleted. Until then, removing the source's rows as the
// snapshot is loaded keeps every page consistent, because nothing
// downstream can read a row that is not there.
//
// Keys are `composite_slug` values. EXCLUDED_SOURCES (comma-separated)
// overrides the list; an empty value withholds nothing, which the
// fixture-fidelity tests use to read snapshots exactly as built.
const DEFAULT_EXCLUDED_SOURCES = [
  // Removed upstream in EEE; still present in snapshots built before that.
  "benchpress",
]

export const EXCLUDED_SOURCES: readonly string[] =
  process.env.EXCLUDED_SOURCES != null
    ? process.env.EXCLUDED_SOURCES.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_EXCLUDED_SOURCES

export function isExcludedSource(slug: string | null | undefined): boolean {
  return slug != null && EXCLUDED_SOURCES.includes(slug)
}

// Non-benchmark entries (e.g. private lab-internal evaluations scraped from
// model cards via aggregators) withheld from the site until removed upstream.
const DEFAULT_EXCLUDED_BENCHMARKS = [
  "internal-research-debugging-evaluation",
  "internal-api-instruction-following-hard",
  "meta-internal-coding-bench",
]

export const EXCLUDED_BENCHMARKS: readonly string[] =
  process.env.EXCLUDED_BENCHMARKS != null
    ? process.env.EXCLUDED_BENCHMARKS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : DEFAULT_EXCLUDED_BENCHMARKS

const EXCLUDED_BENCHMARK_SET = new Set(EXCLUDED_BENCHMARKS.map((s) => s.toLowerCase()))

export function isExcludedBenchmark(id: string | null | undefined): boolean {
  if (!id) return false
  const raw = id.trim().toLowerCase()
  if (EXCLUDED_BENCHMARK_SET.has(raw)) return true
  const tail = raw.includes("%2f")
    ? raw.slice(raw.lastIndexOf("%2f") + 3)
    : raw.includes("/")
      ? raw.slice(raw.lastIndexOf("/") + 1)
      : raw
  return EXCLUDED_BENCHMARK_SET.has(tail)
}
