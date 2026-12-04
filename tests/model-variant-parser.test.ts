import { describe, expect, it } from "vitest"

import {
  formatNormalizedLeaderboardName,
  groupModelVariants,
  isRawModelSlug,
  mergeProtocolConditionFields,
  normalizeLeaderboardModelRows,
  parseModelVariant,
} from "@/lib/model-variant-parser"

describe("parseModelVariant — inference, scaffold, effort, snapshot, precision & drift normalization", () => {
  it("extracts tools, python, ctx-manage, web-search, and sam scaffold wrappers", () => {
    expect(parseModelVariant("claude-haiku-5.5-with-tools-max-effort")).toEqual({
      baseModelKey: "claude-haiku-5.5",
      baseDisplayName: "Claude Haiku 5.5",
      modifiers: { scaffold: "with tools", effort: "max" },
      isVariant: true,
    })

    expect(parseModelVariant("claude-opus-5.5-with-tools-max-effort")).toEqual({
      baseModelKey: "claude-opus-5.5",
      baseDisplayName: "Claude Opus 5.5",
      modifiers: { scaffold: "with tools", effort: "max" },
      isVariant: true,
    })

    expect(parseModelVariant("claude-fable-5-no-tools")).toEqual({
      baseModelKey: "claude-fable-5",
      baseDisplayName: "Claude Fable 5",
      modifiers: { scaffold: "no tools" },
      isVariant: true,
    })

    expect(parseModelVariant("claude-fable-5-with-tools")).toEqual({
      baseModelKey: "claude-fable-5",
      baseDisplayName: "Claude Fable 5",
      modifiers: { scaffold: "with tools" },
      isVariant: true,
    })

    expect(parseModelVariant("gpt-5.6-sol-with-tools")).toEqual({
      baseModelKey: "gpt-5.6-sol",
      baseDisplayName: "GPT-5.6 Sol",
      modifiers: { scaffold: "with tools" },
      isVariant: true,
    })

    expect(parseModelVariant("gpt-6-astra-no-tools")).toEqual({
      baseModelKey: "gpt-6-astra",
      baseDisplayName: "GPT-6 Astra",
      modifiers: { scaffold: "no tools" },
      isVariant: true,
    })

    expect(parseModelVariant("gpt-oss-120b-w-tools")).toEqual({
      baseModelKey: "gpt-oss-120b",
      baseDisplayName: "GPT-OSS-120B",
      modifiers: { scaffold: "with tools" },
      isVariant: true,
    })

    expect(parseModelVariant("gemini-3.1-pro-w-tools")).toEqual({
      baseModelKey: "gemini-3.1-pro",
      baseDisplayName: "Gemini 3.1 Pro",
      modifiers: { scaffold: "with tools" },
      isVariant: true,
    })

    expect(parseModelVariant("kimi-k2.5-w-tools")).toEqual({
      baseModelKey: "kimi-k2.5",
      baseDisplayName: "Kimi K2.5",
      modifiers: { scaffold: "with tools" },
      isVariant: true,
    })

    expect(parseModelVariant("kimi-k2.6-w-python")).toEqual({
      baseModelKey: "kimi-k2.6",
      baseDisplayName: "Kimi K2.6",
      modifiers: { scaffold: "with python" },
      isVariant: true,
    })

    expect(parseModelVariant("kimi-k3.1-pro-max-w-python")).toEqual({
      baseModelKey: "kimi-k3.1-pro-max",
      baseDisplayName: "Kimi K3.1 Pro Max",
      modifiers: { scaffold: "with python" },
      isVariant: true,
    })

    expect(parseModelVariant("kimi-k2.5-w-ctx-manage")).toEqual({
      baseModelKey: "kimi-k2.5",
      baseDisplayName: "Kimi K2.5",
      modifiers: { scaffold: "with ctx manage" },
      isVariant: true,
    })

    expect(parseModelVariant("glm-4.7-with-sam")).toEqual({
      baseModelKey: "glm-4.7",
      baseDisplayName: "GLM-4.7",
      modifiers: { scaffold: "with sam" },
      isVariant: true,
    })

    const webSearch = parseModelVariant("gemini-3_1-flash-image-preview_nano-banana-2_web-search")
    expect(webSearch.modifiers.scaffold).toBe("web search")
    expect(webSearch.modifiers.snapshot).toBe("preview")
    expect(webSearch.baseModelKey).toContain("gemini-3.1-flash")
    expect(webSearch.isVariant).toBe(true)
  })

  it("extracts provider-adapter matrices with effort levels", () => {
    for (const effort of ["low", "medium", "high", "xhigh", "max"] as const) {
      const parsed = parseModelVariant(`claude-fable-5-2-${effort}-provider-adapter`)
      expect(parsed).toEqual({
        baseModelKey: "claude-fable-5.2",
        baseDisplayName: "Claude Fable 5.2",
        modifiers: { scaffold: "provider-adapter", effort },
        isVariant: true,
      })
    }

    expect(parseModelVariant("gpt-6-astra-none-provider-adapter")).toEqual({
      baseModelKey: "gpt-6-astra",
      baseDisplayName: "GPT-6 Astra",
      modifiers: { scaffold: "provider-adapter", effort: "none" },
      isVariant: true,
    })

    expect(parseModelVariant("gpt-6-1-sol-xhigh-provider-adapter")).toEqual({
      baseModelKey: "gpt-6.1-sol",
      baseDisplayName: "GPT-6.1 Sol",
      modifiers: { scaffold: "provider-adapter", effort: "xhigh" },
      isVariant: true,
    })

    expect(parseModelVariant("gemini-4-argon-high-provider-adapter")).toEqual({
      baseModelKey: "gemini-4-argon",
      baseDisplayName: "Gemini 4 Argon",
      modifiers: { scaffold: "provider-adapter", effort: "high" },
      isVariant: true,
    })

    expect(parseModelVariant("gemini-3-8-flash-medium-provider-adapter")).toEqual({
      baseModelKey: "gemini-3.8-flash",
      baseDisplayName: "Gemini 3.8 Flash",
      modifiers: { scaffold: "provider-adapter", effort: "medium" },
      isVariant: true,
    })
  })

  it("extracts agent harness & function-calling wrappers without destroying standalone names", () => {
    expect(parseModelVariant("claude-opus-4-8-claude-code")).toEqual({
      baseModelKey: "claude-opus-4.8",
      baseDisplayName: "Claude Opus 4.8",
      modifiers: { scaffold: "claude-code" },
      isVariant: true,
    })

    expect(parseModelVariant("claude-code-opus-4.8")).toEqual({
      baseModelKey: "claude-opus-4.8",
      baseDisplayName: "Claude Opus 4.8",
      modifiers: { scaffold: "claude-code" },
      isVariant: true,
    })

    // Standalone "Claude Code" must not strip to empty
    const standalone = parseModelVariant("Claude Code")
    expect(standalone.baseModelKey).toBe("claude-code")
    expect(standalone.isVariant).toBe(false)

    expect(parseModelVariant("20251127_openhands_claude Opus 4 5")).toEqual({
      baseModelKey: "claude-opus-4.5",
      baseDisplayName: "Claude Opus 4.5",
      modifiers: { scaffold: "openhands", snapshot: "20251127" },
      isVariant: true,
    })

    expect(parseModelVariant("kimi-k2.5-agent-swarm")).toEqual({
      baseModelKey: "kimi-k2.5",
      baseDisplayName: "Kimi K2.5",
      modifiers: { scaffold: "agent-swarm" },
      isVariant: true,
    })

    expect(parseModelVariant("kimi-k3-atria-evaluation")).toEqual({
      baseModelKey: "kimi-k3",
      baseDisplayName: "Kimi K3",
      modifiers: { scaffold: "atria-evaluation" },
      isVariant: true,
    })

    expect(parseModelVariant("gpt-5.6-sol-atria-evaluation")).toEqual({
      baseModelKey: "gpt-5.6-sol",
      baseDisplayName: "GPT-5.6 Sol",
      modifiers: { scaffold: "atria-evaluation" },
      isVariant: true,
    })

    expect(parseModelVariant("Grok 4 1 Fast Reasoning Fc")).toEqual({
      baseModelKey: "grok-4.1-fast",
      baseDisplayName: "Grok 4.1 Fast",
      modifiers: { scaffold: "fc", thinking: "reasoning" },
      isVariant: true,
    })

    expect(parseModelVariant("GLM-4 6 Fc Thinking")).toEqual({
      baseModelKey: "glm-4.6",
      baseDisplayName: "GLM-4.6",
      modifiers: { scaffold: "fc", thinking: "thinking" },
      isVariant: true,
    })
  })

  it("extracts thinking, non-thinking, reasoning, effort, and token budget modifiers", () => {
    expect(parseModelVariant("Qwen3.6-35B-A3B_no_thinking")).toEqual({
      baseModelKey: "qwen3.6-35b-a3b",
      baseDisplayName: "Qwen3.6 35B A3B",
      modifiers: { thinking: "non-thinking" },
      isVariant: true,
    })

    expect(parseModelVariant("Claude Sonnet 4 5 20250929 Thinking")).toEqual({
      baseModelKey: "claude-sonnet-4.5",
      baseDisplayName: "Claude Sonnet 4.5",
      modifiers: { thinking: "thinking", snapshot: "20250929" },
      isVariant: true,
    })

    expect(parseModelVariant("Claude 4.5 Sonnet Thinking")).toEqual({
      baseModelKey: "claude-sonnet-4.5",
      baseDisplayName: "Claude Sonnet 4.5",
      modifiers: { thinking: "thinking" },
      isVariant: true,
    })

    expect(parseModelVariant("gemini-3-flash_thinking-minimal")).toEqual({
      baseModelKey: "gemini-3-flash",
      baseDisplayName: "Gemini 3 Flash",
      modifiers: { thinking: "thinking", effort: "minimal" },
      isVariant: true,
    })

    expect(parseModelVariant("Grok 4.1 Fast (Reasoning)")).toEqual({
      baseModelKey: "grok-4.1-fast",
      baseDisplayName: "Grok 4.1 Fast",
      modifiers: { thinking: "reasoning" },
      isVariant: true,
    })

    expect(parseModelVariant("Grok 4.1 Fast (Non-Reasoning)")).toEqual({
      baseModelKey: "grok-4.1-fast",
      baseDisplayName: "Grok 4.1 Fast",
      modifiers: { thinking: "non-reasoning" },
      isVariant: true,
    })

    expect(parseModelVariant("Grok 4.1 Fast Non Reasoning")).toEqual({
      baseModelKey: "grok-4.1-fast",
      baseDisplayName: "Grok 4.1 Fast",
      modifiers: { thinking: "non-reasoning" },
      isVariant: true,
    })

    expect(parseModelVariant("gpt-5-5-2026-04-22-thinking-xhigh")).toEqual({
      baseModelKey: "gpt-5.5",
      baseDisplayName: "GPT-5.5",
      modifiers: { thinking: "thinking", effort: "xhigh", snapshot: "2026-04-22" },
      isVariant: true,
    })

    expect(parseModelVariant("nova-2-0-lite-reasoning-low")).toEqual({
      baseModelKey: "nova-2.0-lite",
      baseDisplayName: "Nova 2.0 Lite",
      modifiers: { thinking: "reasoning", effort: "low" },
      isVariant: true,
    })

    expect(parseModelVariant("nova-2-0-pro-reasoning-medium")).toEqual({
      baseModelKey: "nova-2.0-pro",
      baseDisplayName: "Nova 2.0 Pro",
      modifiers: { thinking: "reasoning", effort: "medium" },
      isVariant: true,
    })

    expect(parseModelVariant("claude-4-1-opus-20250805-thinking-32k")).toEqual({
      baseModelKey: "claude-opus-4.1",
      baseDisplayName: "Claude Opus 4.1",
      modifiers: { thinking: "thinking", budget: "32K", snapshot: "20250805" },
      isVariant: true,
    })

    expect(parseModelVariant("gemini-2.5-flash-preview-04-17 (16K thinking)")).toEqual({
      baseModelKey: "gemini-2.5-flash",
      baseDisplayName: "Gemini 2.5 Flash",
      modifiers: { thinking: "thinking", budget: "16K", snapshot: "preview-04-17" },
      isVariant: true,
    })

    expect(parseModelVariant("gemini-2.5-flash-preview-04-17 (24K thinking)")).toEqual({
      baseModelKey: "gemini-2.5-flash",
      baseDisplayName: "Gemini 2.5 Flash",
      modifiers: { thinking: "thinking", budget: "24K", snapshot: "preview-04-17" },
      isVariant: true,
    })

    expect(parseModelVariant("DeepSeek R1 Hide Reasoning")).toEqual({
      baseModelKey: "deepseek-r1",
      baseDisplayName: "DeepSeek R1",
      modifiers: { thinking: "non-reasoning" },
      isVariant: true,
    })
  })

  it("extracts ISO/compact dates, release stages, precision, version-order drift, and baked org prefixes", () => {
    expect(parseModelVariant("gpt-4o-2025-04-28")).toEqual({
      baseModelKey: "gpt-4o",
      baseDisplayName: "GPT-4o",
      modifiers: { snapshot: "2025-04-28" },
      isVariant: true,
    })

    expect(parseModelVariant("claude-haiku-4.5-2025-10-28")).toEqual({
      baseModelKey: "claude-haiku-4.5",
      baseDisplayName: "Claude Haiku 4.5",
      modifiers: { snapshot: "2025-10-28" },
      isVariant: true,
    })

    expect(parseModelVariant("deepseek-r1-0528-2025-04-28")).toEqual({
      baseModelKey: "deepseek-r1",
      baseDisplayName: "DeepSeek R1",
      modifiers: { snapshot: "2025-04-28, 0528" },
      isVariant: true,
    })

    expect(parseModelVariant("o4 Mini (2025-04-16)")).toEqual({
      baseModelKey: "o4-mini",
      baseDisplayName: "o4-mini",
      modifiers: { snapshot: "2025-04-16" },
      isVariant: true,
    })

    expect(parseModelVariant("nvidia-nemotron-3-nano-30b-a3b-bf16-w-tools")).toEqual({
      baseModelKey: "nvidia-nemotron-3-nano-30b-a3b",
      baseDisplayName: "Nvidia Nemotron 3 Nano 30B A3B",
      modifiers: { scaffold: "with tools", precision: "BF16" },
      isVariant: true,
    })

    expect(parseModelVariant("DeepSeek-V3-FP8")).toEqual({
      baseModelKey: "deepseek-v3",
      baseDisplayName: "DeepSeek V3",
      modifiers: { precision: "FP8" },
      isVariant: true,
    })

    expect(parseModelVariant("Llama-3.3-70B-Instruct-GGUF")).toEqual({
      baseModelKey: "llama-3.3-70b-instruct",
      baseDisplayName: "Llama 3.3 70B Instruct",
      modifiers: { precision: "GGUF" },
      isVariant: true,
    })

    // Version-order drift: `Claude 4.5 Sonnet` <-> `Claude Sonnet 4.5`
    expect(parseModelVariant("Claude 4.5 Sonnet").baseModelKey).toBe(
      parseModelVariant("Claude Sonnet 4.5").baseModelKey,
    )
    expect(parseModelVariant("Claude 4.5 Sonnet").baseDisplayName).toBe("Claude Sonnet 4.5")
    expect(parseModelVariant("Claude 4.5 Sonnet").isVariant).toBe(false)

    // Baked org prefixes
    expect(parseModelVariant("OpenAI: GPT-4 Turbo", "OpenAI")).toEqual({
      baseModelKey: "gpt-4-turbo",
      baseDisplayName: "GPT-4 Turbo",
      modifiers: {},
      isVariant: false,
    })

    expect(parseModelVariant("Z Ai GLM-5v")).toEqual({
      baseModelKey: "glm-5v",
      baseDisplayName: "GLM-5v",
      modifiers: {},
      isVariant: false,
    })

    expect(parseModelVariant("Zai Org GLM-5 2")).toEqual({
      baseModelKey: "glm-5.2",
      baseDisplayName: "GLM-5.2",
      modifiers: {},
      isVariant: false,
    })

    expect(parseModelVariant("C4ai Command R")).toEqual({
      baseModelKey: "command-r",
      baseDisplayName: "Command R",
      modifiers: {},
      isVariant: false,
    })
  })

  it("NEVER strips model-tier names (allowlist negative tests)", () => {
    const protectedModels: Array<[string, string]> = [
      ["Mistral Medium", "mistral-medium"],
      ["Mistral Medium 3.5", "mistral-medium-3.5"],
      ["Phi 3 Medium", "phi-3-medium"],
      ["Qwen3 Max", "qwen3-max"],
      ["Qwen3.8 Max", "qwen3.8-max"],
      ["GPT-5.1 Codex Max", "gpt-5.1-codex-max"],
      ["Kimi K3.1 Pro Max", "kimi-k3.1-pro-max"],
    ]

    for (const [name, expectedKey] of protectedModels) {
      const parsed = parseModelVariant(name)
      expect(parsed.baseModelKey, `protected model ${name}`).toBe(expectedKey)
      expect(parsed.modifiers.effort, `effort must not be stripped for ${name}`).toBeUndefined()
      expect(parsed.isVariant, `${name} should not be flagged as variant`).toBe(false)
    }

    // Adding an actual effort modifier on top of a Max tier model only strips the effort, not Max
    const codexMaxHigh = parseModelVariant("GPT-5.1 Codex Max (high)")
    expect(codexMaxHigh.baseModelKey).toBe("gpt-5.1-codex-max")
    expect(codexMaxHigh.modifiers.effort).toBe("high")
  })

  it("keeps genuinely distinct weights separate", () => {
    const gpt5Keys = [
      parseModelVariant("GPT-5").baseModelKey,
      parseModelVariant("GPT-5 Mini").baseModelKey,
      parseModelVariant("GPT-5 Nano").baseModelKey,
      parseModelVariant("GPT-5 Codex").baseModelKey,
    ]
    expect(new Set(gpt5Keys).size).toBe(4)

    const phi4 = parseModelVariant("Phi 4")
    const phi4Reasoning = parseModelVariant("Phi 4 Reasoning")
    expect(phi4.baseModelKey).toBe("phi-4")
    expect(phi4Reasoning.baseModelKey).toBe("phi-4-reasoning")
    expect(phi4Reasoning.isVariant).toBe(false)
    expect(phi4.baseModelKey).not.toBe(phi4Reasoning.baseModelKey)

    const kimiK2 = parseModelVariant("Kimi K2")
    const kimiK2Thinking = parseModelVariant("Kimi K2 Thinking")
    expect(kimiK2.baseModelKey).toBe("kimi-k2")
    expect(kimiK2Thinking.baseModelKey).toBe("kimi-k2-thinking")
    expect(kimiK2Thinking.isVariant).toBe(false)
  })
})

