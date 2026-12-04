import { describe, expect, it } from "vitest"

import { isOfficialDeveloper, normalizeDeveloperName } from "@/lib/known-developers"

describe("known-developers canonicalization and official lab status", () => {
  it("normalizes fragmented slug and casing aliases to canonical developer names", () => {
    const cases: Array<[string, string]> = [
      ["x-ai", "xAI"],
      ["xai", "xAI"],
      ["allen-institute-for-ai", "Allen Institute for AI"],
      ["allenai", "Allen Institute for AI"],
      ["01_ai", "01.AI"],
      ["01-ai", "01.AI"],
      ["ai21-labs", "AI21 Labs"],
      ["ai21labs", "AI21 Labs"],
      ["nousresearch", "Nous Research"],
      ["inceptionlabs", "Inception Labs"],
      ["stability_ai", "Stability AI"],
      ["sarvamai", "Sarvam AI"],
      ["reka_ai", "Reka AI"],
      ["liquid-ai", "Liquid AI"],
      ["lg-ai-research", "LG AI Research"],
      ["aleph-alpha", "Aleph Alpha"],
      ["zhipu-ai", "Z.AI"],
      ["zhipu_ai", "Z.AI"],
      ["ibm-granite", "IBM"],
      ["meta-llama", "Meta"],
      ["google-deepmind", "Google DeepMind"],
      ["huggingface", "Hugging Face"],
      ["deep-cogito", "DeepCogito"],
    ]
    for (const [raw, expected] of cases) {
      expect(normalizeDeveloperName(raw)).toBe(expected)
      expect(isOfficialDeveloper(raw)).toBe(true)
    }
  })

  it("recognizes major official labs and rejects uncurated community accounts", () => {
    for (const lab of ["Tencent", "Xiaomi", "Liquid AI", "Reka AI", "LG AI Research", "MBZUAI", "Baidu", "Snowflake"]) {
      expect(isOfficialDeveloper(lab)).toBe(true)
    }
    expect(isOfficialDeveloper("jaspionjader")).toBe(false)
    expect(isOfficialDeveloper("DreadPoor")).toBe(false)
  })
})
