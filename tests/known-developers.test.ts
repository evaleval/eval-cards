import { describe, expect, it } from "vitest"

import { isOfficialDeveloper, normalizeDeveloperName, OFFICIAL_DEVELOPER_NAMES } from "@/lib/known-developers"

describe("known-developers canonicalization and official lab status", () => {
  it("normalizes fragmented slug and casing aliases to canonical developer names", () => {
    const cases: Array<[string, string]> = [
      ["x-ai", "xAI"],
      ["xai", "xAI"],
      ["xai-org", "xAI"],
      ["spacexai", "xAI"],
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
      ["liquid", "Liquid AI"],
      ["lg-ai-research", "LG AI Research"],
      ["aleph-alpha", "Aleph Alpha"],
      ["zhipu-ai", "Z.AI"],
      ["zhipu_ai", "Z.AI"],
      ["ibm-granite", "IBM"],
      ["meta-llama", "Meta"],
      ["facebook", "Meta"],
      ["meta-ai", "Meta"],
      ["openai-community", "OpenAI"],
      ["alibaba-pai", "Alibaba"],
      ["damo-nlp-sg", "Alibaba"],
      ["DAMO-NLP-SG", "Alibaba"],
      ["TencentARC", "Tencent"],
      ["moonshot", "Moonshot AI"],
      ["huggingface", "Hugging Face"],
      ["HuggingFaceTB", "Hugging Face"],
      ["HuggingFaceM4", "Hugging Face"],
      ["CohereLabs", "Cohere"],
      ["XiaomiMiMo", "Xiaomi"],
      ["deep-cogito", "DeepCogito"],
      ["aws", "Amazon"],
      ["ai2", "Allen Institute for AI"],
      ["allenai_uw", "Allen Institute for AI"],
      ["lg", "LG AI Research"],
      ["lg-ai", "LG AI Research"],
      ["LGAI-EXAONE", "LG AI Research"],
      ["grok", "xAI"],
      ["longcat", "Meituan"],
      ["meta-models", "Meta"],
      ["mistral", "Mistral AI"],
      ["princeton", "Princeton NLP"],
      ["zhipu", "Z.AI"],
      ["zai", "Z.AI"],
      ["THUDM", "Z.AI"],
      ["inception", "Inception Labs"],
      ["core42", "InceptionAI"],
      ["swiss-ai", "Swiss AI Initiative"],
      ["thinking-machines-lab", "Thinking Machines"],
      ["mosaicml", "Databricks"],
      ["ai21", "AI21 Labs"],
    ]
    for (const [raw, expected] of cases) {
      expect(normalizeDeveloperName(raw)).toBe(expected)
      expect(isOfficialDeveloper(raw)).toBe(true)
    }
  })

  it("merges Google DeepMind into Google and Stanford CRFM into Stanford University", () => {
    expect(normalizeDeveloperName("Google DeepMind")).toBe("Google")
    expect(normalizeDeveloperName("google-deepmind")).toBe("Google")
    expect(isOfficialDeveloper("Google DeepMind")).toBe(true)
    expect(OFFICIAL_DEVELOPER_NAMES.has("Google DeepMind")).toBe(false)

    expect(normalizeDeveloperName("Stanford CRFM")).toBe("Stanford University")
    expect(normalizeDeveloperName("stanford-crfm")).toBe("Stanford University")
    expect(isOfficialDeveloper("Stanford CRFM")).toBe(true)
    expect(OFFICIAL_DEVELOPER_NAMES.has("Stanford CRFM")).toBe(false)
  })

  it("keeps InceptionAI (G42 Jais) strictly distinct from Inception Labs (Mercury)", () => {
    expect(normalizeDeveloperName("inceptionai")).toBe("InceptionAI")
    expect(normalizeDeveloperName("inception-ai")).not.toBe("InceptionAI")
    expect(normalizeDeveloperName("inception42")).toBe("InceptionAI")
    expect(normalizeDeveloperName("Inception Labs")).toBe("Inception Labs")
    expect(normalizeDeveloperName("inception-labs")).toBe("Inception Labs")
    expect(normalizeDeveloperName("inceptionlabs")).toBe("Inception Labs")
    expect(normalizeDeveloperName("inception42")).not.toBe(normalizeDeveloperName("inception-labs"))
  })

  it("keeps the PRIME research project apart from Prime Intellect", () => {
    expect(normalizeDeveloperName("PRIME-RL")).not.toBe("Prime Intellect")
    expect(normalizeDeveloperName("prime-intellect")).toBe("Prime Intellect")
  })

  it("recognizes promoted official labs/consortia and their aliases", () => {
    const promoted: Array<[string, string]> = [
      ["swiss-ai-initiative", "Swiss AI Initiative"],
      ["inception42", "InceptionAI"],
      ["QCRI", "QCRI"],
      ["thinkingmachines", "Thinking Machines"],
      ["thinking-machines", "Thinking Machines"],
      ["utter-project", "EuroLLM"],
      ["IFM", "LLM360"],
      ["institute-of-foundation-models", "LLM360"],
      ["ALLaM-AI", "HUMAIN"],
      ["humain-ai", "HUMAIN"],
      ["inclusionAI", "Ant Group"],
      ["ant-group", "Ant Group"],
      ["togethercomputer", "Together AI"],
      ["arcee-ai", "Arcee AI"],
      ["OpenBMB", "OpenBMB"],
      ["OpenGVLab", "Shanghai AI Laboratory"],
      ["Shanghai AI Laboratory", "Shanghai AI Laboratory"],
      ["essentialai", "Essential AI"],
      ["poolside", "Poolside"],
      ["Salesforce", "Salesforce"],
      ["BAAI", "BAAI"],
      ["meituan-longcat", "Meituan"],
      ["Contextual AI", "Contextual AI"],
      ["huawei", "Huawei"],
      ["Intel", "Intel"],
      ["Zyphra", "Zyphra"],
      ["Prime Intellect", "Prime Intellect"],
      ["princeton-nlp", "Princeton NLP"],
      ["lmsys", "LMSYS"],
      ["TIGER-Lab", "TIGER-Lab"],
      ["fireworks", "Fireworks AI"],
      ["Kwai-Keye", "Kwai-Keye"],
    ]
    for (const [raw, canonical] of promoted) {
      expect(normalizeDeveloperName(raw)).toBe(canonical)
      expect(isOfficialDeveloper(raw)).toBe(true)
      expect(OFFICIAL_DEVELOPER_NAMES.has(canonical)).toBe(true)
    }
  })

  it("recognizes major official labs and rejects uncurated community accounts", () => {
    for (const lab of ["Tencent", "Xiaomi", "Liquid AI", "Reka AI", "LG AI Research", "MBZUAI", "Baidu", "Snowflake"]) {
      expect(isOfficialDeveloper(lab)).toBe(true)
    }
    expect(isOfficialDeveloper("jaspionjader")).toBe(false)
    expect(isOfficialDeveloper("DreadPoor")).toBe(false)
  })

  it("handles null, undefined, and blank developer names safely without throwing", () => {
    expect(normalizeDeveloperName(null)).toBe("")
    expect(normalizeDeveloperName(undefined)).toBe("")
    expect(normalizeDeveloperName("")).toBe("")
    expect(normalizeDeveloperName("   ")).toBe("")
    expect(isOfficialDeveloper(null)).toBe(false)
    expect(isOfficialDeveloper(undefined)).toBe(false)
    expect(isOfficialDeveloper("")).toBe(false)
    expect(isOfficialDeveloper("   ")).toBe(false)
  })
})