describe("groupModelVariants", () => {
  it("groups variant overlays under their canonical base model and merges aliased developers", () => {
    interface Row {
      id: string
      name: string
      developer: string
      evals: number
    }

    const rows: Row[] = [
      { id: "x-ai/grok-4-fast-2025-09-28", name: "grok-4-fast-2025-09-28", developer: "x-ai", evals: 255 },
      { id: "xai/grok-4-fast", name: "Grok 4 Fast", developer: "xAI", evals: 120 },
      { id: "google-deepmind/gemini-3-flash-thinking", name: "gemini-3-flash-thinking", developer: "Google DeepMind", evals: 90 },
      { id: "google/gemini-3-flash", name: "Gemini 3 Flash", developer: "Google", evals: 210 },
      { id: "google/gemini-3-flash-minimal", name: "gemini-3-flash_thinking-minimal", developer: "Google", evals: 45 },
      { id: "mistral/mistral-medium-3.5", name: "Mistral Medium 3.5", developer: "Mistral AI", evals: 80 },
    ]

    const groups = groupModelVariants(rows, {
      getModelName: (r) => r.name,
      getDeveloper: (r) => r.developer,
      getModelId: (r) => r.id,
      getPriorityScore: (r) => r.evals,
    })

    expect(groups).toHaveLength(3)

    const grokGroup = groups.find((g) => g.baseModelKey === "grok-4-fast")!
    expect(grokGroup.developer).toBe("xAI")
    expect(grokGroup.primary.id).toBe("xai/grok-4-fast")
    expect(grokGroup.hasVariants).toBe(true)
    expect(grokGroup.variants).toHaveLength(1)
    expect(grokGroup.variants[0].parsed.modifiers.snapshot).toBe("2025-09-28")

    const geminiGroup = groups.find((g) => g.baseModelKey === "gemini-3-flash")!
    expect(geminiGroup.developer).toBe("Google")
    expect(geminiGroup.primary.id).toBe("google/gemini-3-flash")
    expect(geminiGroup.variants).toHaveLength(2)

    const mistralGroup = groups.find((g) => g.baseModelKey === "mistral-medium-3.5")!
    expect(mistralGroup.hasVariants).toBe(false)
    expect(mistralGroup.variants).toHaveLength(0)
  })

  it("does not leak modifiers from partially-matched non-modifier parenthesized blocks like (32K context)", () => {
    const ctx = parseModelVariant("Llama 3.1 8B (32K context)")
    expect(ctx.modifiers.budget).toBeUndefined()
    expect(ctx.isVariant).toBe(false)
    expect(ctx.baseDisplayName).toContain("32K")

    // Pure modifier parens like (16K thinking) still commit cleanly
    const thinking = parseModelVariant("Claude 3.7 Sonnet (16K thinking)")
    expect(thinking.modifiers).toEqual({ budget: "16K", thinking: "thinking" })
    expect(thinking.isVariant).toBe(true)
    expect(thinking.baseModelKey).toBe("claude-sonnet-3.7")
  })
})

