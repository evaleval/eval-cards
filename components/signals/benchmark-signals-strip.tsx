"use client"

import { type ReactNode, useMemo, useState } from "react"
import Link from "next/link"

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type {
  BenchmarkIndexEntry,
  ComparisonIndex,
  ComparisonMetricEntry,
  EvalHierarchy,
} from "@/lib/backend-artifacts"
import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import { SETUP_ITEMS, setupItemState } from "@/lib/setup-items"
import { averageable, onOneScale, type AverageableReading } from "@/lib/headline-readings"
import type { ModelResultForBenchmark } from "@/lib/eval-processing"
import { isHeadlineResult, modelGroupKey } from "@/lib/eval-processing"

/**
 * The rows every page-level statistic on this strip is computed over.
 *
 * A model's judge panels and protocol arms are extra READINGS of the same
 * model, not extra results: counting them inflates every denominator here
 * and lets a page's reproducibility or provenance percentage move when a
 * source discloses a second judge. One model contributes one row.
 */
function headlineResults(summary: BenchmarkEvalSummary): ModelResultForBenchmark[] {
  return (summary.model_results ?? []).filter(isHeadlineResult)
}
import {
  heuristicToScale,
} from "@/lib/score-scale"
import { computeSaturationMetrics, type SaturationCategory } from "@/lib/saturation"
import { testSetSizeFromCard } from "@/lib/test-set-size"
import {
  formatNotAssessableReason,
  summarizeNotAssessable,
  type MetricComparabilityStatus,
  type NotAssessableSummary,
} from "./signal-utils"

type SignalId = "reproducibility" | "completeness" | "provenance" | "comparability" | "saturation"

const SIGNAL_GLYPHS: Record<SignalId, string> = {
  reproducibility: "R",
  completeness: "C",
  provenance: "P",
  comparability: "X",
  saturation: "S",
}

const SIGNAL_NAMES: Record<SignalId, string> = {
  reproducibility: "Reproducibility",
  completeness: "Completeness",
  provenance: "Provenance",
  comparability: "Comparability",
  saturation: "Saturation",
}

const SIGNAL_ASKS: Record<SignalId, string> = {
  reproducibility: "Could someone re-run this benchmark with what's documented?",
  completeness: "How much of the benchmark card is filled in?",
  provenance: "Who reported these scores, and how many models does more than one source report, on any metric?",
  comparability: "Where multiple sources report the same benchmark, do their numbers agree?",
  saturation: "Can the top models still be reliably distinguished by their scores?",
}

interface BreakdownLine {
  label: string
  value: string
}

interface BreakdownRow {
  label: string
  status: "ok" | "warn" | "missing" | "info"
  detail?: string
  href?: string
}

interface SignalBreakdown {
  /** Plain-language description of how the score is computed. */
  formula: string
  /** Numeric inputs / aggregate counts used in the calculation. */
  inputs: BreakdownLine[]
  /** Per-item evidence rows (e.g. per-field, per-source, per-organisation). */
  rows?: BreakdownRow[]
  /** Optional richer body for signals that benefit from custom layout. */
  custom?: ReactNode
  /** Sentence shown when there's nothing meaningful to display. */
  empty?: string
}

interface DerivedSignal {
  statValue: string
  statUnit: string
  headline: string
  detail: string
  breakdown: SignalBreakdown
}

export interface ActiveBenchmarkMetricOverride {
  metricId: string
  columnKey: string
  label: string
  lowerIsBetter: boolean | null
  unit?: string | null
  isPrimary: boolean
}

interface BenchmarkSignalsStripProps {
  summary: BenchmarkEvalSummary
  /** Used to find sibling appearances of the same canonical benchmark
   *  across other suites (cross-suite comparability). */
  evalHierarchy?: EvalHierarchy | null
  /** Per-(eval, metric) leaderboards used to fetch sibling scores. */
  comparisonIndex?: ComparisonIndex | null
  /** Active metric when viewing a multi-metric page filtered to a measure. */
  activeMetric?: ActiveBenchmarkMetricOverride
}

/**
 * Benchmark-level rollup of the interpretive signals. Each tile reports
 * one headline statistic and is clickable to open a Dialog explaining
 * how the score was computed. The four documentation tiles read
 * "higher is better, more documentation = better"; Saturation runs the
 * other way (higher = more saturated) and says so on the tile.
 */
