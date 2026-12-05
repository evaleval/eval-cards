import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

let mockPathname = "/"

vi.mock("next/navigation", async () => ({
  ...(await import("./next-navigation-stub")),
  usePathname: () => mockPathname,
}))

import { PageHeader } from "@/components/page-header"
import { QuickStartProvider } from "@/components/quick-start"
import { SiteFooter } from "@/components/site-footer"

const ROOT = process.cwd()

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8")
}

describe("Shared PageHeader component", () => {
  it("renders unified editorial header anatomy with eyebrow dot, Inter H1, lede, and tabular KPI pills", () => {
    const html = renderToStaticMarkup(
      createElement(PageHeader, {
        eyebrow: "Directory · Model index",
        title: "Models",
        description: "Capability coverage across seven areas.",
        metaItems: [
          { value: 1248, label: "models" },
          { value: "2/4", label: "compare", accent: true },
        ],
      }),
    )

    expect(html).toContain('class="ee-page-head"')
    expect(html).toContain('class="ee-page-eyebrow"')
    expect(html).toContain('class="ee-page-eyebrow-dot"')
    expect(html).toContain('class="ee-page-h1">Models</h1>')
    expect(html).toContain('class="ee-page-lede">Capability coverage across seven areas.</p>')
    expect(html).toContain('class="ee-page-kpis"')
    expect(html).toContain("<strong>1,248</strong>")
    expect(html).toContain("ee-stat-pill is-accent")
  })

  it("supports compact, hero, and standalone variants plus actions, aside, and children slots", () => {
    const compactHtml = renderToStaticMarkup(
      createElement(
        PageHeader,
        {
          variant: "compact",
          eyebrow: "Directory · Benchmark index",
          title: "Benchmarks",
          metaItems: [{ value: 420, label: "benchmarks", suffix: "· 310 rows" }],
        },
        createElement("div", { role: "tablist" }, "Switcher"),
      ),
    )
    expect(compactHtml).toContain("ee-page-head--compact")
    expect(compactHtml).toContain("ee-page-aside-controls")
    expect(compactHtml).toContain("ee-stat-pill-suffix")
    expect(compactHtml).toContain("· 310 rows")

    const heroHtml = renderToStaticMarkup(
      createElement(PageHeader, {
        variant: "hero",
        leading: createElement("img", {
          src: "/branding/evalcards-avatar.svg",
          alt: "Eval Cards mascot",
          className: "hp-hero-avatar",
        }),
        title: "Every reported AI benchmark result",
        actions: createElement("a", { href: "/models" }, "Explore models"),
        aside: createElement("div", { className: "hp-snapshot" }, "Snapshot"),
      }),
    )
    expect(heroHtml).toContain("ee-page-head--hero")
    expect(heroHtml).toContain("ee-page-head-main has-leading")
    expect(heroHtml).toContain("ee-page-head-leading")
    expect(heroHtml).toContain("ee-page-head-copy")
    expect(heroHtml).toContain("/branding/evalcards-avatar.svg")
    expect(heroHtml).not.toContain("ee-page-eyebrow")
    expect(heroHtml).toContain("ee-page-actions")
    expect(heroHtml).toContain("hp-snapshot")

    const standaloneHtml = renderToStaticMarkup(
      createElement(PageHeader, {
        standalone: true,
        eyebrow: "Survey",
        title: "Feedback survey",
      }),
    )
    expect(standaloneHtml).toContain("ee-page-head-standalone")
    expect(standaloneHtml).toContain("ee-page-head-standalone-inner")
  })
})

