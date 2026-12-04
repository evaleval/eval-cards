"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileJson,
  Search,
  X,
} from "lucide-react"

import type {
  ModelEvaluationSummary,
  ModelVariantSummary,
} from "@/lib/benchmark-schema"
import {
  EEE_DATASTORE_URL,
  EEE_HOME_URL,
  EEE_SCHEMA_REPO_URL,
  collectEvalRawDataLinks,
  collectModelRawDataLinks,
  filterRawDataGroups,
  formatRawDataUrlsForCopy,
  type ConstituentSourceHint,
  type RawDataCollection,
  type RawDataLink,
  type RawDataLinkGroupId,
} from "@/lib/eee-raw-data"
import type {
  BenchmarkEvalSummary,
  MergedBenchmarkSummary,
} from "@/lib/eval-processing"
import { cn } from "@/lib/utils"

const INITIAL_GROUP_LIMIT = 25
const SEARCH_THRESHOLD = 8

type TriggerVariantStyle = "chip" | "trigger"

interface RawDataButtonSharedProps {
  /** Trigger styling: `"chip"` matches model hero chips; `"trigger"` matches eval masthead triggers. */
  variantStyle?: TriggerVariantStyle
  /** Button label override (defaults to `"View raw data"`). */
  label?: string
  /** Optional extra className on the trigger button. */
  className?: string
}

export type RawDataButtonProps =
  | (RawDataButtonSharedProps & {
      modelSummary: ModelEvaluationSummary
      variant?: ModelVariantSummary | null
      evalSummary?: never
      mergedSummary?: never
      constituentSources?: never
      selectedMetricId?: never
      selectedSliceId?: never
    })
  | (RawDataButtonSharedProps & {
      evalSummary: BenchmarkEvalSummary | MergedBenchmarkSummary
      mergedSummary?: MergedBenchmarkSummary | null
      constituentSources?: ReadonlyArray<ConstituentSourceHint>
      selectedMetricId?: string | null
      selectedSliceId?: string | null
      modelSummary?: never
      variant?: never
    })

