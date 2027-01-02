import Link from "next/link"
import { Check } from "lucide-react"

import type { TrustItem } from "@/components/trust-picker"
import {
  auditedBenchmarks,
  auditsByBenchmark,
  VERDICT_LABEL,
  VERDICT_MEANING,
  type BenchmarkAuditsSidecar,
} from "@/lib/benchmark-audits"
import type { BenchmarkIndexEntry } from "@/lib/benchmark-index"

const SHOWN = 6
const VERDICT_ORDER = ["flawed", "mixed", "verified", "not_enough_info"] as const

/** What outside reviewers concluded, listed after the five signals the site
 *  works out from its own data. Null when the snapshot has no audits. */
export function auditsTrustItem(
  entries: readonly BenchmarkIndexEntry[],
  sidecar: BenchmarkAuditsSidecar,
): TrustItem | null {
  const audited = auditedBenchmarks(entries, auditsByBenchmark(sidecar))
  if (audited.length === 0) return null

  const counts = VERDICT_ORDER.map((verdict) => ({
    verdict,
    count: audited.filter((a) => a.verdict === verdict).length,
  })).filter(({ count }) => count > 0)
  const flawed = audited.filter((a) => a.verdict === "flawed").length

  return {
    id: "audits",
    name: "Independent audits",
    mark: (
      <span className="sig-glyph tp-audit-mark" aria-hidden>
        <Check className="h-3.5 w-3.5" />
      </span>
    ),
    stat: (
      <>
        {flawed} Flawed <span className="tp-stat-of">/ {audited.length} Audited</span>
      </>
    ),
    detail: (
      <>
        <h3 className="hp-card-title">What did outside reviewers find?</h3>
        <p className="tp-lead">
          <strong>
            {flawed} of the {audited.length} audited benchmarks
          </strong>{" "}
          have defects that could affect 20% or more of the score.
        </p>
        <div className="hp-ratio-bar" aria-hidden>
          {counts.map(({ verdict, count }) => (
            <span key={verdict} className={`tp-${verdict}`} style={{ flexGrow: count }} />
          ))}
        </div>
        <ul className="hp-ratio-legend tp-legend">
          {counts.map(({ verdict, count }) => (
            <li key={verdict} className="hp-waffle-legend-item" title={VERDICT_MEANING[verdict]}>
              <span className={`hp-waffle-swatch tp-${verdict}`} aria-hidden />
              {VERDICT_LABEL[verdict]} <strong>{count}</strong>
            </li>
          ))}
        </ul>
        <AuditedList items={audited.slice(0, SHOWN)} />
        {audited.length > SHOWN && (
          <details className="tp-more">
            <summary>Show {audited.length - SHOWN} more</summary>
            <AuditedList items={audited.slice(SHOWN)} />
          </details>
        )}
        <p className="tp-note">
          Most widely reported first. Reviewed by{" "}
          {Object.entries(sidecar.sources).map(([id, source], i) => (
            <span key={id}>
              {i > 0 && " and "}
              <a href={source.url} target="_blank" rel="noreferrer">
                {source.name}
              </a>
            </span>
          ))}
          . A verdict covers only the version reviewed.
        </p>
      </>
    ),
  }
}

function AuditedList({
  items,
}: {
  items: ReturnType<typeof auditedBenchmarks<BenchmarkIndexEntry>>
}) {
  return (
    <ul className="tp-grid">
      {items.map(({ entry, audits, verdict }) => (
        <li key={entry.id}>
          <Link href={entry.href} className="tp-row">
            <span className="hp-list-name">{entry.name}</span>
            <span
              className={`bench-chip state audit-${verdict}`}
              title={audits.map((a) => `${a.sourceName}: ${VERDICT_LABEL[a.verdict]}`).join("; ")}
            >
              {VERDICT_LABEL[verdict]}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
