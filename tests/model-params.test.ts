import { describe, expect, it } from "vitest"
import {
  CURATED_OPEN_MODEL_PARAMS_BILLIONS,
  parseParamsBillionsFromName,
  resolveOpenModelParamsBillions,
} from "@/lib/model-params"

describe("parseParamsBillionsFromName", () => {
  it("parses unambiguous dense, MoE total, decimal, and underscore-delimited sizes", () => {
    expect(parseParamsBillionsFromName("Gemma 3 27B")).toBe(27)
    expect(parseParamsBillionsFromName("Qwen3.5-35B-A3B")).toBe(35)
    expect(parseParamsBillionsFromName("Qwen3-235B-A22B-Instruct")).toBe(235)
    expect(parseParamsBillionsFromName("DeepSeek-R1-671B")).toBe(671)
    expect(parseParamsBillionsFromName("Llama-3.1-70B-Instruct")).toBe(70)
    expect(parseParamsBillionsFromName("Llama-3-8B")).toBe(8)
    expect(parseParamsBillionsFromName("Qwen2.5-1.5B-Instruct")).toBe(1.5)
    expect(parseParamsBillionsFromName("Qwen2.5-0.5B")).toBe(0.5)
    expect(parseParamsBillionsFromName("Meta-Llama-3.1-405B")).toBe(405)
    expect(parseParamsBillionsFromName("Qwen3-30B-A3B")).toBe(30)
    expect(parseParamsBillionsFromName("Muse-Spark-Open-816B-A42B")).toBe(816)
    expect(parseParamsBillionsFromName("cognitivecomputations/dolphin-mistral-24b-venice-edition")).toBe(24)
    expect(parseParamsBillionsFromName("weqweasdas/hh_rlhf_rm_open_llama_3b")).toBe(3)
    expect(parseParamsBillionsFromName("pankajmathur/orca_mini_v9_2_14B")).toBe(14)
    expect(parseParamsBillionsFromName("internlm/internlm2-1_8b")).toBe(1.8)
    expect(parseParamsBillionsFromName("google/mt5-small-300M")).toBe(0.3)
    expect(parseParamsBillionsFromName("Mistral-Large-1.05T")).toBe(1050)
  })

  it("uses documented Mixtral MoE totals for 8x7B and 8x22B", () => {
    expect(parseParamsBillionsFromName("Mixtral 8x7B Instruct")).toBe(46.7)
    expect(parseParamsBillionsFromName("mistralai/mixtral-8x7b")).toBe(46.7)
    expect(parseParamsBillionsFromName("Mixtral 8x22B V0.1")).toBe(140.62)
    expect(parseParamsBillionsFromName("microsoft/WizardLM-2-8x22B")).toBe(140.62)
  })

  it("rejects active-only MoE tags, quant/context tags, versions, and closed model names", () => {
    expect(parseParamsBillionsFromName("Kimi-VL-A3B-Instruct")).toBeNull()
    expect(parseParamsBillionsFromName("Model-A22B-Instruct")).toBeNull()
    expect(parseParamsBillionsFromName("GPT-4o")).toBeNull()
    expect(parseParamsBillionsFromName("Claude 4 Sonnet")).toBeNull()
    expect(parseParamsBillionsFromName("Gemini 2.5 Pro")).toBeNull()
    expect(parseParamsBillionsFromName("Model-128K-FP8-BF16-INT4")).toBeNull()
    expect(parseParamsBillionsFromName("Llama-4-1M-Context")).toBeNull()
    expect(parseParamsBillionsFromName("Model-v2-2025")).toBeNull()
    expect(parseParamsBillionsFromName("")).toBeNull()
    expect(parseParamsBillionsFromName(null)).toBeNull()
  })
})

describe("resolveOpenModelParamsBillions", () => {
  it("never overrides a real warehouse params_billions value", () => {
    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: 14.77,
        openWeights: true,
        modelId: "microsoft/phi-4",
        modelName: "Phi 4",
      }),
    ).toBe(14.77)

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: 42,
        openWeights: false,
        modelId: "closed/model-70b",
        modelName: "Closed 70B",
      }),
    ).toBe(42)
  })

  it("never fabricates params for closed or unknown-openness models", () => {
    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: false,
        modelId: "openai/gpt-4o",
        modelName: "GPT-4o",
      }),
    ).toBeNull()

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: false,
        modelId: "closed/model-70b",
        modelName: "Closed 70B",
      }),
    ).toBeNull()

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: null,
        modelId: "microsoft/phi-4",
        modelName: "Phi 4",
      }),
    ).toBeNull()

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: undefined,
        modelId: "mistralai/mixtral-8x22b",
        modelName: "Mixtral 8x22B",
      }),
    ).toBeNull()
  })

  it("resolves verified curated open models when warehouse params_billions is NULL", () => {
    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelId: "inclusionAI/Ling-3.2-air",
        modelName: "Ling 3.2 Air",
      }),
    ).toBe(127.92)

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelId: "microsoft/phi-4",
        modelName: "Phi 4",
      }),
    ).toBe(14.66)

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelKey: "meta%2Fmuse-spark-open",
        modelName: "Muse Spark Open",
      }),
    ).toBe(816)

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelId: "moonshotai/kimi-k2",
        modelName: "Kimi K2",
      }),
    ).toBe(1026.41)

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelId: "PrimeIntellect/intellect-3",
        modelName: "INTELLECT 3",
      }),
    ).toBe(106.85)
  })

  it("falls back to unambiguous name/ID parsing for uncurated open models", () => {
    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelId: "community/custom-model-27b-instruct",
        modelName: "Uncensored",
      }),
    ).toBe(27)

    expect(
      resolveOpenModelParamsBillions({
        paramsBillions: null,
        openWeights: true,
        modelId: "community/mystery-finetune-fp8-128k",
        modelName: "Mystery Finetune FP8 128K",
      }),
    ).toBeNull()
  })

  it("keeps every curated entry positive, finite, and lowercase-keyed", () => {
    for (const [key, value] of Object.entries(CURATED_OPEN_MODEL_PARAMS_BILLIONS)) {
      expect(key).toBe(key.toLowerCase())
      expect(Number.isFinite(value)).toBe(true)
      expect(value).toBeGreaterThan(0)
    }
  })
})
