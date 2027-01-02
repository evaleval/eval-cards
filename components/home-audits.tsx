import Link from "next/link"

import {
  auditedBenchmarks,
  auditsByBenchmark,
  VERDICT_LABEL,
  VERDICT_MEANING,
  type BenchmarkAuditsSidecar,
} from "@/lib/benchmark-audits"
import type { BenchmarkIndexEntry } from "@/lib/benchmark-index"

const SHOWN = 5
const VERDICT_ORDER = ["flawed", "mixed", "verified", "not_enough_info"] as const

/** What outside reviewers concluded, beside the five signals the site works out
 *  from its own data. Nothing when the snapshot has no audits. */
export function HomeAudits({
  entries,
  sidecar,
}: {
  entries: readonly BenchmarkIndexEntry[]
  sidecar: BenchmarkAuditsSidecar
}) {
  const audited = auditedBenchmarks(entries, auditsByBenchmark(sidecar))
  if (audited.length === 0) return null

  const counts = VERDICT_ORDER.map((verdict) => ({
    verdict,
    count: audited.filter((a) => a.verdict === verdict).length,
  })).filter(({ count }) => count > 0)
  const flawed = audited.filter((a) => a.verdict === "flawed").length

  return (
    <article className="hp-card hp-audits" aria-labelledby="hp-audits-title">
      <h3 className="hp-card-title" id="hp-audits-title">
        Independent audits
      </h3>
      <p className="hp-audits-stat">
        <span className="sig-row-stat">
          {flawed}
          <span className="sig-row-unit"> of {audited.length}</span>
        </span>
        <span>audited benchmarks have defects that could affect 20% or more of the score.</span>
      </p>
      <div className="hp-ratio-bar" aria-hidden>
        {counts.map(({ verdict, count }) => (
          <span key={verdict} className={`hp-audit-${verdict}`} style={{ flexGrow: count }} />
        ))}
      </div>
      <ul className="hp-ratio-legend hp-audits-legend">
        {counts.map(({ verdict, count }) => (
          <li key={verdict} className="hp-waffle-legend-item" title={VERDICT_MEANING[verdict]}>
            <span className={`hp-waffle-swatch hp-audit-${verdict}`} aria-hidden />
            {VERDICT_LABEL[verdict]} <strong>{count}</strong>
          </li>
        ))}
      </ul>
      <AuditedList items={audited.slice(0, SHOWN)} />
      {audited.length > SHOWN && (
        <details className="hp-audits-more">
          <summary>Show {audited.length - SHOWN} more</summary>
          <AuditedList items={audited.slice(SHOWN)} />
        </details>
      )}
      <p className="hp-audits-note">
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
    </article>
  )
}

function AuditedList({
  items,
}: {
  items: ReturnType<typeof auditedBenchmarks<BenchmarkIndexEntry>>
}) {
  return (
    <ul>
      {items.map(({ entry, audits, verdict }) => (
        <li key={entry.id}>
          <Link href={entry.href} className="hp-list-row">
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
