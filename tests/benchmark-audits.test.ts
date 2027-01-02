import { describe, expect, it } from "vitest"

import {
  auditedBenchmarks,
  auditsByBenchmark,
  defectCount,
  foldedAudits,
  overallVerdict,
  type AuditVerdict,
  type BenchmarkAudit,
} from "@/lib/benchmark-audits"

const audit = (over: Partial<BenchmarkAudit>): BenchmarkAudit => ({
  source: "epoch",
  title: "B v1",
  url: "https://epoch.ai/benchmarks/b/review",
  verdict: "verified",
  reviewed: "2026-09-09",
  summary: null,
  defects: null,
  inspected: null,
  unit: null,
  benchmarks: ["b"],
  ...over,
})

describe("auditsByBenchmark", () => {
  it("lists every source's review under each benchmark it covers, newest first", () => {
    const out = auditsByBenchmark({
      sources: { epoch: { name: "Epoch AI", url: "https://epoch.ai" } },
      audits: [
        audit({ benchmarks: ["b", "b-copy"] }),
        audit({ source: "obr", reviewed: "2026-11-04" }),
        audit({ benchmarks: [] }),
      ],
    })
    expect(out["b"].map((a) => a.sourceName)).toEqual(["obr", "Epoch AI"])
    expect(out["b-copy"]).toHaveLength(1)
    expect(Object.keys(out)).toHaveLength(2)
  })

  it("leaves out a verdict it has no wording for", () => {
    const sidecar = { sources: {}, audits: [audit({ verdict: "withdrawn" as AuditVerdict })] }
    expect(auditsByBenchmark(sidecar)).toEqual({})
  })
})

describe("overallVerdict", () => {
  const of = (...verdicts: AuditVerdict[]) => overallVerdict(verdicts.map((verdict) => ({ verdict })))

  it("does not pick a side when reviewers disagree", () => {
    expect(of("verified", "flawed")).toBe("mixed")
    expect(of("flawed", "flawed")).toBe("flawed")
  })

  it("lets a conclusion outweigh a review that reached none", () => {
    expect(of("not_enough_info", "flawed")).toBe("flawed")
    expect(of("not_enough_info")).toBe("not_enough_info")
    expect(of()).toBeNull()
  })
})

describe("foldedAudits", () => {
  const reviews = auditsByBenchmark({
    sources: {},
    audits: [
      audit({ title: "B v1", benchmarks: ["b-1", "b-1-kaggle"] }),
      audit({ title: "B", source: "obr", benchmarks: ["b-1", "b-1-kaggle"] }),
      audit({ title: "B v2", benchmarks: ["b-2"] }),
    ],
  })
  const members = ["b", "b-1", "b-1-kaggle", "b-2"].map((id) => ({ id }))
  const folded = (row: string) => foldedAudits(row, members, reviews).map((m) => m.id)

  it("counts a version once, however many entries or reviewers it has", () => {
    expect(folded("b")).toEqual(["b-1", "b-2"])
  })

  it("leaves out the version whose reviews the row shows", () => {
    expect(folded("b-1")).toEqual(["b-2"])
    expect(folded("b-2")).toEqual(["b-1"])
  })
})

describe("auditedBenchmarks", () => {
  it("lists a version several sources report once, under its largest entry", () => {
    const reviews = auditsByBenchmark({
      sources: {},
      audits: [
        audit({ title: "A", benchmarks: ["a-kaggle", "a"], verdict: "verified" }),
        audit({ title: "A", source: "obr", benchmarks: ["a-kaggle", "a"], verdict: "flawed" }),
        audit({ title: "B", benchmarks: ["b", "gone"], verdict: "flawed" }),
      ],
    })
    const entries = [
      { id: "a-kaggle", modelsCount: 5 },
      { id: "never-audited", modelsCount: 900 },
      { id: "a", modelsCount: 40 },
      { id: "b", modelsCount: 70 },
    ]
    expect(auditedBenchmarks(entries, reviews).map((a) => [a.entry.id, a.verdict])).toEqual([
      ["b", "flawed"],
      ["a", "mixed"],
    ])
  })
})

describe("defectCount", () => {
  it("states a count of zero, and nothing without a number inspected", () => {
    expect(defectCount({ defects: 0, inspected: 24, unit: "tasks" })).toBe(
      "0 of 24 tasks inspected have defects",
    )
    expect(defectCount({ defects: 1, inspected: 26, unit: null })).toBe(
      "1 of 26 items inspected has defects",
    )
    expect(defectCount({ defects: 3, inspected: null, unit: "tasks" })).toBeNull()
    expect(defectCount({ defects: 3, inspected: 0, unit: "tasks" })).toBeNull()
  })
})
