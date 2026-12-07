import { describe, expect, it } from "vitest"

import {
  buildRedirectsFromModelsView,
  carryForwardRedirects,
  parseRedirectModule,
  routeId,
  serializeRedirectModule,
  type ModelsViewRow,
} from "@/lib/model-url-redirects-build"

// Model-URL redirect layer: map construction from the warehouse, carrying
// earlier keys forward so old URLs keep redirecting, and the generated module format.

// ---------------------------------------------------------------------------
// buildRedirectsFromModelsView — map construction from the warehouse
// ---------------------------------------------------------------------------

describe("buildRedirectsFromModelsView", () => {
  it("maps a folded raw spelling to its owning group route", () => {
    const rows: ModelsViewRow[] = [
      {
        model_route_id: "mistralai%2Fmistral-medium",
        model_id: "mistralai/mistral-medium",
        route_id: "mistralai%2Fmistral-medium",
        model_key: "mistralai/mistral-medium",
        model_group_id: "mistralai/mistral-medium",
        raw_model_ids: ["mistralai/mistral-medium-2505", "mistralai/Mistral-Medium"],
      },
    ]
    const { redirects } = buildRedirectsFromModelsView(rows)
    expect(redirects.get(routeId("mistralai/mistral-medium-2505"))).toBe("mistralai%2Fmistral-medium")
    expect(redirects.get(routeId("mistralai/Mistral-Medium"))).toBe("mistralai%2Fmistral-medium")
  })

  it("never redirects an addressable id — no group->leaf hijack", () => {
    const rows: ModelsViewRow[] = [
      {
        model_route_id: "mistralai%2Fmistral-medium",
        model_id: "mistralai/mistral-medium",
        // the group's own id appearing in its raw list must NOT become a redirect
        raw_model_ids: ["mistralai/mistral-medium"],
      },
    ]
    const { redirects } = buildRedirectsFromModelsView(rows)
    expect(redirects.size).toBe(0)
  })

  it("excludes (does not arbitrarily pick) a spelling that fans out to multiple groups", () => {
    const rows: ModelsViewRow[] = [
      { model_route_id: "org%2Fgroup-a", model_id: "org/group-a", raw_model_ids: ["org/shared"] },
      { model_route_id: "org%2Fgroup-b", model_id: "org/group-b", raw_model_ids: ["org/shared"] },
    ]
    const { redirects, ambiguous } = buildRedirectsFromModelsView(rows)
    expect(redirects.has(routeId("org/shared"))).toBe(false)
    expect(ambiguous.get(routeId("org/shared"))?.size).toBe(2)
  })

  it("also maps a raw id with a trailing slash in the form the middleware receives", () => {
    // Next.js drops the trailing slash of the decoded path `/models/my_model/`.
    const rows: ModelsViewRow[] = [
      { model_route_id: "my-model", model_id: "my-model", raw_model_ids: ["my_model/"] },
    ]
    const { redirects } = buildRedirectsFromModelsView(rows)
    expect(redirects.get(routeId("my_model/"))).toBe("my-model")
    expect(redirects.get("my_model")).toBe("my-model")
  })

  it("does not take a live page's id for the slash-trimmed form", () => {
    const rows: ModelsViewRow[] = [
      { model_route_id: "my-model", model_id: "my-model", raw_model_ids: ["my_model/"] },
      { model_route_id: "my_model", model_id: "my_model", raw_model_ids: [] },
    ]
    const { redirects } = buildRedirectsFromModelsView(rows)
    expect(redirects.has("my_model")).toBe(false)
    expect(redirects.get(routeId("my_model/"))).toBe("my-model")
  })

  it("is idempotent when the same spelling appears repeatedly", () => {
    const rows: ModelsViewRow[] = [
      { model_route_id: "org%2Fg", model_id: "org/g", raw_model_ids: ["org/snap", "org/snap"] },
    ]
    const { redirects } = buildRedirectsFromModelsView(rows)
    expect(redirects.size).toBe(1)
    expect(redirects.get(routeId("org/snap"))).toBe("org%2Fg")
  })
})

// ---------------------------------------------------------------------------
// carryForwardRedirects: previous map keys survive a regeneration
// ---------------------------------------------------------------------------

