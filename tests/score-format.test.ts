import { describe, expect, it } from "vitest"
import {
  columnShowsAsPercent,
  formatMetricScore,
  formatUncertaintySubline,
  scoreRangeLabel,
  scoresAreFractions,
} from "@/lib/score-format"

describe("scoresAreFractions", () => {
  it("accepts the closed range and ignores missing scores", () => {
    expect(scoresAreFractions([0, 1, 0.5, null, undefined, Number.NaN])).toBe(true)
  })

  it("rejects a set as soon as one score is not a fraction", () => {
    // paperswithcode/livebench: published as "proportion", scored on 0–100,
    // with one row that happens to be below 1.
    expect(scoresAreFractions([79.6, 76.4, 0.546])).toBe(false)
    expect(scoresAreFractions([0.2, -0.01])).toBe(false)
  })

  it("does not convert a metric with no scores", () => {
    expect(scoresAreFractions([])).toBe(false)
    expect(scoresAreFractions([null, undefined])).toBe(false)
  })
})

describe("columnShowsAsPercent", () => {
  it("holds a proportion column to the strict fraction test", () => {
    expect(columnShowsAsPercent("proportion", [0.1, 0.9])).toBe(true)
    // 1.2 passes the looser percent-column test but is not a fraction.
    expect(columnShowsAsPercent("proportion", [0.1, 1.2])).toBe(false)
    expect(columnShowsAsPercent("percent", [0.1, 1.2])).toBe(true)
  })

  it("leaves a percent column already on 0–100 unscaled, and other units alone", () => {
    expect(columnShowsAsPercent("percent", [12, 0.4])).toBe(false)
    expect(columnShowsAsPercent("points", [0.1, 0.9])).toBe(false)
    expect(columnShowsAsPercent(null, [0.1, 0.9])).toBe(false)
  })
})

describe("formatMetricScore with a proportion unit", () => {
  it("never multiplies a value that is not a fraction", () => {
    expect(formatMetricScore(79.6, "proportion")).toBe("79.60")
    expect(formatMetricScore(0.796, "proportion")).toBe("79.6%")
  })

  it("keeps the published number when the column is not shown as percentages", () => {
    expect(formatMetricScore(0.546, "proportion", { scaleFractionToPercent: false })).toBe("0.55")
  })

  it("converts an interval bound that dips below zero along with the rest", () => {
    expect(
      formatUncertaintySubline(
        { confidence_interval: { lower: -0.012, upper: 0.034 } },
        "proportion",
        true,
      ),
    ).toBe("[-1.2%, 3.4%]")
  })
})

describe("scoreRangeLabel", () => {
  it("states the published bounds in the unit the scores are shown in", () => {
    expect(scoreRangeLabel({ min: 0, max: 4, scores: [1.5, 3.9], asPercent: false })).toBe("0–4")
    expect(scoreRangeLabel({ min: 0, max: 1, scores: [0.2, 0.9], asPercent: true })).toBe("0–100%")
    expect(scoreRangeLabel({ min: 0, max: 1, scores: [0.2, 0.9], asPercent: false })).toBe("0–1")
    expect(
      scoreRangeLabel({ min: 0, max: 100, scores: [12, 88], asPercent: false, unit: "percent" }),
    ).toBe("0–100%")
  })

  it("spells out a range that starts below zero", () => {
    expect(scoreRangeLabel({ min: -100, max: 100, scores: [2.7, 52.8], asPercent: false })).toBe(
      "-100 to 100",
    )
  })

  it("says nothing when the page's scores contradict the published bounds", () => {
    // A default 0–1 range beside scores in the tens.
    expect(scoreRangeLabel({ min: 0, max: 1, scores: [79.6, 0.5], asPercent: false })).toBeNull()
    expect(scoreRangeLabel({ min: 1, max: 10, scores: [0.4], asPercent: false })).toBeNull()
  })

  it("says nothing for missing, empty or inverted bounds", () => {
    expect(scoreRangeLabel({ min: null, max: 1, scores: [0.5], asPercent: false })).toBeNull()
    expect(scoreRangeLabel({ min: 1, max: 1, scores: [1], asPercent: false })).toBeNull()
    expect(scoreRangeLabel({ min: 5, max: 1, scores: [], asPercent: false })).toBeNull()
    expect(
      scoreRangeLabel({ min: 0, max: Number.POSITIVE_INFINITY, scores: [3], asPercent: false }),
    ).toBeNull()
  })

  it("does not scale bounds that are already beyond a fraction", () => {
    // Fraction-valued scores under a 0–100 range: scaling would print 0–10000%.
    expect(scoreRangeLabel({ min: 0, max: 100, scores: [0.2, 0.9], asPercent: true })).toBeNull()
  })

  it("still states the bounds when no score is available to check them", () => {
    expect(scoreRangeLabel({ min: 1, max: 5, scores: [null], asPercent: false })).toBe("1–5")
  })
})
