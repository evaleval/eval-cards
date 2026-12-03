// Brand marks for model developers, by name.
//
// Only labs with a mark on disk are listed; any other known lab renders
// the app's monogram tile (components/lab-logo). Two icon sets, both
// under public/org-logos: Simple Icons (si-*.svg, the set already used for
// evaluators) and LobeHub Icons (lh-*.svg, MIT), which carries the AI labs
// Simple Icons does not (OpenAI, Microsoft, xAI, Amazon, IBM, Cohere, ...).
//
// The durable home for this is the registry's organizations sidecar, which
// already carries `logo` for evaluators; when it carries labs too, this
// table should go.

const LOGO_FILES: Record<string, string> = {
  anthropic: "si-anthropic.svg",
  google: "si-google.svg",
  "google deepmind": "si-google.svg",
  meta: "si-meta.svg",
  deepseek: "si-deepseek.svg",
  alibaba: "si-alibabacloud.svg",
  qwen: "si-qwen.svg",
  "mistral ai": "si-mistralai.svg",
  mistralai: "si-mistralai.svg",
  nvidia: "si-nvidia.svg",
  apple: "si-apple.svg",
  bytedance: "si-bytedance.svg",
  baidu: "si-baidu.svg",
  minimax: "si-minimax.svg",
  perplexity: "si-perplexity.svg",
  "hugging face": "huggingface.svg",
  huggingface: "huggingface.svg",
  databricks: "si-databricks.svg",
  xiaomi: "si-xiaomi.svg",
  huawei: "si-huawei.svg",
  samsung: "si-samsung.svg",
  intel: "si-intel.svg",
  snowflake: "si-snowflake.svg",
  openai: "lh-openai.svg",
  microsoft: "lh-microsoft.svg",
  xai: "lh-xai.svg",
  "moonshot ai": "lh-moonshot.svg",
  moonshot: "lh-moonshot.svg",
  "z.ai": "lh-zhipu.svg",
  "zhipu ai": "lh-zhipu.svg",
  zhipu: "lh-zhipu.svg",
  cohere: "lh-cohere.svg",
  amazon: "lh-aws.svg",
  ibm: "lh-ibm.svg",
  "stability ai": "lh-stability.svg",
  "ai21 labs": "lh-ai21.svg",
  tencent: "lh-tencent.svg",
  "01.ai": "lh-zeroone.svg",
  "inception labs": "lh-inception.svg",
  "liquid ai": "lh-liquid.svg",
  upstage: "lh-upstage.svg",
  reka: "lh-reka.svg",
}

/** Path of a developer's mark, or null when none is on disk. Matched on
 *  the whole name, case-insensitively: no partial matches, so "Meta" never
 *  lends its mark to "Metaculus". */
export function labLogoSrc(developer: string | null | undefined): string | null {
  const key = developer?.trim().toLowerCase()
  if (!key) return null
  const file = LOGO_FILES[key]
  return file ? `/org-logos/${file}` : null
}
