import { describe, expect, it } from "vitest"

import { modelOpenness } from "../lib/model-openness"

describe("modelOpenness", () => {
  it("buckets a real boolean", () => {
    expect(modelOpenness(true)).toBe("open")
    expect(modelOpenness(false)).toBe("closed")
  })

  it("buckets the shapes a JSON round-trip produces", () => {
    // DuckDB booleans survive as booleans, but the column also travels
    // through JSON in the route payloads.
    expect(modelOpenness("true")).toBe("open")
    expect(modelOpenness("false")).toBe("closed")
    expect(modelOpenness(1)).toBe("open")
    expect(modelOpenness(0)).toBe("closed")
  })

  it("treats an absent verdict as unknown, never as closed", () => {
    // This is the whole point of the third category: NULL is the largest
    // bucket in the corpus and folding it into `closed` would assert a
    // verdict about half the models that nothing supports.
    expect(modelOpenness(null)).toBe("unknown")
    expect(modelOpenness(undefined)).toBe("unknown")
    expect(modelOpenness("")).toBe("unknown")
    expect(modelOpenness("maybe")).toBe("unknown")
  })
})
