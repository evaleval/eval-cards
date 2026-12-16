import { describe, expect, it } from "vitest"

import {
  compareByHeadroom,
  countLifecycleRows,
  lifecycleWindow,
  monthsSinceLastUse,
  recentModelsOf,
  topRecentRows,
  windowLifecycleRow,
  type LifecycleRow,
} from "@/components/lifecycle-chart"

function row(id: string, over: Partial<LifecycleRow> = {}): LifecycleRow {
  return {
    id,
    rank: 0,
    name: id,
    href: `/evals/${id}`,
    area: "reasoning",
    totalModels: 100,
    models: Array(24).fill(1),
    best: Array(24).fill(0.5),
    passed85: null,
    passed95: null,
    firstMonth: 0,
    status: "In use",
    activity: "active",
    ...over,
  }
}

describe("topRecentRows", () => {
  it("ranks by models from the last twelve months, not all time", () => {
    const old = row("old", { totalModels: 5000, models: [...Array(12).fill(40), ...Array(12).fill(0)] })
    const fresh = row("fresh", { totalModels: 60, models: [...Array(12).fill(0), ...Array(12).fill(5)] })
    const mid = row("mid", { totalModels: 300, models: [...Array(12).fill(0), ...Array(12).fill(2)] })
    // `old` had no models in the last year, so it does not compete at all.
    expect(topRecentRows([old, mid, fresh], 15).map((r) => r.id)).toEqual(["fresh", "mid"])
    expect(recentModelsOf(old)).toBe(0)
  })

  it("leaves out rows merged into another and cuts to the count", () => {
    const rows = [
      row("a", { models: Array(24).fill(3) }),
      row("a-sub", { models: Array(24).fill(9), memberOf: "a" }),
      row("b", { models: Array(24).fill(2) }),
      row("c", { models: Array(24).fill(1) }),
    ]
    expect(topRecentRows(rows, 2).map((r) => r.id)).toEqual(["a", "b"])
  })

  it("breaks a tie on recent models by all-time models", () => {
    const rows = [row("small", { totalModels: 30 }), row("large", { totalModels: 900 })]
    expect(topRecentRows(rows, 15).map((r) => r.id)).toEqual(["large", "small"])
  })
})

describe("compareByHeadroom", () => {
  it("puts near-ceiling rows first, then still moving, then dormant, best score first within each", () => {
    const rows = [
      row("dormant", { headroomState: "dormant", latestBest: 0.4 }),
      row("moving-low", { headroomState: "moving", latestBest: 0.3 }),
      row("ceiling-92", { headroomState: "saturated", latestBest: 0.92 }),
      row("moving-high", { headroomState: "moving", latestBest: 0.7 }),
      row("ceiling-97", { headroomState: "saturated", latestBest: 0.97 }),
    ]
    expect([...rows].sort(compareByHeadroom).map((r) => r.id)).toEqual([
      "ceiling-97",
      "ceiling-92",
      "moving-high",
      "moving-low",
      "dormant",
    ])
  })

  it("puts a row with no comparable score last in its group", () => {
    const rows = [
      row("unscored", { headroomState: "moving", latestBest: null, best: Array(24).fill(null) }),
      row("scored", { headroomState: "moving", latestBest: 0.1 }),
    ]
    expect([...rows].sort(compareByHeadroom).map((r) => r.id)).toEqual(["scored", "unscored"])
  })
})

describe("monthsSinceLastUse", () => {
  it("counts back from the newest month with a model", () => {
    expect(monthsSinceLastUse(row("r", { models: [1, 0, 2, 0, 0] }))).toBe(2)
    expect(monthsSinceLastUse(row("r", { models: [0, 0, 3] }))).toBe(0)
    expect(monthsSinceLastUse(row("r", { models: [0, 0, 0] }))).toBeNull()
  })
})