describe("carryForwardRedirects", () => {
  const rows: ModelsViewRow[] = [
    { model_route_id: "Qwen%2FQwen3-8B", model_id: "Qwen/Qwen3-8B", raw_model_ids: ["qwen/qwen3-8b-fp8"] },
    { model_route_id: "org%2Fnew-group", model_id: "org/new-group", raw_model_ids: ["org/old-group"] },
    { model_route_id: "org%2Flive", model_id: "org/live", raw_model_ids: [] },
    { model_route_id: "org%2FCased", model_id: "org/Cased", raw_model_ids: ["org/Cased"] },
    { model_route_id: "org%2FOther", model_id: "org/Other", raw_model_ids: ["org/Spelling"] },
    { model_route_id: "org%2Fa", model_id: "org/a", raw_model_ids: ["org/shared"] },
    { model_route_id: "org%2Fb", model_id: "org/b", raw_model_ids: ["org/shared"] },
  ]
  const carry = (previous: [string, string][]) =>
    carryForwardRedirects(rows, buildRedirectsFromModelsView(rows), new Map(previous))

  it("carries a previous key whose target is still a live page", () => {
    const { redirects, carried } = carry([["alibaba%2Fqwen3-8b", "Qwen%2FQwen3-8B"]])
    expect(redirects.get("alibaba%2Fqwen3-8b")).toBe("Qwen%2FQwen3-8B")
    expect(carried.size).toBe(1)
  })

  it("keeps every key the snapshot builds, and its target wins over the previous one", () => {
    const { redirects } = carry([["qwen%2Fqwen3-8b-fp8", "org%2Flive"]])
    expect(redirects.get("qwen%2Fqwen3-8b-fp8")).toBe("Qwen%2FQwen3-8B")
    expect(redirects.get("org%2Fold-group")).toBe("org%2Fnew-group")
  })

  it("drops a previous key that is now a live page", () => {
    const { redirects, dropped } = carry([["org%2Flive", "Qwen%2FQwen3-8B"]])
    expect(redirects.has("org%2Flive")).toBe(false)
    expect(dropped.get("org%2Flive")).toBe("live")
  })

  it("keeps a key the raw-id fallback serves only when the 301 lands on that same page", () => {
    const { redirects } = carry([
      ["org%2Fcased", "org%2FCased"],
      ["org%2Fspelling", "org%2Flive"],
    ])
    expect(redirects.get("org%2Fcased")).toBe("org%2FCased")
    expect(redirects.has("org%2Fspelling")).toBe(false)
  })

  it("re-points a previous target through the new map, so there is one hop", () => {
    const { redirects } = carry([["vendor%2Fold-alias", "org%2Fold-group"]])
    expect(redirects.get("vendor%2Fold-alias")).toBe("org%2Fnew-group")
  })

  it("follows a chain inside the previous map to its live end", () => {
    const { redirects } = carry([
      ["x%2F1", "x%2F2"],
      ["x%2F2", "org%2Flive"],
    ])
    expect(redirects.get("x%2F1")).toBe("org%2Flive")
    expect(redirects.get("x%2F2")).toBe("org%2Flive")
  })

  it("drops keys whose target is gone, including a previous-map loop", () => {
    const { redirects, dropped } = carry([
      ["x%2Fgone", "x%2Fnowhere"],
      ["x%2Floop-a", "x%2Floop-b"],
      ["x%2Floop-b", "x%2Floop-a"],
    ])
    for (const k of ["x%2Fgone", "x%2Floop-a", "x%2Floop-b"]) {
      expect(redirects.has(k)).toBe(false)
      expect(dropped.get(k)).toBe("dead-target")
    }
  })

  it("does not carry a spelling that is now ambiguous", () => {
    const { redirects, dropped } = carry([["org%2Fshared", "org%2Fa"]])
    expect(redirects.has("org%2Fshared")).toBe(false)
    expect(dropped.get("org%2Fshared")).toBe("ambiguous")
  })

  it("follows a renamed target through its raw id to the new page in one hop", () => {
    const next: ModelsViewRow[] = [
      { model_route_id: "Qwen%2FQwen3-8B-next", model_id: "Qwen/Qwen3-8B-next", raw_model_ids: ["qwen/qwen3-8b"] },
    ]
    const { redirects, carried, dropped } = carryForwardRedirects(
      next,
      buildRedirectsFromModelsView(next),
      new Map([["alibaba%2Fqwen3-8b", "Qwen%2FQwen3-8B"]]),
    )
    expect(redirects.get("alibaba%2Fqwen3-8b")).toBe("Qwen%2FQwen3-8B-next")
    expect(carried.get("alibaba%2Fqwen3-8b")).toBe("Qwen%2FQwen3-8B-next")
    expect(dropped.size).toBe(0)
  })

  it("drops a previous key whose target's raw id has more than one owner", () => {
    const { redirects, dropped } = carry([["x%2Fto-shared", "ORG%2FSHARED"]])
    expect(redirects.has("x%2Fto-shared")).toBe(false)
    expect(dropped.get("x%2Fto-shared")).toBe("ambiguous")
  })

  it("never yields a target that is also a key, or a self-redirect", () => {
    const { redirects } = carry([
      ["vendor%2Fold-alias", "org%2Fold-group"],
      ["x%2F1", "x%2F2"],
      ["x%2F2", "org%2Flive"],
      ["alibaba%2Fqwen3-8b", "Qwen%2FQwen3-8B"],
    ])
    for (const [k, v] of redirects) {
      expect(redirects.has(v)).toBe(false)
      expect(k).not.toBe(v)
    }
  })
})

// ---------------------------------------------------------------------------
// serializeRedirectModule — generated source shape
// ---------------------------------------------------------------------------

describe("serializeRedirectModule / parseRedirectModule", () => {
  it("parseRedirectModule reads back what it wrote", () => {
    const map = new Map([
      ["a%2Fx", "a%2Fy"],
      ["b%2F%22q%22", "b%2Fy"],
    ])
    expect(parseRedirectModule(serializeRedirectModule(map, { source: "w" }))).toEqual(map)
  })
})
