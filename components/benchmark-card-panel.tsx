"use client"

import { useState } from "react"
import Link from "next/link"
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  Globe,
  Scale,
  Shield,
  Tag,
} from "lucide-react"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { KnownIssuesPanel } from "@/components/known-issues-panel"
import type { BenchmarkCard, SourceData } from "@/lib/benchmark-schema"
import type { KnownIssue } from "@/lib/known-issues"

function normalizeDescriptionForDedup(value: string | null | undefined): string {
  if (!value) return ""
  return value.toLowerCase().replace(/\s+/g, " ").replace(/[….\s]+$/g, "").trim()
}

function humanizeCardFieldPath(path: string): string {
  return path
    .split(".")
    .map((seg) => {
      const spaced = seg.replace(/_/g, " ").trim()
      if (!spaced) return seg
      return spaced.charAt(0).toUpperCase() + spaced.slice(1)
    })
    .join(" › ")
}

function splitFlagNote(raw: string): { tag: string | null; body: string } {
  if (!raw) return { tag: null, body: "" }
  const match = /^\s*\[([^\]]+)\]\s*[,—\-:]?\s*(.*)$/.exec(raw)
  if (!match) return { tag: null, body: raw.trim() }
  return { tag: match[1].trim(), body: match[2].trim() }
}

function toStringArray(value: unknown): string[] {
  const result = new Set<string>()

  const visit = (candidate: unknown) => {
    if (!candidate) {
      return
    }

    if (Array.isArray(candidate)) {
      for (const item of candidate) {
        visit(item)
      }
      return
    }

    if (typeof candidate === "object") {
      for (const item of Object.values(candidate)) {
        visit(item)
      }
      return
    }

    if (typeof candidate !== "string") {
      return
    }

    const normalized = candidate.trim()
    if (!normalized || normalized === "Not specified") {
      return
    }

    for (const part of normalized.split(/[,;|]/)) {
      const token = part.trim()
      if (token && token !== "Not specified") {
        result.add(token)
      }
    }
  }

  visit(value)
  return Array.from(result)
}

export interface BenchmarkCardPanelProps {
  card: BenchmarkCard
  isResearchView: boolean
  defaultRisksOpen?: boolean
  sourceDataFallback?: SourceData | null
  knownIssues?: KnownIssue[]
  suppressDescriptionText?: string | null
}