export function BenchmarkSignalsStrip({
  summary,
  evalHierarchy,
  comparisonIndex,
  activeMetric,
}: BenchmarkSignalsStripProps) {
  const [openSignal, setOpenSignal] = useState<SignalId | null>(null)

  // Cross-suite aggregate is shared between Provenance and Comparability —
  // both signals are weakened by the hierarchy design (each source lives
  // on its own eval page) and so both want to look across the dataset
  // rather than within a single page.
  const crossSuite = useMemo(
    () => buildCrossSuiteAggregate(summary, evalHierarchy, comparisonIndex, activeMetric),
    [summary, evalHierarchy, comparisonIndex, activeMetric],
  )

  const repro = useMemo(() => deriveReproducibility(summary), [summary])
  const comp = useMemo(() => deriveCompleteness(summary), [summary])
  const prov = useMemo(() => deriveProvenance(summary, crossSuite), [summary, crossSuite])
  const cmp = useMemo(
    () => deriveComparability(summary, crossSuite, activeMetric),
    [summary, crossSuite, activeMetric],
  )
  const sat = useMemo(() => deriveSaturation(summary, activeMetric), [summary, activeMetric])

  const signals: Record<SignalId, DerivedSignal> = {
    reproducibility: repro,
    completeness: comp,
    provenance: prov,
    comparability: cmp,
    saturation: sat,
  }

  return (
    <>
      <div
        className="grid gap-x-6 gap-y-3"
        style={{
          // Five 220px tiles and four 24px gaps need 1196px. Below that the
          // minimum widens to a third of the row, so the five tiles wrap
          // 3 + 2 instead of 4 + 1; narrower still, 220px applies again.
          gridTemplateColumns:
            "repeat(auto-fit, minmax(max(220px, min((100% - 48px) / 3, (1196px - 100%) * 9999)), 1fr))",
          border: "1px solid var(--border-soft)",
          background: "var(--bg)",
          padding: "12px 16px",
        }}
      >
        <SignalRow id="reproducibility" {...repro} onOpen={() => setOpenSignal("reproducibility")} />
        <SignalRow id="completeness" {...comp} onOpen={() => setOpenSignal("completeness")} />
        <SignalRow id="provenance" {...prov} onOpen={() => setOpenSignal("provenance")} />
        <SignalRow id="comparability" {...cmp} onOpen={() => setOpenSignal("comparability")} />
        <SignalRow id="saturation" {...sat} onOpen={() => setOpenSignal("saturation")} />
      </div>

      <Dialog open={openSignal !== null} onOpenChange={(open) => !open && setOpenSignal(null)}>
        {/* `sm:max-w-2xl` widens at >=sm without overriding the
            unprefixed `max-w-[calc(100%-2rem)]` the Dialog ships with,
            so the dialog never exceeds viewport width. Long content
            (cross-suite tables) scrolls vertically inside. */}
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          {openSignal && (
            <SignalExplanation id={openSignal} signal={signals[openSignal]} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

// ──────────────────────────────────────────────────────────────────────────
// Reproducibility
// ──────────────────────────────────────────────────────────────────────────

function deriveReproducibility(summary: BenchmarkEvalSummary): DerivedSignal {
  const triples = headlineResults(summary)

  if (triples.length === 0) {
    return {
      statValue: "—",
      statUnit: "",
      headline: "Reproducibility doesn't apply (no reported scores).",
      detail: "",
      breakdown: {
        formula: "Reproducibility = (setup items disclosed) / (setup items that apply).",
        inputs: [{ label: "Reported results", value: "0" }],
        empty: "No model results have been reported for this benchmark yet.",
      },
    }
  }

  // Each result's setup items as the backend scored them. Items that do not
  // apply, or whose applicability is unknown, leave both counts.
  const perItem = new Map<string, { disclosed: number; applicable: number; label: string }>()
  let disclosedTotal = 0
  let applicableTotal = 0
  let fullyDocumented = 0

  for (const triple of triples) {
    const gap = triple.result.evalcards?.annotations?.reproducibility_gap
    let disclosed = 0
    let applicable = 0
    for (const item of SETUP_ITEMS) {
      const state = setupItemState(gap, item.id)
      if (state !== "disclosed" && state !== "missing") continue
      applicable += 1
      const entry = perItem.get(item.id) ?? { disclosed: 0, applicable: 0, label: item.label }
      entry.applicable += 1
      if (state === "disclosed") {
        disclosed += 1
        entry.disclosed += 1
      }
      perItem.set(item.id, entry)
    }
    if (applicable > 0 && disclosed === applicable) fullyDocumented += 1
    disclosedTotal += disclosed
    applicableTotal += applicable
  }

  const total = triples.length
  const score = applicableTotal > 0 ? disclosedTotal / applicableTotal : 0

  const worst = [...perItem.entries()]
    .filter(([, v]) => v.applicable - v.disclosed > 0)
    .sort((a, b) => b[1].applicable - b[1].disclosed - (a[1].applicable - a[1].disclosed))
    .slice(0, 2)
    .map(([, v]) => `${v.label} (${formatPct((v.applicable - v.disclosed) / v.applicable)})`)
    .join(", ")

  const headline =
    applicableTotal === 0
      ? "Nothing about this run's setup is scorable."
      : score === 1
        ? "Every setup item that applies to these runs is disclosed."
        : score === 0
          ? "How these scores were produced wasn't disclosed by the source."
          : `${disclosedTotal} of ${applicableTotal} setup items that apply are disclosed.`

  const detail = worst
    ? `Most often undisclosed: ${worst}.`
    : `${fullyDocumented} of ${total} results disclose every setup item that applies to them.`

  const rows: BreakdownRow[] = [...perItem.entries()].map(([, v]) => {
    const missing = v.applicable - v.disclosed
    if (missing === 0) {
      return {
        label: v.label,
        status: "ok" as const,
        detail: `Disclosed wherever it applies (${v.disclosed}/${v.applicable}).`,
      }
    }
    if (v.disclosed === 0) {
      return {
        label: v.label,
        status: "missing" as const,
        detail: `Applies to ${v.applicable} result${v.applicable === 1 ? "" : "s"}, disclosed on none.`,
      }
    }
    return {
      label: v.label,
      status: "warn" as const,
      detail: `Disclosed on ${v.disclosed} of ${v.applicable} results it applies to.`,
    }
  })

  return {
    statValue: pctNum(score),
    statUnit: "%",
    headline,
    detail,
    breakdown: {
      formula:
        "Reproducibility = (setup items disclosed) / (setup items that apply). " +
        "An item that does not apply to a result, such as decoding on a score read " +
        "from log-probabilities, is not counted against it.",
      inputs: [
        { label: "Reported results", value: total.toString() },
        { label: "Items disclosed", value: disclosedTotal.toString() },
        { label: "Items that apply", value: applicableTotal.toString() },
        { label: "Fully documented results", value: fullyDocumented.toString() },
      ],
      rows,
    },
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Completeness
// ──────────────────────────────────────────────────────────────────────────

interface CompletenessField {
  path: string
  label: string
  coverage: "full" | "partial" | "reserved"
  /** For partial: list of sub-item names whose presence is checked. */
  subitems?: readonly string[]
}

const COMPLETENESS_FIELD_SET: readonly CompletenessField[] = [
  { path: "benchmark_details.overview", label: "overview", coverage: "full" },
  { path: "benchmark_details.data_type", label: "data type", coverage: "full" },
  {
    path: "benchmark_details",
    label: "domains / languages / resources",
    coverage: "partial",
    subitems: ["domains", "languages", "resources"],
  },
  {
    path: "purpose_and_intended_users",
    label: "purpose",
    coverage: "partial",
    subitems: ["goal", "audience", "tasks", "limitations"],
  },
  {
    path: "data",
    label: "data",
    coverage: "partial",
    subitems: ["source", "size", "format", "annotation"],
  },
  {
    path: "methodology",
    label: "methodology",
    coverage: "partial",
    subitems: ["methods", "metrics", "calculation", "interpretation", "baseline_results", "validation"],
  },
  {
    path: "ethical_and_legal_considerations",
    label: "ethical & legal",
    coverage: "partial",
    subitems: ["privacy_and_anonymity", "data_licensing", "consent_procedures", "compliance_with_regulations"],
  },
  // Reserved — counted in the denominator even when unset.
  { path: "evalcards.lifecycle_status", label: "lifecycle status", coverage: "reserved" },
] as const

function deriveCompleteness(summary: BenchmarkEvalSummary): DerivedSignal {
  const card = summary.benchmark_card

  const fieldScores: { path: string; label: string; coverage: CompletenessField["coverage"]; score: number }[] = []

  for (const field of COMPLETENESS_FIELD_SET) {
    let score = 0
    if (field.coverage === "reserved") {
      // The eval-summary payload doesn't currently carry an
      // evalcards.lifecycle_status section, so this scores 0 for now.
      // It still occupies a denominator slot.
      score = 0
    } else if (field.coverage === "full") {
      const value = card ? readCardPath(card, field.path) : undefined
      score = isPopulated(value) ? 1 : 0
    } else {
      // partial
      const parent = card ? (readCardPath(card, field.path) as Record<string, unknown> | undefined) : undefined
      const subs = field.subitems ?? []
      if (!parent || subs.length === 0) {
        score = 0
      } else {
        let populated = 0
        for (const key of subs) if (isPopulated(parent[key])) populated++
        score = populated / subs.length
      }
    }
    fieldScores.push({ path: field.path, label: field.label, coverage: field.coverage, score })
  }

  const total = fieldScores.length
  const sumScore = fieldScores.reduce((acc, f) => acc + f.score, 0)
  const completeness = total > 0 ? sumScore / total : null

  const populatedCount = fieldScores.reduce((acc, f) => acc + (f.score === 1 ? 1 : 0), 0)
  const partialCount = fieldScores.filter((f) => f.score > 0 && f.score < 1).length
  const missingCount = fieldScores.filter((f) => f.score === 0).length

  const topMissing = fieldScores
    .filter((f) => f.score === 0 && f.coverage !== "reserved")
    .slice(0, 2)
    .map((f) => f.label)
    .join(", ")

  const headline = !card
    ? "No benchmark card has been authored yet."
    : completeness === 1
    ? "Every documented field is populated."
    : completeness != null && completeness >= 0.6
    ? "Most documented fields are populated."
    : "Several documented fields are still empty."

  const detail = !card
    ? "Reading context will lean on whatever the leaderboard JSON provides."
    : `${populatedCount} full · ${partialCount} partial · ${missingCount} missing of ${total}${
        topMissing ? ` · gaps: ${topMissing}` : ""
      }`

  const rows: BreakdownRow[] = fieldScores.map((f) => {
    if (f.coverage === "reserved") {
      return {
        label: f.label,
        status: "info",
        detail: "Reserved field (not yet shipped by the producer).",
      }
    }
    if (f.score === 1) {
      return { label: f.label, status: "ok", detail: "Fully populated." }
    }
    if (f.score === 0) {
      return { label: f.label, status: "missing", detail: "Empty." }
    }
    return {
      label: f.label,
      status: "warn",
      detail: `Partially populated (${formatPct(f.score)} of sub-fields).`,
    }
  })

  return {
    statValue: pctNum(completeness),
    statUnit: "%",
    headline,
    detail,
    breakdown: {
      formula:
        "Completeness = (populated fields + partial fields × fraction populated) / (total fields evaluated).",
      inputs: [
        { label: "Fields evaluated", value: total.toString() },
        { label: "Fully populated", value: populatedCount.toString() },
        { label: "Partially populated", value: partialCount.toString() },
        { label: "Empty", value: missingCount.toString() },
      ],
      rows,
      empty: !card ? "No benchmark card has been authored for this benchmark." : undefined,
    },
  }
}

function readCardPath(card: unknown, path: string): unknown {
  if (!card || typeof card !== "object") return undefined
  let cur: unknown = card
  for (const segment of path.split(".")) {
    if (cur == null || typeof cur !== "object") return undefined
    cur = (cur as Record<string, unknown>)[segment]
  }
  return cur
}

// ──────────────────────────────────────────────────────────────────────────
// Provenance
// ──────────────────────────────────────────────────────────────────────────

type ProvenanceSourceType = "first_party" | "third_party" | "collaborative" | "unspecified"

function readSourceType(result: ModelResultForBenchmark): ProvenanceSourceType {
  const sm = result.source_metadata as { evaluator_relationship?: string } | undefined
  const rel = sm?.evaluator_relationship
  if (rel === "first_party" || rel === "third_party" || rel === "collaborative") return rel
  return "unspecified"
}

function readSourceOrg(result: ModelResultForBenchmark): string | null {
  const sm = result.source_metadata as { source_organization_name?: string } | undefined
  const org = sm?.source_organization_name
  if (typeof org === "string" && org.trim().length > 0) return org.trim()
  return null
}

function metricKeyForResult(result: ModelResultForBenchmark): string {
  const r = result.result as { metric_summary_id?: string; metric_key?: string; evaluation_name?: string } | undefined
  return r?.metric_summary_id ?? r?.metric_key ?? r?.evaluation_name ?? ""
}

function modelKeyForResult(result: ModelResultForBenchmark): string {
  return result.model_info?.id ?? result.model_info?.name ?? ""
}

function deriveProvenance(
  summary: BenchmarkEvalSummary,
  cross: CrossSuiteAggregate | null,
): DerivedSignal {
  // Cross-suite provenance: when the canonical benchmark appears in
  // multiple suites, the meaningful provenance question becomes "how
  // many independent sources have reported any given model on this
  // benchmark?". Within-page provenance is always single-source on
  // this site (hierarchy keeps each source isolated), so it doesn't
  // tell the reader anything they can't see by glancing at the
  // EVALUATOR column.
  if (cross && cross.appearances.length >= 2) {
    return deriveCrossSuiteProvenance(cross)
  }

  const triples = headlineResults(summary)
  if (triples.length === 0) {
    return {
      statValue: "—",
      statUnit: "",
      headline: "No reported scores yet.",
      detail: "",
      breakdown: {
        formula: "Provenance = (results with a recorded reporting party) / (total results).",
        inputs: [{ label: "Reported results", value: "0" }],
        empty: "No model results have been reported.",
      },
    }
  }

  const counts: Record<ProvenanceSourceType, number> = {
    first_party: 0,
    third_party: 0,
    collaborative: 0,
    unspecified: 0,
  }
  const distinctOrgs = new Set<string>()
  const orgsByGroup = new Map<string, Set<string>>()

  for (const t of triples) {
    counts[readSourceType(t)]++
    const org = readSourceOrg(t)
    if (org) distinctOrgs.add(org)
    const groupKey = `${modelKeyForResult(t)}::${metricKeyForResult(t)}`
    if (org) {
      const existing = orgsByGroup.get(groupKey)
      if (existing) existing.add(org)
      else orgsByGroup.set(groupKey, new Set([org]))
    }
  }

  const total = triples.length
  const attributed = total - counts.unspecified
  const score = attributed / total

  const multiSourceGroups = Array.from(orgsByGroup.values()).filter((s) => s.size > 1).length
  const eligibleGroups = orgsByGroup.size
  const multiRate = eligibleGroups > 0 ? multiSourceGroups / eligibleGroups : null

  const headline =
    counts.unspecified === total
      ? "No triple carries an attribution."
      : multiSourceGroups > 0
      ? `${multiSourceGroups} of ${eligibleGroups} (model, metric) groups have reports from more than one party.`
      : `Single-source benchmark: ${distinctOrgs.size} reporting org${distinctOrgs.size === 1 ? "" : "s"}.`

  const dist: string[] = []
  if (counts.first_party > 0) dist.push(`${formatPct(counts.first_party / total)} first-party`)
  if (counts.third_party > 0) dist.push(`${formatPct(counts.third_party / total)} third-party`)
  if (counts.collaborative > 0) dist.push(`${formatPct(counts.collaborative / total)} collaborative`)
  if (counts.unspecified > 0) dist.push(`${formatPct(counts.unspecified / total)} unspecified`)

  const detailBits = [dist.join(" · ")]
  if (multiRate != null) detailBits.push(`${formatPct(multiRate)} multi-source`)

  const rows: BreakdownRow[] = []
  for (const org of Array.from(distinctOrgs).sort()) {
    rows.push({
      label: org,
      status: "info",
      detail: `Reported one or more results.`,
    })
  }
  if (counts.unspecified > 0) {
    rows.push({
      label: "Unattributed",
      status: "warn",
      detail: `${counts.unspecified} of ${total} results carry no source organization.`,
    })
  }

  return {
    statValue: pctNum(score),
    statUnit: "%",
    headline,
    detail: detailBits.join(" · "),
    breakdown: {
      formula: "Provenance = (results with a recorded reporting organization) / (total results).",
      inputs: [
        { label: "Total results", value: total.toString() },
        { label: "First-party", value: counts.first_party.toString() },
        { label: "Third-party", value: counts.third_party.toString() },
        { label: "Collaborative", value: counts.collaborative.toString() },
        { label: "Unattributed", value: counts.unspecified.toString() },
        { label: "Distinct organizations", value: distinctOrgs.size.toString() },
        {
          label: "Multi-source groups",
          value: `${multiSourceGroups} of ${eligibleGroups}`,
        },
      ],
      rows,
    },
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Comparability — cross-suite first, within-page fallback
// ──────────────────────────────────────────────────────────────────────────

interface CrossSuiteAppearance {
  evalSummaryId: string
  familyKey: string
  familyName: string
  benchmarkKey: string
  isCurrentEval: boolean
}

interface CrossSuiteModelRow {
  modelRouteId: string
  modelDisplay: string
  /** Each source's reading, on the scale the spread is taken on. */
  scoresByEval: Map<string, number>
  spread: number | null
  /** The agreement threshold on that scale; null when not compared. */
  threshold: number | null
}

interface CrossSuiteAggregate {
  canonicalKey: string
  canonicalDisplayName: string
  appearances: CrossSuiteAppearance[]
  /** Sources that report this page's metric; the others are not compared. */
  comparedEvalIds: Set<string>
  /** Per model, the sources that report it on any metric (provenance counts
   *  reports, it combines no numbers). */
  reportingSourcesByModel: Map<string, Set<string>>
  modelRows: CrossSuiteModelRow[]
  /** Models whose readings in ≥2 sources are `averageable` — eligible for
   *  an apples-to-apples comparison. */
  comparedCount: number
  agreementCount: number
  divergentCount: number
  /** Models read by ≥2 sources whose readings are not one measurement
   *  (different split, direction or scale). Never counted as divergent. */
  notComparableCount: number
  thresholdLabel: string
}

function findCanonicalEntry(
  hierarchy: EvalHierarchy | null | undefined,
  summary: BenchmarkEvalSummary,
): BenchmarkIndexEntry | null {
  const index = hierarchy?.benchmark_index ?? []
  if (index.length === 0) return null

  // Prefer "benchmark canonical" entries (whose appearances all point at
  // the same benchmark_key) over umbrella entries — same heuristic used
  // by the model-detail overlap section.
  const classify = (entry: BenchmarkIndexEntry): "canonical" | "umbrella" => {
    const apps = entry.appearances ?? []
    return apps.every((a) => !a.benchmark_key || a.benchmark_key === entry.key)
      ? "canonical"
      : "umbrella"
  }

  // Strategy 1 — exact match: the page's evaluation_id appears in some
  // appearance.constituent_evaluation_ids list (e.g. mmlu-pro-leaderboard%2Fmmlu-pro).
  const evalSummaryId = summary.evaluation_id
  if (evalSummaryId) {
    let exactCanonical: BenchmarkIndexEntry | null = null
    let exactUmbrella: BenchmarkIndexEntry | null = null
    for (const entry of index) {
      const apps = entry.appearances ?? []
      if (apps.length === 0) continue
      const hit = apps.some((a) => (a.constituent_evaluation_ids ?? []).includes(evalSummaryId))
      if (!hit) continue
      const kind = classify(entry)
      if (kind === "canonical") exactCanonical ??= entry
      else exactUmbrella ??= entry
    }
    if (exactCanonical) return exactCanonical
    if (exactUmbrella) return exactUmbrella
  }

  // Strategy 2 — tiered key fallback for canonical pages whose own
  // evaluation_id isn't listed in benchmark_index (e.g.
  // mmlu-pro%2Fmmlu-pro). Iterate keys from most specific to least:
  // benchmark_id → composite_slug → family_id. Crucial that
  // benchmark_id wins over family_id, otherwise an MMLU-Pro page can
  // resolve to the broader MMLU umbrella entry whose appearances are
  // for the unrelated original-MMLU benchmark, producing a
  // comparability score for a different benchmark altogether.
  const tieredKeys = [summary.benchmark_id, summary.composite_slug, summary.family_id]
    .filter((s): s is string => typeof s === "string" && s.length > 0)
  const seen = new Set<string>()
  for (const key of tieredKeys) {
    if (seen.has(key)) continue
    seen.add(key)
    const match = index.find((e) => e.key === key && (e.appearances ?? []).length > 0)
    if (match) return match
  }

  return null
}

/** The evaluation ids `buildCrossSuiteAggregate` reads from the comparison
 *  index for this page: the constituents of its canonical benchmark-index
 *  entry. Empty when the page has no such entry. */
export function crossSuiteSiblingEvalIds(
  summary: BenchmarkEvalSummary,
  hierarchy: EvalHierarchy | null | undefined,
): string[] {
  const entry = findCanonicalEntry(hierarchy, summary)
  if (!entry) return []
  const ids = new Set<string>()
  for (const app of entry.appearances ?? []) {
    for (const id of app.constituent_evaluation_ids ?? []) ids.add(id)
  }
  return [...ids]
}

/** The threshold, on the scale `unit` names, for the page's metric. Null
 *  when the readings sit on a scale the page's metric config does not
 *  describe, so no agreement can be judged. */
function thresholdOnScale(
  unit: string | null,
  metricConfig: BenchmarkEvalSummary["metric_config"],
): number | null {
  const u = (unit ?? "").trim().toLowerCase()
  if (u === "percent") return 5
  if (u === "proportion") return 0.05
  const own = (metricConfig?.unit ?? "").trim().toLowerCase()
  if (u !== own) return null
  // Any other scale has a threshold only when the metric states its bounds.
  const min = metricConfig?.min_score
  const max = metricConfig?.max_score
  return typeof min === "number" && typeof max === "number" && max > min ? 0.05 * (max - min) : null
}

function thresholdLabelOf(threshold: number, unit: string | null): string {
  return (unit ?? "").trim().toLowerCase() === "percent"
    ? `${formatNumber(threshold)} pts`
    : `±${formatNumber(threshold)}`
}

export function buildCrossSuiteAggregate(
  summary: BenchmarkEvalSummary,
  hierarchy: EvalHierarchy | null | undefined,
  comparisonIndex: ComparisonIndex | null | undefined,
  activeMetric?: ActiveBenchmarkMetricOverride,
): CrossSuiteAggregate | null {
  if (!hierarchy || !comparisonIndex) return null

  const entry = findCanonicalEntry(hierarchy, summary)
  if (!entry) return null

  // Collect distinct sibling appearances (skip the current eval if it
  // appears alone — we need ≥2 siblings to be cross-suite-comparable).
  const familyDisplayByKey = new Map<string, string>()
  for (const fam of hierarchy.families ?? []) {
    familyDisplayByKey.set(fam.key, fam.display_name)
  }
  const appearances: CrossSuiteAppearance[] = []
  const seenEvalIds = new Set<string>()
  for (const app of entry.appearances ?? []) {
    for (const id of app.constituent_evaluation_ids ?? []) {
      if (seenEvalIds.has(id)) continue
      seenEvalIds.add(id)
      appearances.push({
        evalSummaryId: id,
        familyKey: app.family_key,
        familyName: familyDisplayByKey.get(app.family_key) ?? app.family_key,
        benchmarkKey: app.benchmark_key,
        isCurrentEval: id === summary.evaluation_id,
      })
    }
  }
  if (appearances.length < 2) return null

  // Each source's reading of THIS page's active metric (`primary_metric_id`
  // unless filtered to another measure). A source that does not report that
  // metric measured something else: it is listed, never compared.
  const isNonPrimary = Boolean(activeMetric && !activeMetric.isPrimary)
  const pageMetricId = isNonPrimary ? activeMetric!.metricId : summary.primary_metric_id
  const thresholdConfig: BenchmarkEvalSummary["metric_config"] = isNonPrimary
    ? {
        evaluation_description: activeMetric!.label,
        lower_is_better: activeMetric!.lowerIsBetter ?? false,
        score_type: "continuous",
        unit: activeMetric!.unit ?? undefined,
        min_score: undefined,
        max_score: undefined,
      }
    : summary.metric_config
  const metricByEval = new Map<string, ComparisonMetricEntry>()
  for (const app of appearances) {
    const metric = pageMetricId
      ? comparisonIndex.evals[app.evalSummaryId]?.metrics.find(
          (m) => m.metric_id === pageMetricId || m.metric_key === pageMetricId,
        )
      : undefined
    if (metric) metricByEval.set(app.evalSummaryId, metric)
  }
  const comparedEvalIds = new Set(metricByEval.keys())
  const reportingSourcesByModel = new Map<string, Set<string>>()
  for (const app of appearances) {
    for (const metric of comparisonIndex.evals[app.evalSummaryId]?.metrics ?? []) {
      for (const row of metric.scores ?? []) {
        if (typeof row.score !== "number" || !Number.isFinite(row.score)) continue
        const set = reportingSourcesByModel.get(row.model_route_id) ?? new Set<string>()
        set.add(app.evalSummaryId)
        reportingSourcesByModel.set(row.model_route_id, set)
      }
    }
  }

  const readingOf = (
    metric: ComparisonMetricEntry,
    row: ComparisonMetricEntry["scores"][number],
  ): AverageableReading => ({
    metricKey: metric.metric_id,
    lowerIsBetter: metric.lower_is_better,
    split: row.split,
    unit: metric.unit,
    score: row.score,
    scoreCanonical: row.score_canonical,
    scaleConversion: row.scale_conversion,
    canonicalMinScore: metric.canonical_min_score,
    canonicalMaxScore: metric.canonical_max_score,
  })

  // One reading per (model, source): the first, as the comparison index
  // already de-dupes within a metric.
  const readingsByModel = new Map<
    string,
    { modelDisplay: string; byEval: Map<string, AverageableReading> }
  >()
  for (const [evalSummaryId, metric] of metricByEval) {
    for (const row of metric.scores ?? []) {
      if (typeof row.score !== "number" || !Number.isFinite(row.score)) continue
      const slot = readingsByModel.get(row.model_route_id) ?? {
        modelDisplay: row.model_family_name ?? row.model_route_id,
        byEval: new Map<string, AverageableReading>(),
      }
      if (!slot.byEval.has(evalSummaryId)) slot.byEval.set(evalSummaryId, readingOf(metric, row))
      readingsByModel.set(row.model_route_id, slot)
    }
  }

  // One display scale for the table when every reading shares one; else
  // each model's readings go on their own.
  const allReadings = [...readingsByModel.values()].flatMap((slot) => [...slot.byEval.values()])
  const tableScale = averageable(allReadings) ? onOneScale(allReadings) : null
  const tableIndex = new Map(allReadings.map((reading, i) => [reading, i]))

  let comparedCount = 0
  let divergentCount = 0
  let notComparableCount = 0
  const thresholdLabels = new Set<string>()
  const modelRows: CrossSuiteModelRow[] = []
  for (const [routeId, slot] of readingsByModel) {
    const evalIds = [...slot.byEval.keys()]
    const readings = [...slot.byEval.values()]
    const scaled = tableScale
      ? { values: readings.map((r) => tableScale.values[tableIndex.get(r)!]), unit: tableScale.unit }
      : onOneScale(readings)
    const threshold = scaled ? thresholdOnScale(scaled.unit, thresholdConfig) : null
    const scoresByEval = new Map<string, number>()
    if (scaled) evalIds.forEach((id, i) => scoresByEval.set(id, scaled.values[i]))
    if (readings.length < 2 || !scaled || threshold == null) {
      if (readings.length >= 2) notComparableCount += 1
      modelRows.push({ modelRouteId: routeId, modelDisplay: slot.modelDisplay, scoresByEval, spread: null, threshold: null })
      continue
    }
    const spread = Math.max(...scaled.values) - Math.min(...scaled.values)
    comparedCount += 1
    if (spread > threshold) divergentCount += 1
    thresholdLabels.add(thresholdLabelOf(threshold, scaled.unit))
    modelRows.push({ modelRouteId: routeId, modelDisplay: slot.modelDisplay, scoresByEval, spread, threshold })
  }
  // Sort models with the largest spread to the top (but compared rows
  // before un-compared so the first model in the list is informative).
  modelRows.sort((a, b) => {
    const aHas = a.spread != null ? 1 : 0
    const bHas = b.spread != null ? 1 : 0
    if (aHas !== bHas) return bHas - aHas
    return (b.spread ?? 0) - (a.spread ?? 0)
  })

  return {
    canonicalKey: entry.key,
    canonicalDisplayName: entry.display_name,
    appearances,
    comparedEvalIds,
    reportingSourcesByModel,
    modelRows,
    comparedCount,
    agreementCount: comparedCount - divergentCount,
    divergentCount,
    notComparableCount,
    thresholdLabel: [...thresholdLabels].join(" / "),
  }
}

function deriveCrossSuiteProvenance(cross: CrossSuiteAggregate): DerivedSignal {
  const sourceCount = cross.appearances.length
  // A model is "multi-source-attested" when it appears with a real score
  // in at least two sibling appearances of the same canonical benchmark.
  let multiSourceModels = 0
  let totalModels = 0
  for (const sources of cross.reportingSourcesByModel.values()) {
    totalModels += 1
    if (sources.size >= 2) multiSourceModels += 1
  }

  if (totalModels === 0) {
    return {
      statValue: "—",
      statUnit: "",
      headline: `${sourceCount} sources report this benchmark, but no model overlaps between them.`,
      detail: "",
      breakdown: {
        formula:
          "Provenance = (models reported by more than one source, on any metric) / (models reported by any source). It counts coverage, not replication of a number.",
        inputs: [
          { label: "Sources reporting this benchmark", value: sourceCount.toString() },
          { label: "Models with any report", value: "0" },
        ],
        custom: <CrossSuiteBreakdown aggregate={cross} />,
      },
    }
  }

  const score = multiSourceModels / totalModels
  const headline =
    multiSourceModels === 0
      ? `${sourceCount} sources report this benchmark, but no model is reported by more than one.`
      : multiSourceModels === totalModels
      ? `Every reported model is reported by more than one source, on any metric (${sourceCount} sources total).`
      : `${multiSourceModels} of ${totalModels} reported models are reported by more than one source, on any metric.`
  const detail = `${sourceCount} source${sourceCount === 1 ? "" : "s"} · ${multiSourceModels}/${totalModels} multi-source models`

  return {
    statValue: pctNum(score),
    statUnit: "%",
    headline,
    detail,
    breakdown: {
      formula:
        "Provenance = (models reported by more than one source, on any metric) / (models reported by any source). It counts coverage, not replication of a number.",
      inputs: [
        { label: "Sources reporting this benchmark", value: sourceCount.toString() },
        { label: "Models reported in any source", value: totalModels.toString() },
        { label: "Reported by more than one source (any metric)", value: multiSourceModels.toString() },
        { label: "Reported by 1 source only", value: (totalModels - multiSourceModels).toString() },
      ],
      custom: <CrossSuiteBreakdown aggregate={cross} />,
    },
  }
}

function summarizeMetricReason(m: MetricComparabilityStatus): string {
  if (m.noBoundsCount > 0 && m.mixedScaleCount === 0 && m.otherNotAssessableCount === 0) {
    return formatNotAssessableReason("no_bounds")
  }
  if (m.mixedScaleCount > 0 && m.noBoundsCount === 0 && m.otherNotAssessableCount === 0) {
    return formatNotAssessableReason("mixed_scale")
  }
  if (m.noBoundsCount > 0 && m.mixedScaleCount > 0) {
    return "mixed or undeclared scales"
  }
  return formatNotAssessableReason("unknown")
}

function summarizePartialReason(metrics: readonly MetricComparabilityStatus[]): string {
  const allMixed = metrics.every((m) => m.mixedScaleCount === m.notAssessableCount)
  if (allMixed) return "mixed scale"
  const allNoBounds = metrics.every((m) => m.noBoundsCount === m.notAssessableCount)
  if (allNoBounds) return "no declared bounds"
  return "not assessable"
}

function formatNotAssessableInputSummary(na: NotAssessableSummary): string {
  const parts: string[] = []
  if (na.isMultiMetric) {
    if (na.fullyUnassessableMetrics.length > 0) {
      const names = na.fullyUnassessableMetrics.slice(0, 3).map((m) => m.label).join(", ")
      const overflow =
        na.fullyUnassessableMetrics.length > 3 ? ` +${na.fullyUnassessableMetrics.length - 3}` : ""
      parts.push(
        `${na.fullyUnassessableMetrics.length} of ${na.metrics.length} metrics (${names}${overflow})`,
      )
    }
    if (na.partiallyUnassessableMetrics.length > 0) {
      const n = na.partialAffectedModelCount
      const reason = summarizePartialReason(na.partiallyUnassessableMetrics)
      parts.push(`${n} model${n === 1 ? "" : "s"} (${reason})`)
    }
  } else {
    const only = na.metrics[0]
    if (only) {
      parts.push(
        `${only.notAssessableCount} of ${only.totalModels} models (${summarizeMetricReason(only)})`,
      )
    }
  }
  return parts.join(" · ")
}

export function deriveComparability(
  summary: BenchmarkEvalSummary,
  cross: CrossSuiteAggregate | null,
  activeMetric?: ActiveBenchmarkMetricOverride,
): DerivedSignal {
  const isNonPrimary = Boolean(activeMetric && !activeMetric.isPrimary)
  const scopedMetrics = activeMetric
    ? summary.leaderboard_metrics?.filter((m) => m.column_key === activeMetric.columnKey)
    : summary.leaderboard_metrics
  const na = summarizeNotAssessable({
    leaderboardMetrics:
      scopedMetrics && scopedMetrics.length > 0 ? scopedMetrics : summary.leaderboard_metrics,
    leaderboardRows: summary.leaderboard_rows,
    modelResults: isNonPrimary ? [] : summary.model_results,
    metricLabel: isNonPrimary
      ? activeMetric!.label
      : (summary.metric_config?.evaluation_description || summary.evaluation_name),
  })

  // Cross-suite is the meaningful comparison: the hierarchy keeps each
  // source on its own eval page, so within-page never has multiple
  // sources to compare against each other.
  const metricName = isNonPrimary
    ? activeMetric!.label
    : (summary.metric_config?.evaluation_description || summary.primary_metric_id || "this metric")
  const notCompared = cross
    ? cross.appearances.length - cross.comparedEvalIds.size
    : 0
  const notComparedLines = (c: CrossSuiteAggregate): BreakdownLine[] => [
    ...(notCompared > 0
      ? [{ label: `Sources not reporting ${metricName} (not compared)`, value: notCompared.toString() }]
      : []),
    ...(c.notComparableCount > 0
      ? [{ label: "Models whose reports are not one measurement (not compared)", value: c.notComparableCount.toString() }]
      : []),
  ]
  if (cross && cross.comparedEvalIds.size >= 2 && cross.comparedCount > 0) {
    const agreementRate = cross.agreementCount / cross.comparedCount
    const headline =
      cross.divergentCount === 0
        ? `Sources agree across all ${cross.comparedCount} models reported in multiple suites.`
        : cross.agreementCount === 0
        ? `Every model reported in multiple suites diverges by more than the ${cross.thresholdLabel} threshold.`
        : `${cross.agreementCount} of ${cross.comparedCount} models agree across suites within ${cross.thresholdLabel}.`
    const detail = `${cross.comparedEvalIds.size} sources report ${metricName} · ${cross.comparedCount} model${cross.comparedCount === 1 ? "" : "s"} compared · threshold ${cross.thresholdLabel}`

    const appearanceRows: BreakdownRow[] = cross.appearances.map((a) => ({
      label: a.familyName,
      status: a.isCurrentEval ? "info" : "info",
      detail: `${a.isCurrentEval ? "Current eval" : "Sibling source"}${
        cross.comparedEvalIds.has(a.evalSummaryId) ? "" : ` · does not report ${metricName}, not compared`
      }`,
      href: a.isCurrentEval ? undefined : `/evals/${a.evalSummaryId.replace(/%2F/g, "/")}`,
    }))

    const inputs: BreakdownLine[] = [
      { label: "Sources reporting this benchmark", value: cross.appearances.length.toString() },
      { label: `Sources reporting ${metricName}`, value: cross.comparedEvalIds.size.toString() },
      ...notComparedLines(cross),
      { label: "Models compared", value: cross.comparedCount.toString() },
      { label: "Agree within threshold", value: cross.agreementCount.toString() },
      { label: "Diverge", value: cross.divergentCount.toString() },
      { label: "Threshold", value: cross.thresholdLabel },
    ]
    if (na.hasAnyNotAssessable) {
      inputs.push({ label: "Not assessable on this page", value: formatNotAssessableInputSummary(na) })
    }

    return {
      statValue: pctNum(agreementRate),
      statUnit: "%",
      headline,
      detail,
      breakdown: {
        formula:
          "Comparability = (models whose scores agree within threshold across sources) / (models reported in ≥2 sources).",
        inputs,
        custom: <CrossSuiteBreakdown aggregate={cross} />,
        rows: appearanceRows,
      },
    }
  }

  if (cross && cross.appearances.length >= 2 && cross.comparedEvalIds.size < 2) {
    const inputs: BreakdownLine[] = [
      { label: "Sources reporting this benchmark", value: cross.appearances.length.toString() },
      { label: `Sources reporting ${metricName}`, value: cross.comparedEvalIds.size.toString() },
    ]
    return {
      statValue: "—",
      statUnit: "",
      headline: `No other source reports ${metricName}.`,
      detail: `${cross.appearances.length} sources report ${cross.canonicalDisplayName}, on different metrics; different measurements are not compared.`,
      breakdown: {
        formula:
          "Comparability compares the same metric across sources. Sources that report a different metric are listed, never compared.",
        inputs,
        custom: <CrossSuiteBreakdown aggregate={cross} />,
      },
    }
  }

  if (cross && cross.appearances.length >= 2) {
    const inputs: BreakdownLine[] = [
      { label: "Sources reporting this benchmark", value: cross.appearances.length.toString() },
      { label: `Sources reporting ${metricName}`, value: cross.comparedEvalIds.size.toString() },
      ...notComparedLines(cross),
      { label: "Models compared", value: "0" },
    ]
    if (na.hasAnyNotAssessable) {
      inputs.push({ label: "Not assessable on this page", value: formatNotAssessableInputSummary(na) })
    }
    // Sources exist but no shared models — surface this honestly.
    return {
      statValue: "—",
      statUnit: "",
      headline:
        cross.notComparableCount > 0
          ? "No model's reports across sources are one measurement."
          : "Sources don't share any models.",
      detail:
        cross.notComparableCount > 0
          ? `${cross.notComparableCount} model${cross.notComparableCount === 1 ? " is" : "s are"} read by ≥2 sources on a different split, direction or scale; not compared.`
          : `${cross.comparedEvalIds.size} sources report ${metricName}, but no model overlaps between them.`,
      breakdown: {
        formula:
          "Comparability requires the same model to be read on the same measurement in ≥2 sources. None is on this benchmark.",
        inputs,
        custom: <CrossSuiteBreakdown aggregate={cross} />,
      },
    }
  }

  // Within-page fallback (rarely exercised given the hierarchy design).
  return deriveWithinPageComparability(summary, na)
}

function deriveWithinPageComparability(
  summary: BenchmarkEvalSummary,
  na: NotAssessableSummary,
): DerivedSignal {
  const triples = headlineResults(summary)
  if (triples.length === 0 && !na.hasAnyNotAssessable) {
    return {
      statValue: "—",
      statUnit: "",
      headline: "No reported scores yet.",
      detail: "",
      breakdown: {
        formula:
          "Comparability looks for the same benchmark reported by multiple sources or with multiple setups, then checks whether the numbers agree.",
        inputs: [],
        empty: "No results have been reported.",
      },
    }
  }

  if (!na.hasAnyNotAssessable) {
    return {
      statValue: "—",
      statUnit: "",
      headline: "Only one source reports this benchmark.",
      detail: "Cross-suite comparability needs at least two sources reporting the same canonical benchmark.",
      breakdown: {
        formula:
          "Comparability looks for the same benchmark reported by multiple sources or with multiple setups, then checks whether the numbers agree across sources.",
        inputs: [
          { label: "Sources reporting this benchmark", value: "1" },
        ],
        empty:
          "This benchmark is only reported on this page. Once another suite reports the same benchmark, comparability will compare scores across them.",
      },
    }
  }

  const formula =
    "Comparability checks whether reported scores diverge across setups or sources. Groups with undeclared scale bounds or mixed scales cannot be placed on a common axis and are marked not assessable."
  const sourceLabel =
    summary.composite_display_name || summary.composite_benchmark_name || summary.evaluator_names?.[0]
  const inputs: BreakdownLine[] = [
    {
      label: "Sources reporting",
      value: sourceLabel ? `1 (${sourceLabel})` : "1",
    },
  ]

  if (na.isMultiMetric) {
    const totalMetrics = na.metrics.length
    const fullyCount = na.fullyUnassessableMetrics.length
    const assessableMetrics = totalMetrics - fullyCount

    inputs.push({
      label: "Assessable metrics",
      value: `${assessableMetrics} of ${totalMetrics}`,
    })
    if (fullyCount > 0) {
      const names = na.fullyUnassessableMetrics.slice(0, 4).map((m) => m.label).join(", ")
      const overflow = fullyCount > 4 ? ` +${fullyCount - 4} more` : ""
      inputs.push({
        label: "Not assessable metrics",
        value: `${fullyCount} (${names}${overflow})`,
      })
    }
    if (na.partiallyUnassessableMetrics.length > 0) {
      const partialNames = na.partiallyUnassessableMetrics.slice(0, 3).map((m) => m.label).join(", ")
      const partialReason = summarizePartialReason(na.partiallyUnassessableMetrics)
      const n = na.partialAffectedModelCount
      inputs.push({
        label: `Partial (${partialReason})`,
        value: `${n} model${n === 1 ? "" : "s"} on ${partialNames}`,
      })
    }

    const headline =
      fullyCount === totalMetrics
        ? `All ${totalMetrics} metrics not assessable.`
        : fullyCount > 0
          ? `${fullyCount} of ${totalMetrics} metrics not assessable.`
          : `${na.partialAffectedModelCount} model${na.partialAffectedModelCount === 1 ? "" : "s"} not assessable.`

    const detailParts: string[] = []
    if (na.noBoundsMetricCount > 0) detailParts.push("no declared bounds")
    else if (fullyCount > 0) detailParts.push("mixed or undeclared scales")
    if (na.partiallyUnassessableMetrics.length > 0) {
      const n = na.partialAffectedModelCount
      const partialReason = summarizePartialReason(na.partiallyUnassessableMetrics)
      detailParts.push(`${n} model${n === 1 ? "" : "s"} ${partialReason}`)
    }

    const rows: BreakdownRow[] = na.metrics.map((m) => {
      if (m.allNotAssessable) {
        return {
          label: m.label,
          status: "missing" as const,
          detail: `Not assessable — ${summarizeMetricReason(m)}`,
        }
      }
      if (m.notAssessableCount > 0) {
        const preview = m.affectedModels.slice(0, 2).map((x) => x.modelName).join(", ")
        const extra = m.affectedModels.length > 2 ? ` +${m.affectedModels.length - 2}` : ""
        return {
          label: m.label,
          status: "warn" as const,
          detail: `${m.assessedModels} assessed · ${m.notAssessableCount} ${summarizeMetricReason(m)}${preview ? ` (${preview}${extra})` : ""}`,
        }
      }
      return {
        label: m.label,
        status: "ok" as const,
        detail: `${m.assessedModels} assessed`,
      }
    })

    return {
      statValue: "—",
      statUnit: "",
      headline,
      detail: detailParts.join(" · "),
      breakdown: { formula, inputs, rows },
    }
  }

  // Single-metric with not-assessable rows.
  const only = na.metrics[0]
  const reason = only ? summarizeMetricReason(only) : "mixed or undeclared scales"
  const totalModels = only?.totalModels ?? triples.length
  const naCount = only?.notAssessableCount ?? na.affectedModelCount

  inputs.push({
    label: "Not assessable models",
    value: `${naCount} of ${totalModels} (${reason})`,
  })

  const headline = only?.allNotAssessable
    ? "Not assessable for this metric's scale."
    : `${naCount} of ${totalModels} models not assessable.`
  const detail = only?.allNotAssessable
    ? `${reason} · ${totalModels} model${totalModels === 1 ? "" : "s"}`
    : reason

  const rows: BreakdownRow[] = only?.allNotAssessable
    ? [
        {
          label: only.label,
          status: "missing" as const,
          detail: `Not assessable — ${reason} (${totalModels} model${totalModels === 1 ? "" : "s"})`,
        },
      ]
    : [
        ...(only?.affectedModels.slice(0, 8).map((entry) => ({
          label: entry.modelName,
          status: "warn" as const,
          detail: `Not assessable — ${formatNotAssessableReason(entry.kind)}`,
        })) ?? []),
        ...((only?.affectedModels.length ?? 0) > 8
          ? [
              {
                label: `+${(only?.affectedModels.length ?? 0) - 8} more models`,
                status: "info" as const,
                detail: `Not assessable — ${reason}`,
              },
            ]
          : []),
      ]

  return {
    statValue: "—",
    statUnit: "",
    headline,
    detail,
    breakdown: { formula, inputs, rows },
  }
}

function CrossSuiteBreakdown({ aggregate }: { aggregate: CrossSuiteAggregate }) {
  const ordered = aggregate.modelRows.filter((r) => r.spread != null).slice(0, 8)
  const remaining = aggregate.modelRows.filter((r) => r.spread != null).length - ordered.length
  const comparedApps = aggregate.appearances.filter((a) => aggregate.comparedEvalIds.has(a.evalSummaryId))

  return (
    <div className="mt-4 space-y-4">
      <div>
        <div
          className="mb-2 font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
        >
          This evaluation appears across {aggregate.appearances.length} sources
        </div>
        <ul className="flex flex-wrap gap-1.5">
          {aggregate.appearances.map((a) => (
            <li key={a.evalSummaryId}>
              {a.isCurrentEval ? (
                <span
                  className="ec-tag accent"
                  style={{ textTransform: "none", fontFamily: "var(--font-mono)", fontSize: 11 }}
                >
                  {a.familyName} (current)
                </span>
              ) : (
                <Link
                  href={`/evals/${a.evalSummaryId.replace(/%2F/g, "/")}`}
                  prefetch={false}
                  className="ec-tag outline"
                  style={{
                    textTransform: "none",
                    fontFamily: "var(--font-mono)",
                    fontSize: 11,
                    textDecoration: "none",
                  }}
                >
                  {a.familyName}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>

      {ordered.length > 0 && (
        <div>
          <div
            className="mb-2 font-mono uppercase"
            style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
          >
            Per-model spread across sources
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr style={{ color: "var(--fg-subtle)" }}>
                  <th className="text-left font-mono uppercase pb-1.5" style={{ fontSize: 10, letterSpacing: "0.12em" }}>
                    Model
                  </th>
                  {comparedApps.map((a) => (
                    <th
                      key={a.evalSummaryId}
                      className="text-right font-mono uppercase pb-1.5 pl-3"
                      style={{ fontSize: 10, letterSpacing: "0.12em" }}
                      title={a.familyName}
                    >
                      {a.familyName}
                    </th>
                  ))}
                  <th className="text-right font-mono uppercase pb-1.5 pl-3" style={{ fontSize: 10, letterSpacing: "0.12em" }}>
                    Spread
                  </th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((row) => {
                  const isDivergent = row.threshold != null && (row.spread ?? 0) > row.threshold
                  return (
                    <tr key={row.modelRouteId} style={{ borderTop: "1px solid var(--border-soft)" }}>
                      <td className="py-1.5 pr-3 font-medium" style={{ color: "var(--fg)" }}>
                        {row.modelDisplay}
                      </td>
                      {comparedApps.map((a) => {
                        const score = row.scoresByEval.get(a.evalSummaryId)
                        return (
                          <td
                            key={a.evalSummaryId}
                            className="py-1.5 pl-3 text-right font-mono tabular-nums"
                            style={{ color: score != null ? "var(--fg)" : "var(--fg-subtle)" }}
                          >
                            {score != null ? formatNumber(score) : "—"}
                          </td>
                        )
                      })}
                      <td
                        className="py-1.5 pl-3 text-right font-mono tabular-nums"
                        style={{ color: isDivergent ? "var(--accent)" : "var(--fg-muted)" }}
                      >
                        {row.spread != null ? formatNumber(row.spread) : "—"}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {remaining > 0 && (
            <div
              className="mt-2 font-mono"
              style={{ fontSize: 11, color: "var(--fg-subtle)" }}
            >
              +{remaining} more model{remaining === 1 ? "" : "s"} not shown
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// Saturation index, following evaleval/benchmark-saturation

const SATURATION_TOP_N = 5
const SATURATION_RANGE_TOLERANCE = 1e-9

// Band names are the paper's five bins; the descriptions are the reference's
// own (saturation_utils.py, categorize_saturation).
const SATURATION_CATEGORY_LABEL: Record<SaturationCategory, string> = {
  very_low: "Very low",
  low: "Low",
  moderate: "Moderate",
  high: "High",
  very_high: "Very high",
}

const SATURATION_CATEGORY_DESCRIPTION: Record<SaturationCategory, string> = {
  very_low: "strong discriminative power",
  low: "some clustering, meaningful separations remain",
  moderate: "compression observed, sensitivity weakening",
  high: "models largely indistinguishable",
  very_high: "no reliable signal for comparison",
}

const SATURATION_FRACTION_UNITS = new Set(["", "percent", "proportion"])

function finiteBounds(
  metricConfig: BenchmarkEvalSummary["metric_config"] | undefined,
): { min: number; max: number } | null {
  const min = metricConfig?.min_score
  const max = metricConfig?.max_score
  if (typeof min !== "number" || typeof max !== "number") return null
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null
  return { min, max }
}

/**
 * Whether scores can be placed on a 0 to 1 scale at all. Declared finite
 * bounds always can. Without them the fallback reads a value above 1.5 as
 * a percentage, which only makes sense for a higher-is-better metric whose
 * unit is percent, proportion or unstated.
 *
 * Stopgap: these rules, the 1.5 fallback and the range check in
 * deriveSaturation infer the scale from per-page metadata. They should be
 * replaced by the metric's scale, bounds and direction read from the entity
 * registry once the registry carries them.
 */
function saturationScaleIsKnown(metricConfig: BenchmarkEvalSummary["metric_config"] | undefined): boolean {
  if (metricConfig != null && typeof metricConfig !== "object") return false
  if (finiteBounds(metricConfig)) return true
  if (metricConfig?.lower_is_better) return false
  const unit = typeof metricConfig?.unit === "string" ? metricConfig.unit.trim().toLowerCase() : ""
  return SATURATION_FRACTION_UNITS.has(unit)
}

function normalizeScoreToFraction(
  score: number,
  metricConfig: BenchmarkEvalSummary["metric_config"] | undefined,
): number | null {
  if (typeof score !== "number" || !Number.isFinite(score)) return null
  const bounds = finiteBounds(metricConfig)
  if (bounds) {
    const fraction = (score - bounds.min) / (bounds.max - bounds.min)
    return metricConfig?.lower_is_better ? 1 - fraction : fraction
  }
  return heuristicToScale(score, false)
}

/** Why saturationScaleIsKnown said no, in the order it checks. */
function describeUnknownScale(metricConfig: BenchmarkEvalSummary["metric_config"] | undefined): string {
  if (metricConfig != null && typeof metricConfig !== "object") return "metric configuration could not be read"
  const bounds = describeMissingBounds(metricConfig)
  if (metricConfig?.lower_is_better) return `lower is better and ${bounds}`
  const unit = typeof metricConfig?.unit === "string" ? metricConfig.unit.trim().toLowerCase() : ""
  return `unit is ${unit} and ${bounds}`
}

function describeMissingBounds(metricConfig: BenchmarkEvalSummary["metric_config"] | undefined): string {
  const min = metricConfig?.min_score
  const max = metricConfig?.max_score
  if (min == null && max == null) return "no bounds are declared"
  return `declared bounds ${min ?? "none"} to ${max ?? "none"} are not a usable range`
}

/** Why a top-five score fell outside 0 to 1 once scaled, from the reported values. */
function describeOutOfRange(
  reported: number[],
  metricConfig: BenchmarkEvalSummary["metric_config"] | undefined,
): string {
  const lo = Math.min(...reported)
  const hi = Math.max(...reported)
  const bounds = finiteBounds(metricConfig)
  if (bounds) {
    const extent = hi > bounds.max ? `reach ${formatReported(hi)}` : `go as low as ${formatReported(lo)}`
    return `top scores ${extent} but declared bounds are ${bounds.min} to ${bounds.max}`
  }
  const missing = describeMissingBounds(metricConfig)
  if (lo < 0) return `top scores go as low as ${formatReported(lo)} and ${missing}`
  return `top scores reach ${formatReported(hi)}, which reads as neither a 0 to 1 fraction nor a percentage, and ${missing}`
}

function sourceDataSamplesNumber(sourceData: ModelResultForBenchmark["source_data"]): number | undefined {
  if (!sourceData || Array.isArray(sourceData)) return undefined
  const n = (sourceData as { samples_number?: unknown }).samples_number
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined
}

function resolveTestSetSize(results: ModelResultForBenchmark[]): number | null {
  const counts = new Map<number, number>()
  for (const r of results) {
    const n = r.score_details?.sample_size ?? sourceDataSamplesNumber(r.source_data)
    if (typeof n === "number" && Number.isFinite(n) && n > 0) {
      counts.set(n, (counts.get(n) ?? 0) + 1)
    }
  }
  let best: number | null = null
  let bestCount = 0
  let recorded = 0
  for (const [n, count] of counts) {
    recorded += count
    if (count > bestCount) {
      best = n
      bestCount = count
    }
  }
  // Only a size the results agree on is the test set. A study that logs
  // each run's own subsample size records many different numbers; the
  // most common of those is not the benchmark's size. Same rule as the
  // benchmark index (lib/view-data getBenchmarkIndex).
  if (bestCount < 3 || bestCount * 2 < recorded) return null
  return best
}

/** Whether any result carries a sample-size field at all, usable or not. */
function hasSampleSizeField(results: ModelResultForBenchmark[]): boolean {
  return results.some((r) => {
    if (r.score_details?.sample_size != null) return true
    const sourceData = r.source_data
    if (!sourceData || Array.isArray(sourceData)) return false
    return (sourceData as { samples_number?: unknown }).samples_number != null
  })
}

export function deriveSaturation(
  summary: BenchmarkEvalSummary,
  activeMetric?: ActiveBenchmarkMetricOverride,
): DerivedSignal {
  const triples = headlineResults(summary)
  const isNonPrimary = Boolean(activeMetric && !activeMetric.isPrimary)
  const effectiveMetricConfig: BenchmarkEvalSummary["metric_config"] = isNonPrimary
    ? {
        evaluation_description: activeMetric!.label,
        lower_is_better: activeMetric!.lowerIsBetter ?? false,
        score_type: "continuous",
        unit: activeMetric!.unit ?? undefined,
        min_score: undefined,
        max_score: undefined,
      }
    : summary.metric_config

  // Deduplicate by distinct model (taking max normalized score per model),
  // matching lib/view-data.ts so multi-source merged benchmarks (e.g. HLE)
  // never let repeated observations of the top 1–2 models fill the top-5
  // window and artificially inflate S_index.
  const bestByModel = new Map<string, { norm: number; reported: number }>()
  if (isNonPrimary) {
    const rows = summary.leaderboard_rows ?? []
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i]
      const val = row.values[activeMetric!.columnKey]
      if (typeof val !== "number" || !Number.isFinite(val)) continue
      const norm = normalizeScoreToFraction(val, effectiveMetricConfig)
      if (norm == null) continue
      const key = modelGroupKey(row) || `row:${i}`
      const prev = bestByModel.get(key)
      if (!prev || norm > prev.norm) bestByModel.set(key, { norm, reported: val })
    }
  } else {
    for (let i = 0; i < triples.length; i += 1) {
      const t = triples[i]
      const norm = normalizeScoreToFraction(t.score, effectiveMetricConfig)
      if (norm == null) continue
      const key = modelGroupKey(t) || `triple:${i}`
      const prev = bestByModel.get(key)
      if (!prev || norm > prev.norm) bestByModel.set(key, { norm, reported: t.score })
    }
  }
  const scored = Array.from(bestByModel.values())

  const formula =
    "S_index = exp(-R_norm²); R_norm = (s1 − s5) / SE_Δ; SE_Δ ≈ sqrt(SE(s1)² + SE(s5)²); " +
    "SE(s) ≈ sqrt(s(1−s) / n_eff); n_eff = test_set_size^0.5, over the top 5 models. " +
    "Higher = more saturated. Method from evaleval/benchmark-saturation."

  const modelsInput = { label: "Models with a scoreable result", value: scored.length.toString() }
  const notComputed = (headline: string, reason: string): DerivedSignal => ({
    statValue: "—",
    statUnit: "",
    headline,
    detail: "",
    breakdown: { formula, inputs: [modelsInput], empty: `Not computed: ${reason}.` },
  })

  if (scored.length < SATURATION_TOP_N) {
    return notComputed(
      scored.length === 0
        ? "No reported scores yet."
        : `Need at least ${SATURATION_TOP_N} models, found ${scored.length}.`,
      scored.length === 0
        ? "no model has a reported score"
        : `found ${scored.length} ${scored.length === 1 ? "model" : "models"}, need ${SATURATION_TOP_N}`,
    )
  }

  if (isNonPrimary && activeMetric!.lowerIsBetter == null) {
    return notComputed("Not computed for this metric's scale.", "no direction is declared")
  }
  if (isNonPrimary && !(activeMetric!.unit ?? "").trim()) {
    return notComputed(
      "Not computed for this metric's scale.",
      "no unit or bounds are declared for this metric",
    )
  }
  if (!saturationScaleIsKnown(effectiveMetricConfig)) {
    return notComputed(
      "Not computed for this metric's scale.",
      describeUnknownScale(effectiveMetricConfig),
    )
  }
  const top = scored.sort((x, y) => y.norm - x.norm).slice(0, SATURATION_TOP_N)
  const topRaw = top.map((x) => x.norm)
  if (topRaw.some((x) => x < -SATURATION_RANGE_TOLERANCE || x > 1 + SATURATION_RANGE_TOLERANCE)) {
    return notComputed(
      "Not computed for this metric's scale.",
      describeOutOfRange(top.map((x) => x.reported), effectiveMetricConfig),
    )
  }
  const topScores = topRaw.map((x) => Math.min(1, Math.max(0, x)))

  // Same fallback the benchmark index uses (lib/test-set-size), so the
  // page and the index never disagree about whether saturation exists.
  const resultsTestSetSize = resolveTestSetSize(triples)
  const cardTestSetSize =
    resultsTestSetSize == null ? testSetSizeFromCard(summary.benchmark_card?.data?.size) : null
  const testSetSize = resultsTestSetSize ?? cardTestSetSize
  if (testSetSize == null) {
    if (hasSampleSizeField(triples)) {
      return notComputed(
        "No usable test-set size for this benchmark.",
        "no usable test-set size (sample_size or samples_number is present but not a positive number)",
      )
    }
    return notComputed(
      "No test-set size is recorded for this benchmark.",
      "no test-set size recorded (no sample_size or samples_number on these results)",
    )
  }

  const metrics = computeSaturationMetrics(topScores, testSetSize, SATURATION_TOP_N)

  if (metrics.seDelta === 0 && metrics.s1 !== metrics.sN) {
    return notComputed(
      "Not computed: the standard error is zero.",
      "the top score is 1 and the 5th is 0 on the 0 to 1 scale, so the standard error of their difference is zero",
    )
  }

  const usedWithReported = (used: number, reported: number): string =>
    Math.abs(used - reported) > SATURATION_RANGE_TOLERANCE
      ? `${formatFixed3(used)} (reported ${formatReported(reported)})`
      : formatFixed3(used)

  const bounds = finiteBounds(effectiveMetricConfig)
  const scaleNote = bounds
    ? `declared bounds ${bounds.min} to ${bounds.max}${
        effectiveMetricConfig?.lower_is_better ? ", inverted (lower is better)" : ""
      }`
    : "no declared bounds; values above 1.5 read as percent"

  return {
    statValue: pctNum(metrics.sIndex),
    statUnit: "%",
    headline: `${SATURATION_CATEGORY_LABEL[metrics.category]}: ${SATURATION_CATEGORY_DESCRIPTION[metrics.category]}.`,
    detail: `higher = more saturated · n = ${testSetSize}${cardTestSetSize != null ? " (benchmark card)" : ""}`,
    breakdown: {
      formula,
      inputs: [
        { label: "Category", value: SATURATION_CATEGORY_LABEL[metrics.category].toLowerCase() },
        { label: "Models compared (top N)", value: SATURATION_TOP_N.toString() },
        { label: "Scores scaled to 0 to 1 by", value: scaleNote },
        { label: "Top score (s1)", value: usedWithReported(metrics.s1, top[0].reported) },
        {
          label: `#${SATURATION_TOP_N} score (s${SATURATION_TOP_N})`,
          value: usedWithReported(metrics.sN, top[SATURATION_TOP_N - 1].reported),
        },
        { label: "Score range", value: formatFixed3(metrics.scoreRange) },
        { label: `Mean score (top ${SATURATION_TOP_N})`, value: formatFixed3(metrics.meanScore) },
        { label: "Test-set size", value: testSetSize.toString() },
        { label: "Effective n (n_eff)", value: formatFixed3(metrics.nEff) },
        { label: `SE of top/#${SATURATION_TOP_N} difference`, value: formatFixed3(metrics.seDelta) },
        { label: "Normalized range (R_norm)", value: formatFixed3(metrics.rNorm) },
        {
          label: "Statistically similar?",
          value: metrics.isStatisticallySimilar ? "yes (Δ ≤ 1.96·SE_Δ)" : "no",
        },
      ],
    },
  }
}

// ──────────────────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────────────────

function isPopulated(value: unknown): boolean {
  if (value == null) return false
  if (typeof value === "string") return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === "object") return Object.keys(value as Record<string, unknown>).length > 0
  return Boolean(value)
}

function pctNum(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  if (value <= 0) return "0"
  if (value < 0.01) return "<1"
  return `${Math.round(value * 100)}`
}

function formatPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  if (value === 0) return "0%"
  if (value < 0.01) return "<1%"
  return `${Math.round(value * 100)}%`
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—"
  if (value >= 100) return value.toFixed(0)
  if (value >= 1) return value.toFixed(2)
  return value.toFixed(3).replace(/0+$/g, "").replace(/\.$/, "")
}

function formatFixed3(value: number): string {
  if (!Number.isFinite(value)) return "—"
  const fixed = value.toFixed(3)
  if (value !== 0 && Number(fixed) === 0) return value > 0 ? "<0.001" : ">-0.001"
  return fixed
}

function formatReported(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(4))) : "—"
}

// ──────────────────────────────────────────────────────────────────────────
// Tile + Dialog rendering
// ──────────────────────────────────────────────────────────────────────────

function SignalRow({
  id,
  statValue,
  statUnit,
  headline,
  detail,
  onOpen,
}: {
  id: SignalId
  onOpen: () => void
} & DerivedSignal) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="text-left transition-colors hover:bg-[color:var(--bg-warm)]"
      title={SIGNAL_ASKS[id]}
      style={{
        background: "transparent",
        border: 0,
        padding: "4px 6px",
        margin: "-4px -6px",
        cursor: "pointer",
        minWidth: 0,
      }}
    >
      <div className="flex items-center gap-2">
        <span
          className={`sig-glyph sig-${id}`}
          style={{ width: 22, height: 22, fontSize: "0.7rem", flexShrink: 0 }}
        >
          <span>{SIGNAL_GLYPHS[id]}</span>
        </span>
        <span
          className="font-mono uppercase"
          style={{
            fontSize: 10,
            letterSpacing: "0.14em",
            color: "var(--fg-muted)",
            flexShrink: 0,
          }}
        >
          {SIGNAL_NAMES[id]}
        </span>
        <span
          className="ml-auto font-mono tabular-nums"
          style={{ fontSize: 16, fontWeight: 600, color: "var(--fg)" }}
        >
          {statValue}
          {statUnit && (
            <span style={{ fontSize: 10, color: "var(--fg-subtle)", marginLeft: 2 }}>
              {statUnit}
            </span>
          )}
        </span>
      </div>
      <div
        className="mt-1"
        style={{
          fontSize: 11,
          lineHeight: 1.4,
          color: "var(--fg-muted)",
          display: "-webkit-box",
          WebkitLineClamp: 2,
          WebkitBoxOrient: "vertical",
          overflow: "hidden",
        }}
      >
        {headline}
        {detail && (
          <span style={{ color: "var(--fg-subtle)" }}>
            {" · "}
            {detail}
          </span>
        )}
      </div>
      <div
        className="mt-1 font-mono uppercase"
        style={{ fontSize: 9, letterSpacing: "0.14em", color: "var(--accent)" }}
      >
        How is this calculated? →
      </div>
    </button>
  )
}

function SignalExplanation({ id, signal }: { id: SignalId; signal: DerivedSignal }) {
  const breakdown = signal.breakdown
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <span
            className={`sig-glyph sig-${id}`}
            style={{ width: 22, height: 22, fontSize: "0.7rem" }}
          >
            <span>{SIGNAL_GLYPHS[id]}</span>
          </span>
          {SIGNAL_NAMES[id]} · {signal.statValue}
          {signal.statUnit && <span className="text-muted-foreground text-sm">{signal.statUnit}</span>}
        </DialogTitle>
        <DialogDescription>{SIGNAL_ASKS[id]}</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div>
          <div
            className="mb-1 font-mono uppercase"
            style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
          >
            How it's calculated
          </div>
          <p
            className="text-[13px] leading-[1.6] break-words"
            style={{ color: "var(--fg)" }}
          >
            {breakdown.formula}
          </p>
        </div>

        {breakdown.inputs.length > 0 && (
          <div>
            <div
              className="mb-2 font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
            >
              Inputs
            </div>
            <dl className="ec-datalist" style={{ maxWidth: "none" }}>
              {breakdown.inputs.map((line) => (
                <div key={line.label} className="contents">
                  <dt>{line.label}</dt>
                  <dd className="font-mono tabular-nums">{line.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {breakdown.custom}

        {breakdown.rows && breakdown.rows.length > 0 && !breakdown.custom && (
          <div>
            <div
              className="mb-2 font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
            >
              Per-item breakdown
            </div>
            <ul className="flex flex-col" style={{ borderTop: "1px solid var(--border-soft)" }}>
              {breakdown.rows.map((row, idx) => (
                <li
                  key={`${row.label}-${idx}`}
                  className="grid gap-x-3 py-1.5"
                  style={{
                    gridTemplateColumns: "10px minmax(0, 1fr) auto",
                    borderBottom: "1px solid var(--border-soft)",
                    alignItems: "baseline",
                  }}
                >
                  <span
                    aria-hidden
                    style={{ color: statusColor(row.status), fontSize: 10, lineHeight: 1 }}
                  >
                    {statusGlyph(row.status)}
                  </span>
                  <span style={{ color: "var(--fg)", fontSize: 12.5 }}>{row.label}</span>
                  <span
                    className="text-right"
                    style={{ fontSize: 11, color: "var(--fg-muted)" }}
                  >
                    {row.detail}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {breakdown.empty && (!breakdown.rows || breakdown.rows.length === 0) && !breakdown.custom && (
          <p
            className="text-[13px] italic"
            style={{ color: "var(--fg-muted)" }}
          >
            {breakdown.empty}
          </p>
        )}
      </div>
    </>
  )
}

function statusGlyph(status: BreakdownRow["status"]): string {
  switch (status) {
    case "ok":
      return "●"
    case "warn":
      return "◐"
    case "missing":
      return "○"
    default:
      return "·"
  }
}

function statusColor(status: BreakdownRow["status"]): string {
  switch (status) {
    case "ok":
      return "var(--accent)"
    case "warn":
      return "var(--fg-muted)"
    case "missing":
      return "var(--fg-subtle)"
    default:
      return "var(--fg-subtle)"
  }
}