describe("normalizeLeaderboardModelRows & leaderboard display helpers", () => {
  it("normalizes all HLE raw slug examples, inherits curated sibling names, and preserves already-clean display names untouched", () => {
    const hleRows = [
      { id: "anthropic/claude-fable-5.2-w-tools", name: "claude-fable-5.2-w-tools", developer: "Anthropic" },
      { id: "anthropic/claude-fable-5.2", name: "Claude Fable 5.2", developer: "Anthropic" },
      { id: "moonshot/kimi-k3.1-pro-max-w-tools", name: "kimi-k3.1-pro-max-w-tools", developer: "Moonshot AI" },
      { id: "anthropic/claude-opus-5.5-w-tools", name: "claude-opus-5.5-w-tools", developer: "Anthropic" },
      { id: "anthropic/claude-fable-5.1-w-tools", name: "claude-fable-5.1-w-tools", developer: "Anthropic" },
      { id: "anthropic/claude-mythos-preview", name: "Claude Mythos Preview", developer: "Anthropic" },
      { id: "anthropic/claude-opus-5-w-tools", name: "claude-opus-5-w-tools", developer: "Anthropic" },
      { id: "anthropic/claude-mythos-5-w-tools", name: "claude-mythos-5-w-tools", developer: "Anthropic" },
      { id: "anthropic/claude-sonnet-5.5-w-tools", name: "claude-sonnet-5.5-w-tools", developer: "Anthropic" },
      { id: "anthropic/claude-fable-5.1", name: "Claude Fable 5.1", developer: "Anthropic" },
      { id: "anthropic/claude-opus-5.5", name: "Claude Opus 5.5", developer: "Anthropic" },
      { id: "google/gemini-4-carbon", name: "Gemini 4 Carbon", developer: "Google" },
      { id: "deepseek/deepseek-v4-pro-0813", name: "DeepSeek V4 Pro 0813", developer: "DeepSeek" },
      { id: "anthropic/claude-opus-5", name: "Claude Opus 5", developer: "Anthropic" },
      { id: "openai/gpt-6.2-astra", name: "GPT-6.2 Astra", developer: "OpenAI" },
    ]

    const normalized = normalizeLeaderboardModelRows(hleRows, {
      getModelName: (r) => r.name,
      getDeveloper: (r) => r.developer,
      getModelId: (r) => r.id,
    })

    expect(normalized.map((n) => n.displayName)).toEqual([
      "Claude Fable 5.2",
      "Claude Fable 5.2",
      "Kimi K3.1 Pro Max",
      "Claude Opus 5.5",
      "Claude Fable 5.1",
      "Claude Mythos Preview",
      "Claude Opus 5",
      "Claude Mythos 5",
      "Claude Sonnet 5.5",
      "Claude Fable 5.1",
      "Claude Opus 5.5",
      "Gemini 4 Carbon",
      "DeepSeek V4 Pro 0813",
      "Claude Opus 5",
      "GPT-6.2 Astra",
    ])

    // All 7 `-w-tools` rows surface `scaffold: "with tools"` in protocol metadata
    for (const idx of [0, 2, 3, 4, 6, 7, 8]) {
      expect(normalized[idx].inferredProtocolFields).toEqual({ scaffold: "with tools" })
      expect(normalized[idx].inferredProtocolCondition).toBe('{"scaffold":"with tools"}')
      expect(normalized[idx].wasNormalized).toBe(true)
    }

    // Already-clean display names (including snapshot/stage tokens like `0813` and `Preview`) stay untouched
    for (const idx of [1, 5, 9, 10, 11, 12, 13, 14]) {
      expect(normalized[idx].inferredProtocolFields).toBeNull()
      expect(normalized[idx].inferredProtocolCondition).toBeNull()
      expect(normalized[idx].wasNormalized).toBe(false)
    }
  })

  it("inherits exact curated sibling display name even when casing or punctuation differs from generic humanization", () => {
    const rows = [
      { name: "deepseek-v4-pro-0813-w-tools", developer: "DeepSeek" },
      { name: "DeepSeek V4 Pro 0813", developer: "DeepSeek" },
      { name: "minimax-m2.5-w-tools", developer: "MiniMax" },
      { name: "MiniMax M2.5", developer: "MiniMax" },
    ]
    const out = normalizeLeaderboardModelRows(rows, {
      getModelName: (r) => r.name,
      getDeveloper: (r) => r.developer,
    })
    expect(out[0].displayName).toBe("DeepSeek V4 Pro 0813")
    expect(out[0].inferredProtocolFields).toEqual({ scaffold: "with tools" })
    expect(out[2].displayName).toBe("MiniMax M2.5")
    expect(out[2].inferredProtocolFields).toEqual({ scaffold: "with tools" })
  })

  it("extracts scaffold, effort, thinking, budget, and precision qualifiers and humanizes model families cleanly", () => {
    const cases: Array<{
      raw: string
      expectedName: string
      expectedFields: Record<string, string | number> | null
    }> = [
      { raw: "gpt-5.2-with-tools", expectedName: "GPT-5.2", expectedFields: { scaffold: "with tools" } },
      { raw: "claude-opus-5-no-tools", expectedName: "Claude Opus 5", expectedFields: { scaffold: "no tools" } },
      { raw: "kimi-k3.1-pro-max-w-python", expectedName: "Kimi K3.1 Pro Max", expectedFields: { scaffold: "with python" } },
      { raw: "gemini-3.1-flash-preview-web-search", expectedName: "Gemini 3.1 Flash Preview", expectedFields: { scaffold: "web search" } },
      { raw: "kimi-k2.5-w-ctx-manage", expectedName: "Kimi K2.5", expectedFields: { scaffold: "with ctx manage" } },
      { raw: "kimi-k2.5-agent-swarm", expectedName: "Kimi K2.5", expectedFields: { scaffold: "agent-swarm" } },
      { raw: "claude-opus-4-8-claude-code", expectedName: "Claude Opus 4.8", expectedFields: { scaffold: "claude-code" } },
      { raw: "claude-fable-5-2-high-provider-adapter", expectedName: "Claude Fable 5.2", expectedFields: { scaffold: "provider-adapter", reasoning_effort: "high" } },
      { raw: "deepseek-r1-no-thinking", expectedName: "DeepSeek R1", expectedFields: { thinking: "non-thinking" } },
      { raw: "qwen3-235b-a22b-non-thinking", expectedName: "Qwen3 235B A22B", expectedFields: { thinking: "non-thinking" } },
      { raw: "grok-4.1-fast-no-reasoning", expectedName: "Grok 4.1 Fast", expectedFields: { thinking: "non-reasoning" } },
      { raw: "o3-mini-high", expectedName: "o3-mini", expectedFields: { reasoning_effort: "high" } },
      { raw: "o4-mini-high", expectedName: "o4-mini", expectedFields: { reasoning_effort: "high" } },
      { raw: "claude-opus-5.5-max-effort", expectedName: "Claude Opus 5.5", expectedFields: { reasoning_effort: "max" } },
      { raw: "glm-4.7-air-bf16", expectedName: "GLM-4.7 Air", expectedFields: { precision: "BF16" } },
      { raw: "llama-3.3-70b-instruct-fp8", expectedName: "Llama 3.3 70B Instruct", expectedFields: { precision: "FP8" } },
      { raw: "nvidia-nemotron-3-nano-30b-a3b-bf16-w-tools", expectedName: "Nvidia Nemotron 3 Nano 30B A3B", expectedFields: { scaffold: "with tools", precision: "BF16" } },
      { raw: "mistral-medium-3.5-w-tools", expectedName: "Mistral Medium 3.5", expectedFields: { scaffold: "with tools" } },
      { raw: "gpt-4-turbo-ultra", expectedName: "GPT-4 Turbo Ultra", expectedFields: null },
      { raw: "DeepSeek V4 Pro 0813", expectedName: "DeepSeek V4 Pro 0813", expectedFields: null },
      { raw: "GPT-6.2 Astra", expectedName: "GPT-6.2 Astra", expectedFields: null },
      { raw: "o3", expectedName: "o3", expectedFields: null },
      { raw: "o4-mini", expectedName: "o4-mini", expectedFields: null },
    ]

    const normalized = normalizeLeaderboardModelRows(cases, {
      getModelName: (c) => c.raw,
    })

    cases.forEach((c, idx) => {
      expect(normalized[idx].displayName, `displayName for ${c.raw}`).toBe(c.expectedName)
      expect(normalized[idx].inferredProtocolFields, `protocol fields for ${c.raw}`).toEqual(
        c.expectedFields,
      )
      expect(formatNormalizedLeaderboardName(c.raw), `standalone format for ${c.raw}`).toBe(
        c.expectedName,
      )
    })
  })

  it("identifies raw slugs accurately without flagging clean display names", () => {
    expect(isRawModelSlug("claude-fable-5.2-w-tools")).toBe(true)
    expect(isRawModelSlug("kimi-k3.1-pro-max-w-tools")).toBe(true)
    expect(isRawModelSlug("anthropic/claude-opus-5.5")).toBe(true)
    expect(isRawModelSlug("Qwen3.6-35B-A3B_no_thinking")).toBe(true)

    expect(isRawModelSlug("Claude Fable 5.2")).toBe(false)
    expect(isRawModelSlug("DeepSeek V4 Pro 0813")).toBe(false)
    expect(isRawModelSlug("GPT-6.2 Astra")).toBe(false)
    expect(isRawModelSlug("Claude Mythos Preview")).toBe(false)
    expect(isRawModelSlug("Llama-3.3-70B-Instruct")).toBe(false)
  })

  it("merges slug-inferred protocol fields without overwriting source-provided values", () => {
    expect(
      mergeProtocolConditionFields(null, '{"scaffold":"with tools"}'),
    ).toBe('{"scaffold":"with tools"}')

    // Adds missing scaffold while preserving source-reported reasoning_effort
    expect(
      mergeProtocolConditionFields(
        '{"reasoning_effort":"xhigh"}',
        '{"reasoning_effort":"high","scaffold":"with tools"}',
      ),
    ).toBe('{"reasoning_effort":"xhigh","scaffold":"with tools"}')

    // Never overwrites source-reported scaffold
    expect(
      mergeProtocolConditionFields(
        '{"scaffold":"ReAct"}',
        '{"scaffold":"with tools"}',
      ),
    ).toBe('{"scaffold":"ReAct"}')
  })
})
