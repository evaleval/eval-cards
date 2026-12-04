// Canonical-name helpers for model developers. Lives in a neutral module
// (no `server-only`) so client components can call `isOfficialDeveloper`.

export const KNOWN_DEVELOPER_NAMES: Record<string, string> = {
  openai: "OpenAI",
  google: "Google",
  "google-deepmind": "Google DeepMind",
  anthropic: "Anthropic",
  meta: "Meta",
  "meta-llama": "Meta",
  microsoft: "Microsoft",
  mistralai: "Mistral AI",
  "mistral-ai": "Mistral AI",
  deepseek: "DeepSeek",
  "deepseek-ai": "DeepSeek",
  cohere: "Cohere",
  "cohereforai": "Cohere",
  nvidia: "NVIDIA",
  alibaba: "Alibaba",
  qwen: "Alibaba",
  amazon: "Amazon",
  apple: "Apple",
  ibm: "IBM",
  "ibm-granite": "IBM",
  xai: "xAI",
  "x-ai": "xAI",
  "01-ai": "01.AI",
  "01_ai": "01.AI",
  "ai21-labs": "AI21 Labs",
  ai21labs: "AI21 Labs",
  "allen-institute-for-ai": "Allen Institute for AI",
  allenai: "Allen Institute for AI",
  "bytedance-seed": "ByteDance",
  huggingface: "Hugging Face",
  huggingfaceh4: "Hugging Face",
  "inception-labs": "Inception Labs",
  inceptionlabs: "Inception Labs",
  "lg-ai-research": "LG AI Research",
  "liquid-ai": "Liquid AI",
  liquidai: "Liquid AI",
  "aleph-alpha": "Aleph Alpha",
  minimaxai: "MiniMax",
  moonshotai: "Moonshot AI",
  nousresearch: "Nous Research",
  "reka-ai": "Reka AI",
  "reka_ai": "Reka AI",
  sarvamai: "Sarvam AI",
  "stability-ai": "Stability AI",
  "stability_ai": "Stability AI",
  stabilityai: "Stability AI",
  "stepfun-ai": "StepFun",
  "zhipu-ai": "Z.AI",
  "zhipu_ai": "Z.AI",
  "zai-org": "Z.AI",
  deepcogito: "DeepCogito",
  "deep-cogito": "DeepCogito",
  mbzuai: "MBZUAI",
  servicenow: "ServiceNow",
}

// Canonical display names treated as "official" model-developer organisations.
// MIRRORS the registry's `canonical_orgs.kind == 'lab'` set — the `developer`
// string the backend emits is already the org's canonical display_name, so we
// match on it directly. Keep in sync when curated labs are added to the registry
// (eval-card-registry/seed/orgs.yaml). Durable follow-up: have the producer emit
// an `is_official` flag on the developer list so this hand-maintained set can be
// retired. (KNOWN_DEVELOPER_NAMES values are a subset, included via the spread.)
export const OFFICIAL_DEVELOPER_NAMES: Set<string> = new Set([
  ...Object.values(KNOWN_DEVELOPER_NAMES),
  "01.AI",
  "AI21 Labs",
  "Aleph Alpha",
  "Allen Institute for AI",
  "Baidu",
  "BigScience",
  "ByteDance",
  "Databricks",
  "DeepCogito",
  "EleutherAI",
  "Google DeepMind",
  "Hugging Face",
  "Inception Labs",
  "LG AI Research",
  "Liquid AI",
  "MBZUAI",
  "MiniMax",
  "Moonshot AI",
  "Nous Research",
  "Perplexity AI",
  "Reka AI",
  "Sarvam AI",
  "ServiceNow",
  "Snowflake",
  "Stability AI",
  "Stanford CRFM",
  "Stanford University",
  "StepFun",
  "Technology Innovation Institute",
  "Tencent",
  "Upstage",
  "Writer",
  "Xiaomi",
  "Z.AI",
])

export function normalizeDeveloperName(name: string): string {
  const key = name.trim().toLowerCase()
  if (KNOWN_DEVELOPER_NAMES[key]) return KNOWN_DEVELOPER_NAMES[key]
  // Title-case if the name is all-lowercase and not a compound like "01-ai"
  if (name === name.toLowerCase() && /^[a-z]/.test(name)) {
    return name.charAt(0).toUpperCase() + name.slice(1)
  }
  return name
}

export function isOfficialDeveloper(name: string): boolean {
  return OFFICIAL_DEVELOPER_NAMES.has(normalizeDeveloperName(name))
}
