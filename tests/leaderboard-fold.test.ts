import { describe, expect, it } from "vitest"

import { summariseScoreSpread } from "@/lib/eval-processing"

// A model's folded leaderboard row reports the producer's headline run
// and says where the study's other runs of that model landed. The runs
// are different CONFIGURATIONS, so what the row can honestly say about
// them is the observed range, not a statistic. These cover the
// arithmetic under that range.

describe("summariseScoreSpread", () => {

  it("ignores non-finite values and returns null when nothing is left", () => {
    expect(summariseScoreSpread([0.5, Number.NaN, 0.7])!.n).toBe(2)
    expect(summariseScoreSpread([])).toBeNull()
    expect(summariseScoreSpread([Number.NaN])).toBeNull()
  })
})
