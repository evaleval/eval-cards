import { describe, expect, it } from "vitest"

import { groupLifecycleBenchmarks, type LifecycleBenchmarkInput } from "@/lib/lifecycle-groups"

function bench(id: string, over: Partial<LifecycleBenchmarkInput> = {}): LifecycleBenchmarkInput {
  return {
    id,
    name: id,
    category: "general",
    isSlice: false,
    parentBenchmarkId: null,
    parentName: null,
    sources: [{ key: "src-a", name: "Source A" }],
    best: 0.5,
    recentModels: 10,
    ...over,
  }
}

function everyIdOnce(groups: ReturnType<typeof groupLifecycleBenchmarks>): string[] {
  return groups.flatMap((g) => [g.leadId, ...g.members.map((m) => m.id)]).sort()
}

describe("groupLifecycleBenchmarks", () => {
  it("puts published slices under their parent, which leads the row", () => {
    const groups = groupLifecycleBenchmarks([
      bench("legal-bench", { name: "Legal Bench", recentModels: 5 }),
      bench("legal-bench-tax", {
        name: "Legal Bench Tax",
        isSlice: true,
        parentBenchmarkId: "legal-bench",
        parentName: "Legal Bench",
        recentModels: 40,
      }),
      bench("legal-bench-ip", {
        name: "Legal Bench IP",
        isSlice: true,
        parentBenchmarkId: "legal-bench",
        parentName: "Legal Bench",
        recentModels: 30,
      }),
      bench("gpqa", { name: "GPQA" }),
    ])
    const legal = groups.find((g) => g.members.some((m) => m.id === "legal-bench-tax"))
    // The parent leads even though a slice has more recent models.
    expect(legal?.leadId).toBe("legal-bench")
    expect(legal?.members.map((m) => [m.id, m.kind])).toEqual([
      ["legal-bench-tax", "subtask"],
      ["legal-bench-ip", "subtask"],
    ])
    expect(groups.find((g) => g.leadId === "gpqa")?.members).toEqual([])
    expect(everyIdOnce(groups)).toEqual(["gpqa", "legal-bench", "legal-bench-ip", "legal-bench-tax"])
  })

  it("leads a suite without a published parent row with its most recently used slice", () => {
    const groups = groupLifecycleBenchmarks([
      bench("suite-x-a", { name: "Suite X A", isSlice: true, parentBenchmarkId: "suite-x", parentName: "Suite X", recentModels: 3 }),
      bench("suite-x-b", { name: "Suite X B", isSlice: true, parentBenchmarkId: "suite-x", parentName: "Suite X", recentModels: 9 }),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].leadId).toBe("suite-x-b")
    // No overall row, so the row is named after the slice whose curve it draws.
    expect(groups[0].label).toBe("Suite X B")
    expect(groups[0].members).toEqual([{ id: "suite-x-a", kind: "subtask" }])
  })

  it("folds an older patch version under the newest and keeps it as its own member", () => {
    const groups = groupLifecycleBenchmarks([
      bench("terminal-bench-2", { name: "Terminal-Bench 2.0", best: 0.8, recentModels: 50 }),
      bench("terminal-bench-2-1", { name: "Terminal-Bench 2.1", best: 0.6, recentModels: 20 }),
      bench("terminal-bench-3", { name: "Terminal-Bench 3.0", best: 0.4 }),
    ])
    const tb2 = groups.find((g) => g.leadId === "terminal-bench-2-1")
    // The newest version leads even when the older one has more models.
    expect(tb2?.members).toEqual([{ id: "terminal-bench-2", kind: "version", versionLabel: "2.0" }])
    // A major successor is a different benchmark, not a version of 2.x.
    expect(groups.find((g) => g.leadId === "terminal-bench-3")?.members).toEqual([])
    expect(groups).toHaveLength(2)
  })

  it("does not merge distinct benchmarks that share a name prefix or a source", () => {
    const groups = groupLifecycleBenchmarks([
      bench("gpqa", { name: "GPQA" }),
      bench("gpqa-diamond", { name: "GPQA Diamond" }),
      bench("mmlu", { name: "MMLU" }),
      bench("mmlu-pro", { name: "MMLU-Pro" }),
    ])
    expect(groups.map((g) => g.leadId).sort()).toEqual(["gpqa", "gpqa-diamond", "mmlu", "mmlu-pro"])
    expect(groups.every((g) => g.members.length === 0)).toBe(true)
  })

  it("keeps a benchmark with no comparable best score", () => {
    const groups = groupLifecycleBenchmarks([
      bench("elo-arena", { best: null }),
      bench("elo-arena-hard", { best: null, isSlice: true, parentBenchmarkId: "elo-arena", parentName: "elo-arena" }),
    ])
    expect(everyIdOnce(groups)).toEqual(["elo-arena", "elo-arena-hard"])
  })

  it("returns nothing for no input", () => {
    expect(groupLifecycleBenchmarks([])).toEqual([])
  })
})
