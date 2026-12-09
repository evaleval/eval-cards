"use client"

import { type CSSProperties, useEffect, useId, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, Code2, Copy, ExternalLink, X } from "lucide-react"

import { routeIdToPath } from "@/lib/utils"

export function resolveEmbedUrl(embedPath: string): string {
  const embedOrigin =
    process.env.NEXT_PUBLIC_EMBED_SITE_URL?.trim().replace(/\/+$/, "") ||
    "https://evaleval-general-eval-card.hf.space"
  return embedPath ? new URL(embedPath, embedOrigin).toString() : embedPath
}

function withQueryParams(
  basePath: string,
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue
    qs.set(key, String(value))
  }
  const serialized = qs.toString()
  return serialized ? `${basePath}?${serialized}` : basePath
}

export interface EvalTradeoffEmbedParams {
  x?: "auto" | "cost" | "speed" | "latency" | "params" | "date"
  metric?: string | null
  mode?: "pareto" | "spread"
  color?: "openness" | "developer" | "provenance"
  scale?: "log" | "linear"
  source?: string | null
  slice?: string | null
  highlight?: string | null
  theme?: "light" | "dark"
}

export function buildEvalTradeoffEmbedPath(
  evalId: string,
  params: EvalTradeoffEmbedParams = {},
): string {
  return withQueryParams(`/embed/eval/tradeoff/${routeIdToPath(evalId)}`, {
    x: params.x,
    metric: params.metric,
    mode: params.mode,
    color: params.color,
    scale: params.scale,
    source: params.source,
    slice: params.slice,
    highlight: params.highlight,
    theme: params.theme,
  })
}

export interface EvalMultiMetricEmbedParams {
  x?: "auto" | "cost" | "speed" | "latency" | "params" | "date"
  metrics?: string[] | string | null
  cols?: 2 | 3
  source?: string | null
  highlight?: string | null
  theme?: "light" | "dark"
}

export function buildEvalMultiMetricEmbedPath(
  evalId: string,
  params: EvalMultiMetricEmbedParams = {},
): string {
  const metricsStr = Array.isArray(params.metrics)
    ? params.metrics.filter(Boolean).slice(0, 4).join(",")
    : params.metrics
  return withQueryParams(`/embed/eval/multi-metric/${routeIdToPath(evalId)}`, {
    x: params.x,
    metrics: metricsStr,
    cols: params.cols,
    source: params.source,
    highlight: params.highlight,
    theme: params.theme,
  })
}

export function buildEvalSignalsEmbedPath(
  evalId: string,
  params: { layout?: "row" | "compact"; source?: string | null; theme?: "light" | "dark" } = {},
): string {
  return withQueryParams(`/embed/eval/signals/${routeIdToPath(evalId)}`, {
    layout: params.layout,
    source: params.source,
    theme: params.theme,
  })
}

export function buildEvalStudyPanelEmbedPath(
  evalId: string,
  params: {
    panel?: "outcome" | "sensitivity" | null
    view?: "categories" | "overall" | null
    source?: string | null
    theme?: "light" | "dark"
  } = {},
): string {
  return withQueryParams(`/embed/eval/study-panel/${routeIdToPath(evalId)}`, {
    panel: params.panel,
    view: params.view,
    source: params.source,
    theme: params.theme,
  })
}

export function buildCorpusSignalsEmbedPath(
  params: { layout?: "row" | "compact"; category?: string | null; theme?: "light" | "dark" } = {},
): string {
  return withQueryParams("/embed/signals", {
    layout: params.layout,
    category: params.category,
    theme: params.theme,
  })
}

export interface CoverageMatrixEmbedParams {
  models?: string[] | string | null
  top?: number
  areas?: string[] | string | null
  benchmarks?: string[] | string | null
  provenance?: "all" | "third_party" | "first_party"
  mode?: "research" | "policy"
  theme?: "light" | "dark"
}

export function buildCoverageMatrixEmbedPath(params: CoverageMatrixEmbedParams = {}): string {
  const joinCsv = (v: string[] | string | null | undefined) =>
    Array.isArray(v) ? v.filter(Boolean).join(",") : v
  return withQueryParams("/embed/insights/coverage-matrix", {
    models: joinCsv(params.models),
    top: params.top,
    areas: joinCsv(params.areas),
    benchmarks: joinCsv(params.benchmarks),
    provenance: params.provenance,
    mode: params.mode,
    theme: params.theme,
  })
}

export function buildCostFrontierEmbedPath(
  params: {
    benchmark?: string | null
    tiers?: number[] | string | null
    since?: string | null
    source?: string | null
    theme?: "light" | "dark"
  } = {},
): string {
  const tiersStr = Array.isArray(params.tiers) ? params.tiers.join(",") : params.tiers
  return withQueryParams("/embed/insights/cost-frontier", {
    benchmark: params.benchmark,
    tiers: tiersStr,
    since: params.since,
    source: params.source,
    theme: params.theme,
  })
}

