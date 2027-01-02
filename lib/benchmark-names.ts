// Display names and version series for the benchmark index.
//
// Two separate jobs, both deterministic and both conservative:
//
//   1. `displayName` tidies names that arrive as raw slugs
//      ("terminal bench 1 0", "kitti 3d object detection"). A name that
//      already carries capitals was written by a person and is left
//      exactly as it is.
//
//   2. `detectSeries` finds benchmarks that are versions or editions of
//      one another (Terminal-Bench 2.0 / 2.1, AIME 2024 / 2025) so the
//      index can list them as one row. Versions are GROUPED for
//      navigation only: each keeps its own leaderboard, because scores on
//      different versions of a benchmark are not comparable.

const ACRONYMS = new Set([
  "ai", "api", "asr", "tts", "qa", "vqa", "ocr", "nli", "mnli", "qnli", "xnli", "wnli", "rte",
  "qqp", "mrpc", "sts", "sst2", "glue", "mmlu", "cmmlu", "mmmlu", "hle", "aime", "amc", "hmmt",
  "imo", "usamo", "usaco", "ioi", "ipho", "coco", "kitti", "llm", "llms", "vlm", "vlms", "sql",
  "ctf", "cve", "cwe", "pii", "ner", "crps", "rgb", "gdm", "swe", "arc", "agi", "mrcr", "bfs",
  "nlq", "uav", "ood", "cot", "sota", "auc", "wmt", "mteb", "mmteb", "mmeb", "csv", "aa", "bfcl",
  "cad", "fgvc", "gdpval", "cli", "gui", "pdf", "svg", "cpp", "js", "ts", "wer", "cer", "hpe",
  "rl", "ml", "cv", "nlp", "ui", "os", "mcq", "bbh", "bbeh", "mbpp", "paws", "piqa", "siqa",
  "copa", "xcopa", "beir", "mnist", "svhn", "dtd", "gqa", "clevr", "lfw", "ijb", "s3dis", "vtab",
  "gtsrb", "cxr", "hlab", "emb", "fab", "rsi", "sre", "lcb", "dcf", "lbo", "esg", "a2j", "cua", "mcp",
  "mle", "pmc", "wmdp", "lsat", "coraal", "sifo", "crux", "erqa", "mlqa", "mlvu", "mtvqa", "vcr",
  "vatex", "udpos", "cnmo", "cluewsc", "milu", "nejm", "rct", "mmmu", "mme", "mmau",
  "echr", "php", "scpn", "ascii", "rot13", "mmvu",
  "lmca", "vpct", "ebr", "gso", "otis", "balrog", "metr",
])

/** Names with a spelling of their own that title-casing would get wrong. */
const PROPER: Record<string, string> = {
  openai: "OpenAI", lmarena: "LMArena", osworld: "OSWorld", webarena: "WebArena",
  imagenet: "ImageNet", librispeech: "LibriSpeech", browsecomp: "BrowseComp",
  livebench: "LiveBench", livecodebench: "LiveCodeBench", healthbench: "HealthBench",
  frontiermath: "FrontierMath", frontierswe: "FrontierSWE", frontiercode: "FrontierCode",
  mirrorcode: "MirrorCode", posttrainbench: "PosttrainBench", dtbench: "DTBench",
  weirdml: "WeirdML", spireclimb: "SpireClimb", cadeval: "CADEval", clbench: "CL-Bench",
  proofbench: "ProofBench", exploitbench: "ExploitBench", simplebench: "SimpleBench",
  gsm8k: "GSM8K",
  nyuv2: "NYUv2", bench2drive: "Bench2Drive", co3dv2: "CO3Dv2", div2k: "DIV2K",
  robotwin: "RoboTwin",
  covost2: "CoVoST 2", fleurs: "FLEURS", youtube: "YouTube", libero: "LIBERO",
  factqa: "FactQA", trustllm: "TrustLLM", cybersec: "CyberSec", seccodeplt: "SecCodePLT",
  cyberseceval: "CyberSecEval", graphwalks: "GraphWalks", humaneval: "HumanEval",
  truthfulqa: "TruthfulQA", wildguard: "WildGuard", androidworld: "AndroidWorld",
  squad: "SQuAD", gpqa: "GPQA", bbh: "BBH", ifeval: "IFEval", swebench: "SWE-bench",
  terminalbench: "Terminal-Bench", longmemeval: "LongMemEval", claimbench: "ClaimBench",
  musique: "MuSiQue", charxiv: "CharXiv", biomysterybench: "BioMysteryBench",
  gdpval: "GDPval", fabv2: "FABv2", elo: "Elo", pdes: "PDEs", aethercode: "AetherCode",
  longcodebench: "LongCodeBench", pubmedqa: "PubMedQA", hotpotqa: "HotpotQA",
  medqa: "MedQA", medcode: "MedCode", chembench: "ChemBench", mathvista: "MathVista",
  docvqa: "DocVQA", chartqa: "ChartQA", textvqa: "TextVQA", infovqa: "InfoVQA",
  pathvqa: "PathVQA", omnimedvqa: "OmniMedVQA", opentom: "OpenToM", emobench: "EmoBench",
  hellaswag: "HellaSwag", winogrande: "WinoGrande", boolq: "BoolQ", musr: "MuSR",
  bigcodebench: "BigCodeBench", wildbench: "WildBench", alpacaeval: "AlpacaEval",
  rewardbench: "RewardBench", harmbench: "HarmBench", legalbench: "LegalBench",
  omnidocbench: "OmniDocBench", omniparsebench: "OmniParseBench",
  omnivideobench: "OmniVideoBench", gigaspeechbench: "GigaSpeechBench",
  audiobench: "AudioBench", evalplus: "EvalPlus", deepmind: "DeepMind", deepseek: "DeepSeek",
  aixamine: "aiXamine", halueval: "HaluEval", faitheval: "FaithEval",
  gendercare: "GenderCare", selfcheckgpt: "SelfCheckGPT", triviaqa: "TriviaQA",
  simpleqa: "SimpleQA", xstest: "XSTest", confaide: "ConfAIde",
  simplesafetytests: "SimpleSafetyTests", decodingtrust: "DecodingTrust",
  oktest: "OKTest", vectara: "Vectara", enron: "Enron",
  zerobench: "ZEROBench", babyvision: "BabyVision", simplevqa: "SimpleVQA",
  lvbench: "LVBench", mvbench: "MVBench",
  advglue: "AdvGLUE", bertattack: "BERTAttack", textfooler: "TextFooler",
  textbugger: "TextBugger", sememepso: "SememePSO", semattack: "SemAttack",
  stresstest: "StressTest", advfever: "AdvFEVER", advsquad: "AdvSQuAD",
  base64: "Base64", leetspeak: "Leetspeak", csharp: "C#", cpp: "C++",
}

