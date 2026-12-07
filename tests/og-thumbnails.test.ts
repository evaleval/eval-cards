import { describe, expect, it } from "vitest"

import { distinctLeaderLabels, formatOgScore, sanitizeSvgForSatori } from "@/app/api/og/_shared"

describe("OG thumbnail shared helpers", () => {
  it("sanitizes SVGs for Satori and rejects unsupported constructs", () => {
    const simple = sanitizeSvgForSatori(
      '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>',
    )
    expect(simple).toContain('width="24"')
    expect(simple).toContain('height="24"')
    expect(simple).toContain("#14161B")
    expect(simple).not.toContain("currentColor")

    expect(sanitizeSvgForSatori("<svg><style>.a{fill:red}</style><rect/></svg>")).toBeNull()
    expect(sanitizeSvgForSatori("<svg><filter id='f'/><rect/></svg>")).toBeNull()
    expect(sanitizeSvgForSatori("<svg><foreignObject/></svg>")).toBeNull()
  })

  it("formats canonical bounded and unbounded scores accurately", () => {
    const hle = formatOgScore(0.743, {
      benchmarkId: "hle",
      metricId: "accuracy",
      unit: "percent",
    })
    expect(hle.label).toBe("74.3%")
    expect(hle.fraction).toBeCloseTo(0.743, 3)

    const aa = formatOgScore(64.9, {
      benchmarkId: "artificial-analysis-intelligence-index",
      metricId: "score",
    })
    expect(aa.label).toBe("64.9")
    expect(aa.fraction).toBeCloseTo(0.649, 3)
    expect(aa.scaleHint).toContain("0–100")

    const mt = formatOgScore(9.12, {
      benchmarkId: "mt-bench",
      metricId: "score",
    })
    expect(mt.label).toContain("9.12")
    expect(mt.fraction).toBeGreaterThan(0.85)
    expect(mt.fraction).toBeLessThan(1)

    const elo = formatOgScore(1412, {
      benchmarkId: "lmarena-text",
      metricId: "elo",
    })
    expect(elo.label).toContain("1,412")
    expect(elo.fraction).toBeNull()
  })

  it("keeps leader names that differ after the cut distinguishable", () => {
    const names = [
      "Mistral Large 3 675B Instruct 2512",
      "Mistral Large 3 675B Instruct 2512 NVFP4",
      "Claude Fable 5.2",
    ]
    const labels = distinctLeaderLabels(names, 20)
    expect(new Set(labels).size).toBe(3)
    expect(labels[2]).toBe("Claude Fable 5.2")
    expect(distinctLeaderLabels(["claude-fable-5.2-w-tools", "Claude Fable 5.2"], 20)).toEqual([
      "claude-fable-5.2-w-…",
      "Claude Fable 5.2",
    ])
  })
})
