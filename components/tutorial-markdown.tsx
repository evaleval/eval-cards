"use client"

import Link from "next/link"
import { ImageIcon } from "lucide-react"
import ReactMarkdown, { defaultUrlTransform } from "react-markdown"
import rehypeKatex from "rehype-katex"
import remarkGfm from "remark-gfm"
import remarkMath from "remark-math"

import { cn } from "@/lib/utils"

/**
 * Renders a pre-processed tutorial markdown string (see lib/tutorials.ts) with
 * the site's design tokens. Handles three source-specific concerns:
 *  - relative `*.md` / `../about` links are rewritten to in-app routes;
 *  - `placeholder:<file>` image sources render as styled "screenshot coming"
 *    callouts instead of broken images;
 *  - each `##` heading gets an id made from its text, so other pages can link
 *    to a section (the signal tiles link to `#reproducibility` and so on).
 */
export function TutorialMarkdown({ source }: { source: string }) {
  return (
    <div className="tutorial-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        // Preserve our internal `placeholder:` scheme for missing screenshots;
        // react-markdown would otherwise sanitize the URL away.
        urlTransform={(url) =>
          url.startsWith("placeholder:") ? url : defaultUrlTransform(url)
        }
        components={{
          h2: ({ node, children }) => (
            <h2 id={headingId(hastText(node))} className="scroll-mt-24">
              {children}
            </h2>
          ),
          // An image on its own line is a paragraph in Markdown, and the
          // image renders as a <figure>, which may not sit inside a <p>.
          // Such a paragraph renders as a <div> instead.
          p: ({ node, children }) => {
            const only = node?.children?.filter(
              (c) => !(c.type === "text" && !String((c as { value?: string }).value ?? "").trim()),
            )
            const isFigure =
              only?.length === 1 && only[0].type === "element" && (only[0] as { tagName?: string }).tagName === "img"
            return isFigure ? <div>{children}</div> : <p>{children}</p>
          },
          a: ({ href, children }) => {
            const target = resolveHref(String(href ?? ""))
            if (target.external) {
              return (
                <a href={target.href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              )
            }
            return <Link href={target.href}>{children}</Link>
          },
          img: ({ src, alt }) => {
            const value = String(src ?? "")
            if (value.startsWith("placeholder:")) {
              return <ScreenshotPlaceholder file={value.slice("placeholder:".length)} note={alt} />
            }
            const [path, size] = value.split("#")
            const [width, height] = (size ?? "").split("x").map(Number)
            return (
              <figure className="tut-figure">
                <span className="tut-figure-frame block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={path}
                    alt={alt ?? ""}
                    loading="lazy"
                    width={width || undefined}
                    height={height || undefined}
                  />
                </span>
                {alt ? <figcaption>{alt}</figcaption> : null}
              </figure>
            )
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  )
}

type HastNode = { type?: string; value?: string; children?: HastNode[] }

function hastText(node: HastNode | undefined): string {
  if (!node) return ""
  if (node.type === "text") return node.value ?? ""
  return (node.children ?? []).map(hastText).join("")
}

function headingId(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

function resolveHref(href: string): { href: string; external: boolean } {
  if (/^https?:\/\//.test(href) || href.startsWith("mailto:")) {
    return { href, external: true }
  }
  if (href.startsWith("#")) {
    return { href, external: false }
  }
  // Relative links between guides, e.g. "quickstart.md" → "/help/quickstart".
  if (href.endsWith(".md")) {
    const base = href.replace(/^.*\//, "").replace(/\.md$/, "")
    return { href: `/help/${base}`, external: false }
  }
  // Relative escapes to the app root, e.g. "../about" → "/about".
  if (href.startsWith("../") || href.startsWith("./")) {
    const cleaned = href.replace(/^(\.\.\/|\.\/)+/, "")
    return { href: `/${cleaned}`, external: false }
  }
  return { href, external: false }
}

function ScreenshotPlaceholder({ file, note }: { file: string; note?: string }) {
  return (
    <div
      className={cn(
        "my-6 flex gap-3 border border-dashed border-[color:var(--border-strong)]",
        "bg-[color:var(--bg-subtle)] p-4 text-[color:var(--fg-muted)]"
      )}
    >
      <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--fg-subtle)]" aria-hidden />
      <div className="min-w-0">
        <div className="kicker mb-1">Screenshot coming</div>
        <code className="font-mono text-[12px] text-[color:var(--fg)]">{file}</code>
        {note ? <p className="m-0 mt-1.5 text-[13px] leading-[1.6]">{note}</p> : null}
      </div>
    </div>
  )
}
