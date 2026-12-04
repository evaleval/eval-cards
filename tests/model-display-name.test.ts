import { describe, expect, it } from "vitest"

import { cleanModelDisplayName, inferMissingDeveloper } from "@/lib/model-display-name"

describe("cleanModelDisplayName", () => {
  it("strips OpenRouter/catalog vendor colon prefixes and pricing tags", () => {
    expect(cleanModelDisplayName("OpenAI: GPT-4 Turbo (older v1106)", "OpenAI")).toBe(
      "GPT-4 Turbo (older v1106)",
    )
    expect(cleanModelDisplayName("Cohere: Command A+", "Cohere")).toBe("Command A+")
    expect(cleanModelDisplayName("inclusionAI: Ring-2.6-1T", "Ant Group")).toBe("Ring-2.6-1T")
    expect(cleanModelDisplayName("inclusionAI: Ling 3.2 Air", "Ant Group")).toBe("Ling 3.2 Air")
    expect(cleanModelDisplayName("Baidu: Qianfan-OCR-Fast", "Baidu")).toBe("Qianfan-OCR-Fast")
    expect(cleanModelDisplayName("Mistral: Mixtral 8x7B Instruct", "Mistral AI")).toBe(
      "Mixtral 8x7B Instruct",
    )
    expect(cleanModelDisplayName("Baidu: ERNIE-5.5-Flash-Preview (free)", "Baidu")).toBe(
      "ERNIE-5.5-Flash-Preview",
    )
    expect(cleanModelDisplayName("LiquidAI: LFM3-1.7B (free)", "Liquid AI")).toBe("LFM3-1.7B")
    expect(cleanModelDisplayName("Z.ai: GLM 4 32B", "Z.AI")).toBe("GLM 4 32B")
    expect(cleanModelDisplayName("OpenAI: GPT-3.5 Turbo 16k", "OpenAI")).toBe("GPT-3.5 Turbo 16k")
  })

  it("preserves genuine internal colons like Mi:dm and non-vendor colons", () => {
    expect(cleanModelDisplayName("KT: Mi:dm K 3.0 Pro", "KT")).toBe("Mi:dm K 3.0 Pro")
    expect(cleanModelDisplayName("Mi:dm K 3.0 Pro")).toBe("Mi:dm K 3.0 Pro")
    expect(cleanModelDisplayName("DeepSeek-R1: 14B")).toBe("DeepSeek-R1: 14B")
  })

  it("normalizes Ollama parameter size tags without breaking Nova Bedrock v1:0", () => {
    expect(cleanModelDisplayName("Gemma3:4b")).toBe("Gemma3 4B")
    expect(cleanModelDisplayName("Gemma3:12b")).toBe("Gemma3 12B")
    expect(cleanModelDisplayName("Ministral 3:14b")).toBe("Ministral 3 14B")
    expect(cleanModelDisplayName("Ministral 3:3b")).toBe("Ministral 3 3B")
    expect(cleanModelDisplayName("Ministral 3:8b")).toBe("Ministral 3 8B")
    expect(cleanModelDisplayName("Nova Pro V1:0")).toBe("Nova Pro V1:0")
  })

  it("rejoins spaced single-digit decimal versions while guarding <version> <size> and dates", () => {
    expect(cleanModelDisplayName("Muse Wonder 1 0")).toBe("Muse Wonder 1.0")
    expect(cleanModelDisplayName("Muse Ember 1 0")).toBe("Muse Ember 1.0")
    expect(cleanModelDisplayName("Mistral Large 4 0")).toBe("Mistral Large 4.0")
    expect(cleanModelDisplayName("Grok 4 1 Fast")).toBe("Grok 4.1 Fast")
    expect(cleanModelDisplayName("Gemini 2 5 Flash Preview 04 17")).toBe(
      "Gemini 2.5 Flash Preview 04 17",
    )
    expect(cleanModelDisplayName("Claude 3 7 Sonnet 20250219 Thinking")).toBe(
      "Claude 3.7 Sonnet 20250219 Thinking",
    )
    expect(cleanModelDisplayName("Exaone 4 0 32B")).toBe("Exaone 4.0 32B")
    expect(cleanModelDisplayName("Exaone 4 0 1 2B")).toBe("Exaone 4.0 1.2B")
    expect(cleanModelDisplayName("Llama 3 3 Nemotron Super 49B")).toBe(
      "Llama 3.3 Nemotron Super 49B",
    )
    expect(cleanModelDisplayName("Llama Nemotron Super 49B V1 5")).toBe(
      "Llama Nemotron Super 49B V1.5",
    )
    expect(cleanModelDisplayName("Qwen3 5 0 8B Non Reasoning")).toBe(
      "Qwen3.5 0.8B Non Reasoning",
    )

    // Negative guards: never turn <version> <size> into a decimal size
    expect(cleanModelDisplayName("Llama 3 8B")).toBe("Llama 3 8B")
    expect(cleanModelDisplayName("Gemma 2 9B It")).toBe("Gemma 2 9B It")
    expect(cleanModelDisplayName("Gemma 3 4B It")).toBe("Gemma 3 4B It")
    expect(cleanModelDisplayName("Gemma 2 2B It")).toBe("Gemma 2 2B It")
    expect(cleanModelDisplayName("GPT 5")).toBe("GPT 5")
    expect(cleanModelDisplayName("Llama 4")).toBe("Llama 4")
  })

  it("strips placeholder unknown/ org prefix from display names", () => {
    expect(cleanModelDisplayName("unknown/o4-mini-2025-04-16")).toBe("o4-mini-2025-04-16")
  })
})

describe("inferMissingDeveloper", () => {
  it("fills missing or placeholder developers for unambiguous official lab models", () => {
    expect(inferMissingDeveloper(null, "voxtral-mini-3b-2507")).toBe("Mistral AI")
    expect(inferMissingDeveloper(undefined, "voxtral-mini-3b")).toBe("Mistral AI")
    expect(inferMissingDeveloper("unknown", "unknown/o4-mini-2025-04-16")).toBe("OpenAI")
    expect(inferMissingDeveloper("unknown", "unknown/seed2.0-mini")).toBe("ByteDance")
    expect(inferMissingDeveloper("unknown", "unknown/hunyuanturbos")).toBe("Tencent")
    expect(inferMissingDeveloper("unknown", "unknown/nemotron-3-nano-30b-a3b-base")).toBe("NVIDIA")
  })

  it("never overrides an existing non-unknown developer and leaves ambiguous unknown models intact", () => {
    expect(inferMissingDeveloper("NVIDIA", "nvidia/Llama-3.1-Nemotron-70B-Instruct")).toBe("NVIDIA")
    expect(inferMissingDeveloper("unknown", "unknown/iswe-agent")).toBe("unknown")
    expect(inferMissingDeveloper(null, "celeris-1")).toBeUndefined()
  })
})
