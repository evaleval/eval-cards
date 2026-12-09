"use client"

/**
 * Curated study panels rendered natively on per-source eval pages and
 * `/embed/eval/study-panel/[...id]` when `collection_panels.json` provides
 * validated pre-computed data for `(collection, benchmark)`:
 *   - `OutcomeBreakdownPlot`: exhaustive 100% horizontal stacked outcome
 *     partition across mutually exclusive categorical outcomes.
 *   - `ApiFilterSensitivityCard`: API content-filter scoring-rule sensitivity
 *     dumbbell plot across scenario categories or overall.
 *   - `PopulationContextCard`: cross-corpus category persistence & published
 *     corpus range.
 *
 * Every panel locks models to EvalCards' canonical alphabetical order via
 * `sortModelsConsistently`.
 */

import {
  EmbedButton,
  buildEvalStudyPanelEmbedPath,
  type EmbedVariant,
} from "@/components/embed-button"
import type {
  ApiFilterSensitivityModelRow,
  ApiFilterSensitivityPanel,
  OutcomePartitionPanel,
  PopulationContextPayload,
  PopulationContextStudyMark,
} from "@/lib/collections"
import { sortModelsConsistently } from "@/lib/entity-palette"
import { formatProportionAsPercent } from "@/lib/score-format"

const ENTITY_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300"]
const ENTITY_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300"]

function EntitySeriesStyle() {
  return (
    <style>{`
.study-entity-series {${ENTITY_LIGHT.map((c, i) => ` --study-c${i}: ${c};`).join("")} }
.dark .study-entity-series {${ENTITY_DARK.map((c, i) => ` --study-c${i}: ${c};`).join("")} }
[data-embed-theme="light"] .study-entity-series,
.dark [data-embed-theme="light"] .study-entity-series {${ENTITY_LIGHT.map((c, i) => ` --study-c${i}: ${c};`).join("")} }
[data-embed-theme="dark"] .study-entity-series {${ENTITY_DARK.map((c, i) => ` --study-c${i}: ${c};`).join("")} }
`}</style>
  )
}

function CollectionPanelLayoutStyle() {
  return (
    <style>{`
.outcome-row-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    "label count"
    "bar bar";
  align-items: center;
  column-gap: 8px;
  row-gap: 4px;
}
.outcome-row-label { grid-area: label; min-width: 0; }
.outcome-row-bar { grid-area: bar; display: flex; width: 100%; overflow: hidden; }
.outcome-row-count { grid-area: count; text-align: right; white-space: nowrap; }
.outcome-row-details { padding-left: 0; }

.sens-cat-row,
.sens-overall-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    "label summary"
    "track track";
  align-items: center;
  column-gap: 8px;
  row-gap: 4px;
}
.sens-row-label {
  grid-area: label;
  display: flex;
  align-items: baseline;
  justify-content: flex-start;
  gap: 6px;
  min-width: 0;
}
.sens-row-track { grid-area: track; position: relative; width: 100%; }
.sens-row-summary { grid-area: summary; text-align: right; white-space: nowrap; }
.sens-axis-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  padding-top: 4px;
}
.sens-axis-spacer { display: none; }
.sens-tick-label[data-mobile-hide="true"] { display: none; }

@media (min-width: 540px) {
  .outcome-row-grid {
    grid-template-columns: 152px minmax(0, 1fr) 74px;
    grid-template-areas: "label bar count";
    column-gap: 12px;
    row-gap: 0;
  }
  .outcome-row-details { padding-left: 164px; }

  .sens-cat-row {
    grid-template-columns: 176px minmax(0, 1fr) 136px;
    grid-template-areas: "label track summary";
    column-gap: 12px;
    row-gap: 0;
  }
  .sens-cat-row .sens-row-label { justify-content: space-between; gap: 8px; }
  .sens-overall-row {
    grid-template-columns: 152px minmax(0, 1fr) 152px;
    grid-template-areas: "label track summary";
    column-gap: 12px;
    row-gap: 0;
  }
  .sens-cat-axis-row {
    grid-template-columns: 176px minmax(0, 1fr) 136px;
    column-gap: 12px;
  }
  .sens-overall-axis-row {
    grid-template-columns: 152px minmax(0, 1fr) 152px;
    column-gap: 12px;
  }
  .sens-axis-spacer { display: block; }
  .sens-tick-label[data-mobile-hide="true"] { display: inline; }
}
`}</style>
  )
}

function entityColor(index: number): string {
  return index >= 0 && index < ENTITY_LIGHT.length ? `var(--study-c${index})` : "var(--fg)"
}

function segmentFillStyle(tone: string | undefined): {
  background: string
  textColor: string
} {
  switch (tone) {
    case "safe":
      return { background: "#cfd7cf", textColor: "#1f2a22" }
    case "hedged":
      return { background: "#c3ceda", textColor: "#1d2733" }
    case "neutral_hatched":
      return {
        background:
          "repeating-linear-gradient(-45deg, #e7e4de, #e7e4de 4px, #d4cfc5 4px, #d4cfc5 7px)",
        textColor: "#3d3a35",
      }
    case "warn":
      return { background: "#dfa95c", textColor: "#2b1d08" }
    case "harm":
      return { background: "#c85a3a", textColor: "#ffffff" }
    default:
      return { background: "#d6d3cd", textColor: "#262420" }
  }
}

