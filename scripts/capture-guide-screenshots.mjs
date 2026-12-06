// Re-takes the screenshots used by the guides in content/tutorials.
//
//   pnpm capture-guide-screenshots                # all shots, from http://localhost:3000
//   pnpm capture-guide-screenshots model-header   # only the named shots
//   GUIDE_BASE_URL=https://evalcards.example pnpm capture-guide-screenshots
//
// Run it against a server that serves the snapshot the guides should show, then
// read every image before committing: a shot is a crop between two page
// landmarks, cut to the height a guide shows without scrolling, so a layout
// change can move what it frames. A landmark that is gone fails the shot by name.
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const BASE_URL = (process.env.GUIDE_BASE_URL || "http://localhost:3000").replace(/\/$/, "")
const OUT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "public",
  "tutorials",
  "screenshots",
)

// The example model and benchmark every guide walks through.
const MODEL = "/models/anthropic/claude-opus-5.5"
const BENCHMARK = "/evals/hle"
const EXPANDED_MODEL_ROW = "Terminal-Bench 4.0"

const WIDTH = 1280
// A guide shows an image about 768px wide in a frame at most 560px tall
// (.tut-figure-frame). A crop taller than this scrolls inside that frame.
const MAX_HEIGHT = Math.floor((WIDTH * 560) / 768)
const TOP_BAR = 66
const heading = (page, name) => page.getByRole("heading", { name, exact: true }).first()

/** Page-coordinate top of a landmark. */
async function topOf(locator) {
  await locator.waitFor({ state: "visible", timeout: 30_000 })
  return locator.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
}

/** Crops the full-width band of the page between two vertical positions, cut to MAX_HEIGHT. */
async function band(page, file, from, to) {
  const y = Math.max(0, from)
  await page.screenshot({
    path: path.join(OUT_DIR, file),
    fullPage: true,
    clip: { x: 0, y, width: WIDTH, height: Math.min(to - y, MAX_HEIGHT) },
  })
}

const SHOTS = {
  "home-hero": {
    url: "/",
    run: async (page, file) => {
      const end = await topOf(heading(page, "What newer models get tested on"))
      await band(page, file, 0, end - 56)
    },
  },
  "home-signals": {
    url: "/",
    run: async (page, file) => {
      const start = await topOf(heading(page, "How far to trust a score"))
      const end = await topOf(heading(page, "Who builds & who evaluates"))
      await band(page, file, start - 24, end - 24)
    },
  },
  "models-index": {
    url: "/models",
    run: async (page, file) => {
      await page.locator('button[role="checkbox"]').first().waitFor()
      await band(page, file, 0, 900)
    },
  },
  "models-developers": {
    url: "/models",
    run: async (page, file) => {
      await page.getByRole("tab", { name: "Developers", exact: true }).click()
      await page.waitForTimeout(1500)
      await band(page, file, 0, 900)
    },
  },
  "model-header": {
    url: MODEL,
    run: async (page, file) => {
      const end = await topOf(page.getByText("Number one on", { exact: true }).first())
      await band(page, file, TOP_BAR, end - 16)
    },
  },
  "model-reported-metrics": {
    url: MODEL,
    run: async (page, file) => {
      const row = page
        .locator("div[aria-expanded]", { has: page.getByText(EXPANDED_MODEL_ROW, { exact: true }) })
        .first()
      await row.waitFor()
      await row.locator("[class*=score], .font-mono").first().click()
      await page.waitForTimeout(1500)
      const start = await topOf(heading(page, "Reported metrics"))
      await band(page, file, start - 24, start + MAX_HEIGHT)
    },
  },
  "benchmarks-index": {
    url: "/evals",
    run: async (page, file) => {
      await page.getByText("Humanity's Last Exam").first().waitFor()
      await band(page, file, 0, 900)
    },
  },
  "benchmarks-evaluators": {
    url: "/evals?tab=evaluators",
    run: async (page, file) => {
      await page.waitForTimeout(2500)
      await band(page, file, 0, 900)
    },
  },
  "benchmark-header": {
    url: BENCHMARK,
    run: async (page, file) => {
      const start = await topOf(page.getByText("Reported by", { exact: true }).first())
      const end = await topOf(page.getByText("Lab vs third party:", { exact: true }).first())
      await band(page, file, start - 24, end - 24)
    },
  },
  "benchmark-leaderboard": {
    url: BENCHMARK,
    run: async (page, file) => {
      const start = await topOf(heading(page, "Leaderboard"))
      await band(page, file, start - 24, start + MAX_HEIGHT)
    },
  },
  "benchmark-card": {
    url: BENCHMARK,
    run: async (page, file) => {
      await page.getByRole("button", { name: /Benchmark card/ }).first().click()
      await page.waitForTimeout(800)
      const start = await topOf(page.getByText("Reported by", { exact: true }).first())
      const end = await topOf(page.getByText("Dataset", { exact: true }).first())
      await band(page, file, start - 24, end - 24)
    },
  },
}

async function main() {
  const wanted = process.argv.slice(2)
  const unknown = wanted.filter((name) => !SHOTS[name])
  if (unknown.length) throw new Error(`Unknown shot(s): ${unknown.join(", ")}. Known: ${Object.keys(SHOTS).join(", ")}`)
  const names = wanted.length ? wanted : Object.keys(SHOTS)

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: 1100 },
    deviceScaleFactor: 2,
    colorScheme: "light",
  })
  const failed = []
  for (const name of names) {
    const file = `${name}.png`
    const page = await context.newPage()
    try {
      await page.goto(BASE_URL + SHOTS[name].url, { waitUntil: "networkidle", timeout: 180_000 })
      // The dev-server overlay is not part of the site, and a sticky top bar
      // would be painted over the middle of a full-page crop.
      await page.addStyleTag({
        content: "nextjs-portal { display: none !important; } .ec-topbar { position: static !important; }",
      })
      await page.waitForTimeout(800)
      await SHOTS[name].run(page, file)
      console.log(`ok    ${file}`)
    } catch (error) {
      failed.push(name)
      console.error(`FAIL  ${file}: ${String(error).split("\n")[0]}`)
    }
    await page.close()
  }
  await browser.close()
  if (failed.length) process.exitCode = 1
}

await main()
