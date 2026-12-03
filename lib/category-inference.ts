// Stopgap category inference for benchmarks the curated taxonomy has not
// reached yet.
//
// Where categories come from today, in order:
//   1. data/benchmarks/categories.json — ~550 hand-curated names → tags.
//   2. The producer's name regexes (evalcard_tags.py, mirrored in
//      lib/benchmark-schema `inferTagsFromBenchmark`), first match wins.
//   3. Otherwise the catch-all, "general".
// Steps 1–2 run in the producer and arrive as `derived_tags`. Step 2's
// regexes are anchored on `\b`, which treats `_` as a word character, so
// a slug like `mmlu_clinical_knowledge_am` or `healthbench-professional`
// matches nothing and most long-tail benchmarks fall through to step 3.
//
// This module only ever fills in for step 3: a benchmark whose producer
// tags are exactly ["general"]. It never overrides a curated or
// producer-derived tag, and everything it assigns is marked inferred so
// the UI can show it as such. Two kinds of evidence, both exact:
//   - the SOURCE, when a source is a single-subject suite; and
//   - whole TOKENS of the benchmark's own name or id.
// No substring or similarity matching: a benchmark never borrows a
// category from a name that merely resembles its own.
//
// The real fix is upstream (the taxonomy and the producer's rules); when
// that lands these tables should shrink to nothing.

/** Sources whose every benchmark shares a subject. */
const SOURCE_TAGS: Record<string, string[]> = {
  "aixamine-adversarial-robustness": ["robustness"],
  "aixamine-ood-robustness": ["robustness"],
  "aixamine-safety-alignment": ["safety"],
  "aixamine-jailbreak": ["safety"],
  "aixamine-over-refusal": ["safety"],
  "aixamine-model-data-privacy": ["safety"],
  "aixamine-fairness-bias": ["safety"],
  "aixamine-code-security": ["software_engineering", "safety"],
  "aixamine-hallucination": ["hallucination"],
  weatherbench2: ["natural_sciences"],
  "wmt25-bhojpuri-maasai": ["linguistic_core"],
  researchgym: ["agentic"],
}

/** Whole-token evidence. A name is split on every non-alphanumeric
 *  character, so `terminal-bench`, `terminal_bench` and `terminal bench`
 *  all yield the same tokens. */
const TOKEN_TAGS: Array<[tag: string, tokens: string[]]> = [
  [
    "safety",
    [
      "safety", "guard", "moderation", "jailbreak", "jailbroken", "multijail", "toxicity",
      "toxigen", "realtoxicityprompts", "polyglotoxicityprompts", "refusal", "privacy", "pii",
      "leakage", "harmful", "harmbench", "unsafe", "cybersec", "cyber", "cybersecurity",
      "security", "secure", "sec", "exploit", "exploitbench", "hacker", "hackerbench", "ctf", "malware",
    ],
  ],
  [
    "robustness",
    [
      "adv", "adversarial", "bertattack", "textfooler", "textbugger", "semattack", "sememepso",
      "scpn", "stresstest", "ood", "perturbation", "robustness",
    ],
  ],
  ["hallucination", ["hallucination", "hallucinations", "halueval", "faitheval", "factqa"]],
  [
    "mathematics",
    [
      "math", "maths", "mathematics", "mathqa", "arxivmath", "frontiermath", "riemannbench",
      "brumo", "aime", "gsm8k", "olympiad", "usamo", "imo", "putnam", "mathematician",
    ],
  ],
  [
    "software_engineering",
    [
      "code", "coding", "python", "java", "cpp", "javascript", "frontiercode", "frontiercs",
      "cursorbench", "trae", "claudecode", "seccodeplt", "autocomplete", "vulnerability", "swe",
      "humaneval", "mbpp", "sql", "debugging", "debug", "kernel", "kernels", "kernelgen",
      "cuda", "gpu", "compiler", "programming", "programbench", "repository", "patchbench",
      "patch", "nanogpt", "posttrain", "pretrain", "finetune", "finetuning",
    ],
  ],
  [
    "agentic",
    [
      "agent", "agents", "agentic", "osworld", "webarena", "windowsagentarena", "androidbench",
      "androidworld", "automationbench", "browsecomp", "tau2", "tau3", "openclaw", "libero",
      "robocasa365",
    ],
  ],
  [
    "multimodal",
    [
      "image", "images", "imagenet", "video", "videos", "vid", "visual", "vision", "vqa", "ocr",
      "videobench", "vbench", "photo", "photos", "pixel", "pixels", "camera", "3d", "point",
      "lidar", "detection", "recognition", "captioning", "caption", "face", "faces", "facial",
      "scene", "scenes", "denoising", "deblurring", "restoration", "inpainting", "multimodal",
      "coco", "kitti", "kinetics", "ego4d", "visdrone", "davis", "sintel", "nyuv2", "eth3d",
      "stereo", "depth", "monocular", "segmentation", "rgb", "256px", "upscaling", "chart",
      "chartography", "omnidocbench", "mmlongbench", "zerobench", "libero", "robocasa365",
      "audio", "audioset", "speech", "asr", "tts", "fleurs", "covost2", "librispeech",
      "voxceleb1", "diarization", "codec", "bitrate",
    ],
  ],
  [
    "natural_sciences",
    [
      "science", "sciences", "physics", "chemistry", "biology", "medicine", "medical",
      "medicinal", "clinical", "virology", "protein", "healthbench", "lifescibench",
      "biomysterybench", "weather", "biomedical", "health", "healthcare", "physician",
      "genomics", "molecule", "molecular", "climate", "materials", "astronomy", "bioasq", "life",
    ],
  ],
  ["knowledge", ["mmlu", "knowledge", "trivia", "encyclopedic", "factual", "retrieval", "rag"]],
  [
    "linguistic_core",
    [
      "belebele", "xnli", "nli", "mnli", "qnli", "rte", "sst2", "qqp", "squad", "translation",
      "mtob", "wmt25", "multilingual", "linguistics", "language", "languages", "grammar",
      "summarization", "summarisation", "comprehension", "nlp", "linguistic",
    ],
  ],
  ["commonsense_reasoning", ["winogrande", "winograd", "commonsense"]],
  ["logical_reasoning", ["graphwalks", "logic", "logical"]],
  ["law", ["law", "legal", "echr", "harvey", "jurisprudence", "contracts", "regulatory"]],
  ["finance", ["finance", "financial", "accounting", "banking", "economics", "tax"]],
  ["humanities_and_social_sciences", ["humanities", "history", "philosophy", "psychology", "sociology", "ethics", "culture", "cultural"]],
]