describe("Top-level navigation & 5-tab header/shell unification", () => {
  const topLevelPages = [
    { route: "/", file: "app/page.tsx", expectedVariant: 'variant="hero"' },
    { route: "/models", file: "app/models/page.tsx", expectedVariant: 'variant="compact"' },
    { route: "/evals", file: "app/evals/page.tsx", expectedVariant: 'variant="compact"' },
    { route: "/insights", file: "app/insights/page.tsx", expectedVariant: null },
    { route: "/about", file: "app/about/page.tsx", expectedVariant: null },
  ] as const

  it("exposes exactly 5 top-level tabs in Navigation (Overview, Models, Benchmarks, Insights, About)", () => {
    const navSrc = readProjectFile("components/navigation.tsx")
    const labels = [...navSrc.matchAll(/label:\s*"([^"]+)"/g)].map((m) => m[1])
    expect(labels).toEqual(["Overview", "Models", "Benchmarks", "Insights", "About"])
    expect(navSrc).not.toContain('href: "/feedback"')
    expect(navSrc).toContain('<span className="ee-footer-badge">Beta</span>')
    expect(navSrc).not.toContain("Beta · EvalEval")
    expect(navSrc).not.toContain("ec-brand-sub")
  })

  it("redirects /feedback to /about#feedback and embeds the #feedback section cleanly inside /about", () => {
    const configSrc = readProjectFile("next.config.mjs")
    expect(configSrc).toContain('{ source: "/feedback", destination: "/about#feedback", permanent: true }')
    expect(configSrc).toContain('{ source: "/help", destination: "/about", permanent: true }')

    const aboutSrc = readProjectFile("app/about/page.tsx")
    expect(aboutSrc).toContain('id="feedback"')
    expect(aboutSrc).toContain("changemap.co/evaleval/evalcards/")
    expect(aboutSrc).toContain("airtable.com/app1zVQBQ4ao1u2eT/pagEMueYiXMJy2PT1/form")
    expect(aboutSrc).toContain("github.com/evaleval/eval-cards/issues")
    expect(aboutSrc).toContain("github.com/evaleval/every_eval_ever/issues")
  })

  it("adopts .ee-page-shell and <PageHeader /> across all 5 top-level nav tabs without legacy header drift", () => {
    for (const page of topLevelPages) {
      const src = readProjectFile(page.file)
      expect(src, `${page.route} should import PageHeader`).toContain(
        'from "@/components/page-header"',
      )
      expect(src, `${page.route} should use <main className="ee-page-shell">`).toContain(
        'className="ee-page-shell"',
      )
      expect(src, `${page.route} should render <PageHeader`).toContain("<PageHeader")
      if (page.expectedVariant) {
        expect(src, `${page.route} should specify ${page.expectedVariant}`).toContain(
          page.expectedVariant,
        )
      }
      // Guard against legacy width/header inconsistencies returning
      expect(src, `${page.route} must not narrow container to 64rem`).not.toContain("max-w-[64rem]")
      expect(src, `${page.route} must not use legacy boxed ec-dir-header`).not.toContain(
        "ec-dir-header",
      )
      expect(src, `${page.route} must not hardcode oversized 56px inline h1`).not.toContain(
        "clamp(40px, 5.2vw, 56px)",
      )
      // Top-level tabs open cleanly with their Inter H1 without redundant uppercase eyebrow kickers
      expect(src, `${page.route} should omit redundant PageHeader eyebrow prop`).not.toMatch(
        /<PageHeader[\s\S]*?\beyebrow=/,
      )
    }
  })

  it("aligns InsightsNewVizSection sections 5–7 with the same .ins-section and .section-head rhythm", () => {
    const src = readProjectFile("components/insights-new-viz-section.tsx")
    expect(src).toContain('className="ins-section"')
    expect(src).toContain('className="section-head"')
    expect(src).toContain('className="ins-note"')
    expect(src).toContain('className="ee-section-tag"')
    expect(src).not.toContain("rounded-sm")
  })

  it("defines unified .ee-* shell, header, and card tokens in app/globals.css using Inter + Geist Mono", () => {
    const css = readProjectFile("app/globals.css")
    expect(css).toMatch(/\.ee-page-shell\s*\{[^}]*max-width:\s*96rem/)
    expect(css).toMatch(/\.ee-page-head\s*\{[^}]*border-bottom:\s*1px solid var\(--border-soft\)/)
    expect(css).toMatch(/\.ee-page-eyebrow\s*\{[^}]*font-family:\s*var\(--font-mono\)/)
    expect(css).toMatch(/\.ee-page-h1\s*\{[^}]*font-family:\s*var\(--font-sans\)/)
    expect(css).toMatch(/\.ee-page-lede\s*\{[^}]*font-family:\s*var\(--font-sans\)/)
    expect(css).toMatch(/\.ee-stat-pill strong\s*\{[^}]*font-family:\s*var\(--font-mono\)/)
    expect(css).toMatch(/\.ee-card\s*\{[^}]*border-radius:\s*6px/)
  })

  it("renders the clean transparent EvalCards mascot SVG in the homepage hero and EvalEval mark SVG across site chrome", () => {
    const homeSrc = readProjectFile("app/page.tsx")
    expect(homeSrc).toContain("/branding/evalcards-avatar.svg")
    expect(homeSrc).toContain("hp-hero-avatar")

    const avatarSvg = readProjectFile("public/branding/evalcards-avatar.svg")
    expect(avatarSvg).toContain("<svg ")
    expect(avatarSvg).toContain('viewBox="0 0 ')
    expect(avatarSvg).not.toContain("<text")
    expect(avatarSvg).not.toContain("<image")
    expect(avatarSvg).not.toContain("#FFFFFF")
    expect(avatarSvg).not.toContain("rgb(100%, 100%, 100%)")

    const markSvg = readProjectFile("public/branding/evaleval-mark.svg")
    expect(markSvg).toContain("<svg ")
    expect(markSvg).toContain('viewBox="0 0 100 100"')
    expect(markSvg).not.toContain("<text")
    expect(markSvg).not.toContain("<image")
    expect(markSvg).not.toContain("#FFFFFF")
  })
})

