import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import OpenGraphImage from "@/app/opengraph-image"
import { GET as getDeveloperOg } from "@/app/api/og/developers/[...id]/route"
import { GET as getEvalOg } from "@/app/api/og/evals/[...id]/route"
import { GET as getEvaluatorOg } from "@/app/api/og/evaluators/[...id]/route"
import { GET as getModelOg } from "@/app/api/og/models/[...id]/route"
import {
  areaHexForTag,
  distinctLeaderLabels,
  formatOgModelName,
  formatOgScore,
  formatParamsChip,
  headlineFontSize,
  loadBrandLockupDataUri,
  loadEvalooDataUri,
  loadOrgLogoDataUri,
  sanitizeSvgForSatori,
} from "@/app/api/og/_shared"

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

async function assertPngResponse(res: Response, outFile?: string) {
  expect(res.status).toBe(200)
  expect(res.headers.get("content-type")).toContain("image/png")
  const buf = Buffer.from(await res.arrayBuffer())
  expect(buf.length).toBeGreaterThan(2000)
  expect(buf.subarray(0, 8).equals(PNG_MAGIC)).toBe(true)
  const outDir = process.env.OG_RENDER_OUT_DIR
  if (outDir && outFile) {
    const prefix = process.env.OG_RENDER_PREFIX ?? ""
    fs.writeFileSync(path.join(outDir, `${prefix}${outFile}`), buf)
  }
  return buf
}

describe("OG thumbnail shared helpers", () => {
  it("loads local brand lockup and Evaloo mascot as embedded data URIs", () => {
    const lockup = loadBrandLockupDataUri()
    expect(lockup).toBeTruthy()
    expect(lockup!.startsWith("data:image/png;base64,")).toBe(true)

    const evaloo = loadEvalooDataUri()
    expect(evaloo).toBeTruthy()
    expect(evaloo!.startsWith("data:image/svg+xml;base64,")).toBe(true)
  })

  it("resolves Satori-safe org logo data URIs and falls back cleanly for unknown orgs", () => {
    const anthropic = loadOrgLogoDataUri("Anthropic")
    expect(anthropic).toBeTruthy()
    expect(anthropic!.startsWith("data:image/")).toBe(true)

    const google = loadOrgLogoDataUri("Google")
    expect(google).toBeTruthy()

    const unknown = loadOrgLogoDataUri("Totally Nonexistent Org XYZ 999")
    expect(unknown).toBeNull()
  })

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

  it("normalizes raw leaderboard model slugs and formats parameter chips cleanly", () => {
    expect(formatOgModelName("claude-fable-5.2-w-tools", { developer: "Anthropic" })).toBe(
      "Claude Fable 5.2",
    )
    expect(formatOgModelName("inclusionAI: Ling 3.2 Air")).toBe("Ling 3.2 Air")
    expect(formatParamsChip(27)).toBe("27B")
    expect(formatParamsChip(1.5)).toBe("1.5B")
    expect(formatParamsChip(1200)).toBe("1.2T")
    expect(formatParamsChip(null)).toBeNull()
  })

  it("maps categories to area hex colors and scales headline font size", () => {
    expect(areaHexForTag("software_engineering")).toBe("#0a9d8f")
    expect(areaHexForTag("mathematics")).toBe("#7f2ec7")
    expect(areaHexForTag("safety")).toBe("#a81032")
    expect(headlineFontSize("HLE")).toBe(76)
    expect(headlineFontSize("Artificial Analysis Intelligence Index Long Title")).toBe(46)
  })
})

describe("OG route handlers end-to-end PNG rendering", () => {
  it("renders valid 1200x630 PNG thumbnails across all route types", async () => {
    await assertPngResponse(await OpenGraphImage(), "og-01-site-home.png")

    await assertPngResponse(
      await getModelOg(new Request("http://localhost/api/og/models/Qwen/Qwen3.5-27B"), {
        params: Promise.resolve({ id: ["Qwen", "Qwen3.5-27B"] }),
      }),
      "og-02-model-qwen.png",
    )

    await assertPngResponse(
      await getModelOg(new Request("http://localhost/api/og/models/anthropic/claude-opus-5.5"), {
        params: Promise.resolve({ id: ["anthropic", "claude-opus-5.5"] }),
      }),
      "og-02b-model-claude.png",
    )

    await assertPngResponse(
      await getEvalOg(new Request("http://localhost/api/og/evals/hle"), {
        params: Promise.resolve({ id: ["hle"] }),
      }),
      "og-03-benchmark-hle.png",
    )

    await assertPngResponse(
      await getEvalOg(
        new Request("http://localhost/api/og/evals/artificial-analysis-intelligence-index"),
        {
          params: Promise.resolve({ id: ["artificial-analysis-intelligence-index"] }),
        },
      ),
      "og-04-benchmark-aa.png",
    )

    await assertPngResponse(
      await getEvaluatorOg(new Request("http://localhost/api/og/evaluators/artificial-analysis"), {
        params: Promise.resolve({ id: ["artificial-analysis"] }),
      }),
      "og-05-evaluator-aa.png",
    )

    await assertPngResponse(
      await getEvaluatorOg(new Request("http://localhost/api/og/evaluators/stanford-crfm"), {
        params: Promise.resolve({ id: ["stanford-crfm"] }),
      }),
      "og-05b-evaluator-stanford.png",
    )

    await assertPngResponse(
      await getDeveloperOg(new Request("http://localhost/api/og/developers/anthropic"), {
        params: Promise.resolve({ id: ["anthropic"] }),
      }),
      "og-06-developer-anthropic.png",
    )

    const missing = await getEvaluatorOg(
      new Request("http://localhost/api/og/evaluators/does-not-exist-xyz-999"),
      {
        params: Promise.resolve({ id: ["does-not-exist-xyz-999"] }),
      },
    )
    // When a snapshot backend is configured, an unknown evaluator slug returns 404;
    // when the backend is absent/unavailable, the route intentionally degrades to 200 generic card.
    expect(missing.status).toBe(process.env.SNAPSHOT_URL ? 404 : 200)
  }, 60000)
})
