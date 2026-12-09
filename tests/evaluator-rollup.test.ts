import { describe, expect, it } from "vitest"

import {
  canonicalizeReportingOrg,
  isSingleModelArtifactTitle,
  rollupReportingOrgs,
} from "@/lib/evaluator-rollup"

describe("rollupReportingOrgs canonicalization & single-model artifact filtering", () => {
  const orgMeta = {
    aixamine: { name: "aiXamine", id: "aixamine", url: "https://aixamine.qcri.org" },
    "llm stats": { name: "LLM Stats", id: "llm-stats", logo: "/org-logos/llm-stats.svg" },
    "vals.ai": { name: "Vals.ai", id: "vals-ai" },
    google: { name: "Google", id: "google" },
    "stanford crfm": { name: "Stanford CRFM", id: "stanford-crfm", logo: "/org-logos/stanford-crfm.png" },
    "swiss-ai-initiative": { name: "swiss-ai-initiative", id: "swiss-ai-initiative" },
  }

  it("merges multi-suite aiXamine rows into ONE aiXamine org with logo and drops single-model Fourier GigaSpeechBench", () => {
    const entries = [
      // 3 separate aiXamine suites
      {
        id: "aix-1",
        modelsCount: 115,
        evaluators: ["aiXamine"],
        sources: [{ slug: "aixamine-safety-alignment", name: "aiXamine Safety & Alignment", models: 115, evaluationId: null }],
      },
      {
        id: "aix-2",
        modelsCount: 116,
        evaluators: ["aiXamine"],
        sources: [{ slug: "aixamine-adversarial-robustness", name: "aiXamine Adversarial Robustness", models: 116, evaluationId: null }],
      },
      {
        id: "aix-3",
        modelsCount: 10,
        evaluators: [], // fallback path through source name
        sources: [{ slug: "aixamine-hallucination", name: "aiXamine Hallucination", models: 10, evaluationId: null }],
      },
      // Single-model Oruk / Fourier 2B BF16 GigaSpeechBench splits (maxModels === 1),
      // including one merged benchmark (fleurs) where another org reports 6 models.
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `oruk-split-${i}`,
        modelsCount: 1,
        evaluators: ["Oruk"],
        sources: [
          {
            slug: "oruk-asr-evaluations",
            name: "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, Vertical Domains, Hotword B-WER, Older-Children)",
            models: 1,
            evaluationId: null,
          },
        ],
      })),
      {
        id: "fleurs",
        modelsCount: 6,
        evaluators: ["Oruk", "LLM Stats"],
        sources: [
          {
            slug: "oruk-asr-evaluations",
            name: "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, Vertical Domains, Hotword B-WER, Older-Children)",
            models: 1,
            evaluationId: null,
          },
          { slug: "llm-stats", name: "LLM Stats", models: 6, evaluationId: null },
        ],
      },
      // Epoch AI Benchmarking Hub
      {
        id: "epoch-1",
        modelsCount: 53,
        evaluators: [],
        sources: [{ slug: "epoch-ai-benchmarking", name: "Epoch AI Benchmarking Hub", models: 53, evaluationId: null }],
      },
      // WeatherBench 2 Scorecard
      {
        id: "wb-1",
        modelsCount: 11,
        evaluators: ["Google"],
        sources: [{ slug: "weatherbench2", name: "WeatherBench 2 Scorecard", models: 11, evaluationId: null }],
      },
      // Vals.ai & LLM Stats
      {
        id: "vals-1",
        modelsCount: 120,
        evaluators: ["Vals.ai"],
        sources: [{ slug: "vals-ai", name: "Vals.ai", models: 120, evaluationId: null }],
      },
      {
        id: "llms-1",
        modelsCount: 50,
        evaluators: ["LLM Stats"],
        sources: [{ slug: "llm-stats", name: "LLM Stats", models: 50, evaluationId: null }],
      },
    ]

    const rollup = rollupReportingOrgs(entries, { orgMeta, limit: 8 })
    const names = rollup.topOrgs.map((o) => o.name)

    expect(names).toContain("aiXamine")
    expect(names.filter((x) => x.toLowerCase().includes("aixamine"))).toHaveLength(1)
    expect(names.some((x) => x.toLowerCase().includes("fourier") || x.toLowerCase().includes("gigaspeech"))).toBe(false)
    expect(names).not.toContain("Oruk")

    const aix = rollup.topOrgs.find((o) => o.name === "aiXamine")!
    expect(aix.benchmarks).toBe(3)
    expect(aix.suitesCount).toBe(3)
    expect(aix.logoSrc).toBe("/org-logos/org-aixamine.svg")

    const epoch = rollup.topOrgs.find((o) => o.name === "Epoch AI")!
    expect(epoch.logoSrc).toBe("/org-logos/org-epoch.svg")

    const wb = rollup.topOrgs.find((o) => o.name === "Google Research / WeatherBench 2")!
    expect(wb.logoSrc).toBe("/org-logos/google-research.svg")
    expect(wb.slug).toBe("google")

    const vals = rollup.topOrgs.find((o) => o.name === "Vals.ai")!
    expect(vals.logoSrc).toBe("/org-logos/org-vals.svg")

    const llmStats = rollup.topOrgs.find((o) => o.name === "LLM Stats")!
    expect(llmStats.logoSrc).toBe("/org-logos/llm-stats.svg")
  })

  it("detects raw single-model artifact titles and canonicalizes suite names cleanly", () => {
    expect(
      isSingleModelArtifactTitle(
        "Fourier 2B BF16 GigaSpeechBench — All 20 English Splits (Accents, Vertical Domains, Hotword B-WER, Older-Children)",
      ),
    ).toBe(true)
    expect(isSingleModelArtifactTitle("ResearchGym local evaluation run")).toBe(true)
    expect(isSingleModelArtifactTitle("Epoch AI Benchmarking Hub")).toBe(false)
    expect(canonicalizeReportingOrg("aiXamine Safety & Alignment")?.name).toBe("aiXamine")
    expect(canonicalizeReportingOrg("Epoch AI Benchmarking Hub")?.name).toBe("Epoch AI")
    expect(canonicalizeReportingOrg("WeatherBench 2 Scorecard")?.name).toBe("Google Research / WeatherBench 2")
  })
})
