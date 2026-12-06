import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { monogramFor, normalizeOrgKey, resolveOrgLogoSrc } from "@/lib/evaluator-logo"
import { OFFICIAL_DEVELOPER_NAMES } from "@/lib/known-developers"
import { labLogoSrc, LOGO_FILES } from "@/lib/lab-logos"

const ROOT = process.cwd()
const ORG_LOGOS_DIR = join(ROOT, "public", "org-logos")

describe("organization & lab logo registry", () => {
  it("maps every LOGO_FILES entry to an existing non-empty file under public/org-logos/", () => {
    const missing: string[] = []
    for (const [key, file] of Object.entries(LOGO_FILES)) {
      const fullPath = join(ORG_LOGOS_DIR, file)
      if (!existsSync(fullPath) || statSync(fullPath).size === 0) {
        missing.push(`${key} -> ${file}`)
      }
    }
    expect(missing).toEqual([])
  })

  it("ensures every SVG in public/org-logos/ has an explicit viewBox and valid vector geometry", () => {
    const svgFiles = readdirSync(ORG_LOGOS_DIR).filter((f) => f.endsWith(".svg"))
    expect(svgFiles.length).toBeGreaterThan(40)

    const invalid: string[] = []
    for (const file of svgFiles) {
      const content = readFileSync(join(ORG_LOGOS_DIR, file), "utf8")
      if (!/<svg\b/i.test(content) || !/<\/svg>/i.test(content)) {
        invalid.push(`${file}: missing <svg> wrapper`)
        continue
      }
      if (!/\bviewBox="[^"]+"/i.test(content)) {
        invalid.push(`${file}: missing viewBox`)
      }
      if (!/<(path|circle|rect|ellipse|polygon|line)\b/i.test(content)) {
        invalid.push(`${file}: no vector geometry elements`)
      }
    }
    expect(invalid).toEqual([])
  })

  it("covers 100% of OFFICIAL_DEVELOPER_NAMES with an on-disk logo asset", () => {
    const missing: string[] = []
    for (const dev of OFFICIAL_DEVELOPER_NAMES) {
      const src = labLogoSrc(dev)
      if (!src) {
        missing.push(dev)
        continue
      }
      const fullPath = join(ROOT, "public", src.replace(/^\/+/, ""))
      if (!existsSync(fullPath)) {
        missing.push(`${dev} -> ${src} (missing on disk)`)
      }
    }
    expect(missing).toEqual([])
  })

  it("resolves canonical lab, alias, and evaluator names from the live corpus", () => {
    const cases: Array<[string, string]> = [
      // Frontier labs + real dataset casing/slug aliases
      ["OpenAI", "/org-logos/lh-openai.svg"],
      ["openai-community", "/org-logos/lh-openai.svg"],
      ["Anthropic", "/org-logos/si-anthropic.svg"],
      ["Google", "/org-logos/si-google.svg"],
      ["Google DeepMind", "/org-logos/si-google.svg"],
      ["google-deepmind", "/org-logos/si-google.svg"],
      ["Meta", "/org-logos/si-meta.svg"],
      ["meta-llama", "/org-logos/si-meta.svg"],
      ["facebook", "/org-logos/si-meta.svg"],
      ["xAI", "/org-logos/lh-xai.svg"],
      ["x-ai", "/org-logos/lh-xai.svg"],
      ["DeepSeek", "/org-logos/si-deepseek.svg"],
      ["deepseek-ai", "/org-logos/si-deepseek.svg"],
      ["Mistral AI", "/org-logos/si-mistralai.svg"],
      ["mistralai", "/org-logos/si-mistralai.svg"],
      ["Alibaba", "/org-logos/si-alibabacloud.svg"],
      ["alibaba-pai", "/org-logos/si-alibabacloud.svg"],
      ["Qwen", "/org-logos/si-qwen.svg"],
      ["IBM", "/org-logos/lh-ibm.svg"],
      ["ibm-granite", "/org-logos/lh-ibm.svg"],
      ["Z.AI", "/org-logos/lh-zhipu.svg"],
      ["zai-org", "/org-logos/lh-zhipu.svg"],
      ["zhipu-ai", "/org-logos/lh-zhipu.svg"],
      ["Cohere", "/org-logos/lh-cohere.svg"],
      ["CohereForAI", "/org-logos/lh-cohere.svg"],
      ["Amazon", "/org-logos/lh-aws.svg"],
      ["AWS", "/org-logos/lh-aws.svg"],
      ["AmazonScience", "/org-logos/lh-aws.svg"],
      ["AI21 Labs", "/org-logos/lh-ai21.svg"],
      ["ai21labs", "/org-logos/lh-ai21.svg"],
      ["ai21-labs", "/org-logos/lh-ai21.svg"],
      ["Liquid AI", "/org-logos/lh-liquid.svg"],
      ["liquid", "/org-logos/lh-liquid.svg"],
      ["liquid-ai", "/org-logos/lh-liquid.svg"],
      ["Perplexity AI", "/org-logos/si-perplexity.svg"],
      ["Reka AI", "/org-logos/lh-reka.svg"],
      ["Writer", "/org-logos/org-writer-mark.svg"],
      ["Hugging Face", "/org-logos/huggingface.svg"],
      ["HuggingFaceTB", "/org-logos/huggingface.svg"],
      ["hf-audio", "/org-logos/huggingface.svg"],
      ["ByteDance", "/org-logos/si-bytedance.svg"],
      ["ByteDance-Seed", "/org-logos/si-bytedance.svg"],
      ["01.AI", "/org-logos/lh-zeroone.svg"],
      ["01-ai", "/org-logos/lh-zeroone.svg"],

      // Major open labs, research orgs, and evaluators
      ["Allen Institute for AI", "/org-logos/org-allenai.svg"],
      ["ai2", "/org-logos/org-allenai.svg"],
      ["Technology Innovation Institute", "/org-logos/org-tii.svg"],
      ["EleutherAI", "/org-logos/org-eleutherai.svg"],
      ["StepFun", "/org-logos/org-stepfun.svg"],
      ["stepfun-ai", "/org-logos/org-stepfun.svg"],
      ["Nous Research", "/org-logos/org-nousresearch.svg"],
      ["nousresearch", "/org-logos/org-nousresearch.svg"],
      ["BigScience", "/org-logos/org-bigscience.svg"],
      ["Sarvam AI", "/org-logos/org-sarvam.svg"],
      ["Stanford CRFM", "/org-logos/stanford-crfm.png"],
      ["Stanford University", "/org-logos/org-stanford.svg"],
      ["togethercomputer", "/org-logos/org-together.svg"],
      ["fireworks", "/org-logos/org-fireworks.svg"],
      ["Groq", "/org-logos/org-groq.svg"],
      ["inflection", "/org-logos/org-inflection.svg"],
      ["Baichuan", "/org-logos/org-baichuan.svg"],
      ["Salesforce", "/org-logos/org-salesforce.svg"],
      ["LG AI Research", "/org-logos/org-lg.svg"],
      ["Aleph Alpha", "/org-logos/org-alephalpha.svg"],
      ["Vals.ai", "/org-logos/org-vals.svg"],
      ["Scale", "/org-logos/org-scale.svg"],
      ["ARC Prize", "/org-logos/org-arcprize.svg"],
      ["SWE-bench", "/org-logos/org-swebench.svg"],
      ["LiveBench", "/org-logos/org-livebench.svg"],
      ["Epoch AI", "/org-logos/org-epoch.svg"],
      ["CAIS", "/org-logos/org-cais.svg"],
      ["lmsys", "/org-logos/org-lmsys.svg"],
      ["UC Berkeley Gorilla", "/org-logos/org-berkeley.svg"],
      ["swiss-ai-initiative", "/org-logos/org-swiss-ai.svg"],
      ["QCRI", "/org-logos/org-qcri.svg"],
      ["aiXamine", "/org-logos/org-aixamine.svg"],
      ["Terminal-Bench", "/org-logos/org-terminalbench.svg"],
      ["vectara", "/org-logos/org-vectara.svg"],
      ["TIGER-Lab", "/org-logos/org-tigerlab.svg"],
      ["InceptionAI", "/org-logos/org-inceptionai.svg"],
      ["inception42", "/org-logos/org-inceptionai.svg"],
      ["Inception Labs", "/org-logos/lh-inception.svg"],
      ["EuroLLM", "/org-logos/org-eurollm.svg"],
      ["utter-project", "/org-logos/org-eurollm.svg"],
      ["LLM360", "/org-logos/org-llm360.svg"],
      ["IFM", "/org-logos/org-llm360.svg"],
      ["HUMAIN", "/org-logos/org-humain.svg"],
      ["ALLaM-AI", "/org-logos/org-humain.svg"],
      ["Ant Group", "/org-logos/org-antgroup.svg"],
      ["inclusionAI", "/org-logos/org-antgroup.svg"],
      ["Essential AI", "/org-logos/org-essentialai.svg"],
      ["Contextual AI", "/org-logos/org-contextualai.svg"],
      ["spacexai", "/org-logos/lh-xai.svg"],
      ["Princeton NLP", "/org-logos/org-princeton.svg"],
      ["Artificial Analysis", "/org-logos/artificial-analysis.svg"],
      ["LLM Stats", "/org-logos/llm-stats.svg"],
      ["Kaggle", "/org-logos/si-kaggle.svg"],
      ["UK AI Security Institute", "/org-logos/uk-aisi.svg"],
    ]

    for (const [input, expected] of cases) {
      expect(labLogoSrc(input), `expected ${input} -> ${expected}`).toBe(expected)
    }
  })

  it("matches case-insensitively with collapsed whitespace and avoids partial-substring false matches", () => {
    expect(labLogoSrc("  Google   DeepMind ")).toBe("/org-logos/si-google.svg")
    expect(labLogoSrc("X-AI")).toBe("/org-logos/lh-xai.svg")
    expect(labLogoSrc(null)).toBeNull()
    expect(labLogoSrc("")).toBeNull()
    expect(labLogoSrc("Metaculus")).toBeNull()
    expect(labLogoSrc("Googleplex")).toBeNull()
    expect(labLogoSrc("OpenAI-clone")).toBeNull()
    expect(labLogoSrc("jaspionjader")).toBeNull()
  })

  it("resolves evaluator logos by preferring registry metadata and falling back to labLogoSrc", () => {
    const orgMeta = {
      [normalizeOrgKey("Writer")]: { logo: "/org-logos/writer.svg" },
      [normalizeOrgKey("OpenAI")]: {},
      [normalizeOrgKey("Google")]: {},
      [normalizeOrgKey("Vals.ai")]: {},
      [normalizeOrgKey("CapArena")]: {},
    }

    // Registry logo wins when present (preserves full wordmark on EvaluatorLetterhead)
    expect(resolveOrgLogoSrc("Writer", orgMeta)).toBe("/org-logos/writer.svg")
    // Falls back to local logo registry when organizations.json omits `logo`
    expect(resolveOrgLogoSrc("OpenAI", orgMeta)).toBe("/org-logos/lh-openai.svg")
    expect(resolveOrgLogoSrc("Google", orgMeta)).toBe("/org-logos/si-google.svg")
    expect(resolveOrgLogoSrc("Vals.ai", orgMeta)).toBe("/org-logos/org-vals.svg")
    // Niche org with no canonical logo falls back cleanly to null (-> monogram)
    expect(resolveOrgLogoSrc("CapArena", orgMeta)).toBeNull()
    expect(monogramFor("CapArena")).toBe("CA")
  })

  it("uses local Eval Cards light/dark lockups across nav, footer, and embed plus local square mark/favicon without hotlinking evalevalai.com", () => {
    expect(existsSync(join(ROOT, "public", "branding", "evalcards-logo-light.png"))).toBe(true)
    expect(existsSync(join(ROOT, "public", "branding", "evalcards-logo-dark.png"))).toBe(true)
    expect(existsSync(join(ROOT, "public", "logo-horizontal.png"))).toBe(true)
    expect(existsSync(join(ROOT, "public", "branding", "evaleval-mark.svg"))).toBe(true)
    expect(existsSync(join(ROOT, "public", "logo-square.png"))).toBe(true)

    for (const relPath of [
      "components/navigation.tsx",
      "components/site-footer.tsx",
      "app/embed/layout.tsx",
    ]) {
      const content = readFileSync(join(ROOT, relPath), "utf8")
      expect(content, `${relPath} should reference /branding/evalcards-logo-light.png`).toContain(
        "/branding/evalcards-logo-light.png",
      )
      expect(content, `${relPath} should reference /branding/evalcards-logo-dark.png`).toContain(
        "/branding/evalcards-logo-dark.png",
      )
      expect(content, `${relPath} should not hotlink external evalevalai.com logo-square.png`).not.toContain(
        "https://evalevalai.com/assets/img/logo-square.png",
      )
    }

    const layoutContent = readFileSync(join(ROOT, "app/layout.tsx"), "utf8")
    expect(layoutContent).toContain("/branding/evaleval-mark.svg")
    expect(layoutContent).toContain("/logo-square.png")
    expect(layoutContent).not.toContain("https://evalevalai.com/assets/img/logo-square.png")
  })
})