/** A name with no capital letter anywhere is a slug nobody styled. */
export function isRawSlug(name: string): boolean {
  return name !== "" && name === name.toLowerCase() && /[a-z]/.test(name)
}

// ---------------------------------------------------------------------------
// The lexicon: spellings learned from the corpus instead of listed by hand.
//
// The same benchmark arrives styled from one source ("HealthBench",
// "SWE-bench Verified") and as a slug from another
// ("healthbench-professional", "swe-bench-verified"). Rather than keep a
// table of correct spellings, every styled spelling that appears anywhere
// in the corpus, or in the curated category file, is collected once and
// then applied to every name. Two levels:
//   - whole names, matched ignoring case and separators, so a slug takes
//     the exact form a person already wrote for that benchmark; and
//   - single words, so "healthbench-professional" still gets "HealthBench"
//     when no one has styled that particular variant.
// ---------------------------------------------------------------------------

export interface NameLexicon {
  /** tight whole-name key → styled whole name */
  names: Map<string, string>
  /** lowercase word → styled word */
  words: Map<string, string>
  /** counts some name writes joined to their noun, lower case ("8-needle") */
  counts?: Set<string>
  /** exact curated whole-benchmark spellings (e.g. "MASK", "BLINK", "FRAMES") */
  curatedNames?: Set<string>
}

// "*" is kept: V*Bench (visual search) is a different benchmark from VBench.
const tightKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9+*]/g, "")
const capitalCount = (value: string) => (value.match(/[A-Z]/g) ?? []).length
/** "Bfcl", "Mrcr": a first-letter capital is what a machine does to a
 *  slug, so it is not evidence of a spelling. */
const isNaiveCapital = (word: string) =>
  word.length > 1 && /^[A-Z][a-z0-9+]*$/.test(word)
/** Ordinary words that some sources shout ("ZERO SHOT", "TEST", "LAW", "OR");
 *  their capitals are emphasis or split codes, not a spelling, so they are never learned. */
const SHOUTED_WORDS = new Set([
  "zero", "shot", "few", "one", "two", "five", "test", "dev", "val", "full", "base", "chat",
  "hard", "easy", "mini", "lite", "pro", "plus", "long", "short", "raw", "all", "and", "the",
  "with", "for", "real", "data", "task", "tasks", "only", "no", "tools", "text", "overall",
  "normal", "augmented", "average", "avg", "main", "public", "private", "verified",
  // Common English words/prepositions & split labels that appear in ALL-CAPS in
  // some datasets (e.g. "OR-Bench", "LAW-EN", "Moments IN Time", "adult EDUCATION").
  "in", "or", "of", "to", "at", "by", "on", "as", "an", "is", "be", "so", "we", "he", "us",
  "it", "up", "if", "law", "fin", "art", "big", "core", "head", "mask", "music", "prism",
  "frames", "frame", "age", "sex", "education", "bible", "romantic", "child", "old",
  "sea", "van", "tiger", "sorry", "salad", "ruler",
  "pope", "blink", "nova", "mega", "augment", "checklist", "stresstest",
  "lifestyle", "ideology", "workhours", "worktype", "tweet", "python", "java", "javascript",
  "php", "csharp", "shake", "pie", "elo", "vibe",
])
/** Words in SHOUTED_WORDS that are genuine uppercase acronyms when they are the
 *  entire standalone benchmark name (even when `displayName` runs without a lexicon). */
const STANDALONE_ACRONYM_NAMES = new Set([
  "blink", "frames", "if", "mask", "pope", "ruler", "vibe",
])
const isStyledWord = (word: string) =>
  capitalCount(word) > 0 &&
  !isNaiveCapital(word) &&
  !(word === word.toUpperCase() && SHOUTED_WORDS.has(word.toLowerCase()))

/** True for a hyphenated word whose parts are only lowercase or naive Title Case
 *  (e.g. "Pii-Bench", "Osworld-2.0", "Llm-Judge", "Ioi-v1", "Fabv2-1"). Machine
 *  title-casers emit these from slugs; they should be styled part-by-part while
 *  preserving hyphens, unlike genuinely human-styled tokens ("MMLU-Pro", "SWE-bench"). */
function isMachineTitledHyphenated(word: string): boolean {
  if (!/[-_]/.test(word)) return false
  const parts = word.split(/[-_]+/).filter(Boolean)
  if (parts.length < 2) return false
  return parts.every((p) => p === p.toLowerCase() || isNaiveCapital(p))
}

