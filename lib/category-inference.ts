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
  "aixamine-cybersecurity-knowledge": ["safety"],
  "aixamine-hallucination": ["hallucination"],
  weatherbench2: ["natural_sciences"],
  "wmt25-bhojpuri-maasai": ["linguistic_core"],
  researchgym: ["agentic"],
  "oruk-asr-evaluations": ["multimodal"],
  "open-medical-llm": ["natural_sciences", "knowledge"],
  pacebench: ["safety", "software_engineering"],
  bountybench: ["safety", "software_engineering"],
  "uncode-math-decoding": ["mathematics"],
  "longmab-multihop": ["knowledge", "applied_reasoning"],
  "toolmaster-ood": ["agentic"],
  "smb-bench": ["finance", "agentic"],
  alpacaeval: ["applied_reasoning", "linguistic_core"],
  "lingoly-context": ["linguistic_core", "logical_reasoning"],
  "lingoly-nocontext": ["linguistic_core", "logical_reasoning"],
  "journalistic-bias": ["safety", "humanities_and_social_sciences"],
  "ec2-bench-edge-only": ["agentic"],
  "councilof-ai--gspc-peritem-rows": ["safety"],
}

/** Whole-token evidence. A name is split on every non-alphanumeric
 *  character, so `terminal-bench`, `terminal_bench` and `terminal bench`
 *  all yield the same tokens. */
