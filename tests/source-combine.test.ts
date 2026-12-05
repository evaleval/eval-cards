import { describe, expect, it } from "vitest"
import {
  DEFAULT_SOURCE_COMBINE,
  formatSourceCombine,
  formatSourceSelection,
  isOnCanonicalScale,
  parseSourceCombine,
  parseSourceSelection,
} from "@/lib/source-combine"

describe("merged page source state in the URL", () => {
  it("defaults to one row per source and keeps the default out of the URL", () => {
    expect(DEFAULT_SOURCE_COMBINE).toBe("separate")
    expect(parseSourceCombine(null)).toBe("separate")
    expect(parseSourceCombine("average")).toBe("separate")
    expect(formatSourceCombine("separate")).toBeNull()
  })

  it("round-trips a combine rule", () => {
    for (const mode of ["best", "mean"] as const) {
      expect(parseSourceCombine(formatSourceCombine(mode))).toBe(mode)
    }
  })

  it("round-trips a source set, dropping unknown slugs", () => {
    const known = ["llm-stats", "paperswithcode", "epoch-ai-benchmarking"]
    const value = formatSourceSelection(["llm-stats", "epoch-ai-benchmarking"])
    expect(value).toBe("llm-stats,epoch-ai-benchmarking")
    expect(parseSourceSelection(value, known)).toEqual(["llm-stats", "epoch-ai-benchmarking"])
    expect(parseSourceSelection("llm-stats,gone", known)).toEqual(["llm-stats"])
    expect(parseSourceSelection(known.join(","), known)).toEqual([])
    expect(formatSourceSelection([])).toBeNull()
  })
})

describe("isOnCanonicalScale", () => {
  it("accepts only readings the backend placed on the registry scale", () => {
    for (const c of ["none", "div100", "mul100", "curated", "mixed"]) expect(isOnCanonicalScale(c)).toBe(true)
    for (const c of ["no_bounds", "flagged", null, undefined]) expect(isOnCanonicalScale(c)).toBe(false)
  })
})