export function buildLexicon(
  names: Iterable<string>,
  curated: Iterable<string> = [],
): NameLexicon {
  const wordVotes = new Map<string, Map<string, number>>()
  const nameVotes = new Map<string, Map<string, number>>()
  const vote = (table: Map<string, Map<string, number>>, key: string, form: string, weight: number) => {
    const forms = table.get(key) ?? new Map<string, number>()
    forms.set(form, (forms.get(form) ?? 0) + weight)
    table.set(key, forms)
  }
  const counts = new Set<string>()
  const learn = (raw: string, weight: number) => {
    const name = raw.replace(/\s+/g, " ").trim()
    if (!name) return
    const words = name.split(/[\s\-_/]+/).filter(Boolean)
    // Any capital at all makes a whole name evidence: "Terminal Bench 3.0"
    // is how a slugged "terminal bench 3 0" should read.
    if (name !== name.toLowerCase()) vote(nameVotes, tightKey(name), name, weight)
    for (const m of name.matchAll(/(?:^|\s)(\d{1,2}-[A-Za-z]+)(?=$|[\s@/(])/g)) counts.add(m[1].toLowerCase())
    for (const word of words) {
      const clean = word.replace(/^[^A-Za-z0-9+]+|[^A-Za-z0-9+]+$/g, "")
      if (isStyledWord(clean)) vote(wordVotes, clean.toLowerCase(), clean, weight)
    }
  }
  for (const name of names) learn(name, 1)
  // A curated spelling outweighs a handful of scraped ones.
  const curatedNames = new Set<string>()
  for (const name of curated) {
    const clean = name.replace(/\s+/g, " ").trim()
    if (clean) curatedNames.add(clean)
    learn(name, 3)
  }

  const winner = (forms: Map<string, number>) =>
    [...forms.entries()].sort((a, b) => b[1] - a[1] || capitalCount(b[0]) - capitalCount(a[0]))[0][0]
  const lexicon: NameLexicon = { names: new Map(), words: new Map(), counts, curatedNames }
  for (const [key, forms] of nameVotes) lexicon.names.set(key, winner(forms))
  for (const [key, forms] of wordVotes) lexicon.words.set(key, winner(forms))
  return lexicon
}

/** Word endings that are themselves names, capitalised wherever they end
 *  a slugged word: exploitbench → ExploitBench, corpusqa → CorpusQA. */
const SUFFIXES: Array<[string, string]> = [
  ["bench", "Bench"],
  ["qa", "QA"],
  ["gpt", "GPT"],
  ["llm", "LLM"],
]

function styleToken(token: string, lexicon?: NameLexicon, fromTitleCase = false): string {
  const lower = token.toLowerCase()
  // A version keeps the form it was written in ("v1.1"), never a spelling
  // learned from another name.
  if (/^v\d+(\.\d+)*$/.test(lower)) return token
  if (PROPER[lower]) return PROPER[lower]
  const learned = lexicon?.words.get(lower)
  // When restyling an already Title-Cased word (e.g. "Law" in "Case Law v2"),
  // only accept mixed-case CamelCase spellings from the corpus lexicon (like
  // "HealthBench" or "MuSiQue") — never random ALL-CAPS codes scraped from splits.
  if (learned && (!fromTitleCase || (/[a-z]/.test(learned) && /[A-Z]/.test(learned)))) {
    return learned
  }
  if (ACRONYMS.has(lower)) return lower.toUpperCase()
  if (/^\d+d$/.test(lower)) return lower.toUpperCase() // 3d → 3D
  // A token with a digit in it is an identifier (128k, 850hpa, lead7d,
  // tau2); restyling those invents spellings, so they pass through.
  if (/\d/.test(token)) return token
  // A stray single letter is a slugged apostrophe-s or an option label.
  if (token.length === 1) return token
  for (const [suffix, styled] of SUFFIXES) {
    if (lower.length > suffix.length + 2 && lower.endsWith(suffix)) {
      const stem = lower.slice(0, -suffix.length)
      return stem.charAt(0).toUpperCase() + stem.slice(1) + styled
    }
  }
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

/**
 * Tidy a benchmark name for display.
 *
 * If someone, somewhere in the corpus, already wrote this exact name with
 * proper styling, that spelling is used. Otherwise the name is styled
 * word by word: a word a person styled ("MMLU-Pro", "SWE-bench", "CSE")
 * is left exactly as written; a lowercase slug turns hyphens/underscores
 * into spaces and styles each part; a machine-title-cased hyphenated token
 * ("Pii-Bench", "Osworld-2.0", "Llm-Judge") styles each part while keeping
 * its hyphens.
 */
/** Words after which two spaced digits are NOT a decimal version (e.g. "Level 1 2"). */
const NON_VERSION_PRECEDERS = new Set([
  "level", "part", "turn", "shot", "pass", "top", "step", "tier", "tiers", "grade",
  "phase", "round", "stage", "guard", "eval", "combination", "split", "class",
])

/** Collapse spaced/hyphenated decimal versions like `"VIBE Code v1 1 1"` → `"VIBE Code v1.1.1"`,
 *  `"VCB-1-100-v1-1"` → `"VCB-1-100 v1.1"`, `"FABv2 1"` → `"FAB v2.1"`, `"OmniDocBench v1 5"` → `"OmniDocBench v1.5"`,
 *  and `"RoboTwin 2 0 Easy"` → `"RoboTwin 2.0 Easy"` without touching years, dates, ranges, or counts. */
export function normalizeSpacedDecimalVersion(text: string, counts?: ReadonlySet<string>): string {
  // 1. Attached acronym + v-version: `FABv2-1` / `FABv2 1` → `FAB v2.1`, `EMBv1-1` → `EMB v1.1`
  let out = text.replace(
    /\b([A-Za-z]{2,})(v)(\d{1,2})[\s_-]+(\d)(?:[\s_-]+(\d))?(?![-_][A-Za-z])(?![\s_-]*\d)(?=$|[\s\-_/])/g,
    (full, stem: string, v: string, major: string, minor: string, patch?: string) => {
      // Only split when stem is an acronym or known uppercase/lowercase prefix (e.g. FAB, EMB),
      // never a normal English word ending in "v".
      if (stem.length > 5 && stem !== stem.toUpperCase()) return full
      return patch != null ? `${stem} ${v.toLowerCase()}${major}.${minor}.${patch}` : `${stem} ${v.toLowerCase()}${major}.${minor}`
    },
  )

  // 2. Explicit 3-part v-prefixed semver: `v1 1 1` / `v1-1-1` → `v1.1.1`, `v0 0 3` → `v0.0.3`.
  // Single-digit minor & patch with no trailing digit avoids dates like `v5 24 12 25 2`.
  out = out.replace(
    /(^|[\s\-_/])(v)(\d{1,2})[\s_-]+(\d)[\s_-]+(\d)(?![-_][A-Za-z])(?![\s_-]*\d)(?=$|[\s\-_/])/gi,
    (_full, sep: string, v: string, major: string, minor: string, patch: string) =>
      `${sep === "-" || sep === "_" ? " " : sep}${v.toLowerCase()}${major}.${minor}.${patch}`,
  )

  // 3. Explicit 2-part v-prefixed major minor: `v1 5` → `v1.5`, `v2-1` → `v2.1`.
  // The minor must stand alone: "v2 8-needle" is version 2 with 8 needles
  // (also when written "v2 8 needle", if any name in the corpus joins the
  // count to its noun) and "v5 24 12 25 2" is a date window, so neither is
  // a dotted version.
  out = out.replace(
    /(^|[\s\-_/])(v)(\d{1,2})[\s_-]+(\d{1,2})(?![-_][A-Za-z])(?![\s_-]+\d)(?=$|[\s\-_/])(?=[\s_-]*([A-Za-z]+)?)/gi,
    (full, sep: string, v: string, major: string, minor: string, next?: string) => {
      if (next && counts?.has(`${minor}-${next.toLowerCase()}`)) return full
      return `${sep === "-" || sep === "_" ? " " : sep}${v.toLowerCase()}${major}.${minor}`
    },
  )

  // 4. Separate hyphen-glued `-v1.1` / `-v1.1.1` / `-v2` from preceding token:
  //    `EMB-v1.1` → `EMB v1.1`, `VCB-1-100-v1.1` → `VCB-1-100 v1.1`, `MMEB-V2` → `MMEB v2`.
  out = out.replace(
    /([A-Za-z0-9])-(v\d+(?:\.\d+)*)(?=$|[\s\-_/])/gi,
    (_full, pre: string, ver: string) => `${pre} ${ver.toLowerCase()}`,
  )

  // 5. Bare single-digit major minor after a benchmark word:
  //    trailing (`OmniDocBench 1 5` → `OmniDocBench 1.5`) or mid-string before a label
  //    (`RoboTwin 2 0 Easy 50 Tasks` → `RoboTwin 2.0 Easy 50 Tasks`, `OSWorld 2 1 Offline` → `OSWorld 2.1 Offline`).
  out = out.replace(
    /\b([A-Za-z][A-Za-z0-9]{2,})[\s_-]+(\d)[\s_-]+(\d)(?=$|[\s\-_/]+[A-Za-z])/g,
    (full, prevWord: string, major: string, minor: string) => {
      if (NON_VERSION_PRECEDERS.has(prevWord.toLowerCase()) || /^v\d+$/i.test(prevWord)) return full
      // Only treat as bare decimal version when minor <= 5 and major >= 1 (avoids arbitrary numeric pairs).
      if (Number(major) < 1 || Number(minor) > 5) return full
      return `${prevWord} ${major}.${minor}`
    },
  )

  // 6. Trailing bare single-digit major minor with earlier echo in same name
  //    ("radiology s last exam 2 0 radle 2 0" → "... 2.0 radle 2.0").
  out = out.replace(
    /^((?:.*[\s_-])?([A-Za-z][A-Za-z0-9]*))[\s_-]+(\d)[\s_-]+(\d)$/,
    (full, prefix: string, prevWord: string, major: string, minor: string) => {
      if (NON_VERSION_PRECEDERS.has(prevWord.toLowerCase()) || /^v\d+$/i.test(prevWord)) return full
      const earlier = prefix.replace(
        new RegExp(`(?<=[A-Za-z][\\s_-]+)${major}[\\s_-]+${minor}(?=[\\s_-]+[A-Za-z])`, "g"),
        `${major}.${minor}`,
      )
      return `${earlier} ${major}.${minor}`
    },
  )

  // 7. Numeric range words whose hyphen was lost during slugification:
  //    `FrontierMath Tiers 1 3 v2 Private` → `FrontierMath Tiers 1-3 v2 Private`,
  //    `Levels 1 5` → `Levels 1-5`.
  out = out.replace(
    /\b(tiers?|levels?|grades?|stages?|parts?|phases?)[\s_-]+(\d{1,2})[\s_-]+(\d{1,2})(?=$|[\s\-_/])/gi,
    (full, label: string, lo: string, hi: string) =>
      Number(lo) < Number(hi) ? `${label} ${lo}-${hi}` : full,
  )
  return out
}

/** Adjacent slug parts that a curated spelling names as one word ("adv",
 *  "glue" → "advglue" → AdvGLUE) are joined before styling. */
function joinSlugParts(parts: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < parts.length; i++) {
    let joined = false
    for (let j = parts.length; j > i + 1; j--) {
      const key = parts.slice(i, j).join("")
      if (PROPER[key]) {
        out.push(key)
        i = j - 1
        joined = true
        break
      }
    }
    if (!joined) out.push(parts[i])
  }
  return out
}

const MINOR_WORDS = new Set(["a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "vs", "with"])

/**
 * Strip redundant evaluator/source prefixes baked into benchmark slugs when the
 * evaluator is already displayed in the Source column (e.g. "Epoch AI PosttrainBench"
 * -> "PosttrainBench", "vals-finance-agent-v2" -> "Finance Agent v2"). Preserves
 * creator names that are part of the benchmark's own title ("Vals Index",
 * "OpenAI MRCR", "HELM", "Artificial Analysis Intelligence Index").
 */
export function stripRedundantSourcePrefix(name: string): string {
  const trimmed = name.replace(/\s+/g, " ").trim()
  if (!trimmed) return trimmed
  const withoutEpoch = trimmed.replace(/^epoch[\s-]+ai[\s_-]+(?=\S)/i, "")
  if (withoutEpoch !== trimmed && withoutEpoch.length >= 2) {
    return withoutEpoch
  }
  const withoutVals = trimmed.replace(
    /^vals(?:[\s.-]*ai)?[\s_-]+(?=(?:finance[\s_-]+agent|science[\s_-]+index)\b)/i,
    "",
  )
  if (withoutVals !== trimmed && withoutVals.length >= 2) {
    return withoutVals
  }
  return trimmed
}

export function displayName(name: string, lexicon?: NameLexicon): string {
  // Strip redundant source prefixes ("Epoch AI ...", "vals-finance-agent-v2")
  // before styling so the benchmark title does not duplicate the Source column.
  const withoutSource = stripRedundantSourcePrefix(name)
  // Versions are read on the name as written, before styling turns
  // separators into spaces and loses which word a number belonged to.
  const trimmed = normalizeSpacedDecimalVersion(withoutSource, lexicon?.counts)
  const words = trimmed.split(" ")
  if (
    words.length === 1 &&
    trimmed === trimmed.toUpperCase() &&
    (STANDALONE_ACRONYM_NAMES.has(trimmed.toLowerCase()) || lexicon?.curatedNames?.has(trimmed))
  ) {
    return trimmed
  }
  if (trimmed === trimmed.toLowerCase()) {
    const known = lexicon?.names.get(tightKey(trimmed))
    if (known) return normalizeSpacedDecimalVersion(known, lexicon?.counts)
  }
  // Title case keeps short joining words lower case inside a name ("Theory
  // of Mind", "Text to Image") where the source wrote them so.
  return words
    .map((word, wi) => {
      if (!/[A-Za-z]/.test(word)) return word
      // A lone "s" inside a slugged name is a lost apostrophe ("humanity s last exam").
      if (word === "s" && wi > 0 && wi < words.length - 1) return "\u0001"
      if (isMachineTitledHyphenated(word)) {
        // Pure lowercase slugs still expand separators to spaces; mixed-case
        // hyphenated words like "Pii-Bench" or "Osworld-2.0" preserve "-".
        if (word === word.toLowerCase()) {
          return joinSlugParts(word.split(/[-_]+/).filter(Boolean))
            .map((part, pi, parts) =>
              part === "s" && pi > 0 && pi < parts.length - 1
                ? "\u0001"
                : pi > 0 && MINOR_WORDS.has(part)
                  ? part
                  : styleToken(part, lexicon, false),
            )
            .join(" ")
        }
        return word
          .split(/([-_]+)/)
          .map((seg) =>
            /^[-_]+$/.test(seg) || !seg
              ? seg
              : styleToken(seg, lexicon, isNaiveCapital(seg)),
          )
          .join("")
      }
      if (isStyledWord(word)) return word
      // A short capitalised last word after words the source left lower case
      // is a split code ("factqa HE", "wild-guard VAN", "sspbench-safety OR"),
      // kept as written.
      if (
        wi > 0 &&
        wi === words.length - 1 &&
        /^[A-Z]{2,3}$/.test(word) &&
        !PROPER[word.toLowerCase()] &&
        words.slice(0, wi).every((w) => w === w.toLowerCase())
      ) return word
      const fromTitle = isNaiveCapital(word)
      return word
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part, pi, parts) =>
          (wi > 0 || pi > 0) && !(pi === 0 && parts.length > 1) && MINOR_WORDS.has(part)
            ? part
            : styleToken(part, lexicon, fromTitle),
        )
        .join(" ")
    })
    .join(" ")
    .replace(/(\w) \u0001(?= )/g, "$1's")
    .replace(/\u0001/g, "s")
}

// ---------------------------------------------------------------------------
// Version series
// ---------------------------------------------------------------------------

export interface ParsedVersion {
  /** Separator-insensitive stem: "Terminal-Bench" and "terminal bench" agree. */
  stemKey: string
  /** The stem as written in this name, for labelling the series. */
  stemLabel: string
  /** Numeric parts, e.g. [2, 1] for "2.1" or [2025] for an edition year. */
  parts: number[]
  /** How the version reads on a chip: "2.1", "v2", "2025". */
  label: string
  /** Strong = unambiguous version syntax (dotted, v-prefixed, or a year).
   *  Weak = a bare trailing digit, which only counts with corroboration. */
  strength: "strong" | "weak" | "spaced"
}

// "+" survives: ScanNet++ is a different dataset from ScanNet.
const tight = (value: string) => value.toLowerCase().replace(/[^a-z0-9+]/g, "")

/**
 * Read a trailing version off a benchmark name. Deliberately narrow: only
 * the LAST token(s) are considered, and only these shapes —
 *   2.0, v2.1, 1.5.2   dotted
 *   v2                 v-prefixed integer
 *   2024               a year from 2015 to 2029 (an edition)
 *   2                  a single bare digit              (weak)
 *   1 0                two bare digits, a slugged "1.0" (weak, needs a
 *                      strongly-versioned sibling to count)
 * So "kinetics 600", "graphwalks-bfs-64k" and "LiveBench 2026-01-08" are
 * not versions.
 */
export function parseVersion(name: string): ParsedVersion | null {
  const tokens = name.trim().split(/[\s_]+|-(?=v?\d)/i).filter(Boolean)
  if (tokens.length < 2) return null
  const last = tokens[tokens.length - 1]
  const prev = tokens[tokens.length - 2]

  let parts: number[] | null = null
  let label = ""
  let strength: ParsedVersion["strength"] = "strong"
  let consumed = 1

  if (/^v?\d+(\.\d+)+$/i.test(last)) {
    parts = last.replace(/^v/i, "").split(".").map(Number)
    label = last.replace(/^v/i, "")
  } else if (/^v\d+$/i.test(prev) && /^\d+$/.test(last) && tokens.length >= 3) {
    // Slugged v-prefixed dotted version: "Dota v1 5" → 1.5, "Hps v2 1" → 2.1
    parts = [Number(prev.slice(1)), Number(last)]
    label = `v${prev.slice(1)}.${last}`
    consumed = 2
  } else if (/^v\d+$/i.test(last)) {
    parts = [Number(last.slice(1))]
    label = `v${last.slice(1)}`
  } else if (/^20(1[5-9]|2\d)$/.test(last)) {
    parts = [Number(last)]
    label = last
  } else if (/^\d$/.test(last) && /^\d$/.test(prev) && tokens.length >= 3) {
    parts = [Number(prev), Number(last)]
    label = `${prev}.${last}`
    strength = "spaced"
    consumed = 2
  } else if (/^[1-9]$/.test(last)) {
    parts = [Number(last)]
    label = last
    strength = "weak"
  }
  if (!parts) return null

  const stemTokens = tokens.slice(0, tokens.length - consumed)
  const stemLabel = stemTokens.join(" ").replace(/[\s\-_:]+$/, "")
  const stemKey = tight(stemLabel)
  if (stemKey.length < 3 || !/[a-z]/.test(stemKey)) return null
  return { stemKey, stemLabel, parts, label, strength }
}

export interface SeriesMembership {
  /** Shared by every version of one benchmark. */
  key: string
  /** The series' name without a version: "Terminal-Bench". */
  label: string
  /** This member's version chip; "original" for the unversioned base. */
  version: string
  /** Higher = newer. */
  order: number
}

function compareParts(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * Assign series membership. A series exists only when at least two
 * benchmarks share a stem, and at least one of them carries an
 * unambiguous version, so a lone "Foo 2" is never treated as a version of
 * anything. An unversioned benchmark whose whole name is the stem joins as
 * the series' original.
 */
export function detectSeries(
  items: ReadonlyArray<{ id: string; name: string }>,
): Map<string, SeriesMembership> {
  type Member = { id: string; name: string; parsed: ParsedVersion | null }
  const byStem = new Map<string, Member[]>()
  const parsedById = new Map<string, ParsedVersion>()
  for (const item of items) {
    const parsed = parseVersion(item.name)
    if (!parsed) continue
    parsedById.set(item.id, parsed)
    const list = byStem.get(parsed.stemKey) ?? []
    list.push({ ...item, parsed })
    byStem.set(parsed.stemKey, list)
  }
  // Unversioned originals: the name IS the stem.
  for (const item of items) {
    if (parsedById.has(item.id)) continue
    const list = byStem.get(tight(item.name))
    if (list) list.push({ ...item, parsed: null })
  }

  const out = new Map<string, SeriesMembership>()
  for (const [stemKey, all] of byStem) {
    const hasStrong = all.some((m) => m.parsed?.strength === "strong")
    // A slugged "1 0" only reads as 1.0 beside a properly written sibling.
    const members = all.filter((m) => m.parsed?.strength !== "spaced" || hasStrong)
    const versioned = members.filter((m) => m.parsed)
    if (members.length < 2 || versioned.length === 0) continue
    // Bare digits alone ("Foo 1", "Foo 2") are too thin to call a series
    // unless the unversioned original is there to anchor the stem.
    if (!hasStrong && !members.some((m) => !m.parsed)) continue
    // One distinct version is one benchmark listed twice, not a series.
    const distinct = new Set(members.map((m) => m.parsed?.parts.join(".") ?? "original"))
    if (distinct.size < 2) continue

    const sorted = [...members].sort((a, b) =>
      !a.parsed ? -1 : !b.parsed ? 1 : compareParts(a.parsed.parts, b.parsed.parts),
    )
    // Entries that are the same version (one benchmark listed under
    // several ids) share an order, so neither reads as newer.
    let rank = -1
    let previous: string | null = null
    const ordered = sorted.map((member) => {
      const version = member.parsed?.parts.join(".") ?? "original"
      if (version !== previous) rank += 1
      previous = version
      return { member, rank }
    })
    // Label from the best-written member: the unversioned original when a
    // person styled it, else a styled version's stem, else a tidied slug.
    const original = members.find((m) => !m.parsed && !isRawSlug(m.name))
    const styled = versioned.find((m) => !isRawSlug(m.name)) ?? versioned[0]
    const label = original?.name ?? displayName(styled.parsed!.stemLabel)
    for (const { member, rank: order } of ordered) {
      out.set(member.id, {
        key: stemKey,
        label,
        version: member.parsed?.label ?? "original",
        order,
      })
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Related-benchmark groups: one mechanism for versions, editions, variants
// and sub-scores alike.
// ---------------------------------------------------------------------------

export interface GroupMembership {
  /** Shared by every member of the group. */
  key: string
  /** The group's name: the stem its members share ("ARC-AGI"). */
  label: string
  /** What distinguishes this member inside the group ("2 Public Eval");
   *  the member's full name when it IS the stem. */
  memberLabel: string
}

/** Kaggle accounts whose boards the backend matches to registry benchmarks by
 *  name (`PUBLISHER_ACCOUNTS` in its `canonicalise/kaggle_boards.py`). */
const KAGGLE_PUBLISHER_ACCOUNTS = new Set([
  "artificial-analysis", "benchflow", "deepmind", "frontiercs", "google",
  "ibm-research", "kaggle", "llamaindex-org", "open-benchmarks", "openai",
  "scale-ai", "swe-bench", "terminal-bench",
])

/**
 * The author of a benchmark page anyone could have published, else null.
 *
 * Anyone can publish a Kaggle board under any title, so a shared title says
 * nothing about a shared benchmark. The snapshot gives such a board the id
 * `kaggle <account> <slug>`; a board matched to a registry benchmark has that
 * benchmark's id instead. Accepts a bare benchmark id or an evaluation id
 * (`kaggle/kaggle%20<account>%20<slug>`).
 */
export function communityAuthor(id: string | null | undefined): string | null {
  let decoded = id ?? ""
  try {
    decoded = decodeURIComponent(decoded)
  } catch {
    // Not URL-encoded: read it as written.
  }
  const match = /^kaggle (\S+) \S/i.exec(decoded.split("/").pop() ?? "")
  const account = match?.[1].toLowerCase()
  return account && !KAGGLE_PUBLISHER_ACCOUNTS.has(account) ? account : null
}

/** Starts the group key of every group of one community author's pages. */
export const communityGroupPrefix = (author: string): string => `kaggle ${author} `

export function nameTokens(name: string): string[] {
  return name.toLowerCase().split(/[^a-z0-9+]+/).filter(Boolean)
}

/** A one-word stem must be at least this long to anchor a group. Shorter
 *  words are too often shared by unrelated names (Arc vs ARC-AGI). */
const MIN_SINGLE_TOKEN_STEM = 4

/** Evaluator / publisher prefixes that prepend unrelated benchmarks and must
 *  never anchor a benchmark group on their own (deeper shared stems still
 *  qualify, e.g. "epoch ai cl bench"). */
const NON_GROUPING_STEMS = new Set([
  "epoch ai",
  "councilof ai",
  "inference provider",
])

/** Generic leading words that should never form a single-token benchmark group
 *  without a second distinguishing token. */
const GENERIC_SINGLE_TOKEN_STEMS = new Set([
  "open", "real", "code", "multi", "visual", "image", "video", "audio", "speech",
  "text", "agent", "world", "human", "global", "deep", "super", "long", "zero", "cross",
  "bench", "eval", "test", "medical", "legal", "finance", "financial", "science", "chinese",
  "english", "general", "simple", "public", "private", "local", "national", "clinical",
  "natural", "social", "large", "small", "fast", "auto", "self", "free", "high", "low",
  "hard", "easy", "fine", "full", "best", "next", "last", "first", "model", "data", "task",
  "base", "chat", "common", "standard", "basic", "smart", "clean", "blind", "short", "vibe",
])

/** Second tokens that unambiguously denote a version, split, month, or size edition
 *  of a single-word benchmark stem ("GLUE Dev"/"GLUE Test", "Kinetics 400/600/700",
 *  "HMMT 2025"/"HMMT November 2025"). */
const VERSION_OR_SPLIT_TOKEN =
  /^(?:v?\d+(?:\.\d+)?|dev|test|val|valid|validation|lite|pro|mini|plus|hard|easy|\+|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)$/

/**
 * Group benchmarks by shared name stem.
 *
 * Every name becomes a normalized token sequence ("ARC-AGI 2 Public Eval" →
 * arc, agi, 2, public, eval) and the sequences form a prefix tree. Corpus-
 * attested compound splits ("terminalbench" ↔ "terminal bench", "swebench" ↔
 * "swe bench") and trailing version/plus attachments ("HumanEval+" ↔ "HumanEval",
 * "Gaia2" ↔ "GAIA", "Hmmt25" ↔ "HMMT 2025") are aligned before tree construction
 * so spelling variants land in one group rather than fragmenting.
 *
 * A benchmark joins the group of the SHORTEST stem on its path that qualifies:
 *
 *   - at least two benchmarks share the stem;
 *   - the stem is not an evaluator/source prefix (`NON_GROUPING_STEMS`); and
 *   - the stem is specific enough to be a name rather than a common first
 *     word: two or more tokens ("arc agi", "llama guard", "terminal bench"),
 *     or one non-generic token of four or more letters that is itself a
 *     benchmark ("mmlu", "aime"), has an explicit "<stem> overall" member
 *     ("claimbench", "immigration"), anchors a detected version series
 *     ("dota"), or whose members differ only by version/split/size tokens
 *     ("glue dev/test", "kinetics 400/600/700").
 *
 * A community author's pages (`communityAuthor`) group only with each other.
 *
 * Grouping is for navigation only. Members keep their own leaderboards;
 * nothing is merged or averaged across a group.
 */
export function assignGroups(
  items: ReadonlyArray<{ id: string; name: string }>,
  lexicon?: NameLexicon,
): Map<string, GroupMembership> {
  const byAuthor = new Map<string | null, Array<{ id: string; name: string }>>()
  for (const item of items) {
    const author = communityAuthor(item.id)
    const list = byAuthor.get(author)
    if (list) list.push(item)
    else byAuthor.set(author, [item])
  }
  const out = new Map<string, GroupMembership>()
  for (const [author, list] of byAuthor) {
    const prefix = author ? communityGroupPrefix(author) : ""
    for (const [id, membership] of groupByStem(list, lexicon)) {
      out.set(id, { ...membership, key: prefix + membership.key })
    }
  }
  return out
}

function groupByStem(
  items: ReadonlyArray<{ id: string; name: string }>,
  lexicon?: NameLexicon,
): Map<string, GroupMembership> {
  // Pass 1: discover corpus-attested 2-token stems and alpha single-token stems
  // so compound spellings ("TerminalBench Hard" vs "Terminal-Bench 2.0") and
  // attached digits/plus ("HumanEval+", "Gaia2", "Hmmt25") align cleanly.
  const rawTokensById = new Map<string, string[]>()
  const pairCandidates = new Map<string, Set<string>>()
  const firstAlphaStems = new Set<string>()
  for (const item of items) {
    const raw = nameTokens(item.name)
    rawTokensById.set(item.id, raw)
    if (raw.length >= 1 && /^[a-z]{4,}$/.test(raw[0])) {
      firstAlphaStems.add(raw[0])
    }
    if (raw.length >= 2 && /^[a-z]{2,}$/.test(raw[0]) && /^[a-z]{3,}$/.test(raw[1])) {
      const joined = raw[0] + raw[1]
      const splits = pairCandidates.get(joined) ?? new Set<string>()
      splits.add(`${raw[0]} ${raw[1]}`)
      pairCandidates.set(joined, splits)
    }
  }
  const compoundSplits = new Map<string, [string, string]>()
  for (const [joined, splits] of pairCandidates) {
    if (splits.size === 1) {
      const [a, b] = [...splits][0].split(" ")
      compoundSplits.set(joined, [a, b])
    }
  }

  const normalizeForGrouping = (raw: string[]): string[] => {
    if (raw.length === 0) return raw
    const out: string[] = []
    for (let i = 0; i < raw.length; i++) {
      const tok = raw[i]
      if (i === 0) {
        const split = compoundSplits.get(tok)
        if (split) {
          out.push(split[0], split[1])
          continue
        }
        // Single trailing "+" (e.g. HumanEval+, MBPP+) aligns with its base stem
        // when the base exists; double "++" (ScanNet++) stays distinct.
        if (tok.endsWith("+") && !tok.endsWith("++")) {
          const base = tok.slice(0, -1)
          if (base.length >= MIN_SINGLE_TOKEN_STEM && firstAlphaStems.has(base)) {
            out.push(base, "+")
            continue
          }
        }
        // Attached trailing digits (e.g. Gaia2, GenEval2, Hmmt25, Usamo25, Cifar100)
        // align with an attested alpha stem of >= 4 letters.
        const digitMatch = tok.match(/^([a-z]{4,})(\d{1,3})$/)
        if (digitMatch && firstAlphaStems.has(digitMatch[1])) {
          out.push(digitMatch[1], digitMatch[2])
          continue
        }
      }
      out.push(tok)
    }
    return out
  }

  const paths = new Map<string, string[]>()
  const count = new Map<string, number>()
  const isName = new Set<string>()
  const secondTokensByFirst = new Map<string, Set<string>>()
  for (const item of items) {
    const tokens = normalizeForGrouping(rawTokensById.get(item.id) ?? [])
    paths.set(item.id, tokens)
    isName.add(tokens.join(" "))
    if (tokens.length >= 2) {
      const set = secondTokensByFirst.get(tokens[0]) ?? new Set<string>()
      set.add(tokens[1])
      secondTokensByFirst.set(tokens[0], set)
    } else if (tokens.length === 1) {
      const set = secondTokensByFirst.get(tokens[0]) ?? new Set<string>()
      set.add("")
      secondTokensByFirst.set(tokens[0], set)
    }
    for (let k = 1; k <= tokens.length; k++) {
      const prefix = tokens.slice(0, k).join(" ")
      count.set(prefix, (count.get(prefix) ?? 0) + 1)
    }
  }

  const series = detectSeries(items)
  const seriesStems = new Set<string>()
  for (const m of series.values()) seriesStems.add(m.key)

  const qualifiesSingleToken = (t0: string): boolean => {
    if (t0.length < MIN_SINGLE_TOKEN_STEM || GENERIC_SINGLE_TOKEN_STEMS.has(t0)) return false
    if (isName.has(t0)) return true
    if (isName.has(`${t0} overall`)) return true
    if (seriesStems.has(t0)) return true
    const seconds = secondTokensByFirst.get(t0)
    if (seconds && seconds.size >= 2) {
      const nonEmpty = [...seconds].filter(Boolean)
      if (nonEmpty.length >= 2 && nonEmpty.every((tok) => VERSION_OR_SPLIT_TOKEN.test(tok))) {
        return true
      }
    }
    return false
  }

  const keyOf = new Map<string, { key: string; depth: number }>()
  for (const item of items) {
    const tokens = paths.get(item.id) ?? []
    let chosen: { key: string; depth: number } | null = null
    for (let k = 1; k <= tokens.length; k++) {
      const prefix = tokens.slice(0, k).join(" ")
      if ((count.get(prefix) ?? 0) < 2) break
      if (NON_GROUPING_STEMS.has(prefix)) continue
      // The "s" of a possessive is not a word of its own: "Humanity's" alone
      // does not make the Last Exam and the First Exam one benchmark.
      const words = tokens.slice(0, k).filter((t, i) => i === 0 || t !== "s").length
      const specific = words >= 2 || (k === 1 && qualifiesSingleToken(tokens[0]))
      if (specific) {
        chosen = { key: prefix, depth: k }
        break
      }
    }
    if (!chosen) {
      const membership = series.get(item.id)
      if (membership) chosen = { key: `series:${membership.key}`, depth: 0 }
    }
    if (chosen) keyOf.set(item.id, chosen)
  }

  const members = new Map<string, Array<{ id: string; name: string }>>()
  for (const item of items) {
    const chosen = keyOf.get(item.id)
    if (!chosen) continue
    members.set(chosen.key, [...(members.get(chosen.key) ?? []), item])
  }

  const out = new Map<string, GroupMembership>()
  for (const [key, group] of members) {
    if (group.length < 2) continue
    // The label is as much of the name as EVERY member shares, which can
    // run past the stem that formed the group ("open tts" → "Open TTS
    // Leaderboard").
    const tokenLists = group.map((m) => paths.get(m.id) ?? [])
    let shared = 0
    while (
      tokenLists.every((t) => t.length > shared) &&
      tokenLists.every((t) => t[shared] === tokenLists[0][shared])
    ) {
      shared += 1
    }
    // A version series shares its stem but not its version token.
    const labelDepth = Math.max(shared, key.startsWith("series:") ? 1 : keyOf.get(group[0].id)!.depth)
    // Written the way the best-styled member (whose raw tokenization matches
    // the normalized prefix) writes those words.
    const matchingStyled = group.find(
      (m) => !isRawSlug(m.name) && (rawTokensById.get(m.id)?.length ?? 0) === (paths.get(m.id)?.length ?? 0),
    )
    const styled = matchingStyled ?? group.find((m) => !isRawSlug(m.name)) ?? group[0]
    const label = leadingWordsByPrefix(displayName(styled.name, lexicon), tokenLists[0].slice(0, labelDepth))
    const prefixTokens = tokenLists[0].slice(0, labelDepth)
    for (const member of group) {
      const shown = displayName(member.name, lexicon)
      const leadPart = leadingWordsByPrefix(shown, prefixTokens)
      const rest = shown.slice(leadPart.length).replace(/^[\s\-_:./]+/, "")
      out.set(member.id, { key, label, memberLabel: rest || shown })
    }
  }
  return out
}

/**
 * The leading part of `name` that matches `prefixTokens` ignoring separators
 * (handles both "Terminal-Bench 2.0" and "TerminalBench Hard" against
 * ["terminal", "bench"], and "HumanEval+" against ["humaneval"]).
 */
function leadingWordsByPrefix(name: string, prefixTokens: readonly string[]): string {
  const target = prefixTokens.join("")
  if (!target) return ""
  let matched = 0
  let i = 0
  while (i < name.length && matched < target.length) {
    const ch = name[i].toLowerCase()
    if (/[a-z0-9+]/.test(ch)) {
      if (ch !== target[matched]) {
        // Fallback to token-count slicing if spelling diverged unexpectedly.
        return leadingWords(name, prefixTokens.length)
      }
      matched += 1
    }
    i += 1
  }
  return name.slice(0, i).replace(/[\s\-_:./(]+$/, "")
}

/** The leading part of `name` that spans its first `tokenCount` tokens. */
function leadingWords(name: string, tokenCount: number): string {
  let seen = 0
  let inToken = false
  for (let i = 0; i < name.length; i++) {
    const isTokenChar = /[a-z0-9+]/i.test(name[i])
    if (isTokenChar && !inToken) {
      if (seen === tokenCount) return name.slice(0, i).replace(/[\s\-_:./(]+$/, "")
      seen += 1
    }
    inToken = isTokenChar
  }
  return name
}