export function buildReproducibilityEmbedPath(
  params: { category?: string | null; benchmark?: string | null; theme?: "light" | "dark" } = {},
): string {
  return withQueryParams("/embed/insights/reproducibility", {
    category: params.category,
    benchmark: params.benchmark,
    theme: params.theme,
  })
}

export function buildClaimsEmbedPath(
  params: {
    benchmarks?: string[] | string | null
    clip?: 15 | 30 | 60
    model?: string | null
    theme?: "light" | "dark"
  } = {},
): string {
  const benchStr = Array.isArray(params.benchmarks)
    ? params.benchmarks.filter(Boolean).join(",")
    : params.benchmarks
  return withQueryParams("/embed/insights/claims", {
    benchmarks: benchStr,
    clip: params.clip,
    model: params.model,
    theme: params.theme,
  })
}

export function buildLifecycleEmbedPath(
  params: {
    benchmarks?: string[] | string | null
    measure?: "best" | "models"
    sort?: "first" | "recent" | "models" | "status"
    theme?: "light" | "dark"
  } = {},
): string {
  const benchStr = Array.isArray(params.benchmarks)
    ? params.benchmarks.filter(Boolean).join(",")
    : params.benchmarks
  return withQueryParams("/embed/insights/lifecycle", {
    benchmarks: benchStr,
    measure: params.measure,
    sort: params.sort,
    theme: params.theme,
  })
}

export function buildEvalChartEmbedVariants(
  evalId: string,
  opts: {
    metricsCount?: number
    source?: string | null
    metric?: string | null
    slice?: string | null
  } = {},
): EmbedVariant[] {
  const pathId = routeIdToPath(evalId)
  const shared = {
    source: opts.source,
    metric: opts.metric,
    slice: opts.slice,
  }
  const variants: EmbedVariant[] = [
    {
      id: "distribution",
      label: "Distribution",
      embedPath: withQueryParams(`/embed/eval/distribution/${pathId}`, shared),
      defaultHeight: 420,
    },
    {
      id: "frontier",
      label: "Frontier",
      embedPath: withQueryParams(`/embed/eval/frontier/${pathId}`, shared),
      defaultHeight: 420,
    },
    {
      id: "tradeoff",
      label: "Tradeoff",
      embedPath: buildEvalTradeoffEmbedPath(evalId, shared),
      defaultHeight: 460,
    },
  ]
  if ((opts.metricsCount ?? 1) > 1) {
    variants.push({
      id: "multi-metric",
      label: "Multi-metric grid",
      embedPath: buildEvalMultiMetricEmbedPath(evalId, { source: opts.source }),
      defaultHeight: 560,
    })
  }
  return variants
}

export interface EmbedVariant {
  id: string
  /** Display name in the variant picker (e.g. "Histogram", "Frontier"). */
  label: string
  /** Embed route for this variant. */
  embedPath: string
  /** Optional recommended height when switching to this variant. */
  defaultHeight?: number
}

interface EmbedButtonProps {
  /** Path relative to the site root, e.g. `/embed/eval/leaderboard/mmlu`.
   *  Used when there is exactly one embeddable view. Use `variants` when
   *  the surface ships in multiple views (e.g. histogram vs. frontier). */
  embedPath?: string
  /** Multiple variants of the same surface — modal shows a picker
   *  so users can choose which view to embed. */
  variants?: EmbedVariant[]
  /** Short label for the embeddable surface, shown in the modal subtitle. */
  label: string
  /** Default iframe height in pixels (width is always 100% of the parent). */
  defaultHeight?: number
  /** Tighter affordance for plots with limited room. */
  size?: "sm" | "md"
  /** Trigger button style. Use `"ghost"` for subtle card-header triggers in dense grids. */
  triggerVariant?: "default" | "ghost"
  /** When `true`, position the button absolutely in the top-right of the
   *  nearest positioned ancestor. When `false` (default), render inline
   *  so callers can place it inside a flex header without overlap. */
  floating?: boolean
}

/**
 * Embed-this affordance for an embeddable chart or table surface.
 * Click → portalized editorial modal dialog with a copyable iframe snippet,
 * height control, optional variant picker, and a "Preview" link.
 */
