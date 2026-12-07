import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

let mockPathname = "/"

vi.mock("next/navigation", async () => ({
  ...(await import("./next-navigation-stub")),
  usePathname: () => mockPathname,
}))

import { QuickStartProvider } from "@/components/quick-start"
import { SiteFooter } from "@/components/site-footer"

describe("SiteFooter", () => {
  afterEach(() => {
    mockPathname = "/"
  })

  it("renders on ordinary pages with every external link opening safely in a new tab", () => {
    mockPathname = "/"
    const html = renderToStaticMarkup(
      createElement(QuickStartProvider, null, createElement(SiteFooter)),
    )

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
})