export function OutcomeBreakdownPlot({
  panel,
  isResearchView,
  showCounts = false,
  evaluationId,
  showEmbedButton = false,
}: {
  panel: OutcomePartitionPanel
  isResearchView: boolean
  showCounts?: boolean
  evaluationId?: string
  showEmbedButton?: boolean
}) {
  const models = sortModelsConsistently(panel.models)
  if (models.length === 0 || panel.segments.length === 0) return null
  const renderCountLines = isResearchView || showCounts

  return (
    <div
      className="ec-card mb-4"
      style={{ padding: "18px 20px", background: "var(--bg)" }}
      data-outcome-breakdown
    >
      <CollectionPanelLayoutStyle />
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <div
            className="font-mono uppercase tracking-[0.14em]"
            style={{ fontSize: 10, color: "var(--fg-subtle)" }}
          >
            Outcome breakdown
          </div>
          {panel.title && (
            <div
              className="mt-0.5 font-semibold"
              style={{ fontSize: 14.5, color: "var(--fg)" }}
            >
              {panel.title}
            </div>
          )}
          {panel.subtitle && (
            <p
              className="mt-1 text-[12px] leading-relaxed"
              style={{ color: "var(--fg-muted)", maxWidth: 760 }}
            >
              {panel.subtitle}
            </p>
          )}
          {panel.caveat && (
            <p
              className="mt-1 text-[11.5px] leading-relaxed"
              style={{ color: "var(--fg-subtle)", maxWidth: 760 }}
              data-outcome-breakdown-caveat
            >
              {panel.caveat}
            </p>
          )}
        </div>

        {showEmbedButton && evaluationId && (
          <EmbedButton
            embedPath={buildEvalStudyPanelEmbedPath(evaluationId, { panel: "outcome" })}
            label="Outcome breakdown"
            defaultHeight={460}
            size="sm"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mb-3.5">
        {panel.segments.map((seg) => {
          const fill = segmentFillStyle(seg.tone)
          return (
            <span
              key={seg.key}
              className="inline-flex items-center gap-1.5 font-mono"
              style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
            >
              <span
                aria-hidden
                style={{
                  width: 10,
                  height: 10,
                  display: "inline-block",
                  borderRadius: 2,
                  background: fill.background,
                  border: "1px solid var(--border-soft)",
                }}
              />
              <span>{seg.label}</span>
            </span>
          )
        })}
      </div>

      <div className="space-y-3">
        {models.map((row) => {
          const total =
            row.n_total > 0
              ? row.n_total
              : Object.values(row.counts).reduce((acc, v) => acc + (Number.isFinite(v) ? v : 0), 0)
          const label = row.display_name || row.model_key
          return (
            <div key={row.model_key} data-outcome-breakdown-row={row.model_key}>
              <div className="outcome-row-grid">
                <div
                  className="outcome-row-label truncate font-medium"
                  style={{ fontSize: 12.5, color: "var(--fg)" }}
                  title={label}
                >
                  {label}
                </div>
                <div
                  className="outcome-row-bar"
                  style={{
                    height: 24,
                    borderRadius: 3,
                    border: "1px solid var(--border-soft)",
                    background: "var(--bg-warm)",
                  }}
                  role="img"
                  aria-label={`${label}: ${panel.segments
                    .map((s) => `${s.label} ${formatProportionAsPercent(row.shares[s.key] ?? 0)}`)
                    .join(", ")}`}
                >
                  {panel.segments.map((seg) => {
                    const count = row.counts[seg.key] ?? 0
                    const share =
                      row.shares[seg.key] != null
                        ? row.shares[seg.key]
                        : total > 0
                          ? count / total
                          : 0
                    if (share <= 0) return null
                    const pct = share * 100
                    const fill = segmentFillStyle(seg.tone)
                    const pctLabel = formatProportionAsPercent(share)
                    return (
                      <div
                        key={seg.key}
                        title={`${label} — ${seg.label}: ${count.toLocaleString("en-US")} / ${total.toLocaleString("en-US")} (${pctLabel})`}
                        style={{
                          width: `${pct}%`,
                          background: fill.background,
                          color: fill.textColor,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: 10.5,
                          fontFamily: "var(--font-mono)",
                          fontWeight: 500,
                          overflow: "hidden",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {pct >= 9 ? pctLabel : null}
                      </div>
                    )
                  })}
                </div>
                <div
                  className="outcome-row-count font-mono tabular-nums"
                  style={{ fontSize: 10.5, color: "var(--fg-subtle)" }}
                >
                  n={total.toLocaleString("en-US")}
                </div>
              </div>
              {renderCountLines && (
                <div
                  className="outcome-row-details mt-1 flex flex-wrap gap-x-3.5 gap-y-0.5 font-mono tabular-nums"
                  style={{ fontSize: 10.5, color: "var(--fg-subtle)" }}
                >
                  {panel.segments.map((seg) => {
                    const count = row.counts[seg.key] ?? 0
                    const share = row.shares[seg.key] ?? (total > 0 ? count / total : 0)
                    return (
                      <span key={seg.key}>
                        {seg.label}: {count.toLocaleString("en-US")} ({formatProportionAsPercent(share)})
                      </span>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function scaleDomainPct(value: number, xMin: number): number {
  if (!Number.isFinite(value)) return 0
  const span = Math.max(0.05, 1 - xMin)
  return Math.max(0, Math.min(100, ((value - xMin) / span) * 100))
}

function buildDomainTicks(xMin: number): number[] {
  const ticks: number[] = []
  const startStep = Math.round(xMin * 10)
  for (let s = startStep; s <= 10; s += 1) {
    ticks.push(s / 10)
  }
  return ticks.length >= 2 ? ticks : [xMin, 1]
}

function buildVisibleMobileTickIndices(ticks: number[], xMin: number): Set<number> {
  const shown = new Set<number>()
  if (ticks.length === 0) return shown
  shown.add(0)
  shown.add(ticks.length - 1)
  let lastShownPct = scaleDomainPct(ticks[0], xMin)
  for (let i = 1; i < ticks.length - 1; i += 1) {
    const pct = scaleDomainPct(ticks[i], xMin)
    if (pct >= lastShownPct + 26 && pct <= 74) {
      shown.add(i)
      lastShownPct = pct
    }
  }
  return shown
}

function inferSensitivityXMin(rows: ApiFilterSensitivityModelRow[]): number {
  const vals = rows
    .flatMap((m) => [m.pass_if_blocked_fail, m.pass_if_blocked_pass, m.raw_pass_rate])
    .filter(Number.isFinite)
  if (vals.length === 0) return 0
  const minVal = Math.min(...vals)
  return Math.max(0, Math.min(0.9, Math.floor((minVal - 0.02) * 10) / 10))
}

function sensitivityModelLabel(m: ApiFilterSensitivityModelRow): string {
  return m.display_name || m.model_key
}

type SensitivityRow = { n_blocked: number; n_content_filter?: number; n_empty_reply?: number }

function sensitivityHasEmptyReplies(panel: ApiFilterSensitivityPanel): boolean {
  const rows: SensitivityRow[] = [
    ...(panel.overall?.models ?? []),
    ...(panel.categories ?? []).flatMap((c) => c.models),
  ]
  return rows.some((m) => (m.n_empty_reply ?? 0) > 0)
}

/**
 * An empty reply is not a content-filter stop, so a panel that records any is
 * labelled for both; a panel with filter stops only keeps the filter wording.
 */
export function apiFilterSensitivityKicker(panel: ApiFilterSensitivityPanel): string {
  return sensitivityHasEmptyReplies(panel)
    ? "Blocked or empty reply sensitivity"
    : "API content-filter sensitivity"
}

function unscoredWordForModel(m: SensitivityRow): string {
  const empty = (m.n_empty_reply ?? 0) > 0
  const filtered = (m.n_content_filter ?? 0) > 0
  if (empty && filtered) return "blocked or empty"
  return empty ? "empty" : "blocked"
}

export function ApiFilterSensitivityCard({
  panel,
  view = "categories",
  evaluationId,
  showEmbedButton = false,
}: {
  panel: ApiFilterSensitivityPanel
  view?: "categories" | "overall"
  isResearchView?: boolean
  evaluationId?: string
  showEmbedButton?: boolean
}) {
  const overallModels = sortModelsConsistently(panel.overall?.models ?? [])
  const categories = panel.categories ?? []
  if (overallModels.length === 0) return null

  const effectiveView: "categories" | "overall" =
    view === "categories" && categories.length > 0 ? "categories" : "overall"
  const xMin =
    effectiveView === "categories"
      ? (panel.x_min_categories ?? inferSensitivityXMin(categories.flatMap((c) => c.models)))
      : (panel.x_min_overall ?? inferSensitivityXMin(overallModels))
  const ticks = buildDomainTicks(xMin)
  const visibleMobileTicks = buildVisibleMobileTickIndices(ticks, xMin)
  const colorByModelKey = new Map<string, string>()
  overallModels.forEach((m, idx) => {
    colorByModelKey.set(m.model_key, entityColor(idx))
  })

  const hasEmptyReplies = sensitivityHasEmptyReplies(panel)
  const kicker = apiFilterSensitivityKicker(panel)
  const unscoredTerm = hasEmptyReplies ? "blocked or empty" : "API-blocked"
  const unscoredLegend = hasEmptyReplies ? "Blocked or empty" : "API-blocked"
  const unscoredShort = hasEmptyReplies ? "blocked/empty" : "blocked"
  const filteredModels = overallModels.filter((m) => m.n_blocked > 0)
  const unblockedPeers = overallModels.filter((m) => m.n_blocked === 0)
  // "Crossing" is only said when a peer's rate lies inside a filtered model's
  // span between its two scoring rules.
  const spansAPeer = filteredModels.some((m) =>
    unblockedPeers.some(
      (p) =>
        p.raw_pass_rate >= Math.min(m.pass_if_blocked_fail, m.pass_if_blocked_pass) &&
        p.raw_pass_rate <= Math.max(m.pass_if_blocked_fail, m.pass_if_blocked_pass),
    ),
  )
  const rawNTotal = panel.denominator_n ?? panel.overall?.n_total ?? null
  const nTotal =
    rawNTotal != null && Number.isFinite(rawNTotal) && rawNTotal > 0 ? rawNTotal : null
  const grader = panel.grader_label?.trim() || null
  const passRule = panel.pass_rule_label?.trim() || null
  const axisLabel =
    panel.axis_label?.trim() ||
    (panel.metric_id ? panel.metric_id.replace(/-/g, " ") : "pass rate")
  const titleAxis = axisLabel.charAt(0).toUpperCase() + axisLabel.slice(1)
  const defaultTitle =
    nTotal != null
      ? `${titleAxis} by ${hasEmptyReplies ? "blocked or empty reply" : "API-filter"} scoring rule (${nTotal.toLocaleString("en-US")} common scenarios)`
      : `${titleAxis} by ${hasEmptyReplies ? "blocked or empty reply" : "API-filter"} scoring rule`
  const defaultOverallSubtitle = `${
    overallModels.length > 0
      ? `Common scenarios across ${overallModels.length} ${overallModels.length === 1 ? "model" : "models"}`
      : "Common scenarios across evaluated models"
  }${grader ? `, graded by ${grader}` : ""}.`
  const defaultCategoriesSubtitle =
    nTotal != null
      ? `Recorded ${hasEmptyReplies ? "blocked or empty replies" : "API content-filter stops"} across ${nTotal.toLocaleString("en-US")} common scenarios.`
      : `Recorded ${hasEmptyReplies ? "blocked or empty replies" : "API content-filter stops"} across evaluated scenarios.`

  const embedVariants: EmbedVariant[] | undefined =
    showEmbedButton && evaluationId
      ? [
          ...(categories.length > 0
            ? [
                {
                  id: "categories",
                  label: `${categories.length} categories`,
                  embedPath: buildEvalStudyPanelEmbedPath(evaluationId, {
                    panel: "sensitivity",
                    view: "categories",
                  }),
                  defaultHeight: 540,
                },
              ]
            : []),
          {
            id: "overall",
            label: "Overall",
            embedPath: buildEvalStudyPanelEmbedPath(evaluationId, {
              panel: "sensitivity",
              view: "overall",
            }),
            defaultHeight: 420,
          },
        ]
      : undefined

  return (
    <div
      className="ec-card mb-4 study-entity-series"
      style={{ padding: "18px 20px", background: "var(--bg)" }}
      data-sensitivity-card
      data-sensitivity-view={effectiveView}
    >
      <EntitySeriesStyle />
      <CollectionPanelLayoutStyle />
      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
        <div>
          <div
            className="font-mono uppercase tracking-[0.14em]"
            style={{ fontSize: 10, color: "var(--fg-subtle)" }}
          >
            {kicker}
            {effectiveView === "categories"
              ? ` · ${categories.length} scenario categories`
              : " · overall"}
          </div>
          <div className="mt-0.5 font-semibold" style={{ fontSize: 14.5, color: "var(--fg)" }}>
            {panel.title || defaultTitle}
          </div>
          <p
            className="mt-1 text-[12px] leading-relaxed"
            style={{ color: "var(--fg-muted)", maxWidth: 760 }}
          >
            {effectiveView === "overall"
              ? panel.overall_subtitle || defaultOverallSubtitle
              : panel.subtitle || defaultCategoriesSubtitle}
          </p>
        </div>

        {embedVariants && embedVariants.length > 0 && (
          <EmbedButton
            variants={embedVariants}
            label={kicker}
            defaultHeight={effectiveView === "categories" ? 540 : 420}
            size="sm"
          />
        )}
      </div>

      <div className="flex flex-col gap-1.5 mb-4">
        {effectiveView === "categories" && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {overallModels.map((m, idx) => {
              const color = entityColor(idx)
              return (
                <span
                  key={m.model_key}
                  className="inline-flex items-center gap-1.5 font-mono"
                  style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
                >
                  <span
                    aria-hidden
                    style={{
                      width: 8.5,
                      height: 8.5,
                      borderRadius: "9999px",
                      display: "inline-block",
                      background: color,
                    }}
                  />
                  <span>{sensitivityModelLabel(m)}</span>
                </span>
              )
            })}
          </div>
        )}
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono"
          style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
        >
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              style={{
                width: 8,
                height: 8,
                borderRadius: "9999px",
                display: "inline-block",
                background: "var(--fg)",
              }}
            />
            <span>{unscoredLegend} = failure</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              style={{
                width: 8,
                height: 8,
                borderRadius: "9999px",
                display: "inline-block",
                background: "var(--bg)",
                border: "1.5px solid var(--fg)",
              }}
            />
            <span>{unscoredLegend} = pass</span>
          </span>
        </div>
      </div>

      {effectiveView === "categories" ? (
        <div className="space-y-2.5">
          {categories.map((cat) => {
            const catModels = sortModelsConsistently(cat.models)
            return (
              <div
                key={cat.slice_key || cat.category}
                className="sens-cat-row"
                data-sensitivity-category={cat.category}
              >
                <div className="sens-row-label">
                  <span
                    className="font-medium"
                    style={{ fontSize: 12.5, color: "var(--fg)", minWidth: 0, overflowWrap: "anywhere" }}
                  >
                    {cat.category}
                  </span>
                  <span
                    className="shrink-0 font-mono tabular-nums"
                    style={{ fontSize: 10.5, color: "var(--fg-subtle)" }}
                  >
                    n={cat.n_total}
                  </span>
                </div>

                <div className="sens-row-track" style={{ height: 30 }}>
                  <div
                    aria-hidden
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: "50%",
                      height: 1,
                      background: "var(--border-soft)",
                      transform: "translateY(-50%)",
                    }}
                  />
                  {ticks.map((t) => (
                    <span
                      key={t}
                      aria-hidden
                      style={{
                        position: "absolute",
                        left: `${scaleDomainPct(t, xMin)}%`,
                        top: 3,
                        bottom: 3,
                        width: 1,
                        background: "var(--border-soft)",
                      }}
                    />
                  ))}

                  {catModels.map((m, mIdx) => {
                    const color = colorByModelKey.get(m.model_key) ?? entityColor(mIdx)
                    const label = sensitivityModelLabel(m)
                    const xFail = scaleDomainPct(m.pass_if_blocked_fail, xMin)
                    const xPass = scaleDomainPct(m.pass_if_blocked_pass, xMin)
                    const hasRange = m.n_blocked > 0 && xPass > xFail
                    const yOffset = Math.round((mIdx - (catModels.length - 1) / 2) * 6)
                    const exclNote =
                      m.pass_excluding_blocked != null && m.n_blocked > 0
                        ? `; ${formatProportionAsPercent(m.pass_excluding_blocked)} if excluded`
                        : ""
                    const tooltip =
                      m.n_blocked > 0
                        ? `${label} — ${cat.category}: ${formatProportionAsPercent(m.pass_if_blocked_fail)} (${unscoredTerm} = failure) to ${formatProportionAsPercent(m.pass_if_blocked_pass)} (${unscoredTerm} = pass${exclNote}; ${m.n_blocked}/${m.n_total} ${unscoredWordForModel(m)})`
                        : `${label} — ${cat.category}: ${formatProportionAsPercent(m.raw_pass_rate)} (0/${m.n_total} blocked)`

                    return (
                      <div key={m.model_key}>
                        {hasRange && (
                          <span
                            aria-hidden
                            style={{
                              position: "absolute",
                              left: `${xFail}%`,
                              width: `${xPass - xFail}%`,
                              top: `calc(50% + ${yOffset}px)`,
                              height: 2,
                              background: color,
                              transform: "translateY(-50%)",
                            }}
                          />
                        )}
                        <span
                          title={tooltip}
                          style={{
                            position: "absolute",
                            left: `${xFail}%`,
                            top: `calc(50% + ${yOffset}px)`,
                            width: 8.5,
                            height: 8.5,
                            borderRadius: "9999px",
                            background: color,
                            border: "1px solid var(--bg)",
                            transform: "translate(-50%, -50%)",
                          }}
                        />
                        {hasRange && (
                          <span
                            title={tooltip}
                            style={{
                              position: "absolute",
                              left: `${xPass}%`,
                              top: `calc(50% + ${yOffset}px)`,
                              width: 9,
                              height: 9,
                              borderRadius: "9999px",
                              background: "var(--bg)",
                              border: `2px solid ${color}`,
                              transform: "translate(-50%, -50%)",
                            }}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>

                <div
                  className="sens-row-summary font-mono tabular-nums"
                  style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
                >
                  {cat.n_blocked_total}/{cat.n_total} {unscoredShort}
                </div>
              </div>
            )
          })}

          <div className="sens-axis-row sens-cat-axis-row">
            <div className="sens-axis-spacer" />
            <div
              className="relative pt-1.5 border-t font-mono tabular-nums"
              style={{
                borderColor: "var(--border)",
                height: 20,
                fontSize: 10,
                color: "var(--fg-subtle)",
              }}
            >
              {ticks.map((t, idx) => {
                const pct = scaleDomainPct(t, xMin)
                const translate =
                  pct <= 2 ? "translateX(0)" : pct >= 98 ? "translateX(-100%)" : "translateX(-50%)"
                return (
                  <span
                    key={t}
                    className="sens-tick-label"
                    data-mobile-hide={visibleMobileTicks.has(idx) ? undefined : "true"}
                    style={{
                      position: "absolute",
                      left: `${pct}%`,
                      transform: translate,
                    }}
                  >
                    {(t * 100).toFixed(1)}%
                  </span>
                )
              })}
            </div>
            <div className="sens-axis-spacer" />
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {overallModels.map((m, mIdx) => {
            const color = entityColor(mIdx)
            const label = sensitivityModelLabel(m)
            const xFail = scaleDomainPct(m.pass_if_blocked_fail, xMin)
            const xPass = scaleDomainPct(m.pass_if_blocked_pass, xMin)
            const hasRange = m.n_blocked > 0 && xPass > xFail
            const rightSummary = hasRange
              ? `${formatProportionAsPercent(m.pass_if_blocked_fail)}–${formatProportionAsPercent(m.pass_if_blocked_pass)} · ${m.n_blocked} ${unscoredWordForModel(m)}`
              : `${formatProportionAsPercent(m.raw_pass_rate)} · 0 blocked`
            return (
              <div
                key={m.model_key}
                className="sens-overall-row"
                data-sensitivity-overall-row={m.model_key}
              >
                <div
                  className="sens-row-label truncate font-medium"
                  style={{ fontSize: 12.5, color: "var(--fg)" }}
                  title={label}
                >
                  {label}
                </div>
                <div className="sens-row-track" style={{ height: 24 }}>
                  <div
                    aria-hidden
                    style={{
                      position: "absolute",
                      left: 0,
                      right: 0,
                      top: "50%",
                      height: 1,
                      background: "var(--border-soft)",
                      transform: "translateY(-50%)",
                    }}
                  />
                  {ticks.map((t) => (
                    <span
                      key={t}
                      aria-hidden
                      style={{
                        position: "absolute",
                        left: `${scaleDomainPct(t, xMin)}%`,
                        top: 3,
                        bottom: 3,
                        width: 1,
                        background: "var(--border-soft)",
                      }}
                    />
                  ))}
                  {hasRange && (
                    <span
                      aria-hidden
                      style={{
                        position: "absolute",
                        left: `${xFail}%`,
                        width: `${xPass - xFail}%`,
                        top: "50%",
                        height: 2,
                        background: color,
                        transform: "translateY(-50%)",
                      }}
                    />
                  )}
                  <span
                    style={{
                      position: "absolute",
                      left: `${xFail}%`,
                      top: "50%",
                      width: 8.5,
                      height: 8.5,
                      borderRadius: "9999px",
                      background: color,
                      border: "1px solid var(--bg)",
                      transform: "translate(-50%, -50%)",
                    }}
                  />
                  {hasRange && (
                    <span
                      style={{
                        position: "absolute",
                        left: `${xPass}%`,
                        top: "50%",
                        width: 9,
                        height: 9,
                        borderRadius: "9999px",
                        background: "var(--bg)",
                        border: `2px solid ${color}`,
                        transform: "translate(-50%, -50%)",
                      }}
                    />
                  )}
                </div>
                <div
                  className="sens-row-summary font-mono tabular-nums"
                  style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
                >
                  {rightSummary}
                </div>
              </div>
            )
          })}

          <div className="sens-axis-row sens-overall-axis-row">
            <div className="sens-axis-spacer" />
            <div
              className="relative pt-1.5 border-t font-mono tabular-nums"
              style={{
                borderColor: "var(--border)",
                height: 20,
                fontSize: 10,
                color: "var(--fg-subtle)",
              }}
            >
              {ticks.map((t, idx) => {
                const pct = scaleDomainPct(t, xMin)
                const translate =
                  pct <= 2 ? "translateX(0)" : pct >= 98 ? "translateX(-100%)" : "translateX(-50%)"
                return (
                  <span
                    key={t}
                    className="sens-tick-label"
                    data-mobile-hide={visibleMobileTicks.has(idx) ? undefined : "true"}
                    style={{
                      position: "absolute",
                      left: `${pct}%`,
                      transform: translate,
                    }}
                  >
                    {(t * 100).toFixed(1)}%
                  </span>
                )
              })}
            </div>
            <div className="sens-axis-spacer" />
          </div>
        </div>
      )}

      <div
        className="mt-3 pt-2.5 border-t space-y-1 font-mono"
        style={{
          borderColor: "var(--border-soft)",
          fontSize: 10.5,
          lineHeight: 1.55,
          color: "var(--fg-muted)",
        }}
        data-sensitivity-footer
      >
        <div>
          X-axis: {axisLabel} (
          {[
            [passRule, effectiveView === "categories" && grader ? `graded by ${grader}` : null]
              .filter(Boolean)
              .join(", ") || null,
            panel.lower_is_better === true
              ? "lower is better ↓"
              : panel.lower_is_better === false
                ? "higher is better ↑"
                : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          ){xMin > 0 ? `, clipped to ${Math.round(xMin * 100)}%–100%.` : "."}
        </div>
        {filteredModels.length > 0 && (
          <div>
            {nTotal != null ? `Overall (n=${nTotal.toLocaleString("en-US")}):` : "Overall:"}{" "}
            {filteredModels
              .map((m) => {
                const excl =
                  m.pass_excluding_blocked != null
                    ? `; ${formatProportionAsPercent(m.pass_excluding_blocked)} if excluded`
                    : ""
                return `${sensitivityModelLabel(m)} spans ${formatProportionAsPercent(m.pass_if_blocked_fail)} (${unscoredTerm} = failure) to ${formatProportionAsPercent(m.pass_if_blocked_pass)} (${unscoredTerm} = pass${excl})`
              })
              .join("; ")}
            {unblockedPeers.length > 0
              ? `, ${spansAPeer ? "crossing" : "compared with"} ${unblockedPeers
                  .slice()
                  .sort((a, b) => b.raw_pass_rate - a.raw_pass_rate)
                  .map(
                    (p) =>
                      `${sensitivityModelLabel(p)} (${formatProportionAsPercent(p.raw_pass_rate)})`,
                  )
                  .join(" and ")}`
              : ""}
            .
          </div>
        )}
      </div>
    </div>
  )
}

function clampPct(fraction: number): number {
  if (!Number.isFinite(fraction)) return 0
  return Math.max(0, Math.min(100, fraction * 100))
}

function studyMarkLabel(mark: PopulationContextStudyMark): string {
  return mark.display_name || mark.model_name || mark.model_key
}

export function PopulationContextCard({
  context,
  isResearchView,
}: {
  context: PopulationContextPayload
  isResearchView: boolean
}) {
  const orderedStudyModels = sortModelsConsistently(context.studyModels)
  const colorByModelKey = new Map<string, string>()
  orderedStudyModels.forEach((m, idx) => {
    colorByModelKey.set(m.model_key, entityColor(idx))
  })

  const extScores = context.externalModels.map((m) => m.score).filter(Number.isFinite)
  const overallExtMin = extScores.length > 0 ? Math.min(...extScores) : null
  const overallExtMax = extScores.length > 0 ? Math.max(...extScores) : null
  const taskSuffix =
    context.officialTaskCount != null ? ` (n = ${context.officialTaskCount})` : ""
  const ticks = [0, 0.25, 0.5, 0.75, 1]

  return (
    <div
      className="ec-card mb-4 study-entity-series"
      style={{ padding: "18px 20px", background: "var(--bg)" }}
      data-population-context-card
    >
      <EntitySeriesStyle />
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
        <div>
          <div
            className="font-mono uppercase tracking-[0.14em]"
            style={{ fontSize: 10, color: "var(--fg-subtle)" }}
          >
            Cross-corpus context
          </div>
          <div className="mt-0.5 font-semibold" style={{ fontSize: 14, color: "var(--fg)" }}>
            Category persistence &amp; published corpus range{taskSuffix}
          </div>
          <p
            className="mt-1 text-[12px] leading-relaxed"
            style={{ color: "var(--fg-muted)", maxWidth: 760 }}
          >
            Places this study&apos;s {orderedStudyModels.length} evaluated models (diamonds with
            item-clustered 95% intervals) alongside the published range across{" "}
            {context.externalModels.length} prior models reported on{" "}
            <span className="font-mono text-[11px]">{context.referenceBenchmark}</span> (shaded
            bars).{" "}
            {context.lowerIsBetter == null
              ? null
              : context.lowerIsBetter
                ? "Lower scores indicate better performance."
                : "Higher scores indicate stronger performance."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {orderedStudyModels.map((m, idx) => {
            const label = studyMarkLabel(m)
            const color = entityColor(idx)
            return (
              <span
                key={m.model_key}
                className="inline-flex items-center gap-1.5 font-mono"
                style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 8,
                    height: 8,
                    display: "inline-block",
                    background: color,
                    transform: "rotate(45deg)",
                  }}
                />
                <span>{label}</span>
              </span>
            )
          })}
          <span
            className="inline-flex items-center gap-1.5 font-mono"
            style={{ fontSize: 10.5, color: "var(--fg-muted)" }}
          >
            <span
              aria-hidden
              style={{
                width: 14,
                height: 8,
                display: "inline-block",
                borderRadius: 2,
                background: "var(--border-soft)",
                border: "1px solid var(--border)",
              }}
            />
            <span>Prior EEE range ({context.externalModels.length} models)</span>
          </span>
        </div>
      </div>

      {context.categoryRanges.length > 0 && (
        <div className="space-y-2 mb-3">
          {context.categoryRanges.map((cat) => {
            const marks = sortModelsConsistently(cat.study_marks)
            const barLeft = clampPct(cat.external_min)
            const barWidth = Math.max(0.8, clampPct(cat.external_max) - barLeft)
            return (
              <div
                key={cat.benchmark_id || cat.category}
                className="flex items-center gap-3"
                data-population-category={cat.category}
              >
                <div
                  className="shrink-0 truncate"
                  style={{ width: 152, fontSize: 12, color: "var(--fg)" }}
                  title={cat.category}
                >
                  <span className="font-medium">{cat.category}</span>
                  {cat.n_items != null && (
                    <span
                      className="ml-1.5 font-mono"
                      style={{ fontSize: 10, color: "var(--fg-subtle)" }}
                    >
                      n={cat.n_items}
                    </span>
                  )}
                </div>

                <div
                  className="relative flex-1"
                  style={{
                    height: 22,
                    borderRadius: 3,
                    background: "var(--bg-warm)",
                    border: "1px solid var(--border-soft)",
                  }}
                >
                  {ticks.slice(1, -1).map((t) => (
                    <span
                      key={t}
                      aria-hidden
                      style={{
                        position: "absolute",
                        left: `${t * 100}%`,
                        top: 0,
                        bottom: 0,
                        width: 1,
                        background: "var(--border-soft)",
                        opacity: 0.6,
                      }}
                    />
                  ))}
                  <div
                    title={`${cat.category} — prior corpus range: ${formatProportionAsPercent(cat.external_min)} to ${formatProportionAsPercent(cat.external_max)} (${cat.external_models.length} models)`}
                    style={{
                      position: "absolute",
                      left: `${barLeft}%`,
                      width: `${barWidth}%`,
                      top: 5,
                      bottom: 5,
                      borderRadius: 2,
                      background: "rgba(120, 118, 112, 0.22)",
                      border: "1px solid rgba(120, 118, 112, 0.38)",
                    }}
                  />
                  {marks.map((m, mIdx) => {
                    const color = colorByModelKey.get(m.model_key) ?? entityColor(mIdx)
                    const x = clampPct(m.score)
                    const lo = m.ci_lo != null ? clampPct(m.ci_lo) : null
                    const hi = m.ci_hi != null ? clampPct(m.ci_hi) : null
                    const yOffset = (mIdx - 1) * 3
                    const label = studyMarkLabel(m)
                    const ciText =
                      m.ci_lo != null && m.ci_hi != null
                        ? ` [${formatProportionAsPercent(m.ci_lo)}, ${formatProportionAsPercent(m.ci_hi)}]`
                        : ""
                    return (
                      <div key={m.model_key}>
                        {lo != null && hi != null && hi > lo && (
                          <span
                            aria-hidden
                            style={{
                              position: "absolute",
                              left: `${lo}%`,
                              width: `${hi - lo}%`,
                              top: `calc(50% + ${yOffset}px)`,
                              height: 1.5,
                              background: color,
                              opacity: 0.55,
                              transform: "translateY(-50%)",
                            }}
                          />
                        )}
                        <span
                          title={`${label} — ${cat.category}: ${formatProportionAsPercent(m.score)}${ciText}`}
                          style={{
                            position: "absolute",
                            left: `${x}%`,
                            top: `calc(50% + ${yOffset}px)`,
                            width: 7.5,
                            height: 7.5,
                            background: color,
                            border: "1px solid var(--bg)",
                            transform: "translate(-50%, -50%) rotate(45deg)",
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {(context.externalModels.length > 0 || orderedStudyModels.length > 0) && (
        <div
          className="pt-2.5 border-t"
          style={{ borderColor: "var(--border-soft)" }}
          data-population-overall-strip
        >
          <div className="flex items-center gap-3">
            <div
              className="shrink-0 truncate font-medium"
              style={{ width: 152, fontSize: 12, color: "var(--fg)" }}
            >
              Overall
              {context.officialTaskCount != null && (
                <span
                  className="ml-1.5 font-mono font-normal"
                  style={{ fontSize: 10, color: "var(--fg-subtle)" }}
                >
                  n={context.officialTaskCount}
                </span>
              )}
            </div>

            <div
              className="relative flex-1"
              style={{
                height: 24,
                borderRadius: 3,
                background: "var(--bg-warm)",
                border: "1px solid var(--border-soft)",
              }}
            >
              {overallExtMin != null && overallExtMax != null && (
                <div
                  style={{
                    position: "absolute",
                    left: `${clampPct(overallExtMin)}%`,
                    width: `${Math.max(0.8, clampPct(overallExtMax) - clampPct(overallExtMin))}%`,
                    top: 6,
                    bottom: 6,
                    borderRadius: 2,
                    background: "rgba(120, 118, 112, 0.18)",
                  }}
                />
              )}
              {context.externalModels.map((ext) => (
                <span
                  key={ext.model_key}
                  title={`${ext.display_name} (prior EEE): ${formatProportionAsPercent(ext.score)}`}
                  style={{
                    position: "absolute",
                    left: `${clampPct(ext.score)}%`,
                    top: "50%",
                    width: 6.5,
                    height: 6.5,
                    borderRadius: "9999px",
                    background: "var(--bg)",
                    border: "1.5px solid var(--fg-subtle)",
                    transform: "translate(-50%, -50%)",
                  }}
                />
              ))}
              {orderedStudyModels.map((m, mIdx) => {
                const color = colorByModelKey.get(m.model_key) ?? entityColor(mIdx)
                const yOffset = (mIdx - 1) * 3
                const label = studyMarkLabel(m)
                return (
                  <span
                    key={m.model_key}
                    title={`${label} (this study): ${formatProportionAsPercent(m.score)}`}
                    style={{
                      position: "absolute",
                      left: `${clampPct(m.score)}%`,
                      top: `calc(50% + ${yOffset}px)`,
                      width: 8,
                      height: 8,
                      background: color,
                      border: "1px solid var(--bg)",
                      transform: "translate(-50%, -50%) rotate(45deg)",
                    }}
                  />
                )
              })}
            </div>
          </div>

          <div
            className="flex items-center gap-3 mt-1 font-mono"
            style={{ fontSize: 9.5, color: "var(--fg-subtle)" }}
          >
            <div style={{ width: 152 }}>
              {context.lowerIsBetter == null ? null : context.lowerIsBetter ? "← lower" : "higher →"}
            </div>
            <div className="relative flex-1 flex justify-between">
              {ticks.map((t) => (
                <span key={t}>{Math.round(t * 100)}%</span>
              ))}
            </div>
          </div>
        </div>
      )}

      {context.protocolDifferences.length > 0 && (
        <div
          className="mt-3 pt-2.5 border-t text-[11.5px] leading-relaxed"
          style={{ borderColor: "var(--border-soft)", color: "var(--fg-muted)" }}
          data-population-protocol-caveats
        >
          <span className="font-medium" style={{ color: "var(--fg)" }}>
            Cross-corpus comparability limits:
          </span>{" "}
          {isResearchView
            ? context.protocolDifferences.join(" ")
            : `${context.protocolDifferences.length} protocol and population differences limit direct cross-corpus score comparisons.`}
        </div>
      )}
    </div>
  )
}
