import { describe, expect, it } from "vitest"

import { displayName } from "@/lib/benchmark-names"
import {
  findSupersedingPatch,
  foldOlderBenchmarkVersions,
  formatOlderVersionsPillLabel,
  getCompanionClusterKey,
  getPatchRevisionInfo,
  sortWithCompanionAdjacency,
} from "@/lib/benchmark-versions"

describe("benchmark versioning taxonomy (lib/benchmark-versions)", () => {
  it("folds Type 1 patch revisions under the newest revision with '+N earlier version'", () => {
    const items = [
      { id: "vibe-code", name: "Vibe Code" },
      { id: "vibe-code-v1-1-1 overall", name: "Vibe Code v1.1.1" },
      { id: "vcb-1-100-v1-1 overall", name: "VCB-1-100 v1.1" },
      { id: "terminal-bench-2", name: "Terminal-Bench 2.0" },
      { id: "terminal-bench-2-1", name: "Terminal-Bench 2.1" },
      { id: "terminal-bench-4", name: "Terminal-Bench 4.0" },
    ]
    const { visible, olderByLeadKey } = foldOlderBenchmarkVersions(
      items,
      (x) => x.id,
      (x) => getPatchRevisionInfo(x.id, x.name),
    )

    // Vibe Code v1.1 folds under v1.1.1; VCB-1-100 (Type 4 companion) stays separate!
    // Terminal-Bench 2.0 folds under 2.1; Terminal-Bench 4.0 (Type 2 major successor) stays separate!
    expect(visible.map((x) => x.id)).toEqual([
      "vibe-code-v1-1-1 overall",
      "vcb-1-100-v1-1 overall",
      "terminal-bench-2-1",
      "terminal-bench-4",
    ])

    const vibeOlder = olderByLeadKey.get("vibe-code-v1-1-1 overall")!
    expect(vibeOlder.kind).toBe("patch")
    expect(formatOlderVersionsPillLabel(vibeOlder)).toBe("+1 earlier version")
    expect(vibeOlder.items.map((o) => o.item.id)).toEqual(["vibe-code"])
    expect(vibeOlder.items[0].versionLabel).toBe("v1.1")

    const tbOlder = olderByLeadKey.get("terminal-bench-2-1")!
    expect(tbOlder.kind).toBe("patch")
    expect(formatOlderVersionsPillLabel(tbOlder)).toBe("+1 earlier version")
    expect(tbOlder.items.map((o) => o.item.id)).toEqual(["terminal-bench-2"])
  })

  it("folds Type 3 rolling editions under the newest edition with '+N older editions'", () => {
    const items = [
      { id: "aime-2024", name: "AIME 2024" },
      { id: "aime-2025", name: "AIME 2025" },
      { id: "aime-2026", name: "AIME 2026" },
      { id: "aime-2025-tool-integrated", name: "AIME 2025 Tool Integrated" },
      { id: "livecodebench-v5", name: "LiveCodeBench v5" },
      { id: "livecodebench-v6", name: "LiveCodeBench v6" },
      { id: "livecodebench-pro", name: "LiveCodeBench Pro" },
    ]
    const { visible, olderByLeadKey } = foldOlderBenchmarkVersions(
      items,
      (x) => x.id,
      (x) => getPatchRevisionInfo(x.id, x.name),
    )

    expect(visible.map((x) => x.id)).toEqual([
      "aime-2026",
      "aime-2025-tool-integrated",
      "livecodebench-v6",
      "livecodebench-pro",
    ])

    const aimeOlder = olderByLeadKey.get("aime-2026")!
    expect(aimeOlder.kind).toBe("edition")
    expect(formatOlderVersionsPillLabel(aimeOlder)).toBe("+2 older editions")
    expect(aimeOlder.items.map((o) => o.item.id)).toEqual(["aime-2025", "aime-2024"])

    const lcbOlder = olderByLeadKey.get("livecodebench-v6")!
    expect(lcbOlder.kind).toBe("edition")
    expect(formatOlderVersionsPillLabel(lcbOlder)).toBe("+1 older edition")
    expect(lcbOlder.items.map((o) => o.item.id)).toEqual(["livecodebench-v5"])
  })

  it("never folds Type 2 major successors or Type 4 companion benchmarks", () => {
    const items = [
      { id: "arc-agi", name: "ARC-AGI" },
      { id: "arc-agi-2", name: "ARC-AGI 2" },
      { id: "arc-agi-3", name: "ARC-AGI 3" },
      { id: "rewardbench", name: "RewardBench" },
      { id: "rewardbench-2", name: "RewardBench 2" },
      { id: "swe-bench-verified", name: "SWE-bench Verified" },
      { id: "swe-bench-pro", name: "SWE-Bench Pro" },
      { id: "simpleqa", name: "SimpleQA" },
      { id: "simpleqa-verified", name: "SimpleQA Verified" },
    ]
    const { visible, olderByLeadKey } = foldOlderBenchmarkVersions(
      items,
      (x) => x.id,
      (x) => getPatchRevisionInfo(x.id, x.name),
    )
    expect(visible.map((x) => x.id)).toEqual(items.map((x) => x.id))
    expect(olderByLeadKey.size).toBe(0)
  })

  it("returns a superseded notice when viewing an older patch revision or edition", () => {
    const entries = [
      { id: "vibe-code", name: "Vibe Code", href: "/evals/vibe-code" },
      { id: "vibe-code-v1-1-1 overall", name: "Vibe Code v1.1.1", href: "/evals/vals-ai/vibe-code-v1-1-1%20overall" },
      { id: "aime-2024", name: "AIME 2024", href: "/evals/aime-2024" },
      { id: "aime-2026", name: "AIME 2026", href: "/evals/aime-2026" },
    ]
    const notice = findSupersedingPatch(entries[0], entries)
    expect(notice).toEqual({
      kind: "patch",
      seriesLabel: "Vibe Code Bench",
      currentVersion: "v1.1",
      latestId: "vibe-code-v1-1-1 overall",
      latestName: "Vibe Code v1.1.1",
      latestVersion: "v1.1.1",
      latestHref: "/evals/vals-ai/vibe-code-v1-1-1%20overall",
    })
    expect(findSupersedingPatch(entries[1], entries)).toBeNull()

    const aimeNotice = findSupersedingPatch(entries[2], entries)
    expect(aimeNotice?.kind).toBe("edition")
    expect(aimeNotice?.latestId).toBe("aime-2026")
    expect(findSupersedingPatch(entries[3], entries)).toBeNull()
  })

  it("clusters companion benchmarks adjacent inside a category anchored by highest relevance", () => {
    const rows = [
      { id: "frontiercode-2.0", name: "FrontierCode 2.0", orderIndex: 0, groupKey: "frontiercode" },
      { id: "vibe-code-v1-1-1 overall", name: "Vibe Code v1.1.1", orderIndex: 1, groupKey: "vibe code" },
      { id: "epoch-ai mirrorcode", name: "Epoch AI MirrorCode", orderIndex: 2, groupKey: null },
      { id: "rsi index overall", name: "RSI Index", orderIndex: 3, groupKey: "rsi index" },
      { id: "epoch-ai posttrainbench", name: "Epoch AI PosttrainBench", orderIndex: 4, groupKey: null },
      { id: "vcb-1-100-v1-1 overall", name: "VCB-1-100 v1.1", orderIndex: 5, groupKey: null },
      { id: "nanogpt", name: "NanoGPT", orderIndex: 6, groupKey: null },
      { id: "posttrainbench-lite", name: "PosttrainBench Lite", orderIndex: 7, groupKey: "posttrainbench" },
      { id: "frontier rsi", name: "Frontier RSI", orderIndex: 8, groupKey: null },
      { id: "rsi infra bench", name: "RSI Infra Bench", orderIndex: 9, groupKey: null },
    ]

    const result = sortWithCompanionAdjacency(rows, {
      getOrderIndex: (r) => r.orderIndex,
      getDisplayName: (r) => r.name,
      getClusterKey: (r) =>
        getCompanionClusterKey({ id: r.id, name: r.name, relatedGroupKey: r.groupKey }),
    })

    expect(result.map((r) => [r.item.name, r.position])).toEqual([
      ["FrontierCode 2.0", "solo"],
      ["Vibe Code v1.1.1", "start"],
      ["VCB-1-100 v1.1", "end"],
      ["Epoch AI MirrorCode", "solo"],
      ["RSI Index", "start"],
      ["Frontier RSI", "middle"],
      ["RSI Infra Bench", "end"],
      ["Epoch AI PosttrainBench", "start"],
      ["PosttrainBench Lite", "end"],
      ["NanoGPT", "solo"],
    ])
  })

  it("places base before secondary suffix (Ramp v2 -> Ramp v2 Bash) and newest major version first (ARC-AGI 3 -> 2 -> 1)", () => {
    const agenticRows = [
      { id: "gaia", name: "GAIA", orderIndex: 0, groupKey: "gaia" },
      { id: "ramp-swe-bench-v2-bash", name: "Ramp SWE-bench v2 Bash", orderIndex: 2, groupKey: "ramp swe" },
      { id: "osworld", name: "OSWorld", orderIndex: 3, groupKey: "osworld" },
      { id: "ramp-swe-bench-v2", name: "Ramp SWE-bench v2", orderIndex: 5, groupKey: "ramp swe" },
    ]
    const agenticOut = sortWithCompanionAdjacency(agenticRows, {
      getOrderIndex: (r) => r.orderIndex,
      getDisplayName: (r) => r.name,
      getClusterKey: (r) =>
        getCompanionClusterKey({ id: r.id, name: r.name, relatedGroupKey: r.groupKey }),
    })
    expect(agenticOut.map((r) => [r.item.name, r.position])).toEqual([
      ["GAIA", "solo"],
      ["Ramp SWE-bench v2", "start"],
      ["Ramp SWE-bench v2 Bash", "end"],
      ["OSWorld", "solo"],
    ])

    const arcRows = [
      { id: "arc-agi", name: "ARC-AGI", orderIndex: 1, groupKey: "arc agi" },
      { id: "simplebench", name: "SimpleBench", orderIndex: 2, groupKey: null },
      { id: "arc-agi-2", name: "ARC-AGI 2", orderIndex: 3, groupKey: "arc agi" },
      { id: "arc-agi-3", name: "ARC-AGI 3", orderIndex: 6, groupKey: "arc agi" },
    ]
    const arcOut = sortWithCompanionAdjacency(arcRows, {
      getOrderIndex: (r) => r.orderIndex,
      getDisplayName: (r) => r.name,
      getClusterKey: (r) =>
        getCompanionClusterKey({ id: r.id, name: r.name, relatedGroupKey: r.groupKey }),
    })
    expect(arcOut.map((r) => [r.item.name, r.position])).toEqual([
      ["ARC-AGI 3", "start"],
      ["ARC-AGI 2", "middle"],
      ["ARC-AGI", "end"],
      ["SimpleBench", "solo"],
    ])
  })

  it("preserves flagship prominence inside clusters (GPQA Diamond before GPQA) and never clusters Vibe Eval with Vibe Code", () => {
    expect(
      getCompanionClusterKey({ id: "vibe-eval", name: "Vibe Eval", relatedGroupKey: null }),
    ).not.toBe(
      getCompanionClusterKey({ id: "vibe-code", name: "Vibe Code", relatedGroupKey: "vibe code" }),
    )

    const sciRows = [
      { id: "gpqa-diamond", name: "GPQA Diamond", orderIndex: 1, groupKey: "gpqa" },
      { id: "healthbench", name: "HealthBench", orderIndex: 2, groupKey: "healthbench" },
      { id: "gpqa", name: "GPQA", orderIndex: 5, groupKey: "gpqa" },
      { id: "healthbench-hard", name: "HealthBench Hard", orderIndex: 7, groupKey: "healthbench" },
    ]
    const sciOut = sortWithCompanionAdjacency(sciRows, {
      getOrderIndex: (r) => r.orderIndex,
      getDisplayName: (r) => r.name,
      getClusterKey: (r) =>
        getCompanionClusterKey({ id: r.id, name: r.name, relatedGroupKey: r.groupKey }),
    })
    expect(sciOut.map((r) => [r.item.name, r.position])).toEqual([
      ["GPQA Diamond", "start"],
      ["GPQA", "end"],
      ["HealthBench", "start"],
      ["HealthBench Hard", "end"],
    ])
  })

  it("restores hyphenated numeric ranges like Tiers 1-3 instead of Tiers 1 3", () => {
    expect(displayName("FrontierMath Tiers 1 3 v2 Private")).toBe("FrontierMath Tiers 1-3 v2 Private")
    expect(displayName("epoch-ai frontiermath-tiers-1-3-v2-private")).toBe("FrontierMath Tiers 1-3 v2 Private")
    expect(displayName("frontiermath tiers 1 3 v2 private")).toBe("FrontierMath Tiers 1-3 v2 Private")
  })
})