describe("windowLifecycleRow", () => {
  const full = row("w", {
    models: [1, 2, 3, 4, 5, 6],
    best: [0.5, 0.86, 0.9, 0.9, 0.96, 0.96],
    leaderRuns: [
      [0, 0, 0],
      [1, 3, 1],
      [4, 5, 2],
    ],
    passed85: 1,
    passed95: 4,
    firstMonth: 0,
  })

  it("shifts indexes into the window and marks what was reached before it as -1", () => {
    const w = windowLifecycleRow(full, 2)
    expect(w.models).toEqual([3, 4, 5, 6])
    expect(w.best).toEqual([0.9, 0.9, 0.96, 0.96])
    expect(w.passed85).toBe(-1)
    expect(w.passed95).toBe(2)
    expect(w.firstMonth).toBe(0)
  })

  it("drops leader runs that ended before the window and clips one that spans its start", () => {
    expect(windowLifecycleRow(full, 2).leaderRuns).toEqual([
      [0, 1, 1],
      [2, 3, 2],
    ])
  })

  it("cuts at the end month: a mark first reached after it is null and a run is clipped there", () => {
    const w = windowLifecycleRow(full, 1, 3)
    expect(w.models).toEqual([2, 3, 4])
    expect(w.passed85).toBe(0)
    // 95% was first reached in month 4, after the window: not reached in view.
    expect(w.passed95).toBeNull()
    expect(w.leaderRuns).toEqual([[0, 2, 1]])
  })

  it("keeps a never-reached mark null and leaves the row alone at the first month", () => {
    const never = row("n", { passed85: null, passed95: null })
    expect(windowLifecycleRow(never, 5).passed85).toBeNull()
    expect(windowLifecycleRow(full, 0)).toBe(full)
  })
})

describe("countLifecycleRows", () => {
  const lead = row("suite", {
    headroomState: "saturated",
    groupMembers: [
      { id: "suite-a", kind: "subtask" },
      { id: "suite-b", kind: "subtask" },
      { id: "not-loaded", kind: "version", versionLabel: "1" },
    ],
  })
  const memberA = row("suite-a", { headroomState: "moving", memberOf: "suite" })
  const memberB = row("suite-b", { headroomState: "dormant", memberOf: "suite" })
  const single = row("single", { headroomState: "moving" })

  it("counts a merged benchmark with its row, in that row's headroom group", () => {
    const counts = countLifecycleRows([lead, memberA, memberB, single])
    expect(counts.all).toEqual({ rows: 2, benchmarks: 4 })
    // The members are moving and dormant on their own, but count where their row is.
    expect(counts.saturated).toEqual({ rows: 1, benchmarks: 3 })
    expect(counts.moving).toEqual({ rows: 1, benchmarks: 1 })
    expect(counts.dormant).toEqual({ rows: 0, benchmarks: 0 })
  })

  it("drops a filtered-out row together with its members", () => {
    const counts = countLifecycleRows([lead, memberA, memberB, single], (r) => r.id !== "suite")
    expect(counts.all).toEqual({ rows: 1, benchmarks: 1 })
  })

  it("counts a member whose row is not loaded as a row of its own", () => {
    const orphan = row("orphan", { headroomState: "moving", memberOf: "missing-lead" })
    expect(countLifecycleRows([orphan, single]).all).toEqual({ rows: 2, benchmarks: 2 })
  })
})

describe("lifecycleWindow", () => {
  const early = row("early", { firstMonth: 3 })
  const late = row("late", { firstMonth: 10 })

  it("starts at the earliest first use among the rows shown and ends at the last month", () => {
    expect(lifecycleWindow([late, early], 24)).toEqual({ start: 3, end: 23 })
    // Showing only a later benchmark starts the axis at its first use instead.
    expect(lifecycleWindow([late], 24)).toEqual({ start: 10, end: 23 })
  })

  it("uses a set begin and end, clamped to the months there are", () => {
    expect(lifecycleWindow([early], 24, 0, 12)).toEqual({ start: 0, end: 12 })
    expect(lifecycleWindow([early], 24, -5, 99)).toEqual({ start: 0, end: 23 })
  })

  it("swaps a begin that is after the end", () => {
    expect(lifecycleWindow([early], 24, 15, 6)).toEqual({ start: 6, end: 15 })
  })

  it("shows every month when no row is on the chart", () => {
    expect(lifecycleWindow([], 24)).toEqual({ start: 0, end: 23 })
  })
})
