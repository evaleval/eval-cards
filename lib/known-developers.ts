// Model developers as the snapshot publishes them. The `developer` value is the
// registry organisation's display name; which spellings belong to an
// organisation is the registry's fact (its org aliases), so nothing here
// renames a developer or folds one into another. Lives in a neutral module
// (no `server-only`) so client components can call `isOfficialDeveloper`.

// The labs /models, leaderboards and the home page show by default, by the
// registry display name the snapshot publishes. A display choice: membership
// says nothing about which developer a model belongs to.
export const OFFICIAL_DEVELOPER_NAMES: ReadonlySet<string> = new Set([
  "01.AI",
  "AI21 Labs",
  "Aleph Alpha",
  "Alibaba",
  "Allen Institute for AI",
  "Amazon",
  "Ant Group",
  "Anthropic",
  "Apple",
  "Arcee AI",
  "BAAI",
  "Baidu",
  "BigScience",
  "ByteDance",
  "Cohere",
  "Contextual AI",
  "Databricks",
  "deepcogito",
  "DeepSeek",
  "EleutherAI",
  "Essential AI",
  "Fireworks AI",
  "Google",
  "Google DeepMind",
  "Google Research",
  "Huawei Noah & USTC",
  "Hugging Face",
  "HUMAIN",
  "IBM",
  "Inception Labs",
  "Inception42",
  "Institute of Foundation Models",
  "Intel",
  "Kuaishou",
  "LG AI Research",
  "Liquid AI",
  "LMSYS",
  "MBZUAI",
  "Meituan",
  "Meta",
  "Microsoft",
  "MiniMax",
  "Mistral AI",
  "Moonshot AI",
  "Nous Research",
  "NVIDIA",
  "OpenAI",
  "OpenBMB",
  "Perplexity AI",
  "Poolside",
  "Prime Intellect",
  "Princeton NLP",
  "QCRI",
  "Reka AI",
  "Salesforce",
  "Sarvam AI",
  "ServiceNow",
  "Shanghai AI Laboratory",
  "Snowflake",
  "Stability AI",
  "Stanford CRFM",
  "Stanford University",
  "StepFun",
  "Swiss AI Initiative",
  "Technology Innovation Institute",
  "Tencent",
  "Thinking Machines Lab",
  "TIGER-Lab",
  "Together AI",
  "Upstage",
  "UTTER Project",
  "Writer",
  "xAI",
  "Xiaomi",
  "Z.AI",
  "Zyphra",
])

/** URL parameter that records the reader's choice to list every developer
 *  (`?developers=all`) on views that show known labs by default. */
export const ALL_DEVELOPERS_PARAM = "developers"

export function allDevelopersFromUrl(): boolean {
  if (typeof window === "undefined") return false
  return new URLSearchParams(window.location.search).get(ALL_DEVELOPERS_PARAM) === "all"
}

export function isOfficialDeveloper(name: string | null | undefined): boolean {
  if (!name || typeof name !== "string") return false
  return OFFICIAL_DEVELOPER_NAMES.has(name.trim())
}
