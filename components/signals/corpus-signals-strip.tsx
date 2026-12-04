import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import type { CorpusAggregates } from "@/lib/backend-artifacts"
import { isSaturated, SATURATED_AT, type BenchmarkIndexEntry } from "@/lib/benchmark-index"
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
  /** Benchmarks with statistical saturation index >= SATURATED_AT (0.7). */
  statisticalSaturated: number
  /** Benchmarks where statistical saturation index is computable. */
  statisticalTotal: number
}

/**
 * Compute the corpus-wide saturation rollup from the benchmark index entries
 * and per-benchmark 0–1 score spreads (top score per comparable benchmark).
 */
export function computeCorpusSaturationRollup(
  entries: readonly Pick<BenchmarkIndexEntry, "id" | "signals">[],
  spreads: ReadonlyMap<string, { max: number }>,
): CorpusSaturationRollup {
  const topScores: number[] = []
  let ceilingCount = 0
  let statisticalTotal = 0
  let statisticalSaturated = 0

  for (const entry of entries) {
    if (entry.signals.saturation != null) {
      statisticalTotal += 1
      if (isSaturated(entry)) statisticalSaturated += 1
    }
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
    statisticalSaturated,
    statisticalTotal,
  }
}

/**
 * Corpus-level rollup of all five interpretive signals in canonical
 * R · S · P · C · X order. Each card carries a 3px OKLCH top rule and
 * a 3px proportional fill bar so all five percentages scan at a glance.
 */
