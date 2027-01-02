import Link from "next/link"

import { TrustPicker, type TrustItem } from "@/components/trust-picker"
import type { CorpusAggregates } from "@/lib/backend-artifacts"
import { SATURATION_NOT_PUBLISHED } from "@/lib/saturation-display"
import { setupItemLabel } from "@/lib/setup-items"

export const CEILING_THRESHOLD = 0.85

type SignalId =
  | "reproducibility"
  | "saturation"
  | "provenance"
  | "completeness"
  | "comparability"

const SIGNAL_GLYPHS: Record<SignalId, string> = {
  reproducibility: "R",
  saturation: "S",
  provenance: "P",
  completeness: "C",
  comparability: "X",
}

const SIGNAL_NAMES: Record<SignalId, string> = {
  reproducibility: "Reproducibility",
  saturation: "Saturation",
  provenance: "Provenance",
  completeness: "Completeness",
  comparability: "Comparability",
}

export interface CorpusSaturationRollup {
  /** Comparable 0–1 benchmarks with top score >= 85%. */
  ceilingCount: number
  /** Total comparable 0–1 benchmarks evaluated for ceiling headroom. */
  ceilingTotal: number
  /** Median remaining headroom in percentage points: (1 - medianTopScore) * 100. */
  medianHeadroomPts: number | null
}

/**
 * Compute the corpus-wide top-score ceiling rollup from the benchmark index
 * entries and per-benchmark 0–1 score spreads (top score per comparable
 * benchmark). The saturation index counts come from `headline.json`.
 */
export function computeCorpusSaturationRollup(
  entries: readonly { id: string }[],
  spreads: ReadonlyMap<string, { max: number }>,
): CorpusSaturationRollup {
  const topScores: number[] = []
  let ceilingCount = 0

  for (const entry of entries) {
    const spread = spreads.get(entry.id)
    if (spread && Number.isFinite(spread.max) && spread.max >= 0 && spread.max <= 1) {
      topScores.push(spread.max)
      if (spread.max >= CEILING_THRESHOLD) ceilingCount += 1
    }
  }

  let medianHeadroomPts: number | null = null
  if (topScores.length > 0) {
    topScores.sort((a, b) => a - b)
    const mid = Math.floor(topScores.length / 2)
    const medianTop =
      topScores.length % 2 === 1
        ? topScores[mid]
        : (topScores[mid - 1] + topScores[mid]) / 2
    medianHeadroomPts = Math.max(0, Math.round((1 - medianTop) * 1000) / 10)
  }

  return {
    ceilingCount,
    ceilingTotal: topScores.length,
    medianHeadroomPts,
  }
}

/**
 * All five interpretive signals across the corpus, in canonical
 * R · S · P · C · X order, and the independent audits after them when the
 * snapshot has any.
 */