export function BenchmarkCardPanel({
  card,
  isResearchView,
  defaultRisksOpen = false,
  sourceDataFallback = null,
  knownIssues = [],
  suppressDescriptionText = null,
}: BenchmarkCardPanelProps) {
  const [risksOpen, setRisksOpen] = useState(defaultRisksOpen)
  const details = card.benchmark_details
  const purpose = card.purpose_and_intended_users
  const methodology = card.methodology
  const data = card.data
  const ethical = card.ethical_and_legal_considerations
  const risks = card.possible_risks ?? []
  // The backend currently emits `flagged_fields` as a JSON string
  // (DuckDB's `json_extract` typed as JSON, which crosses
  // @duckdb/node-api as a string). When the value lands as a string
  // here, `Object.entries(...)` would iterate it character by
  // character and render one `<li>` per character — what the user
  // saw on `/evals/vals-ai%2Fterminal-bench-2`. Parse first when
  // needed, fall back to {} on malformed JSON.
  const flaggedFieldsRaw = card.flagged_fields
  const flaggedFieldsObj: Record<string, string> = (() => {
    if (!flaggedFieldsRaw) return {}
    if (typeof flaggedFieldsRaw === "string") {
      try {
        const parsed = JSON.parse(flaggedFieldsRaw)
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, string>)
          : {}
      } catch {
        return {}
      }
    }
    return flaggedFieldsRaw as Record<string, string>
  })()
  const flaggedFields = Object.entries(flaggedFieldsObj)
  const missingFields = card.missing_fields ?? []

  const domains = toStringArray(details.domains)
  const languages = toStringArray(details.languages)
  const resources = (details.resources ?? []).filter(Boolean)
  const tasks = toStringArray(purpose.tasks)
  const audience = toStringArray(purpose.audience)

  const license = ethical.data_licensing ?? ""
  const shortLicense = license && license !== "Not specified" ? license : null

  // The outer collapsible trigger names the panel; the prominent top
  // strip surfaces what readers most often want at a glance — domain
  // and language tags, license, and any flagged/missing-field badge.
  const hasChipStrip =
    domains.length > 0 ||
    languages.length > 0 ||
    Boolean(shortLicense) ||
    flaggedFields.length > 0 ||
    missingFields.length > 0

  return (
    <div className="ec-card" style={{ padding: 0, overflow: "hidden" }}>
      {hasChipStrip && (
        <div
          className="flex flex-wrap items-center gap-2"
          style={{
            padding: "10px 20px",
            background: "var(--bg-warm)",
            borderBottom: "1px solid var(--border-soft)",
          }}
        >
          {domains.map((d) => (
            <Link
              key={`d-${d}`}
              href={`/evals?q=${encodeURIComponent(d)}`}
              className="ec-tag outline hover:bg-[color:var(--bg-surface)]"
              title={`Browse evaluations tagged "${d}"`}
            >
              <Tag className="h-3 w-3 shrink-0" />
              {d}
            </Link>
          ))}
          {languages.map((l) => (
            <Link
              key={`l-${l}`}
              href={`/evals?q=${encodeURIComponent(l)}`}
              className="ec-tag outline hover:bg-[color:var(--bg-surface)]"
              title={`Browse evaluations in ${l}`}
            >
              <Globe className="h-3 w-3 shrink-0" />
              {l}
            </Link>
          ))}
          {shortLicense && <span className="ec-tag outline">{shortLicense}</span>}
          {(flaggedFields.length > 0 || missingFields.length > 0) && (
            <span
              className="font-mono inline-flex items-center gap-1"
              style={{
                fontSize: 10,
                padding: "2px 8px",
                letterSpacing: "0.06em",
                background: "var(--bg)",
                color: "var(--accent)",
                border: "1px solid var(--accent)",
                textTransform: "uppercase",
              }}
            >
              <AlertTriangle className="h-3 w-3" />
              {flaggedFields.length} flagged · {missingFields.length} missing
            </span>
          )}
        </div>
      )}

      <div className="space-y-6 p-5 sm:p-6">
        {knownIssues.length > 0 && <KnownIssuesPanel issues={knownIssues} variant="full" />}

        {(() => {
          const meaningful = (v: string | undefined | null) =>
            Boolean(v && v.trim() && v.trim() !== "Not specified")
          const normalizedGoal = normalizeDescriptionForDedup(purpose.goal)
          const normalizedSuppress = normalizeDescriptionForDedup(suppressDescriptionText)
          const goalAlreadyInMasthead =
            Boolean(normalizedSuppress) &&
            Boolean(normalizedGoal) &&
            (normalizedGoal === normalizedSuppress || normalizedSuppress.startsWith(normalizedGoal))
          const showGoal = meaningful(purpose.goal) && !goalAlreadyInMasthead
          const showInterp = meaningful(methodology.interpretation)
          const showLimitations = meaningful(purpose.limitations)
          if (!showGoal && !showInterp && !showLimitations) return null
          return (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {showGoal && (
                <div
                  style={{
                    padding: 16,
                    border: "1px solid var(--border-soft)",
                    background: "var(--bg)",
                  }}
                >
                  <div
                    className="mb-2 flex items-center gap-2 font-mono uppercase"
                    style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                  >
                    <Scale className="h-3 w-3" /> Goal
                  </div>
                  <p className="text-[13px] leading-[1.55]" style={{ color: "var(--fg)" }}>{purpose.goal}</p>
                </div>
              )}

              {showInterp && (
                <div
                  style={{
                    padding: 16,
                    border: "1px solid var(--border-soft)",
                    background: "var(--bg)",
                  }}
                >
                  <div
                    className="mb-2 flex items-center gap-2 font-mono uppercase"
                    style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                  >
                    <BarChart3 className="h-3 w-3" /> Score interpretation
                  </div>
                  <p className="text-[13px] leading-[1.55]" style={{ color: "var(--fg)" }}>{methodology.interpretation}</p>
                </div>
              )}

              {showLimitations && (
                <div
                  style={{
                    padding: 16,
                    border: "1px solid var(--accent)",
                    background: "var(--bg-warm)",
                  }}
                >
                  <div
                    className="mb-2 flex items-center gap-2 font-mono uppercase"
                    style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--accent)" }}
                  >
                    <AlertTriangle className="h-3 w-3" /> Limitations
                  </div>
                  <p className="text-[13px] leading-[1.55]" style={{ color: "var(--accent)" }}>{purpose.limitations}</p>
                </div>
              )}
            </div>
          )
        })()}

        {(methodology.methods?.length > 0 ||
          (methodology.calculation && methodology.calculation !== "Not specified") ||
          (methodology.validation && methodology.validation !== "Not specified")) && (
          <div
            style={{
              padding: 16,
              border: "1px solid var(--border-soft)",
              background: "var(--bg)",
            }}
          >
            <div
              className="mb-3 font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
            >
              How tasks were sourced and scored
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {methodology.methods?.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-foreground/80">
                    Task setup
                  </div>
                  <ol className="list-decimal space-y-1.5 pl-4 text-sm leading-5 text-muted-foreground">
                    {methodology.methods.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ol>
                </div>
              )}
              <div className="space-y-3">
                {methodology.calculation && methodology.calculation !== "Not specified" && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-foreground/80">
                      Score calculation
                    </div>
                    <p className="text-sm leading-5 text-muted-foreground">
                      {methodology.calculation}
                    </p>
                  </div>
                )}
                {methodology.validation && methodology.validation !== "Not specified" && (
                  <div>
                    <div className="mb-1.5 text-xs font-semibold text-foreground/80">
                      Validation
                    </div>
                    <p className="text-sm leading-5 text-muted-foreground">
                      {methodology.validation}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Research-only: methodology + dataset details. Each tile
            falls back to whatever data is available — and hides
            entirely when nothing is. The card payload often arrives
            sparse for benchmarks that haven't been documented; the
            previous version rendered "Size / Format / Source" labels
            with empty values, which read as broken. */}
        {isResearchView &&
          (() => {
            const meaningful = (v: string | undefined | null) =>
              Boolean(v && v.trim() && v.trim() !== "Not specified")
            // Dataset row fallbacks pull from summary.source_data when
            // the card itself didn't fill those fields. The summary
            // payload almost always carries hf_repo / dataset_name even
            // for cards that are otherwise empty, so this turns a
            // blank tile into something useful.
            const sd = sourceDataFallback
            const datasetSize = meaningful(data.size)
              ? data.size
              : sd?.samples_number != null
                ? `${sd.samples_number.toLocaleString()} samples`
                : null
            const datasetFormat = meaningful(data.format)
              ? data.format
              : meaningful(sd?.source_type)
                ? sd!.source_type!
                : null
            const datasetSource = meaningful(data.source)
              ? data.source
              : meaningful(sd?.hf_repo)
                ? sd!.hf_repo!
                : meaningful(sd?.dataset_name)
                  ? sd!.dataset_name!
                  : null
            const showDataset = Boolean(datasetSize || datasetFormat || datasetSource)
            const showMethodology =
              methodology.metrics.length > 0 || tasks.length > 0 || audience.length > 0
            if (!showDataset && !showMethodology) return null
            return (
              <div
                className="grid gap-x-8 gap-y-5 sm:grid-cols-2 pt-4"
                style={{ borderTop: "1px solid var(--border-soft)" }}
              >
                {showDataset && (
                  <div id="bc-section-dataset" className="scroll-mt-24">
                    <div
                      className="mb-3 font-mono uppercase"
                      style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                    >
                      Dataset
                    </div>
                    <dl className="space-y-2 text-[13px]">
                      {datasetSize && (
                        <div className="flex gap-2">
                          <dt className="w-20 shrink-0" style={{ color: "var(--fg-muted)" }}>Size</dt>
                          <dd className="font-medium">{datasetSize}</dd>
                        </div>
                      )}
                      {datasetFormat && (
                        <div className="flex gap-2">
                          <dt className="w-20 shrink-0" style={{ color: "var(--fg-muted)" }}>Format</dt>
                          <dd className="font-medium capitalize">{datasetFormat}</dd>
                        </div>
                      )}
                      {datasetSource && (
                        <div className="flex gap-2">
                          <dt className="w-20 shrink-0" style={{ color: "var(--fg-muted)" }}>Source</dt>
                          <dd className="font-medium break-all">{datasetSource}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}

                {showMethodology && (
                  <div id="bc-section-methodology" className="scroll-mt-24">
                    <div
                      className="mb-3 font-mono uppercase"
                      style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                    >
                      Methodology
                    </div>
                    <dl className="space-y-2 text-[13px]">
                      {methodology.metrics.length > 0 && (
                        <div className="flex gap-2">
                          <dt className="w-20 shrink-0" style={{ color: "var(--fg-muted)" }}>Metrics</dt>
                          <dd className="font-medium">{methodology.metrics.join(", ")}</dd>
                        </div>
                      )}
                      {tasks.length > 0 && (
                        <div className="flex gap-2">
                          <dt className="w-20 shrink-0" style={{ color: "var(--fg-muted)" }}>Tasks</dt>
                          <dd className="font-medium">{tasks.join(", ")}</dd>
                        </div>
                      )}
                      {audience.length > 0 && (
                        <div className="flex gap-2">
                          <dt className="w-20 shrink-0" style={{ color: "var(--fg-muted)" }}>Audience</dt>
                          <dd className="font-medium">{audience.join("; ")}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                )}
              </div>
            )
          })()}

        {/* Generic IBM-style AI risks. These are boilerplate (per audit
            feedback: "least useful feature for policy users"), so in policy
            mode we hide them entirely — the curated known-issues panel above
            carries the benchmark-specific concerns. Researchers still get the
            full collapsible list. */}
        {risks.length > 0 && isResearchView && (
          <Collapsible open={risksOpen} onOpenChange={setRisksOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                id="bc-section-risks"
                className="flex w-full items-center justify-between text-left transition-colors hover:bg-[color:var(--bg-warm)] scroll-mt-24"
                style={{
                  padding: "12px 16px",
                  border: "1px solid var(--border-soft)",
                  background: "var(--bg)",
                }}
              >
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4" style={{ color: "var(--fg-muted)" }} />
                  <span
                    className="font-mono uppercase"
                    style={{ fontSize: 11, letterSpacing: "0.12em", color: "var(--fg)" }}
                  >
                    Risk considerations ({risks.length})
                  </span>
                </div>
                {risksOpen ? (
                  <ChevronUp className="h-4 w-4" style={{ color: "var(--fg-muted)" }} />
                ) : (
                  <ChevronDown className="h-4 w-4" style={{ color: "var(--fg-muted)" }} />
                )}
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul
                className="mt-2 grid sm:grid-cols-2"
                style={{
                  borderTop: "1px solid var(--border-soft)",
                  borderLeft: "1px solid var(--border-soft)",
                }}
              >
                {risks.map((risk, i) => (
                  <li
                    key={i}
                    style={{
                      padding: 14,
                      borderBottom: "1px solid var(--border-soft)",
                      borderRight: "1px solid var(--border-soft)",
                    }}
                  >
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <span className="text-[13px] font-semibold">{risk.category}</span>
                      {risk.url && (
                        <a
                          href={risk.url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="shrink-0 hover:text-[color:var(--accent)]"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    {risk.description?.[0] && (
                      <p
                        className="text-[12px] leading-[1.55] line-clamp-3"
                        style={{ color: "var(--fg-muted)" }}
                      >
                        {risk.description[0]}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )}

        {/* Compliance / ethical notes (policy view emphasis). Hide the
            entire panel when none of the three fields are populated —
            otherwise the user sees an empty bordered box with just the
            section header. */}
        {!isResearchView &&
          (() => {
            const showCompliance =
              ethical.compliance_with_regulations &&
              ethical.compliance_with_regulations !== "Not specified"
            const showPrivacy =
              ethical.privacy_and_anonymity &&
              ethical.privacy_and_anonymity !== "Not specified"
            if (!shortLicense && !showCompliance && !showPrivacy) return null
            return (
              <div
                style={{
                  padding: 16,
                  border: "1px solid var(--border-soft)",
                  background: "var(--bg)",
                }}
              >
                <div
                  className="mb-3 font-mono uppercase"
                  style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                >
                  Ethical &amp; legal
                </div>
                <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
                  {shortLicense && (
                    <div className="flex gap-2">
                      <dt className="w-28 shrink-0" style={{ color: "var(--fg-muted)" }}>License</dt>
                      <dd className="font-medium">{license}</dd>
                    </div>
                  )}
                  {showCompliance && (
                    <div className="flex gap-2">
                      <dt className="w-28 shrink-0" style={{ color: "var(--fg-muted)" }}>Compliance</dt>
                      <dd className="font-medium">{ethical.compliance_with_regulations}</dd>
                    </div>
                  )}
                  {showPrivacy && (
                    <div className="col-span-full flex gap-2">
                      <dt className="w-28 shrink-0" style={{ color: "var(--fg-muted)" }}>Privacy</dt>
                      <dd className="font-medium">{ethical.privacy_and_anonymity}</dd>
                    </div>
                  )}
                </dl>
              </div>
            )
          })()}

        {/* Flagged / missing fields warning */}
        {(flaggedFields.length > 0 || missingFields.length > 0) && isResearchView && (
          <div
            style={{
              padding: 14,
              border: "1px solid var(--accent)",
              background: "var(--bg-warm)",
            }}
          >
            <div
              className="mb-2 font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--accent)" }}
            >
              Card quality notes
            </div>
            {flaggedFields.length > 0 && (
              <ul
                className="space-y-2"
                style={{ color: "var(--fg)" }}
              >
                {flaggedFields.map(([field, note]) => {
                  const { tag, body } = splitFlagNote(note)
                  return (
                    <li key={field} className="flex flex-col gap-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="font-mono uppercase"
                          style={{
                            fontSize: 10,
                            letterSpacing: "0.12em",
                            color: "var(--fg-muted)",
                          }}
                        >
                          {humanizeCardFieldPath(field)}
                        </span>
                        {tag && (
                          <span
                            className="font-mono uppercase"
                            style={{
                              fontSize: 9,
                              letterSpacing: "0.12em",
                              padding: "1px 6px",
                              border: "1px solid var(--accent)",
                              color: "var(--accent)",
                              background: "var(--bg)",
                            }}
                          >
                            {tag}
                          </span>
                        )}
                      </div>
                      {body && (
                        <span className="text-[12px]" style={{ color: "var(--fg)" }}>
                          {body}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {missingFields.length > 0 && (
              <p className="mt-1 text-[12px]" style={{ color: "var(--fg-muted)" }}>
                Missing: {missingFields.join(", ")}
              </p>
            )}
          </div>
        )}

        {/* External resources */}
        {resources.length > 0 && (
          <div id="bc-section-resources" className="scroll-mt-24">
            <div
              className="mb-2 font-mono uppercase"
              style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
            >
              Resources
            </div>
            <div className="flex flex-wrap gap-2">
              {resources.map((url) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="ec-tag outline inline-flex items-center gap-1.5"
                  style={{ textDecoration: "none" }}
                >
                  <FileText className="h-3 w-3 shrink-0" />
                  {url.replace(/^https?:\/\//, "").replace(/\/.+/, "")}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