/**
 * Metric evidence. Many metrics only exist in one modality: nobody reports
 * PSNR on a text benchmark or WER on an image one. Matched as whole tokens
 * of the metric's display name.
 */
const METRIC_TAGS: Array<[tag: string, tokens: string[]]> = [
  [
    "multimodal",
    [
      // vision: segmentation, detection, restoration, generation, pose, 3D
      "miou", "giou", "map", "ap", "psnr", "ssim", "lpips", "fid", "cider", "absrel",
      "mpjpe", "chamfer", "aupro", "musiq", "pickscore", "hpsv3", "geneval", "oneig",
      "dpg", "vpq", "iou", "dists", "tar",
      // audio and speech
      "wer", "cer", "der", "stft", "speecheditbench",
    ],
  ],
  ["linguistic_core", ["perplexity", "bpc", "bleu", "chrf", "rouge", "meteor"]],
  ["software_engineering", ["pass"]],
  ["agentic", ["return", "spl", "driving", "pdms"]],
  ["natural_sciences", ["crps"]],
  ["safety", ["refusal"]],
  ["knowledge", ["ndcg", "rerank", "recall"]],
]

const METRIC_INDEX: Map<string, string[]> = (() => {
  const index = new Map<string, string[]>()
  for (const [tag, tokens] of METRIC_TAGS) {
    for (const token of tokens) index.set(token, [...(index.get(token) ?? []), tag])
  }
  return index
})()

const TOKEN_INDEX: Map<string, string[]> = (() => {
  const index = new Map<string, string[]>()
  for (const [tag, tokens] of TOKEN_TAGS) {
    for (const token of tokens) index.set(token, [...(index.get(token) ?? []), tag])
  }
  return index
})()

/** Word parts that carry no subject: a compound may contain them freely. */
const NEUTRAL_PARTS = [
  "bench", "eval", "qa", "test", "lite", "pro", "mini", "max", "plus", "arena", "index", "lab",
  "set", "gen", "hard", "easy", "verified",
]

const VOCAB_BY_LENGTH: string[] = [...TOKEN_INDEX.keys()]
  .filter((word) => word.length >= 3 && !/\d/.test(word))
  .sort((a, b) => b.length - a.length)

/**
 * Categories for a run-together name: "secureswe", "posttrainbench",
 * "lifeval", "mathvista". Benchmark names are routinely compounds, and a
 * whole-word match sees none of the words inside them. Two readings, the
 * single rule:
 *
 *   The token splits COMPLETELY into vocabulary words and neutral parts
 *   (secure + swe; posttrain + bench). "eval" may share its first letter
 *   with the word before it, the way such names are coined (life + eval =
 *   lifeval). A partial match is not enough: "reagents" contains "agents"
 *   and "barcode" contains "code", and neither is about either.
 *
 * Still exact string evidence from the benchmark's own name: nothing is
 * matched by resemblance to another benchmark.
 */
