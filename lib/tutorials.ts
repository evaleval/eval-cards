import "server-only"

import fs from "node:fs"
import path from "node:path"

const TUTORIALS_DIR = path.join(process.cwd(), "content", "tutorials")
const SCREENSHOTS_DIR = path.join(process.cwd(), "public", "tutorials", "screenshots")

export type TutorialCategory = "guide" | "doc"

export interface TutorialMeta {
  slug: string
  title: string
  category: TutorialCategory
  /** Short "who it's for" (guides) or topic (docs) line. */
  audience: string
  /** One-sentence description of the focus. */
  blurb: string
  /** External URL when this entry links directly off-site instead of /help/<slug>. */
  externalHref?: string
}

export const CROSS_POST_HF_URL = "https://huggingface.co/blog/eee-community-evals"

/**
 * Ordered guide catalogue. Quickstart is listed first, followed by the
 * role-specific guides for technical researchers and policy analysts.
 */
export const TUTORIALS: TutorialMeta[] = [
  {
    slug: "quickstart",
    title: "Quickstart",
    category: "guide",
    audience: "Everyone · ~6 min",
    blurb:
      "The five signals and your first five minutes on the site.",
  },
  {
    slug: "technical-researchers",
    title: "Technical researchers",
    category: "guide",
    audience: "Evaluation researchers & model developers",
    blurb:
      "Auditing model and benchmark cards, reading the five signals rigorously, and closing reporting gaps.",
  },
  {
    slug: "policy-analysts",
    title: "Policy analysts",
    category: "guide",
    audience: "Governance, oversight & risk analysis",
    blurb:
      "Assessing evaluation evidence, checking third-party independence and coverage blind spots, and citing findings accurately.",
  },
]

/**
 * Technical documentation — deeper than the stakeholder guides. Rendered from
 * the same markdown pipeline and routed under /help/<slug>.
 */
export const DOCS: TutorialMeta[] = [
  {
    slug: "what-its-built-on",
    title: "What Evaluation Cards is built on",
    category: "doc",
    audience: "Data sources & structure",
    blurb:
      "The infrastructure behind the corpus: Auto-BenchmarkCards, Every Eval Ever, IBM Risk Atlas, and the evaluation taxonomy.",
  },
  {
    slug: "how-signals-are-computed",
    title: "How the five signals are computed",
    category: "doc",
    audience: "Signal definitions",
    blurb:
      "The exact computation behind reproducibility, saturation, completeness, provenance, and comparability: fields, formulas, and corpus aggregation.",
  },
  {
    slug: "cross-post-to-hugging-face",
    title: "Cross-post EEE results to Hugging Face",
    category: "doc",
    audience: "Contributing evaluation data",
    blurb:
      "Send your Every Eval Ever results to Hugging Face Community Evals: the YAML schema, the converter, and the backlink to the full EEE record.",
    externalHref: CROSS_POST_HF_URL,
  },
  {
    slug: "get-verified",
    title: "Get a verified checkmark",
    category: "doc",
    audience: "Verification",
    blurb:
      "Submit your data through your organization's Hugging Face account to have your results show up verified: our call for apples-to-apples comparison.",
  },
]

const ALL_ENTRIES = [...TUTORIALS, ...DOCS]

export function getTutorialSlugs(): string[] {
  return ALL_ENTRIES.filter((t) => !t.externalHref).map((t) => t.slug)
}

export function getTutorialMeta(slug: string): TutorialMeta | undefined {
  return ALL_ENTRIES.find((t) => t.slug === slug)
}

function listExistingScreenshots(): Set<string> {
  try {
    return new Set(fs.readdirSync(SCREENSHOTS_DIR))
  } catch {
    return new Set()
  }
}

/**
 * Pixel size of a PNG or GIF, read from its header. The renderer puts it on
 * the <img> so the page keeps the image's space while it loads; without it a
 * link to a section further down lands above where the section ends up.
 */
function imageSize(file: string): { width: number; height: number } | null {
  try {
    const fd = fs.openSync(path.join(SCREENSHOTS_DIR, file), "r")
    const head = Buffer.alloc(24)
    fs.readSync(fd, head, 0, 24, 0)
    fs.closeSync(fd)
    if (head.toString("latin1", 1, 4) === "PNG") {
      return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) }
    }
    if (head.toString("latin1", 0, 3) === "GIF") {
      return { width: head.readUInt16LE(6), height: head.readUInt16LE(8) }
    }
  } catch {
    // Unreadable file: render without a reserved size.
  }
  return null
}

/**
 * Reads a tutorial markdown file and returns it ready for rendering:
 * screenshot placeholder blocks are converted into image references. Where a
 * matching PNG exists in public/tutorials/screenshots it becomes a real image,
 * with its pixel size as a `#<width>x<height>` suffix for the renderer;
 * otherwise it becomes a `placeholder:<file>` reference the renderer styles as
 * a "screenshot coming" callout. Returns null if the slug has no file.
 */
export function readTutorial(slug: string): string | null {
  if (!getTutorialMeta(slug)) return null
  const filePath = path.join(TUTORIALS_DIR, `${slug}.md`)
  let raw: string
  try {
    raw = fs.readFileSync(filePath, "utf8")
  } catch {
    return null
  }
  return transformScreenshotBlocks(raw, listExistingScreenshots())
}

/**
 * Rewrites the `> 🖼️ **Screenshot — \`file.png\`** / *What to capture:* …`
 * blockquotes into markdown images (`.png` or `.gif`). Real screenshots resolve
 * to a public path; missing ones become `placeholder:` images so the renderer
 * can style them.
 */
function transformScreenshotBlocks(raw: string, existing: Set<string>): string {
  const lines = raw.split("\n")
  const out: string[] = []

  for (let i = 0; i < lines.length; i++) {
    // Allow leading whitespace: screenshot blocks nested under a list item are
    // indented (e.g. "  > 🖼️ …") and must still be matched.
    if (!/^\s*>\s*🖼️/.test(lines[i])) {
      out.push(lines[i])
      continue
    }

    // Collect the contiguous blockquote that starts with the screenshot marker.
    const block: string[] = []
    while (i < lines.length && /^\s*>/.test(lines[i])) {
      block.push(lines[i])
      i++
    }
    i-- // the outer loop will advance past the last consumed line

    const inner = block.map((l) => l.replace(/^\s*>\s?/, "")).join("\n")
    const file = inner.match(/`([^`]+\.(?:png|gif))`/)?.[1]
    if (!file) continue // malformed marker — drop it rather than render noise

    const rawCaption = inner.match(/\*What to capture:\*\s*([\s\S]+)$/)?.[1] ?? ""
    const caption = rawCaption
      .replace(/[*`<>]/g, "") // strip markdown emphasis / autolink / code markers
      .replace(/\s+/g, " ")
      .replace(/[[\]()]/g, "") // keep markdown image alt syntax intact
      .trim()
    const alt = caption || `Screenshot: ${file}`
    const size = existing.has(file) ? imageSize(file) : null
    const src = existing.has(file)
      ? `/tutorials/screenshots/${file}${size ? `#${size.width}x${size.height}` : ""}`
      : `placeholder:${file}`

    out.push("", `![${alt}](${src})`, "")
  }

  return out.join("\n")
}
