// Brand marks for model developers and reporting organizations, by name.
//
// Only orgs with a verified mark on disk under public/org-logos/ are listed;
// any other known lab renders the app's monogram tile (components/lab-logo /
// components/evaluator/org-logo). Three icon sets under public/org-logos:
//   - Simple Icons (si-*.svg)
//   - LobeHub Icons (lh-*.svg, MIT)
//   - EvalEval curated geometric marks (org-*.svg) & evaluator assets
//
// Matched on the whole normalized name (trimmed, lowercased, collapsed
// whitespace) — no partial substring matches, so "Meta" never lends its mark
// to "Metaculus".

export const LOGO_FILES: Readonly<Record<string, string>> = {
  // --- Frontier & major commercial labs ---
  anthropic: "si-anthropic.svg",

  openai: "lh-openai.svg",
  "openai-community": "lh-openai.svg",

  google: "si-google.svg",
  "google deepmind": "google-deepmind.svg",
  "google-deepmind": "google-deepmind.svg",
  deepmind: "google-deepmind.svg",
  "google research": "google-research.svg",
  "google-research": "google-research.svg",
  "google cloud": "si-google.svg",
  google_cloud: "si-google.svg",

  meta: "si-meta.svg",
  "meta ai": "si-meta.svg",
  "meta-ai": "si-meta.svg",
  "meta-llama": "si-meta.svg",
  "meta-models": "si-meta.svg",
  facebook: "si-meta.svg",

  microsoft: "lh-microsoft.svg",
  "microsoft-ai": "lh-microsoft.svg",
  "microsoft ai": "lh-microsoft.svg",
  "microsoft research": "lh-microsoft.svg",

  xai: "lh-xai.svg",
  "x-ai": "lh-xai.svg",
  "xai-org": "lh-xai.svg",
  spacexai: "lh-xai.svg",

  deepseek: "si-deepseek.svg",
  "deepseek-ai": "si-deepseek.svg",
  "deepseek ai": "si-deepseek.svg",

  alibaba: "si-alibabacloud.svg",
  "alibaba cloud": "si-alibabacloud.svg",
  "alibaba-pai": "si-alibabacloud.svg",
  "alibaba-nlp": "si-alibabacloud.svg",
  "alibaba-damo-academy": "si-alibabacloud.svg",
  "damo-nlp-sg": "si-alibabacloud.svg",

  qwen: "si-qwen.svg",
  qwenlm: "si-qwen.svg",

  "mistral ai": "si-mistralai.svg",
  mistralai: "si-mistralai.svg",
  "mistral-ai": "si-mistralai.svg",
  mistral: "si-mistralai.svg",
  "mistral-community": "si-mistralai.svg",

  nvidia: "si-nvidia.svg",
  apple: "si-apple.svg",

  amazon: "lh-aws.svg",
  aws: "lh-aws.svg",
  "amazon web services": "lh-aws.svg",
  amazonscience: "lh-aws.svg",
  "amazon-science": "lh-aws.svg",
  "amazon science": "lh-aws.svg",

  ibm: "lh-ibm.svg",
  "ibm-granite": "lh-ibm.svg",
  "ibm-research": "lh-ibm.svg",
  "ibm research": "lh-ibm.svg",

  cohere: "lh-cohere.svg",
  cohereforai: "lh-cohere.svg",
  "cohere for ai": "lh-cohere.svg",
  coherelabs: "lh-cohere.svg",
  "cohere labs": "lh-cohere.svg",

  "z.ai": "lh-zhipu.svg",
  zai: "lh-zhipu.svg",
  "zai-org": "lh-zhipu.svg",
  "zhipu ai": "lh-zhipu.svg",
  "zhipu-ai": "lh-zhipu.svg",
  zhipu_ai: "lh-zhipu.svg",
  zhipu: "lh-zhipu.svg",
  thudm: "lh-zhipu.svg",

  "moonshot ai": "lh-moonshot.svg",
  "moonshot-ai": "lh-moonshot.svg",
  moonshotai: "lh-moonshot.svg",
  moonshot: "lh-moonshot.svg",

  bytedance: "si-bytedance.svg",
  "bytedance-seed": "si-bytedance.svg",
  "bytedance-research": "si-bytedance.svg",

  baidu: "si-baidu.svg",
  "ernie-research": "si-baidu.svg",

  tencent: "lh-tencent.svg",
  tencentarc: "lh-tencent.svg",
  "tencent hunyuan": "lh-tencent.svg",

  minimax: "si-minimax.svg",

  perplexity: "si-perplexity.svg",
  "perplexity ai": "si-perplexity.svg",
  "perplexity-ai": "si-perplexity.svg",

  "hugging face": "huggingface.svg",
  huggingface: "huggingface.svg",
  "hugging-face": "huggingface.svg",
  huggingfacetb: "huggingface.svg",
  huggingfaceh4: "huggingface.svg",
  huggingfacem4: "huggingface.svg",
  huggingfacebio: "huggingface.svg",
  "hf-audio": "huggingface.svg",

  databricks: "si-databricks.svg",
  snowflake: "si-snowflake.svg",

  xiaomi: "si-xiaomi.svg",
  xiaomimimo: "si-xiaomi.svg",
  xiaomirobotics: "si-xiaomi.svg",
  "xiaomi-research": "si-xiaomi.svg",

  huawei: "si-huawei.svg",
  "huawei-bayerlab": "si-huawei.svg",
  "huawei-noah-ustc": "si-huawei.svg",
  "huawei noah & ustc": "si-huawei.svg",

  samsung: "si-samsung.svg",
  intel: "si-intel.svg",

  "stability ai": "lh-stability.svg",
  "stability-ai": "lh-stability.svg",
  stability_ai: "lh-stability.svg",
  stabilityai: "lh-stability.svg",

  "ai21 labs": "lh-ai21.svg",
  "ai21-labs": "lh-ai21.svg",
  ai21labs: "lh-ai21.svg",
  ai21: "lh-ai21.svg",

  "01.ai": "lh-zeroone.svg",
  "01-ai": "lh-zeroone.svg",
  "01ai": "lh-zeroone.svg",
  zeroone: "lh-zeroone.svg",

  "inception labs": "lh-inception.svg",
  "inception-labs": "lh-inception.svg",
  inceptionlabs: "lh-inception.svg",
  "inception-ai": "lh-inception.svg",

  "liquid ai": "lh-liquid.svg",
  "liquid-ai": "lh-liquid.svg",
  liquidai: "lh-liquid.svg",
  liquid: "lh-liquid.svg",

  upstage: "lh-upstage.svg",
  "upstage ai": "lh-upstage.svg",
  "upstage-ai": "lh-upstage.svg",
  upstage_ai: "lh-upstage.svg",

  reka: "lh-reka.svg",
  "reka ai": "lh-reka.svg",
  "reka-ai": "lh-reka.svg",
  reka_ai: "lh-reka.svg",

  writer: "org-writer-mark.svg",
  "writer-inc": "org-writer-mark.svg",
  "writer inc": "org-writer-mark.svg",

  // --- Curated open labs, research institutes & AI companies ---
  "allen institute for ai": "org-allenai.svg",
  "allen-institute-for-ai": "org-allenai.svg",
  allenai: "org-allenai.svg",
  allenai_uw: "org-allenai.svg",
  ai2: "org-allenai.svg",

  "technology innovation institute": "org-tii.svg",
  tii: "org-tii.svg",
  tiiuae: "org-tii.svg",

  eleutherai: "org-eleutherai.svg",
  "eleuther-ai": "org-eleutherai.svg",

  stepfun: "org-stepfun.svg",
  "stepfun-ai": "org-stepfun.svg",
  "stepfun ai": "org-stepfun.svg",

  "nous research": "org-nousresearch.svg",
  "nous-research": "org-nousresearch.svg",
  nousresearch: "org-nousresearch.svg",

  bigscience: "org-bigscience.svg",
  "bigscience-workshop": "org-bigscience.svg",

  "sarvam ai": "org-sarvam.svg",
  "sarvam-ai": "org-sarvam.svg",
  sarvamai: "org-sarvam.svg",

  "stanford crfm": "stanford-crfm.png",
  "stanford-crfm": "stanford-crfm.png",
  "stanford crfm / tatsu lab": "stanford-crfm.png",
  crfm: "stanford-crfm.png",

  "stanford university": "org-stanford.svg",
  stanford: "org-stanford.svg",
  stanfordnlp: "org-stanford.svg",
  "tatsu lab": "org-stanford.svg",
  "tatsu-lab": "org-stanford.svg",

  together: "org-together.svg",
  "together ai": "org-together.svg",
  "together-ai": "org-together.svg",
  together_ai: "org-together.svg",
  togethercomputer: "org-together.svg",

  fireworks: "org-fireworks.svg",
  "fireworks ai": "org-fireworks.svg",
  "fireworks-ai": "org-fireworks.svg",

  groq: "org-groq.svg",

  inflection: "org-inflection.svg",
  "inflection ai": "org-inflection.svg",
  "inflection-ai": "org-inflection.svg",

  baichuan: "org-baichuan.svg",
  "baichuan-inc": "org-baichuan.svg",
  "baichuan ai": "org-baichuan.svg",

  salesforce: "org-salesforce.svg",
  "salesforce-sovereign-intelligence": "org-salesforce.svg",

  "lg ai research": "org-lg.svg",
  "lg-ai-research": "org-lg.svg",
  lg: "org-lg.svg",

  "aleph alpha": "org-alephalpha.svg",
  "aleph-alpha": "org-alephalpha.svg",

  sensetime: "org-sensetime.svg",
  sensenova: "org-sensetime.svg",
  sensellm: "org-sensetime.svg",

  "shanghai ai laboratory": "org-shanghai-ai.svg",
  "shanghai-ai-laboratory": "org-shanghai-ai.svg",
  "shanghai-ai-lab": "org-shanghai-ai.svg",
  internlm: "org-shanghai-ai.svg",
  opengvlab: "org-shanghai-ai.svg",

  baai: "org-baai.svg",
  openbmb: "org-openbmb.svg",

  arcee: "org-arcee.svg",
  "arcee ai": "org-arcee.svg",
  "arcee-ai": "org-arcee.svg",

  lmsys: "org-lmsys.svg",
  lmarena: "org-lmsys.svg",
  "lmarena-formerly-lmsys": "org-lmsys.svg",
  arena: "org-lmsys.svg",
  "lmarena-ai": "org-lmsys.svg",

  "swiss-ai-initiative": "org-swiss-ai.svg",
  "swiss ai initiative": "org-swiss-ai.svg",

  qcri: "org-qcri.svg",
  aixamine: "org-aixamine.svg",

  princeton: "org-princeton.svg",
  "princeton-nlp": "org-princeton.svg",
  "princeton nlp": "org-princeton.svg",
  "princeton sage team": "org-princeton.svg",
  "princeton university": "org-princeton.svg",
  "princeton-university": "org-princeton.svg",
  "princeton-sage-team": "org-princeton.svg",

  thinkingmachines: "org-thinkingmachines.svg",
  "thinking-machines": "org-thinkingmachines.svg",
  "thinking machines": "org-thinkingmachines.svg",
  "thinking machines lab": "org-thinkingmachines.svg",

  poolside: "org-poolside.svg",

  servicenow: "org-servicenow.svg",
  "servicenow-ai": "org-servicenow.svg",

  naver: "org-naver.svg",
  rakuten: "org-rakuten.svg",
  cloudflare: "org-cloudflare.svg",

  cerebras: "org-cerebras.svg",
  "cerebras-systems": "org-cerebras.svg",

  meituan: "org-meituan.svg",
  "meituan-longcat": "org-meituan.svg",

  kuaishou: "org-kuaishou.svg",
  "kwai-keye": "org-kuaishou.svg",
  kwaikat: "org-kuaishou.svg",

  sakana: "org-sakana.svg",
  "sakana ai": "org-sakana.svg",
  "sakana-ai": "org-sakana.svg",

  kyutai: "org-kyutai.svg",

  "prime intellect": "org-primeintellect.svg",
  "prime-intellect": "org-primeintellect.svg",

  zyphra: "org-zyphra.svg",
  mosaicml: "org-mosaicml.svg",
  mbzuai: "org-mbzuai.svg",
  deepcogito: "org-deepcogito.svg",

  // InceptionAI (G42 / Core42 Jais) — distinct from Inception Labs (Mercury)
  inceptionai: "org-inceptionai.svg",
  inception42: "org-inceptionai.svg",

  eurollm: "org-eurollm.svg",
  "utter-project": "org-eurollm.svg",
  "utter project": "org-eurollm.svg",

  llm360: "org-llm360.svg",
  ifm: "org-llm360.svg",
  "institute-of-foundation-models": "org-llm360.svg",
  "institute of foundation models": "org-llm360.svg",

  humain: "org-humain.svg",
  "humain-ai": "org-humain.svg",
  "allam-ai": "org-humain.svg",

  "ant group": "org-antgroup.svg",
  "ant-group": "org-antgroup.svg",
  antgroup: "org-antgroup.svg",
  ant: "org-antgroup.svg",
  inclusionai: "org-antgroup.svg",

  "essential ai": "org-essentialai.svg",
  "essential-ai": "org-essentialai.svg",
  essentialai: "org-essentialai.svg",

  "contextual ai": "org-contextualai.svg",
  "contextual-ai": "org-contextualai.svg",
  contextualai: "org-contextualai.svg",

  // --- Academic & benchmark / evaluation organizations ---
  "uc berkeley": "org-berkeley.svg",
  uc_berkeley: "org-berkeley.svg",
  "uc berkeley gorilla": "org-berkeley.svg",
  "uc-berkeley-gorilla": "org-berkeley.svg",
  "berkeley-nest": "org-berkeley.svg",
  berkeley: "org-berkeley.svg",

  scale: "org-scale.svg",
  "scale ai": "org-scale.svg",
  "scale-ai": "org-scale.svg",

  "vals.ai": "org-vals.svg",
  "vals-ai": "org-vals.svg",
  vals: "org-vals.svg",

  "arc prize": "org-arcprize.svg",
  arcprize: "org-arcprize.svg",
  "arc-prize": "org-arcprize.svg",
  "arc-prize-foundation": "org-arcprize.svg",

  "swe-bench": "org-swebench.svg",
  swebench: "org-swebench.svg",

  livebench: "org-livebench.svg",

  epoch: "org-epoch.svg",
  "epoch ai": "org-epoch.svg",
  "epoch-ai": "org-epoch.svg",

  cais: "org-cais.svg",
  "center for ai safety": "org-cais.svg",

  "terminal-bench": "org-terminalbench.svg",
  "terminal-bench-science": "org-terminalbench.svg",

  vectara: "org-vectara.svg",
  "tiger-lab": "org-tigerlab.svg",
  tigerlab: "org-tigerlab.svg",

  kaggle: "si-kaggle.svg",
  "artificial analysis": "artificial-analysis.svg",
  "artificial-analysis": "artificial-analysis.svg",
  "llm stats": "llm-stats.svg",
  "llm-stats": "llm-stats.svg",
  "uk ai security institute": "uk-aisi.svg",
  "uk-aisi": "uk-aisi.svg",
  "uk aisi": "uk-aisi.svg",
  "arcadia impact": "arcadia.webp",
  "arcadia-impact": "arcadia.webp",
  exgentic: "exgentic.png",
  mercor: "mercor.png",

  "european ai office": "european-union.svg",
  "european-ai-office": "european-union.svg",
  "eu ai office": "european-union.svg",
  "apart research": "apart-research.svg",
  "apart-research": "apart-research.svg",
  apart: "apart-research.svg",
  equistamp: "equistamp.png",
  cesia: "cesia.svg",
  "cesia (center for ai security)": "cesia.svg",
  prolific: "prolific.svg",

  // --- Additional evaluation & benchmark organizations ---
  "papers with code": "org-paperswithcode.svg",
  "papers-with-code": "org-paperswithcode.svg",
  paperswithcode: "org-paperswithcode.svg",
  "prosaic intelligence": "org-prosaic.svg",
  "prosaic-intelligence": "org-prosaic.svg",
  oruk: "org-oruk.svg",
  "institute for disease modeling": "org-idm.svg",
  "institute-for-disease-modeling": "org-idm.svg",
  "open eval commons": "org-openevalcommons.svg",
  "open-eval-commons": "org-openevalcommons.svg",
  "association for computational linguistics": "org-acl.svg",
  acl: "org-acl.svg",
  arxiv: "org-arxiv.svg",
  researchgym: "org-researchgym.svg",
  "human-centered eval": "org-humancenteredeval.svg",
  "human-centered-eval": "org-humancenteredeval.svg",
  kensho: "org-kensho.svg",
  "max planck institute for intelligent systems": "org-maxplanck.svg",
  "council of ai (csoai ltd, uk company 16939677)": "org-csoai.svg",
  "council of ai": "org-csoai.svg",
  "chinese information processing society of china": "org-cipsc.svg",
  "wmt conference": "org-wmt.svg",
  "wmt-conference": "org-wmt.svg",
  "oro ai": "org-oroai.svg",
  "oro-ai": "org-oroai.svg",
  "open life science ai": "org-openlifescience.svg",
  "open-life-science-ai": "org-openlifescience.svg",
  "lexam-benchmark": "org-lexam.svg",
  lexam: "org-lexam.svg",
  phocinae: "org-phocinae.svg",
  "vital lab": "org-vitallab.svg",
  drchangliu: "org-vitallab.svg",
  "context arena (independent project by dillon uzar)": "org-contextarena.svg",
  "context arena": "org-contextarena.svg",
  "frontiercs consortium": "org-frontiercs.svg",
  "frontiercs-consortium": "org-frontiercs.svg",
  sierra: "org-sierra.svg",
  cocoabench: "org-cocoabench.svg",
  oup: "org-oup.svg",
  "oxford university press": "org-oup.svg",
  cordademocracy: "org-cordademocracy.svg",
  caparena: "org-caparena.svg",
  "la leaderboard": "org-laleaderboard.svg",
  "la-leaderboard": "org-laleaderboard.svg",
  aider: "org-aider.svg",
  critpt: "org-critpt.svg",
  "livecodebench pro": "org-livecodebenchpro.svg",
  "livecodebench-pro": "org-livecodebenchpro.svg",
  livecodebenchpro: "org-livecodebenchpro.svg",
  "new york university, princeton university, university of california san diego, university of washington and canyon crest academy": "org-livecodebenchpro.svg",
  "neuir lab": "org-neuir.svg",
  "neuir-lab": "org-neuir.svg",
  neuir: "org-neuir.svg",
  "neuir lab, northeastern university": "org-neuir.svg",
  "neu-modelbest data intelligence joint lab": "org-neuir.svg",
}

/** Path of a developer or organization's mark, or null when none is on disk.
 *  Matched on the whole name, case-insensitively (with collapsed whitespace):
 *  no partial matches, so "Meta" never lends its mark to "Metaculus". */
export function labLogoSrc(developer: string | null | undefined): string | null {
  const key = developer?.trim().toLowerCase().replace(/\s+/g, " ")
  if (!key) return null
  const file = LOGO_FILES[key]
  return file ? `/org-logos/${file}` : null
}