export function CorpusSignalsStrip({
  aggregates,
  saturation,
}: {
  aggregates: CorpusAggregates
  saturation?: CorpusSaturationRollup | null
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
  const reproDetail = topMissingFields(repro?.per_field_missingness ?? {}, 2)

  const ceilingRate = rate(saturation?.ceilingCount, saturation?.ceilingTotal)
  const statisticalRate = rate(saturation?.statisticalSaturated, saturation?.statisticalTotal)
  const saturationPrimaryRate = ceilingRate ?? statisticalRate
  const saturationHeadline =
    saturation && saturation.ceilingTotal > 0
      ? `of ${saturation.ceilingTotal.toLocaleString()} comparable 0–1 benchmarks reach ≥85% top score` +
        (saturation.medianHeadroomPts != null
          ? ` (${saturation.medianHeadroomPts.toFixed(1)} pts median headroom).`
          : ".")
      : saturation && saturation.statisticalTotal > 0
        ? `of ${saturation.statisticalTotal.toLocaleString()} benchmarks with disclosed test-set size are statistically saturated (S ≥ ${SATURATED_AT}).`
        : "of comparable 0–1 benchmarks reach ≥85% top score."
  const saturationDetail =
    saturation && saturation.ceilingTotal > 0 && saturation.statisticalTotal > 0
      ? `${saturation.ceilingCount.toLocaleString()} at ≥85% ceiling · ${saturation.statisticalSaturated.toLocaleString()} of ${saturation.statisticalTotal.toLocaleString()} (${formatPct(statisticalRate)}) statistically saturated (S ≥ ${SATURATED_AT}).`
      : saturation && saturation.ceilingTotal > 0
        ? `${saturation.ceilingCount.toLocaleString()} of ${saturation.ceilingTotal.toLocaleString()} benchmarks sit at or above 85% top score.`
        : "Requires comparable 0–1 scores or a recorded test-set size."

  const totalReports = prov?.total_triples ?? 0
  const sourceDist = prov?.source_type_distribution
  const tpShare = totalReports > 0 && sourceDist?.third_party != null
    ? sourceDist.third_party / totalReports
    : null
  const fpShare = totalReports > 0 && sourceDist?.first_party != null
    ? sourceDist.first_party / totalReports
    : null

  const multiSourceRate = rate(prov?.multi_source_triples, prov?.total_triples)
  const cmpRate = rate(cmp?.variant_divergent_count, cmp?.groups_with_variant_check)
  const crossPartyRate = rate(
    cmp?.cross_party_divergent_count,
    cmp?.groups_with_cross_party_check,
  )
  const crossPartyAvailable = (cmp?.groups_with_cross_party_check ?? 0) > 0
  const variantDivergent = cmp?.variant_divergent_count ?? null
  const variantEligible = cmp?.groups_with_variant_check ?? null
  const completenessTotal = comp?.total_triples ?? null

  return (
    <div className="signals-grid">
      <SignalTile
        id="reproducibility"
        statValue={pctNum(reproDocumented)}
        statUnit="%"
        fillRatio={reproDocumented}
        headline="of results disclose every setup item that applies. The rest cannot be independently re-run."
        detail={
          reproDetail
            ? `${formatPct(reproGapRate)} leave ≥1 item undisclosed. Top gaps: ${reproDetail}.`
            : `${formatPct(reproGapRate)} leave at least one setup item undisclosed.`
        }
        asks="Can someone else run this evaluation and get the same number?"
      />
      <SignalTile
        id="saturation"
        statValue={pctNum(saturationPrimaryRate)}
        statUnit="%"
        fillRatio={saturationPrimaryRate}
        headline={saturationHeadline}
        detail={saturationDetail}
        asks="Can this benchmark still separate frontier models?"
      />
      <SignalTile
        id="provenance"
        statValue={pctNum(multiSourceRate)}
        statUnit="%"
        fillRatio={multiSourceRate}
        headline="of reported score triples have reports from more than one party."
        detail={`${formatPct(tpShare)} third-party, ${formatPct(fpShare)} first-party across ${totalReports.toLocaleString()} triples.`}
        asks="Who reported this score, and have others reproduced it?"
      />
      <SignalTile
        id="completeness"
        statValue={pctNum(comp?.completeness_avg)}
        statUnit="%"
        fillRatio={comp?.completeness_avg ?? null}
        headline={
          completenessTotal != null
            ? `mean benchmark-card fill across ${completenessTotal.toLocaleString()} reported triples.`
            : "mean benchmark-card fill across reported triples."
        }
        detail={`Observed range: ${formatPct(comp?.completeness_min)} to ${formatPct(comp?.completeness_max)}.`}
        asks="Is the benchmark documented well enough to interpret a score?"
      />
      <SignalTile
        id="comparability"
        statValue={pctNum(cmpRate)}
        statUnit="%"
        fillRatio={cmpRate}
        headline={
          variantEligible != null && variantDivergent != null
            ? `of setup-eligible groups diverge across variants (${variantDivergent.toLocaleString()} of ${variantEligible.toLocaleString()}).`
            : "of setup-eligible groups diverge across variants."
        }
        detail={
          crossPartyAvailable
            ? `Cross-party divergence: ${formatPct(crossPartyRate)}.`
            : "Cross-party divergence not yet computable: too few multi-org reports."
        }
        asks="Are scores on the same benchmark measuring the same thing?"
      />
    </div>
  )
}

function SignalTile({
  id,
  statValue,
  statUnit,
  fillRatio,
  headline,
  detail,
  asks,
}: {
  id: SignalId
  statValue: string
  statUnit: string
  fillRatio: number | null
  headline: string
  detail: string
  asks: string
}) {
  const name = SIGNAL_NAMES[id]
  const fillPct =
    fillRatio != null && Number.isFinite(fillRatio)
      ? Math.max(0, Math.min(100, fillRatio * 100))
      : 0

  return (
    <Link
      href={`/about#signal-${id}`}
      className={`sig-tile sig-tile-${id} group`}
      title={`Read how ${name.toLowerCase()} is measured`}
    >
      <div className="sig-tile-head">
        <span
          className={`sig-glyph sig-${id}`}
          style={{ width: 28, height: 28, fontSize: "0.78rem" }}
        >
          <span>{SIGNAL_GLYPHS[id]}</span>
        </span>
        <span className="sig-tile-name">{name}</span>
        <ArrowUpRight
          className="ml-auto h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100"
          style={{ color: "var(--sig-color)" }}
          aria-hidden
        />
      </div>

      <div className="sig-tile-stat">
        <span className="sig-tile-num">{statValue}</span>
        {statValue !== "—" && <span className="sig-tile-unit">{statUnit}</span>}
      </div>

      <div className="sig-tile-bar" aria-hidden>
        <span style={{ width: `${fillPct}%` }} />
      </div>

      <p className="sig-tile-headline">{headline}</p>
      <p className="sig-tile-detail">{detail}</p>

      <div className="sig-tile-asks">
        <span className="kicker">Asks</span>
        <span className="sig-tile-asks-text">{asks}</span>
      </div>
    </Link>
  )
}

function pctNum(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  if (value === 0) return "0"
  if (value > 0 && value < 0.01) return "<1"
  return `${Math.round(value * 100)}`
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
): string {
  const entries = Object.entries(perField)
    .filter(([, v]) => v.missing_count > 0)
    .sort((a, b) => b[1].missing_count - a[1].missing_count)
    .slice(0, n)

  if (entries.length === 0) return ""

  return entries
    .map(([key, v]) => `${setupItemLabel(key)} (${formatPct(v.missing_rate)})`)
    .join(", ")
}
