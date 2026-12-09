import { describe, expect, it } from "vitest"
import { jointEvaluatorParts } from "@/lib/evaluator-logo"

const ORG_META = {
  "org one": { logo: "/org-logos/one.svg" },
  "org two": { logo: "/org-logos/two.svg" },
  "acme / labs": { logo: "/org-logos/acme-labs.svg" },
}

describe("jointEvaluatorParts", () => {
  it("splits a joint name into organisations that each have a mark", () => {
    expect(jointEvaluatorParts("Org One / Org Two", ORG_META)).toEqual([
      { name: "Org One", logoSrc: "/org-logos/one.svg" },
      { name: "Org Two", logoSrc: "/org-logos/two.svg" },
    ])
  })

  it("keeps a name whole when it has a mark of its own, slash or not", () => {
    expect(jointEvaluatorParts("Acme / Labs", ORG_META)).toBeNull()
    expect(jointEvaluatorParts("Org One", ORG_META)).toBeNull()
  })

  it("keeps a name whole when any part has no mark", () => {
    expect(jointEvaluatorParts("Org One / Unknown Outfit", ORG_META)).toBeNull()
  })

  it("does not split on a slash without surrounding spaces, or an empty side", () => {
    expect(jointEvaluatorParts("Org One/Org Two", ORG_META)).toBeNull()
    expect(jointEvaluatorParts("Org One / ", ORG_META)).toBeNull()
    expect(jointEvaluatorParts(null, ORG_META)).toBeNull()
  })
})
