"use client"

import { Suspense, type CSSProperties } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { useAudienceMode } from "@/components/audience-mode-provider"
import {
  ApiFilterSensitivityCard,
  OutcomeBreakdownPlot,
  apiFilterSensitivityKicker,
} from "@/components/collection-panels"
import { EmbedSourcePicker, useEmbedEvalSummary } from "@/components/embed-eval-source"
import { EmbedStudyContext } from "@/components/embed-study-context"
import { routeIdFromSegments } from "@/lib/utils"

type StudyPanelKind = "outcome" | "sensitivity"

function parsePanelParam(raw: string | null): StudyPanelKind | null {
  const v = raw?.trim().toLowerCase()
  if (v === "outcome" || v === "partition") return "outcome"
  if (v === "sensitivity" || v === "api-filter") return "sensitivity"
  return null
}

function parseSensitivityView(raw: string | null): "categories" | "overall" {
  return raw?.trim().toLowerCase() === "overall" ? "overall" : "categories"
}

function parseThemeParam(raw: string | null): "light" | "dark" | null {
  const v = raw?.trim().toLowerCase()
  return v === "light" || v === "dark" ? v : null
}

function themeWrapperStyle(theme: "light" | "dark" | null): CSSProperties | undefined {
  if (theme === "dark") {
    return {
      ["--bg" as string]: "#111110",
      ["--bg-warm" as string]: "#141412",
      ["--bg-subtle" as string]: "#1a1916",
      ["--fg" as string]: "#f0ede8",
      ["--fg-muted" as string]: "#a09d97",
      ["--fg-subtle" as string]: "#5c5a55",
      ["--border" as string]: "#3a3833",
      ["--border-soft" as string]: "#2e2c28",
      ["--accent" as string]: "#7dc3e0",
      background: "#111110",
      color: "#f0ede8",
    }
  }
  if (theme === "light") {
    return {
      ["--bg" as string]: "#ffffff",
      ["--bg-warm" as string]: "#faf9f6",
      ["--bg-subtle" as string]: "#f5f4f1",
      ["--fg" as string]: "#1a1916",
      ["--fg-muted" as string]: "#5c5a55",
      ["--fg-subtle" as string]: "#9c9a95",
      ["--border" as string]: "#d8d5ce",
      ["--border-soft" as string]: "#e8e6e1",
      ["--accent" as string]: "#5bacd1",
      background: "#ffffff",
      color: "#1a1916",
    }
  }
  return undefined
}

/**
 * Embed-only render of a curated study panel for one evaluation (outcome
 * breakdown or API content-filter sensitivity). Designed for iframes: no nav,
 * no audience bar, no surrounding page chrome; degrades with a declared message
 * when the evaluation carries no study panel.
 *
 * Query params:
 *   ?panel=outcome|sensitivity  — select panel when an eval carries multiple
 *                                 (omitted = auto-select available study panel)
 *   ?view=categories|overall    — sensitivity view (default: categories)
 *   ?source=<composite_slug>    — pin one source of a merged benchmark id
 *   ?theme=light|dark           — explicit light/dark palette override
 */
function EmbedEvalStudyPanelInner() {
  const params = useParams()
  const searchParams = useSearchParams()
  const evalId = routeIdFromSegments(params.id)
  const requestedPanel = parsePanelParam(searchParams.get("panel"))
  const sensitivityView = parseSensitivityView(searchParams.get("view"))
  const theme = parseThemeParam(searchParams.get("theme"))

  const { mode } = useAudienceMode()
  const { summary, error, sources, activeSource, setActiveSource } = useEmbedEvalSummary(evalId, {
    sourceParam: searchParams.get("source"),
  })

  if (error) {
    return (
      <div
        className={theme === "dark" ? "dark" : undefined}
        data-embed-theme={theme ?? "auto"}
        style={themeWrapperStyle(theme)}
      >
        <EmbedSourcePicker sources={sources} value={activeSource} onChange={setActiveSource} />
        <div className="font-mono" style={{ fontSize: 12, color: "var(--fg-muted)" }}>
          Failed to load: {error}
        </div>
      </div>
    )
  }

  if (!summary) {
    return (
      <div
        className="font-mono uppercase"
        style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
      >
        Loading…
      </div>
    )
  }

  const partition = summary.collection?.panels?.partition ?? null
  const sensitivity = summary.collection?.panels?.sensitivity ?? null
  const resolvedKind: StudyPanelKind | null =
    requestedPanel === "outcome"
      ? partition
        ? "outcome"
        : null
      : requestedPanel === "sensitivity"
        ? sensitivity
          ? "sensitivity"
          : null
        : partition
          ? "outcome"
          : sensitivity
            ? "sensitivity"
            : null

  const kicker =
    resolvedKind === "sensitivity" && sensitivity
      ? apiFilterSensitivityKicker(sensitivity)
      : resolvedKind === "outcome"
        ? "Outcome breakdown"
        : "Study panel"

  const heading = summary.canonical_display_name || summary.evaluation_name

  return (
    <div
      className={theme === "dark" ? "dark" : undefined}
      data-embed-theme={theme ?? "auto"}
      style={themeWrapperStyle(theme)}
    >
      <div className="mb-3">
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
        >
          {kicker}
        </div>
        <div
          style={{
            fontSize: 19,
            fontWeight: 700,
            letterSpacing: "-0.02em",
            lineHeight: 1.2,
            color: "var(--fg)",
            marginTop: 2,
          }}
        >
          {heading}
        </div>
      </div>

      <EmbedSourcePicker sources={sources} value={activeSource} onChange={setActiveSource} />
      <EmbedStudyContext summary={summary} />

      {resolvedKind === "outcome" && partition ? (
        <OutcomeBreakdownPlot
          panel={partition}
          isResearchView={mode === "research"}
          showCounts
        />
      ) : resolvedKind === "sensitivity" && sensitivity ? (
        <ApiFilterSensitivityCard
          panel={sensitivity}
          view={sensitivityView}
          isResearchView={mode === "research"}
        />
      ) : (
        <div className="font-mono" style={{ fontSize: 12, color: "var(--fg-muted)" }}>
          No study panel available for this evaluation.
          {sources && sources.length > 0 && !activeSource
            ? " Pick a source to view the study panel."
            : ""}
        </div>
      )}
    </div>
  )
}

export default function EmbedEvalStudyPanelPage() {
  return (
    <Suspense
      fallback={
        <div
          className="font-mono uppercase"
          style={{ fontSize: 10, letterSpacing: "0.18em", color: "var(--fg-subtle)" }}
        >
          Loading…
        </div>
      }
    >
      <EmbedEvalStudyPanelInner />
    </Suspense>
  )
}