const GROUP_SHORT_LABELS: Record<RawDataLinkGroupId, string> = {
  eee: "EEE files",
  api: "Snapshot & API",
  upstream: "Upstream sources",
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall through to legacy textarea fallback when clipboard API is restricted.
  }

  if (typeof document === "undefined") return false
  try {
    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.opacity = "0"
    textarea.style.pointerEvents = "none"
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand("copy")
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

/**
 * Editorial "View raw data" trigger + portalized modal listing direct Every
 * Eval Ever (EEE) `.json` files in `evaleval/EEE_datastore` (both HF viewer
 * `/blob/...` and raw download `/resolve/...`), Evaluation Cards JSON API
 * endpoints, and upstream provenance URLs for model and benchmark pages.
 */
export function RawDataButton(props: RawDataButtonProps) {
  const { label = "View raw data", className } = props
  const isModel = "modelSummary" in props && props.modelSummary != null
  const resolvedStyle: TriggerVariantStyle =
    props.variantStyle ?? (isModel ? "chip" : "trigger")

  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [activeGroup, setActiveGroup] = useState<RawDataLinkGroupId | "all">("all")
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [groupLimits, setGroupLimits] = useState<Partial<Record<RawDataLinkGroupId, number>>>({})

  const titleId = useId()
  const descId = useId()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const modalRef = useRef<HTMLDivElement | null>(null)
  const wasOpenRef = useRef(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setMounted(true)
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const closeModal = useCallback(() => {
    setOpen(false)
    setSearchQuery("")
    setActiveGroup("all")
    setGroupLimits({})
  }, [])

  // Escape-key dismissal, body scroll lock, and focus enter / restore lifecycle.
  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false
        triggerRef.current?.focus()
      }
      return
    }

    wasOpenRef.current = true
    modalRef.current?.focus()

    const prevOverflow = typeof document !== "undefined" ? document.body.style.overflow : ""
    if (typeof document !== "undefined") {
      document.body.style.overflow = "hidden"
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        closeModal()
      }
    }

    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("keydown", onKey)
      if (typeof document !== "undefined") {
        document.body.style.overflow = prevOverflow
      }
    }
  }, [open, closeModal])

  // Lazily collect and deduplicate links only while the dialog is open so
  // mounting this button adds zero initial render overhead to large pages.
  const collection: RawDataCollection | null = useMemo(() => {
    if (!open) return null
    const origin = typeof window !== "undefined" ? window.location.origin : undefined
    if (props.modelSummary) {
      return collectModelRawDataLinks(props.modelSummary, {
        origin,
        variant: props.variant,
      })
    }
    return collectEvalRawDataLinks(props.evalSummary, {
      origin,
      mergedSummary: props.mergedSummary,
      constituentSources: props.constituentSources,
      selectedMetricId: props.selectedMetricId,
      selectedSliceId: props.selectedSliceId,
    })
  }, [
    open,
    props.modelSummary,
    props.variant,
    props.evalSummary,
    props.mergedSummary,
    props.constituentSources,
    props.selectedMetricId,
    props.selectedSliceId,
  ])

  const filteredGroups = useMemo(() => {
    if (!collection) return []
    return filterRawDataGroups(collection.groups, searchQuery, activeGroup)
  }, [collection, searchQuery, activeGroup])

  const visibleUrlCount = useMemo(
    () => filteredGroups.reduce((sum, group) => sum + group.links.length, 0),
    [filteredGroups],
  )

  const triggerCopy = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text)
    if (!ok) return
    setCopiedKey(key)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      setCopiedKey(null)
      copyTimerRef.current = null
    }, 1800)
  }

  const handleCopyAll = () => {
    const payload = formatRawDataUrlsForCopy(filteredGroups)
    void triggerCopy("__all__", payload)
  }

  const showSearch = (collection?.totalLinks ?? 0) >= SEARCH_THRESHOLD

  const triggerClass =
    resolvedStyle === "chip"
      ? cn("model-chip model-chip-link cursor-pointer", className)
      : cn("eval-card-trigger", open && "open", className)

  const modal =
    mounted && open && collection && typeof document !== "undefined"
      ? createPortal(
          <div
            data-raw-data-modal-backdrop="true"
            onClick={(e) => {
              e.stopPropagation()
              if (e.target === e.currentTarget) closeModal()
            }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 1000,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
              background: "rgba(20, 22, 27, 0.42)",
              backdropFilter: "blur(2px)",
              WebkitBackdropFilter: "blur(2px)",
            }}
          >
            <div
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={descId}
              tabIndex={-1}
              data-raw-data-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="flex w-full max-w-2xl max-h-[86vh] flex-col overflow-hidden rounded-[8px] border shadow-2xl focus:outline-none"
              style={{
                background: "var(--bg)",
                borderColor: "var(--border-strong)",
                color: "var(--fg)",
              }}
            >
              {/* Header */}
              <div
                className="flex items-start justify-between gap-4 px-5 pt-5 pb-4 text-left"
                style={{
                  borderBottom: "1px solid var(--border-soft)",
                  background: "var(--bg-warm)",
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="font-mono uppercase"
                      style={{
                        fontSize: 10,
                        letterSpacing: "0.14em",
                        color: "var(--fg-subtle)",
                      }}
                    >
                      Raw data &amp; provenance
                    </span>
                    {collection.eeeRecordCount > 0 && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] tabular-nums"
                        style={{
                          border: "1px solid var(--border-soft)",
                          background: "var(--bg-surface)",
                          color: "var(--fg)",
                        }}
                      >
                        <FileJson className="h-2.5 w-2.5 shrink-0 opacity-80" aria-hidden />
                        <span>
                          {collection.eeeRecordCount.toLocaleString()} direct{" "}
                          {collection.eeeRecordCount === 1 ? ".json file" : ".json files"}
                        </span>
                      </span>
                    )}
                  </div>
                  <h2
                    id={titleId}
                    className="mt-1 text-[17px] font-semibold leading-snug"
                    style={{ color: "var(--fg)" }}
                  >
                    Raw data · {collection.entityName}
                  </h2>
                  <p
                    id={descId}
                    className="mt-1 text-[12.5px] leading-relaxed"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    Evaluation Cards is built on{" "}
                    <a
                      href={EEE_HOME_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 hover:text-[color:var(--accent)]"
                      style={{ color: "var(--fg)" }}
                    >
                      Every Eval Ever (EEE)
                    </a>{" "}
                    — an open JSON schema for standardized AI evaluation reporting. Open or download
                    the underlying <span className="font-mono text-[11.5px]">.json</span> records in{" "}
                    <span className="font-mono text-[11.5px]">evaleval/EEE_datastore</span>, JSON API
                    endpoints, and upstream sources below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close raw data dialog"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[5px] transition-colors cursor-pointer hover:bg-[color:var(--bg-surface)]"
                  style={{ color: "var(--fg-muted)" }}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>

              {/* Summary + Controls bar */}
              <div
                className="px-5 py-3 space-y-2.5"
                style={{
                  borderBottom: "1px solid var(--border-soft)",
                  background: "var(--bg)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Group filter tabs */}
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="tablist"
                    aria-label="Filter raw data links by source type"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeGroup === "all"}
                      onClick={() => setActiveGroup("all")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer"
                      style={{
                        border: "1px solid",
                        borderColor: activeGroup === "all" ? "var(--fg)" : "var(--border-soft)",
                        background: activeGroup === "all" ? "var(--fg)" : "var(--bg-surface)",
                        color: activeGroup === "all" ? "var(--bg)" : "var(--fg-muted)",
                      }}
                    >
                      <span>All</span>
                      <span className="tabular-nums opacity-75">{collection.totalLinks}</span>
                    </button>
                    {collection.groups.map((group) => {
                      const active = activeGroup === group.id
                      return (
                        <button
                          key={group.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setActiveGroup(group.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer"
                          style={{
                            border: "1px solid",
                            borderColor: active ? "var(--fg)" : "var(--border-soft)",
                            background: active ? "var(--fg)" : "var(--bg-surface)",
                            color: active ? "var(--bg)" : "var(--fg-muted)",
                          }}
                        >
                          <span>{GROUP_SHORT_LABELS[group.id]}</span>
                          <span className="tabular-nums opacity-75">{group.links.length}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Quick actions: JSON API + Copy all URLs */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={collection.apiJsonUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10.5px] transition-colors hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
                      style={{
                        border: "1px solid var(--border-soft)",
                        background: "var(--bg-surface)",
                        color: "var(--fg)",
                        textDecoration: "none",
                      }}
                      title="Open Evaluation Cards JSON API response in a new tab"
                    >
                      <FileJson className="h-3 w-3 shrink-0" aria-hidden />
                      <span>JSON API</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden />
                    </a>
                    <button
                      type="button"
                      onClick={handleCopyAll}
                      disabled={visibleUrlCount === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
                      style={{
                        border: "1px solid var(--border-soft)",
                        background: "var(--bg-surface)",
                        color: copiedKey === "__all__" ? "var(--accent)" : "var(--fg)",
                      }}
                    >
                      {copiedKey === "__all__" ? (
                        <>
                          <Check className="h-3 w-3 shrink-0" aria-hidden />
                          <span className="tabular-nums">Copied {visibleUrlCount}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3 shrink-0" aria-hidden />
                          <span className="tabular-nums">
                            Copy all URLs ({visibleUrlCount})
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Search/filter input for models or benchmarks with many files */}
                {showSearch && (
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                      style={{ color: "var(--fg-subtle)" }}
                      aria-hidden
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        isModel
                          ? "Filter by benchmark, source, filename, or URL…"
                          : "Filter by model, source, filename, or URL…"
                      }
                      aria-label="Filter raw data URLs"
                      className="w-full py-1.5 pl-8 pr-8 text-[12.5px] focus:outline-none"
                      style={{
                        border: "1px solid var(--border-soft)",
                        background: "var(--bg-surface)",
                        color: "var(--fg)",
                      }}
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        aria-label="Clear filter"
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 cursor-pointer"
                        style={{ color: "var(--fg-muted)" }}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Scrollable grouped URL list */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                {filteredGroups.length === 0 ? (
                  <div
                    className="py-8 text-center text-[13px]"
                    style={{
                      border: "1px dashed var(--border-soft)",
                      background: "var(--bg-warm)",
                      color: "var(--fg-muted)",
                    }}
                  >
                    No raw data URLs match{" "}
                    <span className="font-mono" style={{ color: "var(--fg)" }}>
                      &ldquo;{searchQuery}&rdquo;
                    </span>
                    .
                  </div>
                ) : (
                  filteredGroups.map((group) => {
                    const limit = groupLimits[group.id] ?? INITIAL_GROUP_LIMIT
                    const shownLinks = group.links.slice(0, limit)
                    const remaining = group.links.length - shownLinks.length
                    const unitNoun = group.id === "eee" ? "file" : "URL"

                    return (
                      <section key={group.id} aria-label={group.title} className="space-y-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            <h3
                              className="font-mono uppercase text-[10.5px] font-semibold"
                              style={{ letterSpacing: "0.12em", color: "var(--fg)" }}
                            >
                              {group.title}
                            </h3>
                            <p
                              className="mt-0.5 text-[11.5px] leading-snug"
                              style={{ color: "var(--fg-subtle)" }}
                            >
                              {group.description}
                            </p>
                          </div>
                          <span
                            className="shrink-0 font-mono text-[10.5px] tabular-nums"
                            style={{ color: "var(--fg-subtle)" }}
                          >
                            {group.links.length.toLocaleString()}{" "}
                            {group.links.length === 1 ? unitNoun : `${unitNoun}s`}
                          </span>
                        </div>

                        <div
                          className="divide-y"
                          style={{
                            border: "1px solid var(--border-soft)",
                            borderColor: "var(--border-soft)",
                            background: "var(--bg-surface)",
                          }}
                        >
                          {shownLinks.map((link) => (
                            <RawDataLinkRow
                              key={link.url}
                              link={link}
                              copied={copiedKey === link.url}
                              onCopy={() => void triggerCopy(link.url, link.url)}
                            />
                          ))}
                        </div>

                        {remaining > 0 && (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span
                              className="font-mono text-[10.5px] tabular-nums"
                              style={{ color: "var(--fg-subtle)" }}
                            >
                              Showing {shownLinks.length.toLocaleString()} of{" "}
                              {group.links.length.toLocaleString()}{" "}
                              {group.links.length === 1 ? unitNoun : `${unitNoun}s`}
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setGroupLimits((prev) => ({
                                    ...prev,
                                    [group.id]: limit + INITIAL_GROUP_LIMIT,
                                  }))
                                }
                                className="font-mono text-[10.5px] underline underline-offset-2 cursor-pointer hover:text-[color:var(--accent)]"
                                style={{ color: "var(--fg-muted)" }}
                              >
                                Show {Math.min(remaining, INITIAL_GROUP_LIMIT)} more
                              </button>
                              {remaining > INITIAL_GROUP_LIMIT && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setGroupLimits((prev) => ({
                                      ...prev,
                                      [group.id]: group.links.length,
                                    }))
                                  }
                                  className="font-mono text-[10.5px] underline underline-offset-2 cursor-pointer hover:text-[color:var(--accent)]"
                                  style={{ color: "var(--fg-muted)" }}
                                >
                                  Show all {group.links.length.toLocaleString()}{" "}
                                  {group.id === "eee" ? "files" : "URLs"}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </section>
                    )
                  })
                )}
              </div>

              {/* Footer */}
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3"
                style={{
                  borderTop: "1px solid var(--border-soft)",
                  background: "var(--bg-warm)",
                }}
              >
                <div
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px]"
                  style={{ color: "var(--fg-subtle)" }}
                >
                  <a
                    href={EEE_DATASTORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline-offset-2 hover:underline hover:text-[color:var(--accent)]"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    <span>evaleval/EEE_datastore</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden />
                  </a>
                  <span aria-hidden>·</span>
                  <a
                    href={EEE_SCHEMA_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline-offset-2 hover:underline hover:text-[color:var(--accent)]"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    <span>EEE Schema (GitHub)</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden />
                  </a>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  className="font-mono uppercase text-[10.5px] underline-offset-4 hover:underline cursor-pointer"
                  style={{ letterSpacing: "0.12em", color: "var(--fg-muted)" }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClass}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-raw-data-trigger={isModel ? "model" : "eval"}
      >
        <Database className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
        <span>{label}</span>
      </button>
      {modal}
    </>
  )
}

function RawDataLinkRow({
  link,
  copied,
  onCopy,
}: {
  link: RawDataLink
  copied: boolean
  onCopy: () => void
}) {
  const previewContext = link.benchmarks.slice(0, 3)
  const extraContextCount = Math.max(0, link.benchmarks.length - previewContext.length)
  const sourcePreview = link.sources.slice(0, 2)
  const extraSourceCount = Math.max(0, link.sources.length - sourcePreview.length)

  const hasDirectJsonActions = Boolean(
    link.isDirectJson && (link.viewerUrl || link.rawUrl),
  )

  const contextHeading =
    hasDirectJsonActions && (previewContext.length > 0 || sourcePreview.length > 0)
      ? [
          previewContext.length > 0
            ? `${previewContext.join(", ")}${extraContextCount > 0 ? ` +${extraContextCount}` : ""}`
            : null,
          sourcePreview.length > 0
            ? `${sourcePreview.join(", ")}${extraSourceCount > 0 ? ` +${extraSourceCount}` : ""}`
            : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : null

  const primaryHref = hasDirectJsonActions ? (link.viewerUrl ?? link.url) : link.url

  return (
    <div
      className="flex items-start justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-[color:var(--bg-warm)]"
      style={{ borderColor: "var(--border-soft)" }}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={primaryHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[12.5px] font-medium leading-snug break-words underline-offset-2 hover:underline hover:text-[color:var(--accent)]"
            style={{ color: "var(--fg)", textDecorationColor: "var(--border-strong)" }}
          >
            {contextHeading ?? link.label}
          </a>
          <span
            className="shrink-0 font-mono text-[9.5px] uppercase px-1.5 py-0.5"
            style={{
              letterSpacing: "0.06em",
              border: "1px solid var(--border-soft)",
              background: "var(--bg-warm)",
              color: "var(--fg-muted)",
            }}
          >
            {link.badge}
          </span>
          {link.resultCount > 1 && (
            <span
              className="shrink-0 font-mono text-[10px] tabular-nums"
              style={{ color: "var(--fg-subtle)" }}
            >
              {link.resultCount.toLocaleString()} rows
            </span>
          )}
        </div>

        {/* Direct HF `.json` file path + viewer & raw download actions */}
        {hasDirectJsonActions ? (
          <>
            <div
              className="font-mono text-[11px] leading-snug break-all"
              style={{ color: "var(--fg-muted)" }}
            >
              {link.filePath ?? link.fileName ?? link.url}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={link.viewerUrl ?? link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] transition-colors hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
                style={{
                  border: "1px solid var(--border-soft)",
                  background: "var(--bg)",
                  color: "var(--fg)",
                  textDecoration: "none",
                }}
              >
                <FileJson className="h-2.5 w-2.5 shrink-0 opacity-80" aria-hidden />
                <span>View .json on HF</span>
                <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden />
              </a>
              {link.rawUrl && (
                <a
                  href={link.rawUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] transition-colors hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
                  style={{
                    border: "1px solid var(--border-soft)",
                    background: "var(--bg)",
                    color: "var(--fg-muted)",
                    textDecoration: "none",
                  }}
                >
                  <Download className="h-2.5 w-2.5 shrink-0 opacity-80" aria-hidden />
                  <span>Raw JSON</span>
                </a>
              )}
            </div>
          </>
        ) : (
          <>
            {(previewContext.length > 0 || sourcePreview.length > 0 || link.subtitle) && (
              <div
                className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]"
                style={{ color: "var(--fg-subtle)" }}
              >
                {sourcePreview.length > 0 && (
                  <span>
                    {sourcePreview.join(", ")}
                    {extraSourceCount > 0 ? ` +${extraSourceCount} more` : ""}
                  </span>
                )}
                {sourcePreview.length > 0 && previewContext.length > 0 && <span aria-hidden>·</span>}
                {previewContext.length > 0 && (
                  <span>
                    {previewContext.join(", ")}
                    {extraContextCount > 0 ? ` +${extraContextCount} more` : ""}
                  </span>
                )}
                {sourcePreview.length === 0 && previewContext.length === 0 && link.subtitle && (
                  <span>{link.subtitle}</span>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-start gap-1 font-mono text-[11px] leading-snug break-all underline-offset-2 hover:underline hover:text-[color:var(--accent)]"
                style={{ color: "var(--fg-muted)" }}
              >
                <span>{link.url}</span>
                <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-70" aria-hidden />
              </a>

              {link.rawUrl && link.rawUrl !== link.url && (
                <a
                  href={link.rawUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 font-mono text-[10px] underline underline-offset-2 hover:text-[color:var(--accent)]"
                  style={{ color: "var(--fg-subtle)" }}
                >
                  Raw file ↗
                </a>
              )}
              {link.viewerUrl && link.viewerUrl !== link.url && (
                <a
                  href={link.viewerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 font-mono text-[10px] underline underline-offset-2 hover:text-[color:var(--accent)]"
                  style={{ color: "var(--fg-subtle)" }}
                >
                  View on HF ↗
                </a>
              )}
            </div>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copy URL for ${link.label}`}
        className="mt-0.5 inline-flex shrink-0 items-center gap-1 px-2 py-1 font-mono text-[10px] transition-colors cursor-pointer hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
        style={{
          border: "1px solid var(--border-soft)",
          background: "var(--bg)",
          color: copied ? "var(--accent)" : "var(--fg-muted)",
        }}
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 shrink-0" aria-hidden />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3 shrink-0" aria-hidden />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  )
}
