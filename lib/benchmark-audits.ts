// Independent reviews of benchmarks, as the snapshot publishes them in
// `benchmark_audits.json`. Which benchmark a review covers is decided
// upstream: a review of one version is not a review of the next.

export const AUDIT_VERDICTS = ["verified", "flawed", "not_enough_info"] as const
export type AuditVerdict = (typeof AUDIT_VERDICTS)[number]

export const VERDICT_LABEL: Record<AuditVerdict | "mixed", string> = {
  verified: "Verified",
  flawed: "Flawed",
  not_enough_info: "Not enough info",
  mixed: "Audits disagree",
}

export const VERDICT_MEANING: Record<AuditVerdict | "mixed", string> = {
  verified: "The reviewer found no scoring defects severe enough to fail the benchmark.",
  flawed: "The reviewer found defects that could affect 20% or more of the score.",
  not_enough_info: "Too little of the benchmark is public for the reviewer to judge it.",
  mixed: "Independent reviewers reached different verdicts.",
}

export interface BenchmarkAudit {
  source: string
  /** The reviewer's own title, which usually names the version reviewed. */
  title: string
  url: string
  verdict: AuditVerdict
  /** ISO date of the review. */
  reviewed: string
  summary: string | null
  defects: number | null
  inspected: number | null
  unit: string | null
  benchmarks: string[]
}

export interface BenchmarkAuditsSidecar {
  sources: Record<string, { name: string; url: string }>
  audits: BenchmarkAudit[]
}

export type BenchmarkAuditWithSource = Omit<BenchmarkAudit, "benchmarks"> & { sourceName: string }

/** Reviews by the id of each benchmark they cover, newest first. One with a
 *  verdict this site has no wording for is left out. */
export function auditsByBenchmark(
  sidecar: BenchmarkAuditsSidecar,
): Record<string, BenchmarkAuditWithSource[]> {
  const out: Record<string, BenchmarkAuditWithSource[]> = {}
  const newestFirst = [...sidecar.audits].sort((a, b) => b.reviewed.localeCompare(a.reviewed))
  for (const { benchmarks, ...audit } of newestFirst) {
    if (!AUDIT_VERDICTS.includes(audit.verdict)) continue
    const sourceName = sidecar.sources[audit.source]?.name ?? audit.source
    for (const id of benchmarks) (out[id] ??= []).push({ ...audit, sourceName })
  }
  return out
}

/** One verdict for a list row: what the reviews that reached a conclusion
 *  say, or `mixed` when they disagree. Null without a review. */
export function overallVerdict(
  audits: readonly Pick<BenchmarkAudit, "verdict">[] | undefined,
): AuditVerdict | "mixed" | null {
  if (!audits || audits.length === 0) return null
  const concluded = new Set(audits.map((a) => a.verdict).filter((v) => v !== "not_enough_info"))
  if (concluded.size === 0) return "not_enough_info"
  return concluded.size > 1 ? "mixed" : [...concluded][0]
}

/** Which reviews these are; empty for none. Entries with the same key are one
 *  reviewed version listed by several sources. */
function reviewsKey(audits: readonly BenchmarkAuditWithSource[] | undefined): string {
  return (audits ?? []).map((a) => `${a.source}:${a.title}`).sort().join("|")
}

/** Every audited benchmark the index lists, most models first. A version
 *  several sources list is one benchmark here, under its largest entry. */
export function auditedBenchmarks<T extends { id: string; modelsCount: number }>(
  entries: readonly T[],
  audits: Record<string, BenchmarkAuditWithSource[]>,
): { entry: T; audits: BenchmarkAuditWithSource[]; verdict: AuditVerdict | "mixed" }[] {
  const seen = new Set<string>()
  return entries
    .filter((entry) => audits[entry.id]?.length)
    .sort((a, b) => b.modelsCount - a.modelsCount || a.id.localeCompare(b.id))
    .flatMap((entry) => {
      const key = reviewsKey(audits[entry.id])
      const verdict = overallVerdict(audits[entry.id])
      if (!verdict || seen.has(key)) return []
      seen.add(key)
      return [{ entry, audits: audits[entry.id], verdict }]
    })
}

/** The audited benchmarks folded under a row, one per version reviewed: two
 *  sources' entries for a version share its reviews and count once. Versions
 *  whose reviews the row itself shows are left out. */
export function foldedAudits<T extends { id: string }>(
  rowId: string,
  members: readonly T[],
  audits: Record<string, BenchmarkAuditWithSource[]>,
): T[] {
  const seen = new Set(["", reviewsKey(audits[rowId])])
  return members.filter((member) => {
    const key = reviewsKey(audits[member.id])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** "15 of 48 tasks have defects", or null when the review gives no count. */
export function defectCount(
  audit: Pick<BenchmarkAudit, "defects" | "inspected" | "unit">,
): string | null {
  const { defects, inspected } = audit
  if (defects == null || !inspected) return null
  const verb = defects === 1 ? "has" : "have"
  return `${defects} of ${inspected} ${audit.unit ?? "items"} inspected ${verb} defects`
}