export function CorpusSignalsStrip({
  aggregates,
  saturation,
  audits = null,
}: {
  aggregates: CorpusAggregates
  saturation?: CorpusSaturationRollup | null
  audits?: TrustItem | null
}) {
  // Each block can be partly missing if the backend hasn't computed it
  // for the snapshot in use; guard every read so a partial payload
  // renders as "—" instead of crashing the route.
  const repro = aggregates.reproducibility?.overall ?? null
  const comp = aggregates.completeness?.overall ?? null
  const prov = aggregates.provenance?.overall ?? null
  const cmp = aggregates.comparability?.overall ?? null

  // Invert the gap rate to read as "documented", which matches reader intuition.
  const reproGapRate = repro?.reproducibility_gap_rate ?? null
  const reproDocumented = reproGapRate == null ? null : Math.max(0, 1 - reproGapRate)

  const ceilingRate = rate(saturation?.ceilingCount, saturation?.ceilingTotal)
  const indexCounts = aggregates.saturation ?? null
  const hasIndex = indexCounts != null && indexCounts.computed_count > 0
  // The index figures are the published counts, shown as counts.
  const indexRow: Row = [
    "Saturated, by the saturation index",
    indexCounts == null
      ? SATURATION_NOT_PUBLISHED
      : hasIndex
        ? countOf(indexCounts.saturated_count, indexCounts.computed_count)
        : "No benchmark has an index",
  ]

  const results = prov?.total_triples
  const reportedBy = prov?.source_type_distribution
  const multiSourceRate = rate(prov?.multi_source_triples, results)
  const variantRate = rate(cmp?.variant_divergent_count, cmp?.groups_with_variant_check)

  const signals: SignalDetail[] = [
    {
      id: "reproducibility",
      asks: "Can someone else run this evaluation and get the same number?",
      stat: formatPct(reproDocumented),
      lead: "of results disclose every setup item that applies. The rest cannot be independently re-run.",
      share: reproDocumented,
      rowsTitle: "Most often undisclosed",
      rows: topMissingFields(repro?.per_field_missingness ?? {}, 6),
      note: RESULT_MEANS,
    },
    {
      id: "saturation",
      asks: "Can this benchmark still separate frontier models?",
      ...(ceilingRate == null && hasIndex
        ? {
            stat: countOf(indexCounts.saturated_count, indexCounts.computed_count),
            lead: "benchmarks with a saturation index are saturated.",
            share: null,
            rows: [],
          }
        : {
            stat: formatPct(ceilingRate),
            lead: "of benchmarks scored from 0 to 1 have a top score of 85% or more.",
            share: ceilingRate,
            rows: [
              ["Top score of 85% or more", countOf(saturation?.ceilingCount, saturation?.ceilingTotal)],
              [
                "Median gap to a perfect score",
                saturation?.medianHeadroomPts == null
                  ? "—"
                  : `${saturation.medianHeadroomPts.toFixed(1)} points`,
              ],
              indexRow,
            ] satisfies Row[],
          }),
    },
    {
      id: "provenance",
      asks: "Who reported this score, and have others reproduced it?",
      stat: formatPct(multiSourceRate),
      lead: "of results have reports from more than one party.",
      share: multiSourceRate,
      rowsTitle: "Who reported them",
      rows: [
        ["Third parties", formatPct(rate(reportedBy?.third_party, results))],
        ["The model's developer", formatPct(rate(reportedBy?.first_party, results))],
        ["Both together", formatPct(rate(reportedBy?.collaborative, results))],
        ["Not stated", formatPct(rate(reportedBy?.unspecified, results))],
      ],
      note: RESULT_MEANS,
    },
    {
      id: "completeness",
      asks: "Is the benchmark documented well enough to interpret a score?",
      stat: formatPct(comp?.completeness_avg),
      lead: "of the benchmark's card is filled in for the average result.",
      share: comp?.completeness_avg,
      rows: [
        ["Least complete card", formatPct(comp?.completeness_min)],
        ["Most complete card", formatPct(comp?.completeness_max)],
      ],
      note: RESULT_MEANS,
    },
    {
      id: "comparability",
      asks: "Are scores on the same benchmark measuring the same thing?",
      stat: formatPct(variantRate),
      lead: "of results one party reported under several setups differ by more than 5% of the scale.",
      share: variantRate,
      rowsTitle: "How often scores differ that much",
      rows: [
        ["Between setups", countOf(cmp?.variant_divergent_count, cmp?.groups_with_variant_check)],
        [
          "Between parties",
          (cmp?.groups_with_cross_party_check ?? 0) > 0
            ? countOf(cmp?.cross_party_divergent_count, cmp?.groups_with_cross_party_check)
            : "Too few reports to tell",
        ],
      ],
    },
  ]

  const items: TrustItem[] = signals.map((signal) => ({
    id: signal.id,
    name: SIGNAL_NAMES[signal.id],
    mark: (
      <span className={`sig-glyph sig-${signal.id}`} aria-hidden>
        <span>{SIGNAL_GLYPHS[signal.id]}</span>
      </span>
    ),
    stat: signal.stat,
    detail: <SignalPanel {...signal} />,
  }))
  if (audits) items.push(audits)

  return <TrustPicker items={items} initial={audits?.id ?? items[0].id} />
}

const RESULT_MEANS = "A result is one model on one benchmark, split and metric."

type Row = [label: string, value: string]

interface SignalDetail {
  id: SignalId
  asks: string
  stat: string
  /** Reads on from the stat. */
  lead: string
  share: number | null | undefined
  rowsTitle?: string
  rows: Row[]
  note?: string
}

function SignalPanel({ id, asks, stat, lead, share, rowsTitle, rows, note }: SignalDetail) {
  return (
    <>
      <h3 className="hp-card-title">{asks}</h3>
      <p className="tp-lead">
        <strong>{stat}</strong> {lead}
      </p>
      {share != null && (
        <div className="tp-bar" aria-hidden>
          <span style={{ width: `${share * 100}%`, background: `var(--sig-${id})` }} />
        </div>
      )}
      {rowsTitle && rows.length > 0 && <p className="tp-rows-title">{rowsTitle}</p>}
      <ul className="tp-grid">
        {rows.map(([label, value]) => (
          <li key={label} className="tp-row">
            <span>{label}</span>
            <strong>{value}</strong>
          </li>
        ))}
      </ul>
      <p className="tp-note">
        {note}{" "}
        <Link
          href={`/help/how-signals-are-computed#${id === "completeness" ? "reporting-completeness" : id}`}
        >
          How {SIGNAL_NAMES[id].toLowerCase()} is measured
        </Link>
      </p>
    </>
  )
}

function countOf(part: number | null | undefined, whole: number | null | undefined): string {
  if (part == null || !whole) return "—"
  return `${part.toLocaleString("en-US")} of ${whole.toLocaleString("en-US")}`
}

function formatPct(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  if (value === 0) return "0%"
  if (value > 0 && value < 0.01) return "<1%"
  return `${Math.round(value * 100)}%`
}

function rate(numerator: number | null | undefined, denominator: number | null | undefined) {
  if (numerator == null || denominator == null || denominator <= 0) return null
  return numerator / denominator
}

function topMissingFields(
  perField: Record<
    string,
    { missing_count: number; missing_rate: number | null; denominator: string }
  >,
  n: number,
): Row[] {
  return Object.entries(perField)
    .filter(([, v]) => v.missing_count > 0)
    .sort((a, b) => b[1].missing_count - a[1].missing_count)
    .slice(0, n)
    .map(([key, v]) => [setupItemLabel(key), formatPct(v.missing_rate)])
}
