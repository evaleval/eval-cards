import fs from "node:fs"
import path from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { PageHeader } from "@/components/page-header"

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
  })

  it("redirects /feedback to /about#feedback and embeds the #feedback section cleanly inside /about", () => {
    const feedbackSrc = readProjectFile("app/feedback/page.tsx")
    expect(feedbackSrc).toContain('redirect("/about#feedback")')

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