describe("Refreshed EvalEval editorial SiteFooter", () => {
  afterEach(() => {
    mockPathname = "/"
  })

  it("renders the editorial brand column, 3 structured link columns, and compact provenance bottom bar", () => {
    mockPathname = "/"
    const html = renderToStaticMarkup(
      createElement(QuickStartProvider, null, createElement(SiteFooter)),
    )

    expect(html).toContain('class="ee-footer"')
    expect(html).toContain('class="ee-footer-inner"')
    expect(html).toContain('class="ee-footer-main"')
    expect(html).toContain('class="ee-footer-columns"')
    expect(html).toContain('class="ee-footer-bottom"')
    expect(html).toContain("/branding/evalcards-logo-light.png")
    expect(html).toContain("/branding/evalcards-logo-dark.png")
    expect(html).toContain('alt="Eval Cards"')
    expect(html).toContain(
      "Evaluation Cards is a public reporting layer for AI model and benchmark evaluations",
    )
    expect(html).toContain("EvalEval Coalition")
    expect(html).toContain("Explore")
    expect(html).toContain("Open Data &amp; Docs")
    expect(html).toContain("Community")

    // Every original link and action is preserved
    for (const href of [
      "/",
      "/models",
      "/evals",
      "/insights",
      "/about",
      "/about#guides",
      "/about#how-to-contribute",
      "/about#how-to-cite",
      "/about#feedback",
      "/help/how-signals-are-computed",
      "https://evalevalai.com/",
      "https://evalevalai.com/every_eval_ever/",
      "https://huggingface.co/datasets/evaleval/EEE_datastore",
      "https://huggingface.co/datasets/evaleval/card_backend",
      "https://arxiv.org/abs/2606.09809",
      "https://github.com/evaleval/eval-cards",
      "https://github.com/evaleval/every_eval_ever",
      "https://changemap.co/evaleval/evalcards/",
    ]) {
      expect(html, `footer should link to ${href}`).toContain(`href="${href}"`)
    }
    expect(html).toContain("Replay intro")

    // Every external anchor opens safely in a new tab
    const externalAnchors = html.match(/<a\b[^>]*href="https:\/\/[^"]*"[^>]*>/g) ?? []
    expect(externalAnchors.length).toBeGreaterThanOrEqual(8)
    for (const tag of externalAnchors) {
      expect(tag).toContain('target="_blank"')
      expect(tag).toContain('rel="noopener noreferrer"')
    }
  })

  it("does not render the full site footer on /embed/* routes", () => {
    for (const embedPath of ["/embed/signals", "/embed/insights/cost-frontier", "/embed/eval/distribution/hle"]) {
      mockPathname = embedPath
      const html = renderToStaticMarkup(
        createElement(QuickStartProvider, null, createElement(SiteFooter)),
      )
      expect(html, `SiteFooter should suppress itself on ${embedPath}`).toBe("")
    }
  })

  it("defines aligned .ee-footer* styles in app/globals.css on the 96rem shell", () => {
    const css = readProjectFile("app/globals.css")
    expect(css).toMatch(/\.ee-footer\s*\{[^}]*background:\s*var\(--bg-surface\)/)
    expect(css).toMatch(/\.ee-footer-inner\s*\{[^}]*max-width:\s*96rem/)
    expect(css).toMatch(/\.ee-footer-columns\s*\{[^}]*minmax\(0,\s*1fr\)/)
    expect(css).toMatch(/\.ee-footer-bottom\s*\{[^}]*border-top:\s*1px solid var\(--border-soft\)/)
  })
})
