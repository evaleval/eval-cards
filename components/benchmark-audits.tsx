"use client"

import { useEffect, useState } from "react"
import { ExternalLink } from "lucide-react"

import { fetchBenchmarkAudits } from "@/lib/dashboard-data-client"
import {
  defectCount,
  overallVerdict,
  type AuditVerdict,
  type BenchmarkAuditWithSource,
} from "@/lib/benchmark-audits"

const VERDICT_LABEL: Record<AuditVerdict | "mixed", string> = {
  verified: "Verified",
  flawed: "Flawed",
  not_enough_info: "Not enough info",
  mixed: "Audits disagree",
}

const VERDICT_MEANING: Record<AuditVerdict | "mixed", string> = {
  verified: "The reviewer found no scoring defects severe enough to fail the benchmark.",
  flawed: "The reviewer found defects that could affect 20% or more of the score.",
  not_enough_info: "Too little of the benchmark is public for the reviewer to judge it.",
  mixed: "Independent reviewers reached different verdicts.",
}

type AuditMap = Record<string, BenchmarkAuditWithSource[]>

/** Reviews by benchmark id; empty while loading, or when the snapshot has none. */
export function useBenchmarkAudits(): AuditMap {
  const [audits, setAudits] = useState<AuditMap>({})
  useEffect(() => {
    let cancelled = false
    fetchBenchmarkAudits()
      .then((loaded) => {
        if (!cancelled) setAudits(loaded)
      })
      .catch((err) => console.warn("Failed to load benchmark audits:", err))
    return () => {
      cancelled = true
    }
  }, [])
  return audits
}

/** The verdict on a list row. Nothing for a benchmark nobody has audited. */
export function AuditChip({ audits }: { audits: BenchmarkAuditWithSource[] | undefined }) {
  const verdict = overallVerdict(audits)
  if (!audits || !verdict) return null
  const reviewers = audits.map((a) => `${a.sourceName}: ${VERDICT_LABEL[a.verdict]}`).join("; ")
  return (
    <span
      className={`bench-chip state audit-${verdict}`}
      title={`${VERDICT_MEANING[verdict]} ${reviewers}.`}
    >
      {verdict === "mixed" ? VERDICT_LABEL.mixed : `Audit: ${VERDICT_LABEL[verdict]}`}
    </span>
  )
}

/** On a collapsed group row: how many versions inside it have been audited.
 *  Opens the group, where each shows its own verdict. */
export function FoldedAuditsHint({
  versions,
  alsoOnRow,
  onOpen,
}: {
  versions: { id: string; name: string; audits: BenchmarkAuditWithSource[] }[]
  /** The row shows an audit of its own, so these are further ones. */
  alsoOnRow: boolean
  onOpen?: () => void
}) {
  if (versions.length === 0) return null
  const verdicts = versions.map(({ name, audits }) => {
    const verdict = overallVerdict(audits)
    return verdict ? `${name}: ${VERDICT_LABEL[verdict]}` : name
  })
  return (
    <button type="button" className="audit-hint" onClick={onOpen} title={verdicts.join("; ")}>
      {versions.length} {alsoOnRow ? "more " : ""}audited{" "}
      {versions.length === 1 ? "version" : "versions"}
    </button>
  )
}

/** Every review of one benchmark, with the version reviewed and a link. */
export function BenchmarkAuditsPanel({ benchmarkId }: { benchmarkId: string | null | undefined }) {
  const all = useBenchmarkAudits()
  const audits = benchmarkId ? all[benchmarkId] : undefined
  if (!audits || audits.length === 0) return null

  return (
    <section className="audit-panel" aria-label="Independent audits">
      <div className="kicker">Independent audits</div>
      <ul>
        {audits.map((audit) => {
          const counted = defectCount(audit)
          return (
            <li key={`${audit.source}:${audit.title}`}>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span
                  className={`bench-chip state audit-${audit.verdict}`}
                  title={VERDICT_MEANING[audit.verdict]}
                >
                  {VERDICT_LABEL[audit.verdict]}
                </span>
                <a href={audit.url} target="_blank" rel="noreferrer" className="audit-link">
                  {audit.sourceName}
                  <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
                <span className="audit-meta">
                  Reviewed {audit.title} on {formatReviewed(audit.reviewed)}
                </span>
              </div>
              <p>
                {audit.summary ?? VERDICT_MEANING[audit.verdict]}
                {counted && <span className="audit-meta"> {counted}.</span>}
              </p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function formatReviewed(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString("en-US", {
        year: "numeric", month: "short", day: "numeric", timeZone: "UTC",
      })
}
