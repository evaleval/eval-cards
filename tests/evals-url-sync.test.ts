// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import type { BenchmarkIndexEntry } from "@/lib/benchmark-index"

// The /evals filters live in the URL. A same-route navigation (a link to
// /evals?q=gpqa, back/forward) keeps the page mounted and only changes the
// search params; the controls must follow them. The page's own URL writes
// come back as search-param changes too and must not reset what is typed.
// The router here behaves like Next's: `replace` lands a moment later as a
// new `useSearchParams` value.

const nav = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const state = { search: new URLSearchParams() }
  const setSearch = (qs: string) => {
    state.search = new URLSearchParams(qs)
    for (const listener of listeners) listener()
  }
  const replace = vi.fn((url: string) => {
    setTimeout(() => setSearch(url.split("?")[1] ?? ""), 0)
  })
  const router = { replace, push: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }
  return { listeners, state, setSearch, router }
})

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react")
  return {
    useSearchParams: () =>
      useSyncExternalStore(
        (cb) => {
          nav.listeners.add(cb)
          return () => nav.listeners.delete(cb)
        },
        () => nav.state.search,
      ),
    useRouter: () => nav.router,
    usePathname: () => "/evals",
    useParams: () => ({}),
  }
})
vi.mock("@/components/navigation", () => ({ Navigation: () => null }))

function entry(id: string, name: string, extra: Partial<BenchmarkIndexEntry> = {}): BenchmarkIndexEntry {
  return {
    id,
    name,
    href: `/evals/${id}`,
    merged: true,
    description: null,
    tags: ["knowledge"],
    category: "knowledge",
    agentic: false,
    sources: [{ slug: "helm-lite", name: "HELM Lite", models: 10, evaluationId: `helm-lite%2F${id}` }],
    evaluators: ["Stanford CRFM"],
    verified: true,
    modelsCount: 10,
    resultsCount: 10,
    slicesCount: 0,
    metric: "Exact Match",
    newestModelDate: "2026-08-01",
    newestModelName: "Model",
    lastRunDate: "2026-11-01",
    lastActiveDate: "2026-08-01",
    activity: "active",
    signals: {
      reproducibility: 0,
      completeness: 0.5,
      provenance: { sources: 1, multiSourceShare: null, thirdPartyShare: 1 },
      comparability: { checks: 0, divergent: 0 },
      saturation: null,
    },
    relevance: 1,
    ...extra,
  } as BenchmarkIndexEntry
}

const ENTRIES = [
  entry("mmlu", "MMLU"),
  entry("gpqa", "GPQA"),
  entry("swe-bench", "SWE-bench", { agentic: true, tags: ["coding"], category: "coding" }),
]

vi.mock("@/lib/dashboard-data-client", () => ({
  fetchBenchmarkIndex: () => Promise.resolve({ asOf: null, entries: ENTRIES }),
  fetchEvaluators: () => Promise.resolve([]),
  fetchBenchmarkAudits: () => Promise.resolve({}),
  fetchCollectionIndex: () => Promise.resolve([]),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)) })
const searchBox = () => container.querySelector<HTMLInputElement>('input[aria-label="Search"]')!
const rows = () =>
  [...container.querySelectorAll<HTMLAnchorElement>("a[href^='/evals/']")].map((a) => a.getAttribute("href"))

async function mount(qs: string) {
  nav.state.search = new URLSearchParams(qs)
  const { default: EvalsPage } = await import("@/app/evals/page")
  await act(async () => root.render(createElement(EvalsPage)))
  await settle()
}

async function type(value: string) {
  const input = searchBox()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
    input.dispatchEvent(new Event("input", { bubbles: true }))
  })
}

beforeEach(() => {
  nav.router.replace.mockClear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

it("follows a same-route navigation to a different search", async () => {
  await mount("q=mmlu")
  expect(searchBox().value).toBe("mmlu")
  expect(rows()).toEqual(["/evals/mmlu"])

  await act(async () => nav.setSearch("q=gpqa"))
  await settle()

  expect(searchBox().value).toBe("gpqa")
  expect(rows()).toEqual(["/evals/gpqa"])
})

it("drops filters the new URL does not carry", async () => {
  await mount("style=agentic")
  expect(rows()).toEqual(["/evals/swe-bench"])

  await act(async () => nav.setSearch(""))
  await settle()

  expect(rows().sort()).toEqual(["/evals/gpqa", "/evals/mmlu", "/evals/swe-bench"])
})

it("keeps what is being typed when its own URL writes come back", async () => {
  await mount("")
  await type("gpqa ")
  await settle()

  expect(searchBox().value).toBe("gpqa ")
  expect(nav.state.search.toString()).toBe("q=gpqa")
  expect(rows()).toEqual(["/evals/gpqa"])
})

it("does not loop on its own URL writes", async () => {
  await mount("q=mmlu")
  await act(async () => nav.setSearch("q=gpqa&style=non-agentic"))
  await settle()
  await settle()

  const calls = nav.router.replace.mock.calls.length
  expect(calls).toBeLessThanOrEqual(4)
  await settle()
  expect(nav.router.replace.mock.calls.length).toBe(calls)
  expect(nav.state.search.toString()).toBe("q=gpqa&style=non-agentic")
})