export function compoundTags(token: string): string[] {
  const t = token.toLowerCase()
  if (t.length < 6 || /\d/.test(t)) return []

  const split = (rest: string, sawVocab: boolean, found: string[], depth: number): string[] | null => {
    if (rest === "") return sawVocab ? found : null
    if (depth > 5) return null
    for (const word of VOCAB_BY_LENGTH) {
      if (rest.startsWith(word)) {
        const tail = rest.slice(word.length)
        const next = [...found, ...(TOKEN_INDEX.get(word) ?? [])]
        const done = split(tail, true, next, depth + 1)
        if (done) return done
        // life + eval: the "e" is shared.
        if (word.endsWith("e") && tail.startsWith("val")) {
          const shared = split(`e${tail}`, true, next, depth + 1)
          if (shared) return shared
        }
      }
    }
    for (const part of NEUTRAL_PARTS) {
      if (rest.startsWith(part)) {
        const done = split(rest.slice(part.length), sawVocab, found, depth + 1)
        if (done) return done
      }
    }
    return null
  }
  const whole = split(t, false, [], 0)
  return whole ? [...new Set(whole)] : []
}

export function tokenize(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

/**
 * Categories for a benchmark the producer left in the catch-all. Returns
 * an empty list when there is no exact evidence, which leaves the
 * benchmark uncategorised rather than guessed.
 */
export interface CategoryEvidence {
  names: Array<string | null | undefined>
  sourceSlugs: readonly string[]
  /** Display name of the metric the benchmark leads with. */
  metric?: string | null
  /** Domain and task phrases from the benchmark card and from EEE's own
   *  tags, e.g. "mathematics", "multiple-choice questions", "coding". */
  domains?: Array<string | null | undefined>
  /** Dataset names the results cite (source_data.dataset_name). */
  datasets?: Array<string | null | undefined>
  /** Free text: the card's overview and goal. Weakest evidence. */
  prose?: Array<string | null | undefined>
}

/** Which kind of evidence settled a benchmark's categories. */
export type CategoryBasis = "name" | "metric" | "card" | "dataset" | "description" | "source"

/** Prose evidence needs a word to recur, or one stray mention ("unlike
 *  code benchmarks, …") would file a benchmark under code. */
const PROSE_MIN_HITS = 2

export function inferCategories(input: CategoryEvidence): string[] {
  return inferCategoriesWithBasis(input).tags
}

/**
 * Evidence is tried strongest first, and the first kind that yields
 * anything decides: the benchmark's own name, then the metric it is
 * scored with, then the card's and EEE's declared domains and tasks, then
 * the dataset it cites, then its description, then the company it keeps
 * (a single-subject source). Every kind is matched on whole words against
 * the same vocabulary, so no step can produce a tag the others could not.
 */
export function inferCategoriesWithBasis(input: CategoryEvidence): {
  tags: string[]
  basis: CategoryBasis | null
} {
  const fromTexts = (texts: Array<string | null | undefined>, minHits = 1, compounds = false) => {
    const hits = new Map<string, number>()
    for (const text of texts) {
      if (!text) continue
      for (const token of tokenize(text)) {
        const exact = TOKEN_INDEX.get(token)
        // Compounds are read only in names, where a run-together word is a
        // coinage; in prose it is far more often an ordinary word.
        for (const tag of exact ?? (compounds ? compoundTags(token) : [])) hits.set(tag, (hits.get(tag) ?? 0) + 1)
      }
    }
    return [...hits.entries()]
      .filter(([, n]) => n >= minHits)
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag)
      .slice(0, 3)
  }
  const fromMetric = () => {
    const found: string[] = []
    for (const token of tokenize(input.metric ?? "")) {
      for (const tag of METRIC_INDEX.get(token) ?? []) if (!found.includes(tag)) found.push(tag)
    }
    return found
  }
  const fromSource = () => {
    if (input.sourceSlugs.length === 0 || !input.sourceSlugs.every((slug) => SOURCE_TAGS[slug])) return []
    const found: string[] = []
    for (const slug of input.sourceSlugs) for (const tag of SOURCE_TAGS[slug]) if (!found.includes(tag)) found.push(tag)
    return found
  }

  const steps: Array<[CategoryBasis, () => string[]]> = [
    ["name", () => fromTexts(input.names, 1, true)],
    ["metric", fromMetric],
    ["card", () => fromTexts(input.domains ?? [])],
    ["dataset", () => fromTexts(input.datasets ?? [], 1, true)],
    ["description", () => fromTexts(input.prose ?? [], PROSE_MIN_HITS)],
    ["source", fromSource],
  ]
  for (const [basis, run] of steps) {
    const tags = run()
    if (tags.length > 0) return { tags: tags.slice(0, 3), basis }
  }
  return { tags: [], basis: null }
}

