// One row per benchmark on the insights lifecycle chart, merged the way a model
// page merges its benchmark rows: subtasks under their suite
// (`groupModelRowsIntoSuites`), aggregator copies of one benchmark
// (`dedupeAggregatorDuplicateSuites`), then earlier patch versions and older
// editions under the newest (`foldOlderBenchmarkVersions`).
//
// Display only: a merged row draws its lead member's own curve and lists the
// other members, each of which keeps its own curve. Nothing is pooled.

import { foldOlderBenchmarkVersions, getPatchRevisionInfo } from "@/lib/benchmark-versions"
import {
  dedupeAggregatorDuplicateSuites,
  groupModelRowsIntoSuites,
  type ModelMetricRowInput,
  type ModelSuiteGroup,
} from "@/lib/model-suite-groups"

export interface LifecycleBenchmarkInput {
  id: string
  name: string
  category: string
  /** Published slice link: the benchmark is a subtask of `parentBenchmarkId`. */
  isSlice: boolean
  parentBenchmarkId: string | null
  parentName: string | null
  /** The source reporting it to the most models, and every source. */
  sources: ReadonlyArray<{ key: string; name: string }>
  /** Best 0–1 score any model has reached; null when none is comparable. */
  best: number | null
  /** Models released in the last twelve months that were reported on it. */
  recentModels: number
}

export type LifecycleMemberKind = "subtask" | "version" | "copy"

export interface LifecycleGroup {
  /** The benchmark whose curve the row draws. */
  leadId: string
  /** The suite's name when the row stands for a suite, else the lead's name. */
  label: string
  /** The other benchmarks merged into the row, most recently used first. */
  members: Array<{ id: string; kind: LifecycleMemberKind; versionLabel?: string }>
}

function toRowInput(input: LifecycleBenchmarkInput, order: number): ModelMetricRowInput<LifecycleBenchmarkInput> {
  const source = input.sources[0] ?? { key: "default", name: "Unknown" }
  const value = input.best ?? Number.NaN
  return {
    rowKey: input.id,
    canonicalKey: input.id,
    displayName: input.name,
    evalSummaryId: input.id,
    evalHref: "",
    category: input.category,
    isSlice: input.isSlice,
    parentBenchmarkId: input.parentBenchmarkId,
    parentBenchmarkName: input.parentName,
    benchmarkId: input.id,
    sourceKey: source.key,
    sourceName: source.name,
    provenance: "unspecified",
    readsLeadMetric: true,
    primary: {
      metricId: "best",
      label: "Best score",
      role: "primary",
      value,
      displayValue: Number.isFinite(value) ? `${(value * 100).toFixed(1)}%` : "—",
      isPercentScale: true,
      provenance: "unspecified",
      sourceName: source.name,
      evalHref: "",
      evalSummaryId: input.id,
    },
    sources: input.sources.map((s) => ({ key: s.key, name: s.name, provenance: "unspecified" as const })),
    orderIndex: order,
    raw: input,
  }
}

type Suite = ModelSuiteGroup<LifecycleBenchmarkInput>

function suiteInputs(suite: Suite): LifecycleBenchmarkInput[] {
  const out: LifecycleBenchmarkInput[] = []
  const add = (r: LifecycleBenchmarkInput | undefined) => {
    if (r && !out.includes(r)) out.push(r)
  }
  add(suite.officialAggregateRaw)
  add(suite.singleRaw)
  for (const r of suite.memberRaws ?? []) add(r)
  for (const sub of suite.subtasks) add(sub.raw)
  return out
}

const byRecentUse = (a: LifecycleBenchmarkInput, b: LifecycleBenchmarkInput) =>
  b.recentModels - a.recentModels || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)

/** The suite's own row when it has one, else its most recently used member. */
function leadOf(suite: Suite): LifecycleBenchmarkInput {
  // `singleRaw` is set on a suite of subtasks too (its first row), so it only
  // leads a suite that has no subtasks.
  if (suite.officialAggregateRaw) return suite.officialAggregateRaw
  if (!suite.hasSubtasks && suite.singleRaw) return suite.singleRaw
  return [...suiteInputs(suite)].sort(byRecentUse)[0]
}

/**
 * Merge benchmarks into chart rows. Every input appears in exactly one group,
 * as its lead or as a member.
 */
export function groupLifecycleBenchmarks(inputs: readonly LifecycleBenchmarkInput[]): LifecycleGroup[] {
  if (inputs.length === 0) return []
  const rows = inputs.map((input, i) => toRowInput(input, i))
  const suites = dedupeAggregatorDuplicateSuites(groupModelRowsIntoSuites(rows), (suite) => leadOf(suite).id)
  const { visible, olderByLeadKey } = foldOlderBenchmarkVersions(
    suites,
    (suite) => suite.suiteKey,
    (suite) => {
      const lead = leadOf(suite)
      return getPatchRevisionInfo(lead.id, lead.name)
    },
  )

  // The suite helpers were written for one model's rows; claim each input
  // once so a benchmark never shows up in two rows, and give any input they
  // dropped a row of its own.
  const claimed = new Set<string>()
  const groups: LifecycleGroup[] = []
  for (const suite of visible) {
    const lead = leadOf(suite)
    if (claimed.has(lead.id)) continue
    claimed.add(lead.id)
    const members: LifecycleGroup["members"] = []
    const claim = (member: LifecycleGroup["members"][number]) => {
      if (claimed.has(member.id)) return
      claimed.add(member.id)
      members.push(member)
    }
    for (const r of suiteInputs(suite).filter((r) => r !== lead).sort(byRecentUse)) {
      claim({ id: r.id, kind: suite.hasSubtasks || r.isSlice ? "subtask" : "copy" })
    }
    for (const older of olderByLeadKey.get(suite.suiteKey)?.items ?? []) {
      for (const r of suiteInputs(older.item)) {
        claim({ id: r.id, kind: "version", versionLabel: older.versionLabel })
      }
    }
    groups.push({
      leadId: lead.id,
      // A suite's overall row carries the suite's name; any other lead keeps its own.
      label: suite.hasSubtasks && lead === suite.officialAggregateRaw ? suite.displayName : lead.name,
      members,
    })
  }
  for (const input of inputs) {
    if (claimed.has(input.id)) continue
    claimed.add(input.id)
    groups.push({ leadId: input.id, label: input.name, members: [] })
  }
  return groups
}