export function EmbedButton({
  embedPath,
  variants,
  label,
  defaultHeight = 480,
  size = "md",
  triggerVariant = "default",
  floating = false,
}: EmbedButtonProps) {
  const resolvedVariants: EmbedVariant[] = useMemo(() => {
    if (variants && variants.length > 0) return variants
    if (embedPath) return [{ id: "default", label, embedPath }]
    return []
  }, [variants, embedPath, label])

  const [mounted, setMounted] = useState(false)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [height, setHeight] = useState(defaultHeight)
  const [activeVariantId, setActiveVariantId] = useState<string>(
    () => resolvedVariants[0]?.id ?? "default",
  )

  const activeVariant =
    resolvedVariants.find((v) => v.id === activeVariantId) ?? resolvedVariants[0]

  const titleId = useId()
  const descId = useId()
  const modalRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const wasOpenRef = useRef(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setMounted(true)
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  // Build the snippet against the embeddable host rather than whichever
  // domain rendered the parent page.
  const activePath = activeVariant?.embedPath ?? ""
  const fullUrl = resolveEmbedUrl(activePath)
  const titleAttr =
    resolvedVariants.length > 1 && activeVariant
      ? `${label} — ${activeVariant.label}`
      : label
  const snippet = `<iframe src="${fullUrl}" width="100%" height="${height}" frameborder="0" style="border:1px solid #e5e5e5;border-radius:4px;" loading="lazy" title="${titleAttr}"></iframe>`

  // Reset copied indicator when snippet changes or modal closes.
  useEffect(() => {
    setCopied(false)
  }, [snippet, open])

  // Escape-key dismissal and focus enter / restore lifecycle.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      modalRef.current?.focus()
      function onKey(e: KeyboardEvent) {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          setOpen(false)
        }
      }
      document.addEventListener("keydown", onKey)
      return () => {
        document.removeEventListener("keydown", onKey)
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false
      triggerRef.current?.focus()
    }
  }, [open])

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(snippet)
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
    } catch {
      // Fallback: select the textarea for manual copy
      textareaRef.current?.focus()
      textareaRef.current?.select()
    }
  }

  const wrapperStyle: CSSProperties = floating
    ? { position: "absolute", top: 8, right: 8, zIndex: 5 }
    : { position: "relative", display: "inline-flex" }

  const triggerClassName = [
    "embed-btn",
    size === "sm" ? "is-sm" : "",
    triggerVariant === "ghost" ? "is-ghost" : "",
  ]
    .filter(Boolean)
    .join(" ")

  const modal =
    mounted && open && typeof document !== "undefined"
      ? createPortal(
          <div
            className="embed-modal-backdrop"
            data-embed-modal-backdrop="true"
            onClick={(e) => {
              e.stopPropagation()
              if (e.target === e.currentTarget) setOpen(false)
            }}
          >
            <div
              ref={modalRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={descId}
              tabIndex={-1}
              className="embed-modal"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="embed-modal-header">
                <div className="embed-modal-heading">
                  <h2 id={titleId} className="embed-modal-title">
                    Embed chart
                  </h2>
                  <p className="embed-modal-subtitle">{label}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close embed dialog"
                  className="embed-modal-close"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>

              <p id={descId} className="embed-modal-desc">
                Paste this iframe snippet anywhere HTML is allowed (blog post,
                Notion, Confluence). The embed updates automatically when the
                underlying data refreshes.
              </p>

              {resolvedVariants.length > 1 && (
                <div className="embed-modal-variants" role="group" aria-label="Chart view">
                  <span className="embed-modal-variants-label">View</span>
                  {resolvedVariants.map((v) => {
                    const isActive = v.id === activeVariant?.id
                    return (
                      <button
                        key={v.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => {
                          setActiveVariantId(v.id)
                          if (v.defaultHeight != null) setHeight(v.defaultHeight)
                        }}
                        className={`embed-modal-variant-btn${isActive ? " is-active" : ""}`}
                      >
                        {v.label}
                      </button>
                    )
                  })}
                </div>
              )}

              <textarea
                ref={textareaRef}
                readOnly
                value={snippet}
                spellCheck={false}
                rows={4}
                aria-label="Iframe embed snippet"
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="embed-modal-code"
              />

              <div className="embed-modal-footer">
                <label className="embed-modal-height">
                  <span>Height</span>
                  <input
                    type="number"
                    min={120}
                    max={2000}
                    step={20}
                    value={height}
                    onChange={(e) => {
                      const next = Number(e.target.value)
                      if (Number.isFinite(next)) {
                        setHeight(Math.max(120, Math.min(2000, next)))
                      }
                    }}
                    className="embed-modal-height-input"
                  />
                  <span className="embed-modal-unit">px</span>
                </label>

                <div className="embed-modal-actions">
                  <a
                    href={fullUrl || activePath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="embed-modal-preview"
                    title="Open the embed in a new tab"
                  >
                    <span>Preview</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </a>

                  <button
                    type="button"
                    onClick={copySnippet}
                    className={`embed-modal-copy${copied ? " is-copied" : ""}`}
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden />
                        <span>Copy iframe</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <div className="embed-button-root" style={wrapperStyle}>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
        className={triggerClassName}
        title={`Embed ${label}`}
        aria-label={`Embed ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Code2 className="h-3.5 w-3.5" aria-hidden />
      </button>
      {modal}
    </div>
  )
}