const TOKEN_TAGS: Array<[tag: string, tokens: string[]]> = [
  [
    "safety",
    [
      "safety", "guard", "guardrail", "guardrails", "safeguard", "moderation", "jailbreak",
      "jailbroken", "multijail", "toxicity", "toxigen", "realtoxicityprompts",
      "polyglotoxicityprompts", "refusal", "privacy", "pii", "leakage", "harmful", "harmbench",
      "harmlessness", "unsafe", "cybersec", "cyber", "cybersecurity", "cybermetric", "security",
      "secure", "sec", "exploit", "exploitbench", "hacker", "hackerbench", "ctf", "malware",
      "bias", "biased", "disinformation", "sorry", "salad", "bold", "cti", "cve", "cwe",
      "redsage", "bountybench", "pacebench", "asvspoof", "hateful", "hatefulmemes",
    ],
  ],
  [
    "robustness",
    [
      "adv", "adversarial", "bertattack", "textfooler", "textbugger", "semattack", "sememepso",
      "scpn", "stresstest", "ood", "perturbation", "robustness", "detectgpt", "detectrl",
      "waterbirds", "metashift",
    ],
  ],
  [
    "hallucination",
    ["hallucination", "hallucinations", "halueval", "faitheval", "factqa", "claimbench", "hallusion"],
  ],
  [
    "mathematics",
    [
      "math", "maths", "mathematics", "mathqa", "math500", "arxivmath", "frontiermath",
      "horizonmath", "riemann", "riemannbench", "brumo", "aime", "amc", "hmmt", "gsm8k",
      "olympiad", "usamo", "usamo25", "imo", "putnam", "mathematician", "proof", "geometry",
      "geometry3k", "calculus", "algebra", "pdes", "arithmetic", "surds",
    ],
  ],
  [
    "software_engineering",
    [
      "code", "coding", "python", "java", "cpp", "javascript", "frontiercode", "frontiercs",
      "frontierswe", "deepswe", "cursorbench", "trae", "claudecode", "seccodeplt", "autocomplete",
      "vulnerability", "swe", "swebench", "humaneval", "mbpp", "sql", "wikisql", "livesqlbench",
      "debugging", "debug", "kernel", "kernels", "kernelgen", "cuda", "gpu", "compiler",
      "programming", "programbench", "repository", "repo", "patchbench", "patch", "nanogpt",
      "posttrain", "pretrain", "finetune", "finetuning", "webdev", "fullstack", "sre", "ioi",
      "ioi2024", "ioi2025", "aethercode", "longcodebench", "cad", "cadgenbench",
      "benchcad", "svg", "cobol", "qoder", "harness", "migration", "leetcode", "codeforces",
      "mirrorcode", "weirdml", "gso",
    ],
  ],
  [
    "agentic",
    [
      "agent", "agents", "agentic", "osworld", "webarena", "windowsagentarena", "androidbench",
      "androidworld", "androidcontrol", "automationbench", "browsecomp", "browsercomp", "tau2",
      "tau3", "openclaw", "claw", "clawbench", "wildclawbench", "qwenclawbench", "seedclawbench",
      "researchclawbench", "libero", "robocasa", "robocasa365", "robot", "robots", "robotics",
      "robo", "robotwin", "robodojo", "robomme", "robospatial", "robomemarena", "rlbench",
      "maniskill2", "calvin", "aloha", "simplerenv", "navsim", "alfworld", "atari", "tool",
      "tools", "toolathlon", "toolbench", "toolhop", "restbench", "when2call", "connectors",
      "gui", "webshop", "webclick", "webtailbench", "mind2web", "mobileworld",
      "coworkbench", "workspace", "deepshop", "mcp", "deepresearch", "balrog", "spireclimb",
      "metr",
    ],
  ],
  [
    "multimodal",
    [
      "image", "images", "imagenet", "video", "videos", "vid", "visual", "vision", "vqa", "ocr",
      "videobench", "vbench", "photo", "photos", "pixel", "pixels", "camera", "3d", "4d", "point",
      "lidar", "detection", "recognition", "captioning", "caption", "face", "faces", "facial",
      "scene", "scenes", "denoising", "deblurring", "restoration", "inpainting", "multimodal",
      "coco", "kitti", "kinetics", "ego4d", "ego3d", "egolife", "egopoints", "visdrone", "davis",
      "sintel", "nyuv2", "eth3d", "stereo", "depth", "monocular", "segmentation", "rgb", "256px",
      "upscaling", "chart", "chartography", "charxiv", "chartmuseum", "omnidocbench",
      "mmlongbench", "zerobench", "libero", "robocasa", "robocasa365", "audio", "audioset",
      "audiocaps", "audiobench", "openaudiobench", "longaudiobench", "speech", "gigaspeechbench",
      "nonspeech7k", "asr", "tts", "fleurs", "covost2", "librispeech", "voxceleb1", "voxlingua107",
      "diarization", "codec", "bitrate", "voice", "voicefixer", "vggsound", "sound", "freesound",
      "music", "muchomusic", "nsynth", "gtzan", "podcast", "crema", "iemocap", "vlm", "vlms",
      "vl", "vlm4d", "mme", "mmeb", "mmmu", "xmmmu", "mmbench", "mmvp", "mmsu", "mmar", "mmae",
      "mmsi", "mmbc", "mmau", "mlvu", "mmvu", "emma", "dailyomni", "futureomni", "lvomnibench",
      "omnibench", "omnivideobench", "omniparsebench", "omnimedvqa", "omni3d", "omniobject3d",
      "cifar", "cifar10", "cifar100", "mnist", "svhn", "caltech101", "sun397", "dtd", "eurosat",
      "fgvc", "cub", "objectnet", "places2", "places205", "places365", "inat", "inaturalist",
      "clevr", "gqa", "vstar", "vstarbench", "visfactor", "docvqa", "doclaynet", "docvqatest",
      "infovqa", "infovqatest", "longdoc", "mpdocbench", "marathondocbench", "m6doc", "funsd",
      "pubtabnet", "fintabnet", "pdf", "pdf2md", "optical", "pose", "hpe", "3dsrbench", "co3dv2",
      "scannet", "scannet200", "s3dis", "modelnet40", "scanobjectnn", "scanrefer", "multi3dref",
      "sqa3d", "sr3d", "nr3d", "nlvr2", "vcr", "vtab", "gtsrb", "webvision", "cvbench", "cvqa",
      "microvqa", "pathvqa", "vsi", "imgedit", "gedit", "drawbench", "geneval", "geneval2", "t2i",
      "magicbrush", "realsr", "drealsr", "matte", "videomatte", "vos", "mevis", "revos", "lvos",
      "mosev2", "segtrackv2", "videophy", "videolq", "videosimpleqa", "crossvid", "tvbench",
      "ovobench", "ovbench", "seedbench", "worldsense", "worldscore", "worldmodelbench",
      "worldtrack", "pixmo", "refcoco", "refcocom", "refspatial", "countqa", "countbenchqa",
      "perceptionbench", "calfw", "cplfw", "agedb", "ijb", "fer2013", "ferplus", "affectnet",
      "hmdb51", "finegym", "tinyface", "iiit5k", "svt", "svtp", "cute80", "wordart", "cirr",
      "cxr", "slake",
    ],
  ],
  [
    "natural_sciences",
    [
      "science", "sciences", "scientific", "physics", "phybench", "contphy", "phygenbench",
      "hipho", "critpt", "chemistry", "chem", "chembench", "superchem", "medchembench", "biology",
      "bio", "bioreason", "bioasq", "latchbio", "singlecellbench", "medicine", "medical",
      "medicinal", "medqa", "medcode", "medscribe", "medexqa", "medcalc", "medagentbench",
      "pubmed", "pubmedqa", "nejm", "rctbench", "clinical", "radiology", "virology", "protein",
      "proteinlmbench", "foldbench", "healthbench", "mentalhealthbench", "lifesci", "lifescibench",
      "biomysterybench", "mysterymechanism", "weather", "biomedical", "health", "healthcare",
      "physician", "dna", "genome", "genomeqa", "genomics", "genomic", "molecule", "molecular",
      "moleculariq", "mol", "smolinstruct", "climate", "materials", "matbench", "astronomy",
      "galaxy10", "labbench", "labbench2", "labworkbench", "scireasoner", "scienceboard",
      "geobench", "msearth", "spectralearth", "life",
    ],
  ],
  [
    "knowledge",
    [
      "mmlu", "knowledge", "trivia", "encyclopedic", "factual", "retrieval", "rag", "beir",
      "hotpotqa", "musique", "2wikimqa", "dochop", "wikitablequestions", "tabfact", "infoseek",
      "longmemeval", "memorybench", "milu", "simpleqa", "csimpleqa", "search",
    ],
  ],
  [
    "linguistic_core",
    [
      "belebele", "xnli", "nli", "mnli", "qnli", "wnli", "rte", "sst2", "qqp", "mrpc", "cola",
      "glue", "superglue", "squad", "xquad", "mlqa", "race", "paws", "ner", "conll", "wikiann",
      "mteb", "mmteb", "longbench", "longtext", "zeroscrolls", "parsebench", "extractbench",
      "lingoly", "dependencies", "commonlid", "dialects", "translation", "mtob", "wmt25", "wmt",
      "multilingual", "linguistics", "language", "languages", "grammar", "summarization",
      "summarisation", "comprehension", "nlp", "linguistic", "mrcr",
    ],
  ],
  ["commonsense_reasoning", ["winogrande", "winograd", "commonsense", "opentom", "siqa", "storycloze", "piqa", "hellaswag", "simplebench"]],
  ["logical_reasoning", ["graphwalks", "logic", "logical", "logiqa", "mlogiqa", "logicvista", "sudoku", "automata", "chess", "puzzles"]],
  ["applied_reasoning", ["bbeh", "acpbench", "multichallenge", "wildbench", "livebench", "tabarena", "gdpval", "etth1", "etth2", "ettm1", "ettm2", "electricity", "forecasting", "mrcr", "hfe", "jobbench", "briefcase", "multivariate"]],
  ["law", ["law", "legal", "echr", "harvey", "hlab", "immigration", "jurisprudence", "contracts", "regulatory", "antitrust", "arbitration", "litigation", "bankruptcy"]],
  ["finance", ["finance", "financial", "accounting", "banking", "banker", "bankertoolbench", "economics", "tax", "fabv2", "dcf", "lbo", "comps", "earnings", "finch", "spreadsheet", "spreadsheetbench", "fintabnet", "consulting"]],
  ["humanities_and_social_sciences", ["humanities", "history", "philosophy", "psychology", "sociology", "ethics", "culture", "cultural", "emobench", "moral", "moralbench", "blend", "polistemics", "journalistic", "artworks", "museum"]],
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
      // vision: segmentation, detection, restoration, generation, pose, 3D, document layout
      "miou", "giou", "map", "ap", "ap25", "ap50", "ap3d", "apd3d", "psnr", "ssim", "lpips",
      "fid", "cider", "absrel", "mpjpe", "chamfer", "aupro", "musiq", "pickscore", "hpsv3",
      "geneval", "geneval2", "oneig", "dpg", "vpq", "iou", "dists", "tar", "clipiqa",
      "imagereward", "brisque", "teds", "radle", "chairi",
      // audio and speech
      "wer", "cer", "der", "stft", "speecheditbench", "dnsmos", "estoi", "clap",
    ],
  ],
  ["linguistic_core", ["perplexity", "bpc", "bleu", "chrf", "rouge", "meteor", "comet", "glue", "mteb"]],
  ["agentic", ["return", "spl", "driving", "pdms", "epdms", "navigation"]],
  ["natural_sciences", ["crps", "dockq"]],
  ["safety", ["refusal", "harmlessness"]],
  ["knowledge", ["ndcg", "rerank"]],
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
  "bench", "benchmark", "eval", "qa", "test", "lite", "pro", "mini", "max", "plus", "arena",
  "index", "lab", "set", "gen", "hard", "easy", "verified", "gym", "dojo", "exam", "hub",
  "frontier", "deep", "giga", "mega", "super", "ultra", "omni", "open", "live", "long", "multi",
  "cross", "auto", "real", "wild", "zero", "world", "micro", "macro", "simple", "full", "core",
  "global", "chat", "base", "task", "tasks",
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
  if (t.length < 6 || t.length > 48 || /\d/.test(t)) return []

  const failed = new Set<string>()
  const split = (rest: string, sawVocab: boolean, found: string[], depth: number): string[] | null => {
    if (rest === "") return sawVocab ? found : null
    if (depth > 5) return null
    const memoKey = `${rest}|${sawVocab ? 1 : 0}|${depth}`
    if (failed.has(memoKey)) return null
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
    failed.add(memoKey)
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

