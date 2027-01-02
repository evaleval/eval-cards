"use client"

import "./detail-redesign.css"

import { LabLogo } from "@/components/lab-logo"
import { useAudienceMode } from "@/components/audience-mode-provider"
import { AutoBenchmarkCardsInfo } from "@/components/auto-benchmarkcards-info"
import { Fragment, useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { BenchmarkSignalsStrip } from "@/components/signals/benchmark-signals-strip"
import { SignalsRowBadges } from "@/components/signals/signals-row-badges"
import { VerifiedBadge } from "@/components/signals/verified-badge"
import { getCompletenessPopulatedCount } from "@/components/signals/signal-utils"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import {
  ApiFilterSensitivityCard,
  OutcomeBreakdownPlot,
  PopulationContextCard,
} from "@/components/collection-panels"
import { ParamRangePicker } from "@/components/param-range-picker"
import {
  ALL_DEVELOPERS_PARAM,
  allDevelopersFromUrl,
  isOfficialDeveloper,
} from "@/lib/known-developers"
import { jointEvaluatorParts, resolveOrgLogoSrc } from "@/lib/evaluator-logo"
import { stripDeveloperPrefix } from "@/lib/model-variant-parser"
import { formatSubtaskSliceLabel } from "@/lib/split-names"
import {
  EmbedButton,
  buildEvalChartEmbedVariants,
  buildEvalSignalsEmbedPath,
  type EmbedVariant,
} from "@/components/embed-button"
import { RawDataButton } from "@/components/raw-data-button"
import type { TradeoffMetaPayload } from "@/lib/tradeoff-data"
import { SCALE_HARMONIZED_MARK, scaleHarmonizedTitle } from "@/lib/merged-adapter"
import {
  PARAM_RANGE_MAX_INDEX,
  paramStepToNumeric,
  parseParamsBillionsFromText,
  parseParamsBillionsFromModelName,
} from "@/lib/param-range"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { cn, formatDateISO, routeIdFromModelId, routeIdToPath } from "@/lib/utils"
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react"
import type { BenchmarkCard, SourceData } from "@/lib/benchmark-schema"
import { tagLabel } from "@/lib/benchmark-schema"
import { formatScaleBounds, resolveMetricScale } from "@/lib/metric-scales"
import {
  aggregateComponentLabel,
  aggregateComponentSourceLabel,
  groupByHeadlineModel,
  isAssistedResult,
  isHeadlineResult,
  judgeCellSummary,
  judgeConditionSummary,
  modelGroupKey,
  namesAggregateComponentModels,
  observationKey,
  primaryMetricColumnKey,
  scoreSortBaseDirection,
  scoreStandings,
  summariseScoreSpread,
} from "@/lib/eval-processing"
import type {
  BenchmarkEvalSummary,
  MergedBenchmarkSummary,
  ModelResultForBenchmark,
} from "@/lib/eval-processing"
import { BenchmarkGlanceBand, type GlanceMetricSwitcher, useBenchmarkDisplayName } from "@/components/glance"
import {
  combineLabel,
  combineScores,
  DEFAULT_SOURCE_COMBINE,
  effectiveCombine,
  isOnCanonicalScale,
  SOURCE_COMBINE_OPTIONS,
  type SourceCombine,
} from "@/lib/source-combine"
import {
  chooseProtocolColumns,
  compareProtocolRows,
  compareProtocolTuples,
  declaredAxisKeys,
  declaredKeysOf,
  formatProtocolValue,
  protocolFilterOptions,
  protocolValueId,
  protocolValueTitle,
  hasProtocolPointRow,
  isStudyProtocolRow,
  keepsPublishedLayout,
  parseProtocolCondition,
  protocolColumnsForRow,
  readProtocolAxis,
  resolveCollectionCautionBanner,
  statedRunConditionColumns,
  summariseProtocolReadings,
  unionProtocolAxes,
  type ProtocolAxisReading,
  type ProtocolColumn,
  type ScaffoldContextPayload,
  scaffoldContextMatchesMetric,
} from "@/lib/collections"
import {
  extractCellScoreMetadata,
  formatMetricScore,
  formatPopulationSubline,
  formatUncertaintySubline,
  columnShowsAsPercent,
  isProportionUnit,
  scoreRangeLabel,
  scoresAreFractions,
} from "@/lib/score-format"
import { useProtocolFilters } from "@/lib/use-protocol-filters"
import {
  ProtocolFilters,
  ProtocolNarrowItems,
  ProtocolNarrowRanges,
  ProtocolSortButton,
  ProtocolValueText,
  protocolHeaderTitle,
} from "@/components/protocol-axis-fields"
import { isRecognizedEvaluator, type OrgMetaMap } from "@/lib/evaluators"
import { EvaluatorName, useKnownEvaluator, useOrgMetadata } from "@/components/org-metadata-provider"
import type { ComparisonIndex, EvalHierarchy } from "@/lib/backend-artifacts"
import type { HierarchyEvalLocation } from "@/lib/hierarchy-lookup"
import { PolicyOverview } from "@/components/policy-overview"
import { BenchmarkAuditsPanel } from "@/components/benchmark-audits"
import { getKnownIssues, type KnownIssue } from "@/lib/known-issues"
import { ApplesToApplesBanner } from "@/components/apples-to-apples-banner"
import { ComparabilityPanel } from "@/components/signals/comparability-panel"
import { OpennessFilter } from "@/components/openness-filter"
import {
  MetricFilterBar,
  type MetricFilterBarProps,
  type MetricFilterItem,
} from "@/components/metric-filter-control"
import {
  buildEvalMetricFilterOptions,
  computeMetricStandings,
  replaceUrlQueryParam,
} from "@/lib/metric-selection"
import {
  MODEL_OPENNESS_ORDER,
  matchesOpenness,
  modelOpenness,
  type ModelOpenness,
} from "@/lib/model-openness"

const EVAL_SOURCE_LOGO_ALIASES: Readonly<Record<string, string>> = {
  "open llm leaderboard": "Hugging Face",
  "open llm leaderboard v2": "Hugging Face",
  "hfopenllm-v2": "Hugging Face",
  helm: "Stanford CRFM",
  "helm capabilities": "Stanford CRFM",
  "helm lite": "Stanford CRFM",
  seal: "Scale",
  "seal leaderboards": "Scale",
  "chatbot arena": "LMSYS",
  "berkeley function calling leaderboard": "UC Berkeley",
  bfcl: "UC Berkeley",
}

function resolveEvalSourceLogoSrc(
  name: string | null | undefined,
  orgMeta?: OrgMetaMap,
  fallback?: string | null,
): string | null {
  const tryOne = (raw: string | null | undefined): string | null => {
    const cleaned = raw?.trim()
    if (!cleaned) return null
    const direct = resolveOrgLogoSrc(cleaned, orgMeta)
    if (direct) return direct
    const alias = EVAL_SOURCE_LOGO_ALIASES[cleaned.toLowerCase().replace(/\s+/g, " ")]
    if (alias) return resolveOrgLogoSrc(alias, orgMeta)
    return null
  }
  return tryOne(name) ?? tryOne(fallback)
}

function EvalSourceLogo({ src, size = 14 }: { src: string | null | undefined; size?: number }) {
  if (!src) return null
  if (src.endsWith("/huggingface.svg")) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="src-logo-raw"
        loading="lazy"
        aria-hidden
      />
    )
  }
  const inner = Math.max(9, Math.round(size * 0.78))
  return (
    <span className="src-logo-plate" style={{ width: size, height: size }} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={inner} height={inner} loading="lazy" />
    </span>
  )
}

function DeferredPanelSkeleton({ label }: { label: string }) {
  return (
    <div
      className="rounded-sm border p-5 font-mono text-xs"
      style={{
        background: "var(--bg-warm)",
        borderColor: "var(--border-soft)",
        color: "var(--fg-muted)",
      }}
    >
      {label}
    </div>
  )
}

const TradeoffScatterChart = dynamic(
  () =>
    import("@/components/charts/tradeoff-scatter-chart").then(
      (mod) => mod.TradeoffScatterChart,
    ),
  {
    ssr: false,
    loading: () => (
      <div
        className="py-8 text-center font-mono text-xs"
        style={{ color: "var(--fg-muted)" }}
      >
        Loading tradeoff chart…
      </div>
    ),
  },
)

const CollectionTrajectories = dynamic(
  () =>
    import("@/components/collection-trajectories").then(
      (mod) => mod.CollectionTrajectories,
    ),
  {
    ssr: false,
    loading: () => <DeferredPanelSkeleton label="Loading trajectory panels…" />,
  },
)

const ResearcherReproducibilityCard = dynamic(
  () =>
    import("@/components/researcher-reproducibility-card").then(
      (mod) => mod.ResearcherReproducibilityCard,
    ),
  {
    ssr: false,
    loading: () => <DeferredPanelSkeleton label="Loading reproducibility details…" />,
  },
)

const BenchmarkCardPanel = dynamic(
  () =>
    import("@/components/benchmark-card-panel").then(
      (mod) => mod.BenchmarkCardPanel,
    ),
  {
    ssr: false,
    loading: () => <DeferredPanelSkeleton label="Loading benchmark card…" />,
  },
)

const FlagScoreButton = dynamic(
  () =>
    import("@/components/flag-score-button").then((mod) => mod.FlagScoreButton),
  { ssr: false },
)

const ScoreDistribution = dynamic(
  () =>
    import("@/components/score-distribution").then(
      (mod) => mod.ScoreDistribution,
    ),
  { ssr: false },
)

const SplitBreakdown = dynamic(
  () => import("@/components/split-breakdown").then((mod) => mod.SplitBreakdown),
  {
    ssr: false,
    loading: () => <DeferredPanelSkeleton label="Loading benchmark splits…" />,
  },
)

/** Module-level lazy cache for `/api/tradeoff-meta` so switching to the Tradeoff
 *  tab fetches once per browser session and costs zero bytes until opened. */
let tradeoffMetaPromise: Promise<TradeoffMetaPayload | null> | null = null
let tradeoffMetaResolved: TradeoffMetaPayload | null | undefined = undefined

function fetchTradeoffMetaLazy(): Promise<TradeoffMetaPayload | null> {
  if (tradeoffMetaResolved !== undefined) {
    return Promise.resolve(tradeoffMetaResolved)
  }
  if (!tradeoffMetaPromise) {
    tradeoffMetaPromise = fetch("/api/tradeoff-meta")
      .then((res) => {
        if (!res.ok) throw new Error(`/api/tradeoff-meta: HTTP ${res.status}`)
        return res.json() as Promise<TradeoffMetaPayload>
      })
      .then((data) => {
        tradeoffMetaResolved = data
        return data
      })
      .catch(() => {
        tradeoffMetaPromise = null
        return null
      })
  }
  return tradeoffMetaPromise
}

function normalizeDescriptionForDedup(value: string | null | undefined): string {
  if (!value) return ""
  return value.toLowerCase().replace(/\s+/g, " ").replace(/[….\s]+$/g, "").trim()
}

function normalizeEvalIdentifier(value: string | null | undefined): string {
  if (!value) return ""
  return value.toLowerCase().trim().replace(/[\s_\-/]+/g, "")
}

const TRIVIAL_METRIC_LABELS = new Set([
  "score",
  "accuracy",
  "acc",
  "exact match",
  "em",
  "pass@1",
  "f1",
  "bleu",
  "rouge",
  "not specified",
  "average",
  "mean",
  "overall",
])

/**
 * Extract a crisp 1–2 sentence benchmark description suitable for the masthead.
 * Rejects trivial metric labels ("Score", "Accuracy") and verbatim repeats of the
 * benchmark's own title.
 *
 * ALWAYS keeps complete full sentences — takes sentence 1 intact and appends
 * sentence 2 only when the combined length stays within `maxTwoSentenceChars`.
 * Never chops mid-sentence with an ellipsis.
 */
export function extractCrispDescription(
  raw: string | null | undefined,
  titleToAvoid?: string | null,
  maxSentences = 2,
  maxTwoSentenceChars = 280,
): { short: string; full: string } | null {
  if (!raw) return null
  const full = raw.replace(/\s+/g, " ").trim()
  if (!full) return null
  const lower = full.toLowerCase()
  if (TRIVIAL_METRIC_LABELS.has(lower)) return null
  // Drop redundant merged boilerplate ("Accuracy — merged across 2 sources")
  if (/—\s*merged across\s+\d+\s+sources?/i.test(full)) return null
  if (titleToAvoid && normalizeEvalIdentifier(full) === normalizeEvalIdentifier(titleToAvoid)) {
    return null
  }
  // Ignore ultra-short 1–2 word codes without punctuation (e.g. "Pass@1", "ROUGE-L")
  if (full.split(/\s+/).length < 4 && !/[.!?]/.test(full)) return null

  // Split into complete sentences conservatively (preserving decimals/abbreviations)
  const sentences = full
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'(])/)
    .map((s) => s.trim())
    .filter(Boolean)

  if (sentences.length === 0) return { short: full, full }

  // Always keep the entire first sentence intact — never chop mid-sentence!
  let short = sentences[0]
  for (let i = 1; i < Math.min(sentences.length, maxSentences); i++) {
    const candidate = `${short} ${sentences[i]}`
    if (candidate.length <= maxTwoSentenceChars) {
      short = candidate
    } else {
      break
    }
  }
  return { short, full }
}

interface SplitOption {
  id: string
  label: string
}

interface SplitConfig {
  options: SplitOption[]
  activeId: string
  onChange: (id: string) => void
  /** Picker label, e.g. "Split" or "Slice". */
  label?: string
}

interface EvalDetailProps {
  summary: BenchmarkEvalSummary
  /**
   * Builds the cross-source context from other sources' measurements of
   * the same (model, benchmark) — the same strip the curated study
   * sidecar drives, for the ~250 benchmarks that have more than one
   * source but no sidecar entry.
   *
   * A function rather than a payload because the payload costs a large
   * download: its presence is what offers the view, and it runs only when
   * the reader opens it. Resolving to null means nothing comparable came
   * back, which is an answer, not a failure. Omitted where a curated
   * payload already exists, and ignored on a merged page.
   */
  crossSourceContextLoader?: (signal: AbortSignal) => Promise<ScaffoldContextPayload | null>
  hierarchyLocation?: HierarchyEvalLocation | null
  /** Full eval hierarchy — used by the signals strip to find sibling
   *  appearances of the same canonical benchmark across other suites. */
  evalHierarchy?: EvalHierarchy | null
  /** Per-(eval, metric) leaderboard data — used to fetch sibling scores
   *  for cross-suite comparability. */
  comparisonIndex?: ComparisonIndex | null
  /**
   * Drives the leaderboard section when a split is selected. Defaults to
   * `summary` when omitted, preserving the single-summary behaviour.
   */
  activeSummary?: BenchmarkEvalSummary
  splitConfig?: SplitConfig
  /** Rows for which this returns true get a warm background tint. Used by
   *  the merged page for the ?source= pre-highlight. */
  rowHighlight?: (modelResult: ModelResultForBenchmark) => boolean
  /** Merged pages only: link target for "view the study's per-setting
   *  analysis" inside the study-protocol banner. The merged page has no
   *  per-source evaluation_id in scope here, so MergedBenchmarkView
   *  passes the resolved per-source href down. */
  studySourceHref?: string
  /** Merged pages only: the per-source page that lists every protocol
   *  point, for the note under the protocol filters. */
  protocolPointsHref?: string
  /** Merged pages only: notes about how rows were put on one scale,
   *  shown directly above the leaderboard table. */
  leaderboardNotes?: string[]
  /** Selected metric id / column key from `?metric=` on per-source pages. */
  selectedMetricId?: string | null
  /** Syncs metric selection back to the URL query string. */
  onSelectMetric?: (nextMetricId: string | null) => void
  /** Merged benchmark pages pass their server-side metric options here so they
   *  share the exact same Leaderboard MetricFilterBar slot as per-source pages. */
  metricBarOverride?: MetricFilterBarProps
  /** Merged pages only: every source pooled on this page, for the source
   *  selector above the leaderboard. Its presence is what offers the
   *  selector and the combine control. */
  mergedSources?: Array<{ slug: string; name: string; models: number; href?: string }>
  /** Merged pages only: the source set (empty = all) and combine rule,
   *  owned by the page so they live in the URL. Without them the table
   *  keeps its own state, starting from the default. */
  sourceSelection?: string[]
  onSourceSelectionChange?: (next: string[]) => void
  sourceCombine?: SourceCombine
  onSourceCombineChange?: (next: SourceCombine) => void
  /** Merged pages only: raw MergedBenchmarkSummary so RawDataButton can
   *  surface every direct EEE JSON link (including slice context and any
   *  observations omitted from the converted leaderboard pool). */
  mergedSummary?: MergedBenchmarkSummary | null
}

/** One model's folded leaderboard row: the run it reports, and every
 *  run listed beneath it. */
interface LeaderboardFold {
  key: string
  /** The headline run's standing, assigned once on the readings. A fold
   *  never carries a rank of its own. */
  rank: number
  /** The pipeline's designated reading for this model: the row whose
   *  score, standing and metadata the folded row shows. The producer
   *  picks it (best non-assisted arm, or the preferred judge panel). */
  headlineRow: LeaderboardRow
  /** Every run of this model the fold stands for, headline included. */
  members: LeaderboardRow[]
  /** The headline run's score: the number the row reports. */
  score: number
  normalizedScore: number
  /** How many UNASSISTED runs the range below spans. */
  runCount: number
  minScore: number
  maxScore: number
  assistedCount: number
  /** Set on a merged page's combined row: the row's score is a statistic
   *  over this many sources' readings, not one source's number. */
  combined?: { mode: SourceCombine; sources: number }
  /** Set on a merged page's combined model row: the model's readings
   *  combined per run condition, best first. The row reports the first;
   *  `members` holds every reading of the model. */
  pools?: LeaderboardFold[]
}

interface LeaderboardRow {
  key: string
  rank: number
  modelResult: ModelResultForBenchmark
  normalizedScore: number
  /** "judged by <model>" / "mean of N judges" for a row whose
   *  source disclosed its LLM judges; null for ordinary rows. */
  judgeLabel: string | null
  /** Hover text for the judge label: the panel's members on a multi-judge
   *  row, and on a single-judge row the judge's raw canonical id — two
   *  dated variants that folded into one survivor share a display name,
   *  so the id is the only thing telling those rows apart. */
  judgeTooltip?: string
}

type LeaderboardMetric = NonNullable<BenchmarkEvalSummary["leaderboard_metrics"]>[number]
type LeaderboardMatrixRow = NonNullable<BenchmarkEvalSummary["leaderboard_rows"]>[number]

/**
 * Pick a representative row-level annotation for the matrix view.
 *
 * Reproducibility and provenance are typically constant across all metrics for
 * a given (model, benchmark) pair, so rendering them in every cell is just
 * noise. This helper grabs the first non-null annotation across visible metrics
 * and returns it for the row-level badge strip.
 */
function getRowLevelAnnotations(
  row: LeaderboardMatrixRow,
  visibleMetrics: LeaderboardMetric[]
) {
  const annotationsByMetric = row.annotations_by_metric
  if (!annotationsByMetric) {
    return null
  }

  for (const metric of visibleMetrics) {
    const annotations = annotationsByMetric[metric.column_key]
    if (annotations) {
      return annotations
    }
  }

  return null
}

/**
 * Compact dropdown shown above the leaderboard when an eval has multiple
 * splits (separate eval IDs that share a benchmark) or slices (subtasks within
 * one eval). Lives below the apples-to-apples banner so the hero/cards stay
 * stable while the leaderboard data swaps.
 */
function SplitPicker({
  config,
  className,
}: {
  config: {
    options: { id: string; label: string }[]
    activeId: string
    onChange: (id: string) => void
    label?: string
  }
  className?: string
}) {
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <span
        className="font-mono uppercase tracking-[0.14em] shrink-0"
        style={{ fontSize: 10, color: "var(--fg-subtle)" }}
      >
        {config.label ?? "Split"}
      </span>
      <select
        className="ec-select"
        value={config.activeId}
        onChange={(event) => config.onChange(event.target.value)}
      >
        {config.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

const SLICE_PILL_THRESHOLD = 5

interface SliceTab {
  key: string
  label: string
}

/**
 * Slice picker that adapts to slice count.
 *
 * - <= SLICE_PILL_THRESHOLD: render every slice as a pill (current familiar UX).
 * - > SLICE_PILL_THRESHOLD: render "All slices" + currently-selected pill +
 *   a "Browse N slices" button that opens a searchable dialog. Hundreds of
 *   slices (e.g. AIRBench's 374) fit cleanly.
 */
function SliceSelector({
  activeSliceTab,
  onChange,
  tabs,
}: {
  activeSliceTab: string
  onChange: (key: string) => void
  tabs: SliceTab[]
}) {
  const [browserOpen, setBrowserOpen] = useState(false)
  const [search, setSearch] = useState("")

  const useBrowser = tabs.length > SLICE_PILL_THRESHOLD
  const activeTab = tabs.find((tab) => tab.key === activeSliceTab)

  const filteredTabs = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return tabs
    return tabs.filter((tab) => tab.label.toLowerCase().includes(query))
  }, [search, tabs])

  if (!useBrowser) {
    return (
      <div>
        <div className="kicker mb-2">Benchmark slices</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`ec-pill${activeSliceTab === "all" ? " on" : ""}`}
            onClick={() => onChange("all")}
          >
            All slices
          </button>
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={`ec-pill${activeSliceTab === tab.key ? " on" : ""}`}
              onClick={() => onChange(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="kicker">Benchmark slices</div>
        <span className="kicker">{tabs.length} total</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={`ec-pill${activeSliceTab === "all" ? " on" : ""}`}
          onClick={() => onChange("all")}
        >
          All slices
        </button>
        {activeTab && (
          <button
            type="button"
            className="ec-pill on max-w-[18rem] truncate"
            onClick={() => onChange("all")}
            title={`Active: ${activeTab.label}. Click to clear.`}
          >
            {activeTab.label}
            <X className="ml-1.5 inline-block h-3 w-3 shrink-0" />
          </button>
        )}
        <button
          type="button"
          className="ec-pill"
          onClick={() => setBrowserOpen(true)}
        >
          <Search className="mr-1.5 inline-block h-3 w-3" />
          {activeTab ? "Change slice" : `Browse ${tabs.length} slices`}
        </button>
      </div>

      <Dialog
        open={browserOpen}
        onOpenChange={(open) => {
          setBrowserOpen(open)
          if (!open) setSearch("")
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Browse benchmark slices</DialogTitle>
            <DialogDescription>
              {tabs.length} slices in this benchmark. Pick one to filter the leaderboard,
              or close to keep showing all slices.
            </DialogDescription>
          </DialogHeader>

          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search slices..."
            autoFocus
          />

          <div className="max-h-[60vh] overflow-y-auto border" style={{ borderRadius: 0 }}>
            <button
              type="button"
              onClick={() => {
                onChange("all")
                setBrowserOpen(false)
              }}
              className={cn(
                "flex w-full items-center justify-between border-b px-4 py-2.5 text-left text-sm transition-colors hover:bg-muted/40",
                activeSliceTab === "all" && "bg-muted/40 font-semibold"
              )}
            >
              <span>All slices (no filter)</span>
              {activeSliceTab === "all" && <span className="text-xs text-muted-foreground">selected</span>}
            </button>
            {filteredTabs.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-muted-foreground">
                No slices match "{search}".
              </div>
            ) : (
              filteredTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    onChange(tab.key)
                    setBrowserOpen(false)
                  }}
                  className={cn(
                    "flex w-full items-center justify-between border-b px-4 py-2 text-left text-sm transition-colors hover:bg-muted/40 last:border-b-0",
                    activeSliceTab === tab.key && "bg-muted/40 font-semibold"
                  )}
                >
                  <span className="min-w-0 truncate pr-2">{tab.label}</span>
                  {activeSliceTab === tab.key && (
                    <span className="shrink-0 text-xs text-muted-foreground">selected</span>
                  )}
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export const SPARSE_PROTOCOL_COLUMN_THRESHOLD = 0.15

export interface AdditionalDetailItem {
  key: string
  label: string
  value: string
  title: string
}

/**
 * Collect non-empty `Label: value` items for the combined "Additional details"
 * leaderboard cell from collapsed sparse protocol columns.
 */
export function buildAdditionalDetailsItems(
  columns: readonly ProtocolColumn[],
  readForColumn: (column: ProtocolColumn) => { text: string; title?: string } | null,
): AdditionalDetailItem[] {
  const items: AdditionalDetailItem[] = []
  for (const column of columns) {
    const res = readForColumn(column)
    if (!res || !res.text) continue
    items.push({
      key: column.key,
      label: column.label,
      value: res.text,
      title: res.title ?? `${column.label}: ${res.text}`,
    })
  }
  return items
}

/**
 * Split optional protocol columns into:
 * - `visible`: well-populated columns (>=15% fill and >=2 rows on multi-row tables),
 *   columns with an active filter/sort, or tiny dedicated per-source unreported budgets.
 * - `sparse`: partially-populated columns (0% < fill < 15%, or 1 populated row on >=4-row
 *   tables). When >=2 sparse columns exist and are collapsed, they combine into one
 *   "Additional details" column; users can still expand them into separate columns.
 * - `empty`: 0%-populated columns, excluded from both "Additional details" and the table.
 */
export function partitionSparseProtocolColumns(
  columns: readonly ProtocolColumn[],
  rows: readonly { modelResult: ModelResultForBenchmark }[],
  readAxis: (result: ModelResultForBenchmark, column: ProtocolColumn) => ProtocolAxisReading,
  opts: {
    isMergedView?: boolean
    alwaysVisibleKeys?: ReadonlySet<string>
  } = {},
): {
  visible: ProtocolColumn[]
  sparse: ProtocolColumn[]
  empty: ProtocolColumn[]
} {
  const total = rows.length
  if (total === 0 || columns.length === 0) {
    return { visible: [...columns], sparse: [], empty: [] }
  }
  const visible: ProtocolColumn[] = []
  const sparse: ProtocolColumn[] = []
  const empty: ProtocolColumn[] = []
  for (const col of columns) {
    if (opts.alwaysVisibleKeys?.has(col.key)) {
      visible.push(col)
      continue
    }
    let nonEmpty = 0
    let notApplicable = 0
    for (const r of rows) {
      const reading = readAxis(r.modelResult, col)
      if (reading.state === "value") nonEmpty += 1
      else if (reading.state === "not_applicable") notApplicable += 1
    }
    const fillRatio = nonEmpty / total
    const isDedicatedUnreportedBudget =
      !opts.isMergedView && total < 10 && nonEmpty === 0 && notApplicable === 0
    if (nonEmpty === 0 && !isDedicatedUnreportedBudget) {
      empty.push(col)
      continue
    }
    const isTooFewRows = total >= 4 && nonEmpty < 2
    const isSparse =
      !isDedicatedUnreportedBudget &&
      (fillRatio < SPARSE_PROTOCOL_COLUMN_THRESHOLD || isTooFewRows)
    if (isSparse) {
      sparse.push(col)
    } else {
      visible.push(col)
    }
  }
  return { visible, sparse, empty }
}

function getParamsBillionsFromModelInfo(modelInfo: ModelResultForBenchmark["model_info"]) {
  const additionalDetails = modelInfo.additional_details
  const rawParamsBillions =
    additionalDetails?.params_billions ??
    additionalDetails?.parameter_count ??
    additionalDetails?.num_parameters ??
    additionalDetails?.params

  if (typeof rawParamsBillions === "number") {
    return rawParamsBillions
  }

  if (typeof rawParamsBillions === "string") {
    const parsed = parseParamsBillionsFromText(rawParamsBillions)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  if (typeof modelInfo.parameter_count === "string") {
    const parsed = parseParamsBillionsFromText(modelInfo.parameter_count)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }

  return parseParamsBillionsFromModelName(modelInfo.name)
}

function getParamsBillions(modelResult: ModelResultForBenchmark) {
  return getParamsBillionsFromModelInfo(modelResult.model_info)
}

function formatMetadataValue(value: unknown): string {
  if (value == null) {
    return "N/A"
  }

  if (typeof value === "string") {
    return value
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value.toLocaleString() : String(value)
  }

  if (typeof value === "boolean") {
    return value ? "true" : "false"
  }

  if (Array.isArray(value)) {
    return value.map((item) => formatMetadataValue(item)).join(", ")
  }

  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

// Re-exported as `formatDate` so the existing call sites in this file
// keep working — the component code reads "formatDate" everywhere. The
// shared YYYY-MM-DD implementation lives in `lib/utils` so model-page
// and other surfaces format identically.
const formatDate = formatDateISO

function formatRawScoreAs(
  score: number | null | undefined,
  unit: string | undefined,
  proportionAsPercent: boolean,
) {
  if (score == null || !Number.isFinite(score)) return "—"
  if (proportionAsPercent && isProportionUnit(unit)) {
    return formatMetricScore(score, unit)
  }
  const suffix = unit ? ` ${unit}` : ""
  return `${score.toFixed(2)}${suffix}`
}

function formatProtocolArmLabel(raw: string | null | undefined): string | null {
  const fields = parseProtocolCondition(raw)
  if (!fields) return null
  const entries = Object.entries(fields).filter(
    ([k, v]) => v != null && k !== "feedback" && String(v).trim().length > 0,
  )
  if (entries.length === 0) return null
  return entries.map(([k, v]) => `${k}: ${String(v)}`).join(" · ")
}

/** Marks a merged-page row whose score was rescaled to match the other
 *  sources; the hover text gives the number the source published. */
function RescaledMark({ modelResult }: { modelResult: ModelResultForBenchmark }) {
  const label = scaleHarmonizedTitle(modelResult)
  if (!label) return null
  return (
    <span
      data-rescaled-mark
      title={label}
      aria-label={label}
      style={{ fontSize: 11, fontWeight: 400, color: "var(--fg-muted)", cursor: "help", marginRight: 4 }}
    >
      {SCALE_HARMONIZED_MARK}
    </span>
  )
}

function isNumericScore(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value)
}

/**
 * Sortable column-header button used by the single-metric leaderboard.
 * Lives inside a `<th>` so the th's hairline border / cell layout still
 * apply; the button only owns the label, the arrow indicator, and the
 * click target.
 *
 * `<button>` resets `text-transform`, so we re-assert `uppercase`
 * explicitly to match the surrounding plain-th uppercase styling.
 */
function SortableTh({
  label,
  active,
  indicator,
  onClick,
  title,
}: {
  label: string
  active: boolean
  indicator: "↑" | "↓" | null
  onClick: () => void
  title?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title ?? `Sort by ${label.toLowerCase()}`}
      className="inline-flex items-center gap-1 hover:text-[color:var(--accent)] transition-colors"
      style={{
        background: "transparent",
        border: 0,
        padding: 0,
        cursor: "pointer",
        font: "inherit",
        color: active ? "var(--accent)" : "inherit",
        letterSpacing: "inherit",
        textTransform: "uppercase",
      }}
    >
      {label}
      {indicator && (
        <span aria-hidden style={{ fontSize: 9 }}>
          {indicator}
        </span>
      )}
    </button>
  )
}

function metricLabelReadsAsPercentage(metricLabel: string, unit?: string) {
  const normalized = `${metricLabel} ${unit ?? ""}`.toLowerCase()
  return unit === "%" || /percent|percentage|accuracy|exact match|win rate|pass@|precision|recall|f1/.test(normalized)
}

function describeLeaderboardMetric(metric: LeaderboardMetric) {
  const metricLabel = getMetricChipLabel(metric)
  const metricPhrase = metricLabelReadsAsPercentage(metricLabel, metric.unit)
    ? `${metricLabel} percentage`
    : metricLabel

  if (metric.scope === "subtask" && metric.subtask_name) {
    return `${metricPhrase} for ${metric.subtask_name}`
  }

  // Bold label already carries the compact name; only add a subtitle when the
  // canonical name says something more than the label (avoid echoing it).
  const canonical = metric.canonical_display_name?.trim()
  return canonical && canonical !== metricLabel ? canonical : ""
}

function compactizePath(value: string): string {
  const parts = value
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean)
  return parts[parts.length - 1] ?? value
}

function getCompactMetricLabel(value: string | undefined): string {
  if (value && value.trim()) return compactizePath(value)
  return "Metric"
}

/**
 * Humanise a raw metric identifier (metric_id / column_key) into a
 * compact, readable label.
 *
 * Two shapes the upstream view layer leaves un-curated:
 *  - path-ish keys (`inspect_evals/avg_full_score`) → keep the tail
 *    (`avg full score`).
 *  - `<benchmark-slug>.<stat>` keys (`cyse2-vulnerability-exploit.mean`,
 *    `swebench-…-mariushobbhahn.mean`) → the slug prefix just repeats the
 *    eval name, so collapse to the trailing stat (`Mean`). Without this the
 *    column header echoes the raw UPPER.SLUG.
 */
function humanizeMetricKey(raw: string): string {
  const tail = compactizePath(raw)
  // `<slug>.mean` / `.std` / `.stderr` → just the trailing stat.
  const dotMatch = /^(.+)\.([a-z0-9_]+)$/i.exec(tail)
  if (dotMatch) {
    const [, prefix, stat] = dotMatch
    // Only collapse when the prefix looks like a slug (has a hyphen or is
    // long), not a genuinely dotted metric name.
    if (prefix.includes("-") || prefix.length > 6) {
      return humanizeMetricKey(stat)
    }
  }
  const spaced = tail.replace(/_/g, " ").trim()
  if (!spaced) return tail
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * Build a chip-friendly label for a leaderboard metric. Prefers a curated
 * display_name / metric_name, then a humanised tail of metric_id /
 * column_key. The upstream pipeline frequently leaves display_name blank
 * (e.g. inspect_evals/avg_full_score → ifeval's final_acc, inst_loose_acc)
 * or echoes the raw column key as the "display name" (cyse2's
 * `cyse2-vulnerability-exploit.mean`). In both cases the humanised key tail
 * is what we want to surface — never the literal 'Metric' or a raw slug.
 */
function getMetricChipLabel(metric: {
  display_name?: string | null
  metric_name?: string | null
  metric_id?: string | null
  column_key?: string | null
}): string {
  const key = metric.metric_id ?? metric.column_key ?? null
  // Treat a display/metric name that merely echoes the raw column key as
  // absent — it carries no more information than the key itself.
  const isRawEcho = (value: string | null | undefined) =>
    !!value && !!key && value.trim() === key.trim()

  const candidates = [
    isRawEcho(metric.display_name) ? null : metric.display_name,
    isRawEcho(metric.metric_name) ? null : metric.metric_name,
  ]
  for (const c of candidates) {
    if (c && String(c).trim()) {
      return compactizePath(String(c)).replace(/_/g, " ")
    }
  }
  if (key && key.trim()) {
    return humanizeMetricKey(key)
  }
  return "Metric"
}

/**
 * Best-effort "setup" caption for a row (e.g. "8-shot CoT", "0-shot").
 *
 * Different sources record shots/CoT in different fields, so we look across
 * the common ones in priority order. If nothing useful is recorded we return
 * an empty string and the caller hides the caption rather than printing a
 * placeholder.
 */
function getSetupLabel(modelResult: ModelResultForBenchmark): string {
  const gen = modelResult.result.generation_config
  const args: Record<string, unknown> | undefined = gen?.generation_args as Record<string, unknown> | undefined
  const additional: Record<string, unknown> | undefined =
    typeof gen?.additional_details === "object" && gen?.additional_details !== null
      ? (gen.additional_details as Record<string, unknown>)
      : undefined

  const pickNumber = (...candidates: Array<unknown>) => {
    for (const c of candidates) {
      if (typeof c === "number" && Number.isFinite(c)) return c
      if (typeof c === "string" && /^\d+$/.test(c.trim())) return Number(c.trim())
    }
    return null
  }
  const pickString = (...candidates: Array<unknown>) => {
    for (const c of candidates) {
      if (typeof c === "string" && c.trim()) return c.trim()
    }
    return null
  }

  const shots = pickNumber(
    args?.num_shots,
    args?.n_shots,
    args?.shots,
    args?.num_few_shot,
    additional?.num_shots,
    additional?.n_shots,
    additional?.shots,
  )
  const promptingHint = pickString(
    args?.prompting_strategy,
    args?.reasoning,
    additional?.prompting_strategy,
    additional?.reasoning,
  )
  const isCot = (() => {
    const candidates = [
      args?.chain_of_thought,
      args?.cot,
      additional?.chain_of_thought,
      additional?.cot,
    ]
    if (candidates.some((c) => c === true)) return true
    if (promptingHint && /\bcot\b|chain.of.thought/i.test(promptingHint)) return true
    return false
  })()

  const parts: string[] = []
  if (shots != null) parts.push(`${shots}-shot`)
  if (isCot) parts.push("CoT")
  if (parts.length === 0 && promptingHint) parts.push(promptingHint)
  return parts.join(" ")
}

function findDuplicateMeanColumnKeys(
  leaderboardMetrics: LeaderboardMetric[],
  leaderboardRows: LeaderboardMatrixRow[],
  primaryMetricId?: string | null,
): Set<string> {
  const dupes = new Set<string>()
  const primaryTrimmed = primaryMetricId?.trim()
  const meanMetrics = leaderboardMetrics.filter(
    (m) =>
      m.scope !== "subtask" &&
      /\.mean$/i.test(m.column_key) &&
      m.column_key !== primaryTrimmed &&
      m.metric_id !== primaryTrimmed,
  )
  if (meanMetrics.length === 0) return dupes
  const others = leaderboardMetrics.filter((m) => m.scope !== "subtask")
  const valuesEqual = (a: string, b: string) => {
    let comparable = 0
    for (const row of leaderboardRows) {
      const va = row.values[a]
      const vb = row.values[b]
      const aNum = isNumericScore(va)
      const bNum = isNumericScore(vb)
      if (aNum !== bNum) return false
      if (aNum && bNum && Math.abs(va - vb) > 1e-6) return false
      if (aNum && bNum) comparable += 1
    }
    return comparable > 0
  }
  for (const mean of meanMetrics) {
    const twin = others.find(
      (o) => o.column_key !== mean.column_key && valuesEqual(mean.column_key, o.column_key),
    )
    if (twin) dupes.add(mean.column_key)
  }
  return dupes
}

function formatAggregateBadge(valueAggregation: string | null | undefined, count: number): string {
  if (valueAggregation === "median") return `Median of ${count}`
  if (valueAggregation === "weighted_mean") return `Weighted mean of ${count}`
  if (valueAggregation === "mean") return `Mean of ${count}`
  return `${count} reports`
}

function formatAggregateHeading(valueAggregation: string | null | undefined, count: number): string {
  if (valueAggregation === "median") return `Median across ${count} reports`
  if (valueAggregation === "weighted_mean") return `Weighted mean across ${count} parts`
  if (valueAggregation === "mean") return `Mean across ${count} parts`
  return `Breakdown across ${count} reports`
}

/** The leaderboard's own distribution / frontier panel. Off on the page,
 *  where the at-a-glance band carries both charts, except on a page whose
 *  collection publishes a curated context payload: only this panel draws
 *  the Distribution / Context switch. The /embed/eval/distribution and
 *  /frontier routes render the same chart component directly. */
const SHOW_LEADERBOARD_DISTRIBUTION: boolean = false

export function EvalDetail({
  summary,
  hierarchyLocation,
  evalHierarchy,
  comparisonIndex,
  activeSummary,
  splitConfig,
  rowHighlight,
  studySourceHref,
  protocolPointsHref,
  leaderboardNotes,
  mergedSources,
  sourceSelection: sourceSelectionProp,
  onSourceSelectionChange,
  sourceCombine: sourceCombineProp,
  onSourceCombineChange,
  mergedSummary,
  crossSourceContextLoader,
  selectedMetricId,
  onSelectMetric,
  metricBarOverride,
}: EvalDetailProps) {
  const { mode } = useAudienceMode()
  const orgMeta = useOrgMetadata()
  const isResearchView = mode === "research"
  // The leaderboard section reads from `lb` (the active split when one is
  // selected, else the page-level summary). Hero / cards / signals continue to
  // read from `summary` so the rich info above the leaderboard stays stable.
  const lb = activeSummary ?? summary
  const rawDataEvalSummary = useMemo<BenchmarkEvalSummary>(() => {
    if (lb === summary) return lb
    if (lb.benchmark_card != null || summary.benchmark_card == null) return lb
    return {
      ...lb,
      benchmark_card: summary.benchmark_card,
      benchmark_card_source_path:
        lb.benchmark_card_source_path ?? summary.benchmark_card_source_path,
    }
  }, [lb, summary])
  // The index's tidied name ("HealthBench Professional"), falling back to
  // the raw one until it loads or when the index does not list this page.
  const indexName = useBenchmarkDisplayName(summary.is_slice ? null : summary.benchmark_id)
  const displayName = indexName ?? lb.evaluation_name

  /**
   * Does the comparability data carry per-model attribution we can actually
   * surface? When false the apples-to-apples banner switches to honest copy
   * that doesn't promise a model list / panel that won't render. The
   * producer pipeline ships rollup counts even on benchmarks where the
   * per-row `has_*_divergence` flags and per-group breakdowns are empty
   * (e.g. cocoabench), so this guard avoids a misleading banner.
   */
  const hasComparabilityActionableDetail = useMemo(() => {
    const ann = summary.evalcards?.annotations?.benchmark_comparability
    if ((ann?.variant_divergence_groups?.length ?? 0) > 0) return true
    if ((ann?.cross_party_divergence_groups?.length ?? 0) > 0) return true
    for (const r of summary.model_results ?? []) {
      const a = r.result?.evalcards?.annotations
      // Strict `=== true`: the flags are nullable and a NULL means the
      // group was never assessed, which is not per-model attribution.
      if (a?.variant_divergence?.has_variant_divergence === true) return true
      if (a?.cross_party_divergence?.has_cross_party_divergence === true) return true
    }
    return false
  }, [summary.evalcards?.annotations?.benchmark_comparability, summary.model_results])
  // Multi-metric leaderboard is only meaningful when there is more than one
  // *root* metric. Subtask-scope entries are slices of one root metric (e.g.
  // Global MMLU has 19 language slices of `score`); promoting them to columns
  // here makes the matrix mix metrics and splits in confusing ways. Those
  // evals fall into the single-metric branch where a slice picker drives the
  // score column instead.
  const duplicateMeanColumnKeys = useMemo(
    () =>
      findDuplicateMeanColumnKeys(
        lb.leaderboard_metrics ?? [],
        lb.leaderboard_rows ?? [],
        lb.primary_metric_id,
      ),
    [lb.leaderboard_metrics, lb.leaderboard_rows, lb.primary_metric_id],
  )
  const rootMetrics = useMemo(
    () =>
      (lb.leaderboard_metrics ?? []).filter(
        (m) => m.scope !== "subtask" && !duplicateMeanColumnKeys.has(m.column_key),
      ),
    [duplicateMeanColumnKeys, lb.leaderboard_metrics],
  )
  const rootMetricCount = rootMetrics.length
  const hasMultiMetricLeaderboard =
    rootMetricCount > 1 && (lb.leaderboard_rows?.length ?? 0) > 0
  const primaryRootColumnKey = useMemo(
    () => primaryMetricColumnKey(lb.leaderboard_metrics, lb.primary_metric_id),
    [lb.leaderboard_metrics, lb.primary_metric_id],
  )
  const [localSelectedMetricId, setLocalSelectedMetricId] = useState<string | null>(
    () => selectedMetricId?.trim() || null,
  )
  const pendingLocalMetricRef = useRef<{ active: boolean; value: string | null }>({
    active: false,
    value: null,
  })
  useEffect(() => {
    const normalized = selectedMetricId?.trim() || null
    if (pendingLocalMetricRef.current.active) {
      if (normalized === pendingLocalMetricRef.current.value) {
        pendingLocalMetricRef.current.active = false
        return
      }
      if (typeof window !== "undefined") {
        const liveMetric =
          new URLSearchParams(window.location.search).get("metric")?.trim() || null
        if (liveMetric === pendingLocalMetricRef.current.value) {
          return
        }
      }
      pendingLocalMetricRef.current.active = false
    }
    setLocalSelectedMetricId(normalized)
  }, [selectedMetricId])

  const requestedRootMetric = useMemo(() => {
    if (!hasMultiMetricLeaderboard || !localSelectedMetricId) return undefined
    return (
      rootMetrics.find((m) => m.column_key === localSelectedMetricId) ??
      rootMetrics.find((m) => m.metric_id === localSelectedMetricId)
    )
  }, [hasMultiMetricLeaderboard, localSelectedMetricId, rootMetrics])
  const primaryLeaderboardMetric = useMemo(
    () =>
      hasMultiMetricLeaderboard
        ? rootMetrics.find((m) => m.column_key === primaryRootColumnKey)
        : undefined,
    [hasMultiMetricLeaderboard, primaryRootColumnKey, rootMetrics],
  )
  const activeRootMetric = hasMultiMetricLeaderboard
    ? (requestedRootMetric ?? primaryLeaderboardMetric)
    : undefined
  const isNonPrimaryRootMetric = Boolean(
    activeRootMetric && activeRootMetric.column_key !== primaryRootColumnKey,
  )

  const evalMetricOptions = useMemo(
    () =>
      buildEvalMetricFilterOptions({
        metrics: rootMetrics,
        rows: lb.leaderboard_rows ?? [],
        primaryColumnKey: primaryRootColumnKey,
        getLabel: getMetricChipLabel,
      }),
    [lb.leaderboard_rows, primaryRootColumnKey, rootMetrics],
  )
  const evalMetricFilterItems = useMemo<MetricFilterItem[]>(() => {
    const items: MetricFilterItem[] = evalMetricOptions.map((opt) => ({
      key: opt.columnKey,
      label: opt.label,
      count: opt.modelCount,
      direction: opt.lowerIsBetter == null ? null : opt.lowerIsBetter ? "lower" : "higher",
      badge: opt.isPrimary ? "primary" : null,
      isDefault: opt.isPrimary,
    }))
    // Retain an explicitly requested zero-count root metric in the selector so
    // a saved ?metric= link whose scores became all-null stays visible and
    // recoverable via Reset or switching back to the primary metric.
    if (
      activeRootMetric &&
      !items.some((item) => item.key === activeRootMetric.column_key)
    ) {
      items.push({
        key: activeRootMetric.column_key,
        label: getMetricChipLabel(activeRootMetric),
        count: 0,
        direction:
          activeRootMetric.lower_is_better == null
            ? null
            : activeRootMetric.lower_is_better
              ? "lower"
              : "higher",
        badge: activeRootMetric.column_key === primaryRootColumnKey ? "primary" : null,
        isDefault: activeRootMetric.column_key === primaryRootColumnKey,
      })
    }
    return items
  }, [activeRootMetric, evalMetricOptions, primaryRootColumnKey])

  const handleSelectRootMetric = (nextKey: string | null) => {
    if (!nextKey) {
      pendingLocalMetricRef.current = { active: true, value: null }
      setLocalSelectedMetricId(null)
      onSelectMetric?.(null)
      return
    }
    const matched =
      rootMetrics.find((m) => m.column_key === nextKey) ??
      rootMetrics.find((m) => m.metric_id === nextKey)
    if (!matched || (primaryRootColumnKey && matched.column_key === primaryRootColumnKey)) {
      pendingLocalMetricRef.current = { active: true, value: null }
      setLocalSelectedMetricId(null)
      onSelectMetric?.(null)
      return
    }
    const metricIdIsUnique =
      Boolean(matched.metric_id) &&
      rootMetrics.filter((m) => m.metric_id === matched.metric_id).length === 1
    const paramValue = metricIdIsUnique ? matched.metric_id! : matched.column_key
    pendingLocalMetricRef.current = { active: true, value: paramValue }
    setLocalSelectedMetricId(paramValue)
    onSelectMetric?.(paramValue)
  }

  const keepPublishedLayout = keepsPublishedLayout(summary.collection)
  // A proportion metric reads as percentages only when every score the page
  // ranks is a fraction; one published on another scale stays as published.
  const rankedScoresAreFractions = useMemo(
    () => scoresAreFractions((lb.model_results ?? []).map((result) => result.score)),
    [lb.model_results],
  )
  const proportionAsPercent = (unit: string | null | undefined) =>
    !keepPublishedLayout && rankedScoresAreFractions && isProportionUnit(unit)
  const formatRawScore = (score: number | null | undefined, unit?: string) =>
    formatRawScoreAs(score, unit, !keepPublishedLayout && rankedScoresAreFractions)
  // The score column is headed by its unit, except where the cells already
  // read as percentages: "proportion" over "74.3%" would name two units.
  const scoreColumnLabel = proportionAsPercent(lb.metric_config.unit)
    ? "Score"
    : (lb.metric_config.unit ?? "Score")
  // Standard-error and denominator lines under a score cell.
  const cellUncertaintySubline: typeof formatUncertaintySubline = (...args) =>
    keepPublishedLayout ? null : formatUncertaintySubline(...args)
  const cellPopulationSubline: typeof formatPopulationSubline = (...args) =>
    keepPublishedLayout ? null : formatPopulationSubline(...args)

  const activeMetricStats = useMemo(() => {
    if (!activeRootMetric) return null
    const values: number[] = []
    let allFractions = true
    for (const row of lb.leaderboard_rows ?? []) {
      const val = row.values[activeRootMetric.column_key]
      if (!isNumericScore(val)) continue
      values.push(val)
      if (Math.abs(val) > 1.5) allFractions = false
    }
    const modelsCount = values.length
    if (modelsCount === 0) {
      return { modelsCount: 0, avgScoreLabel: "—" }
    }
    const mean = values.reduce((sum, v) => sum + v, 0) / modelsCount
    const isProp =
      !keepPublishedLayout && isProportionUnit(activeRootMetric.unit) && scoresAreFractions(values)
    const isPercentColumn = /percent|%|pct/i.test(activeRootMetric.unit ?? "") && allFractions
    const avgScoreLabel = isProp
      ? formatMetricScore(mean, activeRootMetric.unit)
      : isPercentColumn
        ? formatMetricScore(mean, activeRootMetric.unit, { scaleFractionToPercent: true })
        : formatRawScore(mean, activeRootMetric.unit ?? undefined)
    return { modelsCount, avgScoreLabel }
  }, [activeRootMetric, lb.leaderboard_rows, keepPublishedLayout])
  const isSmallCuratedStudy =
    Boolean(summary.collection?.curated) && summary.models_count < 8 && !keepPublishedLayout
  const hasGlanceBand = Boolean(!summary.is_slice && summary.benchmark_id && !isSmallCuratedStudy)
  const [overviewOpen, setOverviewOpen] = useState(true)
  const [benchmarkCardOpen, setBenchmarkCardOpen] = useState(false)
  const [chartPanelTab, setChartPanelTab] = useState<"overview" | "tradeoff">("overview")
  const effectiveChartTab: "overview" | "tradeoff" = hasGlanceBand ? chartPanelTab : "tradeoff"
  const [tradeoffMeta, setTradeoffMeta] = useState<TradeoffMetaPayload | null>(() =>
    tradeoffMetaResolved ?? null,
  )
  const [tradeoffMetaLoading, setTradeoffMetaLoading] = useState(false)

  useEffect(() => {
    if (effectiveChartTab !== "tradeoff") return
    if (tradeoffMetaResolved !== undefined) {
      setTradeoffMeta(tradeoffMetaResolved)
      return
    }
    let live = true
    setTradeoffMetaLoading(true)
    fetchTradeoffMetaLazy().then((payload) => {
      if (!live) return
      setTradeoffMeta(payload)
      setTradeoffMetaLoading(false)
    })
    return () => {
      live = false
    }
  }, [effectiveChartTab])
  // Collapse the dense technical overview by default in policy mode; expand
  // for researchers. Reset whenever the user switches modes.
  useEffect(() => {
    setOverviewOpen(isResearchView)
  }, [isResearchView])
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({})
  const [leaderboardPage, setLeaderboardPage] = useState(1)
  const [minParamStep, setMinParamStep] = useState(0)
  const [maxParamStep, setMaxParamStep] = useState(PARAM_RANGE_MAX_INDEX)
  // Rows from developers outside the known-lab list are hidden until asked
  // for; see `otherDeveloperCount` for when that default applies.
  const [showOtherDevelopers, setShowOtherDevelopersState] = useState(false)
  useEffect(() => {
    if (allDevelopersFromUrl()) setShowOtherDevelopersState(true)
  }, [])
  const setShowOtherDevelopers = (show: boolean) => {
    setShowOtherDevelopersState(show)
    replaceUrlQueryParam(
      window.location.pathname,
      new URLSearchParams(window.location.search),
      ALL_DEVELOPERS_PARAM,
      show ? "all" : null,
    )
  }
  const [showSparseProtocolColumns, setShowSparseProtocolColumns] = useState(false)

  // A merged page counts each source's headline reading. A model's other
  // arms are listed beneath its row and enter no count, scale or chart.
  const countedResults = useMemo(
    () => (summary.merged_view ? lb.model_results.filter(isHeadlineResult) : lb.model_results),
    [summary.merged_view, lb.model_results],
  )
  const observedLeaderboardScores = useMemo(
    () => countedResults.map((r) => r.score).filter((s): s is number => Number.isFinite(s)),
    [countedResults],
  )
  const resolvedMetricScale = useMemo(
    () =>
      resolveMetricScale({
        benchmarkId: lb.benchmark_id,
        evaluationId: lb.evaluation_id,
        metricId: lb.primary_metric_id,
        unit: lb.metric_config.unit,
        declaredMin: lb.metric_config.min_score,
        declaredMax: lb.metric_config.max_score,
        lowerIsBetter: lb.metric_config.lower_is_better,
        observedMin:
          observedLeaderboardScores.length > 0 ? Math.min(...observedLeaderboardScores) : undefined,
        observedMax:
          observedLeaderboardScores.length > 0 ? Math.max(...observedLeaderboardScores) : undefined,
      }),
    [
      lb.benchmark_id,
      lb.evaluation_id,
      lb.primary_metric_id,
      lb.metric_config.unit,
      lb.metric_config.min_score,
      lb.metric_config.max_score,
      lb.metric_config.lower_is_better,
      observedLeaderboardScores,
    ],
  )
  const effectiveMetricScaleConfig = useMemo(
    () => ({
      min_score:
        resolvedMetricScale?.kind === "unbounded"
          ? resolvedMetricScale.min
          : (resolvedMetricScale?.min ?? lb.metric_config.min_score ?? null),
      max_score:
        resolvedMetricScale?.kind === "unbounded"
          ? resolvedMetricScale.max
          : (resolvedMetricScale?.max ?? lb.metric_config.max_score ?? null),
      scale_kind: resolvedMetricScale?.kind ?? lb.metric_config.scale_kind ?? null,
    }),
    [resolvedMetricScale, lb.metric_config.min_score, lb.metric_config.max_score, lb.metric_config.scale_kind],
  )
  const hasBoundedScale =
    effectiveMetricScaleConfig.scale_kind !== "unbounded" &&
    typeof effectiveMetricScaleConfig.min_score === "number" &&
    Number.isFinite(effectiveMetricScaleConfig.min_score) &&
    typeof effectiveMetricScaleConfig.max_score === "number" &&
    Number.isFinite(effectiveMetricScaleConfig.max_score) &&
    effectiveMetricScaleConfig.max_score > effectiveMetricScaleConfig.min_score
  const maxScore = hasBoundedScale ? (effectiveMetricScaleConfig.max_score as number) : 1
  const minScore = hasBoundedScale ? (effectiveMetricScaleConfig.min_score as number) : 0
  const range = maxScore - minScore

  const normalizeScore = (raw: number) =>
    hasBoundedScale && range > 0 ? (raw - minScore) / range : raw

  const numericMinParams = useMemo(() => paramStepToNumeric(minParamStep, "min"), [minParamStep])
  const numericMaxParams = useMemo(() => paramStepToNumeric(maxParamStep, "max"), [maxParamStep])

  // Slice picker — visible when the eval has a single root metric but
  // multiple subtask-scope entries (e.g. Global MMLU's 19 languages).
  // Picking a slice swaps each model's score for that slice's score
  // pulled from `lb.leaderboard_rows[i].values["{rootMetric}::{slice}"]`.
  const subtaskSlices = useMemo(() => {
    const seen = new Map<string, string>()
    const ctx = [lb.benchmark_id, lb.evaluation_name, lb.canonical_display_name]
    for (const metric of lb.leaderboard_metrics ?? []) {
      if (metric.scope === "subtask" && metric.subtask_key && !seen.has(metric.subtask_key)) {
        seen.set(
          metric.subtask_key,
          formatSubtaskSliceLabel(metric.subtask_name ?? metric.subtask_key, ctx),
        )
      }
    }
    return Array.from(seen, ([key, name]) => ({ key, label: name }))
  }, [lb.benchmark_id, lb.canonical_display_name, lb.evaluation_name, lb.leaderboard_metrics])

  // Suppress the slice picker when a split picker is already in play.
  // For evals like Fibble Arena both pickers partition the same axis
  // (each split is one of the per-lie variants; each slice is the
  // matrix-backfilled subtask for the same per-lie variant), so showing
  // both reads as a redundant control. The page-level split is more
  // authoritative — it loads richer per-eval data — so it wins.
  const router = useRouter()

  const effectiveSplitConfig = useMemo<SplitConfig | undefined>(() => {
    if (splitConfig) return splitConfig
    const childSlices = summary.child_slice_evals
    if (!childSlices || childSlices.length === 0 || lb.merged_view) return undefined
    const parentOption = summary.parent_slice_eval
      ? {
          id: summary.parent_slice_eval.evaluation_id,
          label: `Overall (${summary.parent_slice_eval.display_name})`,
        }
      : !summary.is_slice
        ? {
            id: summary.evaluation_id,
            label: `Overall (${summary.evaluation_name})`,
          }
        : null
    const options = [
      ...(parentOption ? [parentOption] : []),
      ...childSlices.map((slice) => ({
        id: slice.evaluation_id,
        label: slice.display_name,
      })),
    ]
    return {
      label: "Slice",
      activeId: summary.evaluation_id,
      onChange: (nextId: string) => {
        if (!nextId || nextId === summary.evaluation_id) return
        router.push(`/evals/${routeIdToPath(nextId)}`)
      },
      options,
    }
  }, [
    splitConfig,
    summary.child_slice_evals,
    summary.parent_slice_eval,
    summary.is_slice,
    summary.evaluation_id,
    summary.evaluation_name,
    lb.merged_view,
    router,
  ])

  const hasSlicePicker =
    !hasMultiMetricLeaderboard && subtaskSlices.length > 1 && !effectiveSplitConfig

  const ALL_SLICE_KEY = "__all__"
  const [activeSlice, setActiveSlice] = useState<string>(ALL_SLICE_KEY)

  // Reset the picker when the underlying eval changes (e.g. user flips
  // the page-level split dropdown to a sibling that doesn't carry the
  // previously-selected slice).
  useEffect(() => {
    setActiveSlice(ALL_SLICE_KEY)
  }, [lb.evaluation_id])

  const primaryMetricColumn = useMemo(
    () =>
      (lb.leaderboard_metrics ?? []).find((m) => m.scope !== "subtask")
        ?.column_key,
    [lb.leaderboard_metrics],
  )

  const slicedScoreByRoute = useMemo(() => {
    if (!hasSlicePicker || activeSlice === ALL_SLICE_KEY || !primaryMetricColumn) {
      return null
    }
    const columnKey = `${primaryMetricColumn}::${activeSlice}`
    const map = new Map<string, number>()
    for (const row of lb.leaderboard_rows ?? []) {
      if (!row.model_route_id) continue
      const value = row.values[columnKey]
      if (typeof value === "number" && Number.isFinite(value)) {
        map.set(row.model_route_id, value)
      }
    }
    return map
  }, [
    hasSlicePicker,
    activeSlice,
    primaryMetricColumn,
    lb.leaderboard_rows,
  ])

  // Judge display names are resolved server-side against models_view (a
  // judge need not appear on this page at all, and its id can be a dated
  // variant that folded into another model). An id models_view cannot
  // place keeps its raw spelling rather than being hidden.
  const judgeDisplayName = useMemo(() => {
    const names = lb.judge_display_names ?? summary.judge_display_names ?? {}
    return (modelId: string) => names[modelId] ?? modelId
  }, [lb.judge_display_names, summary.judge_display_names])

  // Protocol rows repeat the model name: nine "Claude Opus 4.6" rows on
  // the AISI inference-scaling page are nine runs at different reasoning
  // budgets, and with only the name and the metric in the cell they read
  // as nine copies of one row with inexplicably different scores. So the
  // budgets the study declares a unit for are always on the row, and every
  // other axis earns a column by varying. Derived from the whole page's
  // rows, not the visible page, so the table doesn't change shape as the
  // reader pages or filters.
  //
  // A merged page's rows can come from several collections, so the
  // descriptors are the union of their declared axes and each row is read
  // against its OWN collection's keys: a row from a source that never ran
  // the study says "Not applicable", not "Not reported".
  const axesByCollection = summary.protocol_axes_by_collection
  const declaredAxes = useMemo(
    () =>
      axesByCollection
        ? unionProtocolAxes(axesByCollection)
        : summary.collection?.protocol_axes,
    [axesByCollection, summary.collection?.protocol_axes]
  )
  const protocolColumns = useMemo<ProtocolColumn[]>(
    () =>
      chooseProtocolColumns(
        lb.model_results.map((result) => result.protocol_condition),
        declaredAxes,
      ),
    [lb.model_results, declaredAxes]
  )

  // A per-source study page declares one axis list for every row, so a
  // row with no protocol of its own is still a row the declared budgets
  // apply to: it reads "Not reported", never "Not applicable".
  const pageDeclaredKeys = useMemo(() => {
    if (axesByCollection) return null
    const keys = declaredKeysOf(summary.collection?.protocol_axes)
    // Nothing declared means nothing to judge a row against, which is the
    // reading readProtocolAxis already makes from the row alone.
    return keys.size > 0 ? keys : null
  }, [axesByCollection, summary.collection?.protocol_axes])
  const protocolReading = useMemo(
    () => (result: ModelResultForBenchmark, column: ProtocolColumn): ProtocolAxisReading =>
      readProtocolAxis(
        result.protocol_condition,
        column,
        axesByCollection
          ? declaredAxisKeys(axesByCollection, result.collection_id)
          : pageDeclaredKeys,
      ),
    [axesByCollection, pageDeclaredKeys]
  )
  const declaredAxesOf = (result: ModelResultForBenchmark) =>
    axesByCollection
      ? axesByCollection[result.collection_id ?? ""]
      : summary.collection?.protocol_axes
  /** Every condition a reading states, as "Effort: Max, Tools: yes". */
  const statedSetupText = (result: ModelResultForBenchmark): string => {
    const items = protocolColumnsForRow(result.protocol_condition, declaredAxesOf(result))
      .map((column) => ({ column, reading: protocolReading(result, column) }))
      .filter(({ reading }) => reading.state === "value")
      .map(({ column, reading }) => `${column.label}: ${formatProtocolValue(reading, column)}`)
    return items.length > 0 ? items.join(", ") : "No setup stated"
  }

  // The view ships one row per (model, protocol arm, judge
  // panel) and marks ONE of them as the model's headline reading. Sort
  // and rank the headline rows; each model's other rows follow directly
  // beneath their headline, ordered by their declared protocol tuple so
  // two equivalent payloads present them identically, and never take a
  // rank. On snapshots predating the column every row is a headline, so
  // this is the old flat ordering exactly.
  const sortedResults = useMemo(() => {
    const sourceResults = slicedScoreByRoute
      ? lb.model_results
          .map((result) => {
            const route = result.model_route_id
            const overrideScore = route ? slicedScoreByRoute.get(route) : undefined
            return overrideScore != null
              ? { ...result, score: overrideScore }
              : null
          })
          .filter((r): r is NonNullable<typeof r> => r !== null)
      : lb.model_results

    const secondaryByModel = new Map<string, ModelResultForBenchmark[]>()
    const headline: ModelResultForBenchmark[] = []
    for (const result of sourceResults) {
      if (isHeadlineResult(result)) {
        headline.push(result)
        continue
      }
      const key = modelGroupKey(result)
      secondaryByModel.set(key, [...(secondaryByModel.get(key) ?? []), result])
    }
    headline.sort((a, b) =>
      lb.metric_config.lower_is_better ? a.score - b.score : b.score - a.score
    )

    const orderSecondary = (rows: ModelResultForBenchmark[]) =>
      [...rows].sort((a, b) =>
        compareProtocolTuples(
          a.protocol_condition,
          b.protocol_condition,
          protocolColumns,
        ),
      )

    const ordered: ModelResultForBenchmark[] = []
    for (const result of headline) {
      ordered.push(result)
      const key = modelGroupKey(result)
      const secondary = secondaryByModel.get(key)
      if (secondary) {
        ordered.push(...orderSecondary(secondary))
        secondaryByModel.delete(key)
      }
    }
    // A non-headline row whose model has no headline row on this page
    // (e.g. the headline lives on another metric) still deserves to be
    // readable, so keep it at the end rather than dropping it.
    for (const secondary of secondaryByModel.values()) ordered.push(...orderSecondary(secondary))
    return ordered
  }, [lb.model_results, lb.metric_config.lower_is_better, protocolColumns, slicedScoreByRoute])

  const [showUnknownSize, setShowUnknownSize] = useState(true)

  // Merged pages pool several sources. Two controls decide what the table
  // makes of that: WHICH sources contribute (the selection; empty means
  // all of them) and HOW a model's readings from those sources become its
  // one row (the combine rule). Both are stated above the table, so a
  // reader never has to guess whether a number is one source's or a
  // statistic across several.
  const canCombineSources = Boolean(summary.merged_view && mergedSources && mergedSources.length > 1)
  const [localSourceCombine, setLocalSourceCombine] = useState<SourceCombine>(DEFAULT_SOURCE_COMBINE)
  const [localSourceSelection, setLocalSourceSelection] = useState<string[]>([])
  const sourceCombine = sourceCombineProp ?? localSourceCombine
  const sourceSelection = sourceSelectionProp ?? localSourceSelection
  const setSourceCombine = (next: SourceCombine) =>
    onSourceCombineChange ? onSourceCombineChange(next) : setLocalSourceCombine(next)
  const setSourceSelection = (next: string[] | ((current: string[]) => string[])) => {
    const value = typeof next === "function" ? next(sourceSelection) : next
    if (onSourceSelectionChange) onSourceSelectionChange(value)
    else setLocalSourceSelection(value)
  }
  const appliedCombine = effectiveCombine(sourceCombine, lb.metric_config.lower_is_better)
  const selectedSourceSet = useMemo(() => new Set(sourceSelection), [sourceSelection])
  const mergedSourceNames = useMemo(
    () => new Map((mergedSources ?? []).map((source) => [source.slug, source.name])),
    [mergedSources],
  )
  const toggleSource = (slug: string) =>
    setSourceSelection((current) => {
      const next = current.includes(slug) ? current.filter((s) => s !== slug) : [...current, slug]
      // Every source ticked is the same thing as none ticked: all of them.
      return mergedSources && next.length >= mergedSources.length ? [] : next
    })

  // Protocol-varied collections (e.g. the AISI inference-scaling study):
  // rows may carry a protocol_condition. Assisted (answer-feedback) runs
  // are shown but UNRANKED by default — mirroring the backend, which never
  // serves them a rank — with an explicit opt-in that re-includes them in
  // the client-side ranking.
  const hasProtocolRows = useMemo(
    () => lb.model_results.some((r) => r.protocol_condition != null),
    [lb.model_results]
  )
  // The study caution counts only rows under a study's own protocol. A row
  // whose protocol point is a reasoning-effort tier or thinking budget read
  // off the model name is an ordinary result and raises no caution.
  const studyRowCount = useMemo(
    () => countedResults.filter((r) => isStudyProtocolRow(r.protocol_condition)).length,
    [countedResults]
  )
  const hasStudyRows = studyRowCount > 0
  const allRowsAreStudyRows = studyRowCount === countedResults.length
  const hasAssistedRows = useMemo(
    () => lb.model_results.some((r) => isAssistedResult(r.protocol_condition)),
    [lb.model_results]
  )
  // In the producer's current contract an assisted row is never its
  // model's headline reading, so it cannot be ranked back in — the
  // backend has already withheld the rank, and offering to "include it in
  // the ranking" would promise something the data forbids. On such a page
  // the toggle governs whether the assisted rows are SHOWN. On a snapshot
  // that still serves assisted rows as headlines, the old meaning stands.
  const assistedRowsAreNonHeadline = useMemo(
    () =>
      hasAssistedRows &&
      lb.model_results.every(
        (r) => !isAssistedResult(r.protocol_condition) || r.is_headline === false
      ),
    [hasAssistedRows, lb.model_results]
  )
  const [includeAssistedInRanking, setIncludeAssistedInRanking] = useState(false)
  const [showAssistedRows, setShowAssistedRows] = useState(true)

  // Protocol filters live in the URL, alongside the metric and slice
  // controls, so a filtered leaderboard is a link someone can send and
  // changing the metric does not silently drop the selection. Only axes
  // this page actually has a column for are honoured.
  const protocolAxisKeys = useMemo(
    () => protocolColumns.map((column) => column.key),
    [protocolColumns],
  )
  const {
    selected: protocolFilters,
    activeCount: protocolFilterCount,
    toggle: toggleProtocolFilter,
    clear: clearProtocolFilters,
  } = useProtocolFilters(protocolAxisKeys)

  const hasProtocolColumns = protocolColumns.length > 0

  const hasParameterData = useMemo(
    () => sortedResults.some((result) => getParamsBillions(result) != null),
    [sortedResults]
  )

  // How many rows come from a developer that is not on the known-lab list.
  // The default only hides them when known labs are on the board too: a
  // leaderboard made up entirely of community models stays whole.
  const otherDeveloperCount = useMemo(() => {
    const other = sortedResults.filter(
      (result) => !isOfficialDeveloper(result.model_info.developer ?? ""),
    ).length
    return other < sortedResults.length ? other : 0
  }, [sortedResults])
  const hideOtherDevelopers = otherDeveloperCount > 0 && !showOtherDevelopers

  const filteredResults = useMemo(() => {
    const kept = sortedResults.filter((modelResult) => {
      if (hideOtherDevelopers && !isOfficialDeveloper(modelResult.model_info.developer ?? "")) return false
      if (
        canCombineSources &&
        selectedSourceSet.size > 0 &&
        !selectedSourceSet.has(modelResult.merged_source_slug ?? "")
      ) {
        return false
      }
      if (
        assistedRowsAreNonHeadline &&
        !showAssistedRows &&
        isAssistedResult(modelResult.protocol_condition)
      ) {
        return false
      }
      const paramsBillions = getParamsBillions(modelResult)

      if (paramsBillions == null) return showUnknownSize

      if (numericMinParams != null && paramsBillions < numericMinParams) return false
      if (numericMaxParams != null && paramsBillions > numericMaxParams) return false
      return true
    })
    if (!summary.merged_view) return kept
    // A merged page lists a source's other arms beneath the model's
    // headline reading. A model with no headline reading in view has no
    // row for them to sit under, so its arms are not listed.
    const headlineModels = new Set(
      kept.filter((result) => isHeadlineResult(result)).map((result) => modelGroupKey(result)),
    )
    return kept.filter(
      (result) => isHeadlineResult(result) || headlineModels.has(modelGroupKey(result)),
    )
  }, [
    assistedRowsAreNonHeadline,
    canCombineSources,
    hideOtherDevelopers,
    numericMaxParams,
    numericMinParams,
    selectedSourceSet,
    showAssistedRows,
    showUnknownSize,
    sortedResults,
    summary.merged_view,
  ])

  // One standing per model, assigned here on the individual readings and
  // never recomputed: a folded row reports the standing of the run the
  // producer picked, and the flat view shows the same number on the same
  // run.
  const leaderboardRows = useMemo<LeaderboardRow[]>(() => {
    // Assisted runs are visible but take no rank unless the reader
    // explicitly re-includes them. Non-headline rows (a losing judge
    // panel or protocol arm) are never ranked: the backend serves them a
    // NULL rank and the reader must not see the same model twice in the
    // standings.
    const ranks = scoreStandings(
      filteredResults,
      (result) => result.score,
      (result) =>
        // No stated direction (sources disagree): nothing takes a standing.
        lb.metric_config.lower_is_better != null &&
        isHeadlineResult(result) &&
        (includeAssistedInRanking || !isAssistedResult(result.protocol_condition)),
    )

    // A row's key has to name the OBSERVATION, not its position: the
    // reader's expanded rows survive a filter, a sort and the fold/flat
    // switch, and a key built from an array index reattaches that state
    // to whichever reading lands at the same offset. Two byte-identical
    // observations (a merged page's echo rows) still need distinct keys,
    // so a repeat carries an occurrence suffix.
    const seen = new Map<string, number>()

    return filteredResults.map((modelResult, index) => {
      const rank = ranks[index]
      const judge = judgeConditionSummary(modelResult.judge_condition, judgeDisplayName)
      const identity = observationKey(modelResult)
      const occurrence = seen.get(identity) ?? 0
      seen.set(identity, occurrence + 1)

      return {
        key: occurrence === 0 ? identity : `${identity}|#${occurrence}`,
        rank,
        modelResult,
        normalizedScore: normalizeScore(modelResult.score),
        judgeLabel: judge?.label ?? null,
        judgeTooltip: !judge
          ? undefined
          : judge.names.length > 1
            ? `Judges: ${judge.names.join(", ")}`
            : `Judge model id: ${judge.judges[0]}`,
      }
    })
  }, [filteredResults, includeAssistedInRanking, judgeDisplayName, lb.metric_config.lower_is_better])

  // Plotbox input: assisted runs stay out of the distribution stats and
  // the frontier cumulative-best regardless of the ranking toggle — a
  // "best" that needed the answer oracle is not a frontier. Non-headline
  // rows stay out for the same reason the ranking excludes them: one
  // model must contribute one measurement to a distribution.
  const unassistedLeaderboardRows = useMemo(
    () =>
      leaderboardRows.filter(
        (r) =>
          isHeadlineResult(r.modelResult) &&
          !isAssistedResult(r.modelResult.protocol_condition)
      ),
    [leaderboardRows]
  )

  // Context view: the study's own score for each model placed among the
  // community's published measurements. Server-built and pre-joined by
  // the producer; null unless this exact (collection, benchmark) pair
  // passed the bake gates.
  // The curated study sidecar, which arrives on the summary and is the
  // richer payload: it carries scaffold names, harvest dates and the
  // with-oracle companion that a derived one cannot. Where there is none,
  // the loader below offers the same view at a download's notice.
  //
  // A merged page gets neither. Its rows are already one per model and
  // source, so every reading the strip would draw is a row the reader can
  // see, and the strip would only redraw the table above it.
  const scaffoldContext = summary.merged_view
    ? undefined
    : (summary.collection?.context ?? undefined)
  const contextLoader = summary.merged_view || scaffoldContext
    ? undefined
    : crossSourceContextLoader
  // The derived payload is the whole benchmark at this page's own grain.
  // A sibling split or a subtask selection replaces the scores beside it
  // while the strip would go on showing the benchmark's, and the
  // multi-metric branch renders no distribution panel to carry it at all.
  // The curated payload is the page's own, but for one metric only.
  const contextApplies =
    scaffoldContext != null
      ? scaffoldContextMatchesMetric(
          scaffoldContext,
          { primaryMetricId: summary.primary_metric_id },
          {
            metrics: lb.leaderboard_metrics,
            primaryMetricId: lb.primary_metric_id,
            activeColumnKey: activeRootMetric?.column_key ?? null,
          },
        )
      : !hasMultiMetricLeaderboard &&
        lb.evaluation_id === summary.evaluation_id &&
        activeSlice === ALL_SLICE_KEY

  // Optional user-driven sort. `default` keeps the score-ordered rows
  // the ranker already produced. The rank label is always by score
  // regardless of row order — it's the model's standing on this metric,
  // not its position in the visible table.
  type RowSortKey =
    | "default"
    | "model"
    | "developer"
    | "score"
    | "evaluator"
    | "source"
    | "released"
    | "updated"
    /** One protocol axis, keyed by its study key. */
    | `protocol:${string}`
  const [userRowSort, setUserRowSort] = useState<{ key: RowSortKey; dir: "asc" | "desc" }>(
    { key: "default", dir: "desc" },
  )
  const sortedProtocolColumn =
    userRowSort.key.startsWith("protocol:")
      ? protocolColumns.find(
          (column) => column.key === userRowSort.key.slice("protocol:".length),
        ) ?? null
      : null

  const [openness, setOpenness] = useState<ModelOpenness[]>([...MODEL_OPENNESS_ORDER])

  // Whether a model's weights are open is a fact about the MODEL, so the
  // filter decides whole model groups and reads the producer's headline
  // reading to decide them. Judging each reading on its own row-local
  // metadata could drop a model's headline and leave one of its
  // secondary runs standing in for it in the fold.
  const opennessByModel = useMemo(() => {
    const byModel = new Map<string, unknown>()
    const fromHeadline = new Set<string>()
    for (const row of leaderboardRows) {
      const key = modelGroupKey(row.modelResult)
      const headline = isHeadlineResult(row.modelResult)
      if (fromHeadline.has(key) || (byModel.has(key) && !headline)) continue
      byModel.set(key, row.modelResult.model_info?.open_weights)
      if (headline) fromHeadline.add(key)
    }
    return byModel
  }, [leaderboardRows])

  // Weights filter narrows which standings are DISPLAYED; it deliberately
  // does not re-rank. A model's rank is its position in the full standings,
  // so filtering to open weights shows "best open model is #4 overall"
  // rather than renumbering it to #1 and losing that.
  const opennessVisibleRows = useMemo(
    () =>
      leaderboardRows.filter((row) =>
        matchesOpenness(
          opennessByModel.get(modelGroupKey(row.modelResult)),
          openness,
        )
      ),
    [leaderboardRows, opennessByModel, openness]
  )

  const opennessCounts = useMemo(() => {
    const tally: Partial<Record<ModelOpenness, number>> = {}
    for (const row of leaderboardRows) {
      if (summary.merged_view && !isHeadlineResult(row.modelResult)) continue
      const bucket = modelOpenness(row.modelResult.model_info?.open_weights)
      tally[bucket] = (tally[bucket] ?? 0) + 1
    }
    return tally
  }, [leaderboardRows, summary.merged_view])

  // Protocol filters narrow the same way the weights filter does: after
  // ranking, before pagination, so a filtered page still reports each
  // model's standing in the full field.
  const visibleRows = useMemo(() => {
    const active = protocolColumns
      .map((column) => ({ column, ids: protocolFilters.get(column.key) ?? [] }))
      .filter(({ ids }) => ids.length > 0)
    if (active.length === 0) return opennessVisibleRows
    return opennessVisibleRows.filter((row) =>
      active.every(({ column, ids }) =>
        ids.includes(protocolValueId(protocolReading(row.modelResult, column))),
      ),
    )
  }, [opennessVisibleRows, protocolColumns, protocolFilters, protocolReading])

  const protocolOptionsFor = useMemo(() => {
    const cache = new Map<string, ReturnType<typeof protocolFilterOptions>>()
    return (column: ProtocolColumn) => {
      const cached = cache.get(column.key)
      if (cached) return cached
      const options = protocolFilterOptions(
        leaderboardRows.map((row) => protocolReading(row.modelResult, column)),
        column,
      )
      cache.set(column.key, options)
      return options
    }
  }, [leaderboardRows, protocolReading])

  // A model and the judge / protocol readings sitting beneath it move
  // together. Sorting the flattened row list would immediately break that:
  // reversing it alone puts every secondary row ABOVE its own headline.
  const leaderboardGroups = useMemo(
    () =>
      groupByHeadlineModel(visibleRows, (row) => row.modelResult, {
        oneGroupPerModel: Boolean(summary.merged_view),
      }),
    [visibleRows, summary.merged_view]
  )

  // A study that ran one model under many configurations produced many
  // readings of one model, and listing them all at top level made the
  // standings unreadable, so a per-source page folds them under the
  // model's headline run and lets the reader unfold them.
  //
  // A merged page always shows one row per model: every source's reading
  // and every arm a source reports sit beneath it, each with its own
  // score, source and setup. What the model's row reports depends on the
  // combine rule (see combineSourceFolds below).
  const canFoldRows = !summary.merged_view && hasProtocolRows
  const [foldRows, setFoldRows] = useState(true)
  // Sorting or filtering by a protocol axis asks a question about the
  // runs, which a row standing for all of them cannot answer, so either
  // switches the table to the flat all-runs view. Ranks live on the
  // readings, so neither view renumbers anything.
  const combineSources = canCombineSources && appliedCombine !== "separate"
  const flatRunView = summary.merged_view
    ? sortedProtocolColumn != null || protocolFilterCount > 0
    : !canFoldRows || !foldRows || sortedProtocolColumn != null || protocolFilterCount > 0

  /** A reading shown on its own: the flat view's rows, and the judge
   *  readings a fold does not absorb. */
  const soloFold = (row: LeaderboardRow): LeaderboardFold => ({
    key: row.key,
    rank: row.rank,
    headlineRow: row,
    members: [row],
    score: row.modelResult.score,
    normalizedScore: row.normalizedScore,
    runCount: 1,
    minScore: row.modelResult.score,
    maxScore: row.modelResult.score,
    assistedCount: isAssistedResult(row.modelResult.protocol_condition) ? 1 : 0,
  })

  /**
   * One model's folded row.
   *
   * The score and the rank are the producer's headline run's, never a
   * statistic computed across the fold: the members are different
   * CONFIGURATIONS (token budget, thinking tokens, effort, answer
   * oracle), not repeated samples of one quantity, so averaging them
   * would report a number no run produced and rank it against models
   * that happen to have been run fewer times.
   *
   * The range beneath it is descriptive only, and spans the UNASSISTED
   * runs: a score the model reached by being told when its answer was
   * correct says nothing about how far the study's budgets moved it.
   * Assisted runs stay in the member list, badged.
   */
  const buildFold = (headlineRow: LeaderboardRow, members: LeaderboardRow[]): LeaderboardFold => {
    const unassisted = members.filter(
      (row) => !isAssistedResult(row.modelResult.protocol_condition)
    )
    const spread = summariseScoreSpread(unassisted.map((row) => row.modelResult.score))
    const score = headlineRow.modelResult.score
    return {
      key: headlineRow.key,
      rank: headlineRow.rank,
      headlineRow,
      members,
      score,
      normalizedScore: normalizeScore(score),
      runCount: spread?.n ?? 0,
      minScore: spread?.min ?? score,
      maxScore: spread?.max ?? score,
      assistedCount: members.length - unassisted.length,
    }
  }

  /**
   * Split a model's readings into the runs its folded row stands for and
   * the alternate judge panels it does not.
   *
   * A second judge panel is not another run of the model: it is another
   * reading of the same cell, and the producer already picked which
   * panel the model's number comes from. Those readings therefore keep
   * their own rows, unranked and labelled, exactly as they are without
   * folding.
   */
  const splitFoldMembers = (members: LeaderboardRow[]) => {
    const headlineRow = members.find((row) => isHeadlineResult(row.modelResult))
    // No headline means no reading the producer picked, and a fold has
    // nothing to report without one. Promoting `members[0]` would put a
    // secondary run's score and standing on a row that reads as the
    // model's, so the members stay flat and unranked instead.
    if (!headlineRow) return null
    const panel = headlineRow.modelResult.judge_condition ?? null
    const runs: LeaderboardRow[] = []
    const judgeReadings: LeaderboardRow[] = []
    for (const row of members) {
      if (row !== headlineRow && (row.modelResult.judge_condition ?? null) !== panel) {
        judgeReadings.push(row)
      } else {
        runs.push(row)
      }
    }
    return { headlineRow, runs, judgeReadings }
  }

  /**
   * A merged page's rows, one per model: the selected sources' readings of
   * that model combined by the rule the reader chose.
   *
   * Readings are combined only within one run condition (the whole
   * `protocol_condition`, where a missing condition is a condition of its
   * own): a reading at `max` effort with tools and one at `low` effort
   * are different measurements, so each condition is its own pool. Only
   * readings the backend placed on the metric's registry scale are
   * combined: those are one quantity in one unit. A raw reading
   * (`no_bounds`: the registry states no bounds, so nothing was converted)
   * can be a fraction beside another source's percent or points total, so
   * it is a pool of its own. Only headline, unassisted readings are
   * combined.
   *
   * The model's row reports its best pool and names that pool's
   * condition; the other pools and every reading stay listed behind its
   * expander. Standings are recomputed over the numbers the rows show,
   * because a rank assigned to one source's reading does not describe the
   * mean of three.
   */
  const combineSourceFolds = (rows: LeaderboardRow[]): LeaderboardFold[] => {
    const lowerIsBetter = lb.metric_config.lower_is_better
    const mode = appliedCombine === "best" ? "best" : "mean"
    const direction = lowerIsBetter ? 1 : -1
    const byModel = new Map<string, Map<string, LeaderboardRow[]>>()
    for (const row of rows) {
      const modelKey = modelGroupKey(row.modelResult)
      const poolKey = isOnCanonicalScale(row.modelResult.scale_conversion)
        ? `condition=${row.modelResult.protocol_condition ?? ""}`
        : `reading=${row.key}`
      const pools = byModel.get(modelKey) ?? new Map<string, LeaderboardRow[]>()
      byModel.set(modelKey, pools)
      const pool = pools.get(poolKey)
      if (pool) pool.push(row)
      else pools.set(poolKey, [row])
    }
    const folds: LeaderboardFold[] = []
    for (const [modelKey, poolsByKey] of byModel) {
      const members = [...poolsByKey.values()].flat()
      const pools: LeaderboardFold[] = []
      for (const [poolKey, poolMembers] of poolsByKey) {
        const counted = poolMembers.filter(
          (row) =>
            isHeadlineResult(row.modelResult) &&
            !isAssistedResult(row.modelResult.protocol_condition),
        )
        const combined = combineScores(
          counted.map((row) => row.modelResult.score),
          mode,
          lowerIsBetter,
        )
        if (!combined) continue
        // The reading closest to the reported number stands for the model's
        // metadata (name, developer, release date). The score is the pool's.
        const representative = [...counted].sort(
          (a, b) =>
            Math.abs(a.modelResult.score - combined.score) -
            Math.abs(b.modelResult.score - combined.score),
        )[0]
        pools.push({
          key: `combined|${modelKey}|${poolKey}`,
          rank: 0,
          headlineRow: representative,
          members: poolMembers,
          score: combined.score,
          normalizedScore: normalizeScore(combined.score),
          runCount: combined.n,
          minScore: combined.min,
          maxScore: combined.max,
          assistedCount: poolMembers.length - counted.length,
          combined: { mode, sources: combined.n },
        })
      }
      // Every model in view has a headline reading (see filteredResults),
      // so a model with no pool has no number to report and takes no row.
      if (pools.length === 0) continue
      pools.sort((a, b) => (a.score - b.score) * direction)
      folds.push({ ...pools[0], key: `combined|${modelKey}`, members, pools })
    }
    folds.sort(
      (a, b) =>
        Number(b.combined != null) - Number(a.combined != null) ||
        (a.score - b.score) * direction ||
        (a.headlineRow.modelResult.model_info.name ?? "").localeCompare(
          b.headlineRow.modelResult.model_info.name ?? "",
        ),
    )
    // No stated direction (sources disagree): nothing takes a standing.
    const ranks = scoreStandings(
      folds,
      (fold) => fold.score,
      (fold) => lowerIsBetter != null && fold.combined != null,
    )
    return folds.map((fold, index) => ({ ...fold, rank: ranks[index] }))
  }

  const foldedLeaderboardGroups = useMemo<LeaderboardFold[]>(() => {
    if (flatRunView) return visibleRows.map(soloFold)
    if (combineSources) return combineSourceFolds(visibleRows)
    if (summary.merged_view) {
      // Nothing is combined: the model's row is its best-ranked headline
      // reading as its source published it, and every reading keeps its
      // own standing. An arm that outscores it is listed beneath, unranked.
      // The model's rows arrive with its headline readings in score order
      // ahead of its arms, so the group sits where that reading ranks.
      return leaderboardGroups.map((members) => {
        const headline = members.find((row) => isHeadlineResult(row.modelResult)) ?? members[0]
        return members.length > 1 ? buildFold(headline, members) : soloFold(headline)
      })
    }
    const folds: LeaderboardFold[] = []
    for (const members of leaderboardGroups) {
      const split = splitFoldMembers(members)
      if (!split) {
        for (const row of members) folds.push(soloFold(row))
        continue
      }
      folds.push(buildFold(split.headlineRow, split.runs))
      for (const reading of split.judgeReadings) folds.push(soloFold(reading))
    }
    return folds
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flatRunView, combineSources, appliedCombine, leaderboardGroups, visibleRows, normalizeScore, summary.merged_view])

  const orderedLeaderboardRows = useMemo(() => {
    // A protocol axis is the one sort that reads a run rather than a
    // model, so it sorts the flat reading list the switch above already
    // put on screen. Ranks are assigned on the readings, so ordering by
    // budget renumbers nothing.
    if (sortedProtocolColumn) {
      const column = sortedProtocolColumn
      const dir = userRowSort.dir
      return visibleRows
        .map((row, index) => ({ row: row.modelResult, index, source: row }))
        .sort((a, b) => compareProtocolRows(a, b, column, dir, protocolReading))
        .map(({ source }) => soloFold(source))
    }
    // The rows are already "best first": descending for higher-is-better
    // metrics, ascending for lower-is-better. Sorting by score just
    // toggles that order verbatim.
    if (userRowSort.key === "default") return foldedLeaderboardGroups
    if (userRowSort.key === "score") {
      const best = scoreSortBaseDirection(lb.metric_config.lower_is_better)
      return userRowSort.dir === best
        ? foldedLeaderboardGroups
        : [...foldedLeaderboardGroups].reverse()
    }
    const parseTs = (d?: string | null): number | null => {
      if (!d) return null
      const t = new Date(d).getTime()
      return Number.isFinite(t) ? t : null
    }
    const evaluatorOrder: Record<string, number> = {
      first_party: 0,
      collaborative: 1,
      third_party: 2,
    }
    const sourceLabel = (r: ModelResultForBenchmark): string =>
      (r.source_metadata.source_name?.trim() ||
        r.source_metadata.source_organization_name?.trim() ||
        (typeof r.source_metadata.source_type === "string" ? r.source_metadata.source_type : "") ||
        "").toLowerCase()

    const dirSign = userRowSort.dir === "asc" ? 1 : -1

    // Every comparator reads the fold's HEADLINE row, so a model sorts
    // by its own metadata rather than by whichever reading happens to
    // sit first.
    return [...foldedLeaderboardGroups].sort((a, b) => {
      const ma = a.headlineRow.modelResult
      const mb = b.headlineRow.modelResult
      let cmp = 0
      switch (userRowSort.key) {
        case "model":
          cmp = (ma.model_info.name ?? "").localeCompare(mb.model_info.name ?? "")
          break
        case "developer":
          cmp = (ma.model_info.developer ?? "").localeCompare(mb.model_info.developer ?? "")
          break
        case "evaluator": {
          const av = evaluatorOrder[ma.source_metadata.evaluator_relationship] ?? 99
          const bv = evaluatorOrder[mb.source_metadata.evaluator_relationship] ?? 99
          cmp = av - bv
          break
        }
        case "source":
          cmp = sourceLabel(ma).localeCompare(sourceLabel(mb))
          break
        case "released":
        case "updated": {
          const ta = userRowSort.key === "released"
            ? parseTs(ma.model_info.release_date)
            : parseTs(ma.evaluation_timestamp)
          const tb = userRowSort.key === "released"
            ? parseTs(mb.model_info.release_date)
            : parseTs(mb.evaluation_timestamp)
          // Always push unknown timestamps to the bottom — flipping
          // direction shouldn't make missing data masquerade as old or
          // new; it's neither.
          if (ta == null && tb == null) cmp = 0
          else if (ta == null) return 1
          else if (tb == null) return -1
          else cmp = ta - tb
          break
        }
      }
      // Stable name fallback so equal keys don't shuffle on re-render.
      if (cmp === 0) cmp = (ma.model_info.name ?? "").localeCompare(mb.model_info.name ?? "")
      return cmp * dirSign
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    foldedLeaderboardGroups,
    visibleRows,
    userRowSort,
    sortedProtocolColumn,
    protocolReading,
    lb.metric_config.lower_is_better,
  ])

  /** One fold's readings, best first. No tags and no commentary: the
   *  list shows each run's own conditions and its own score, and lets
   *  the reader draw the comparison. */
  const foldMemberRows = (fold: LeaderboardFold) =>
    [...fold.members].sort((a, b) =>
      lb.metric_config.lower_is_better
        ? a.modelResult.score - b.modelResult.score
        : b.modelResult.score - a.modelResult.score
    )

  /** A fold's reading list. A combined model row lists each of its pools
   *  that combines several readings, followed by those readings, then any
   *  reading no pool took up. */
  const foldListing = (
    fold: LeaderboardFold,
  ): Array<{ pool: LeaderboardFold; row?: undefined } | { pool?: undefined; row: LeaderboardRow }> => {
    if (!fold.pools || fold.pools.length < 2) return foldMemberRows(fold).map((row) => ({ row }))
    const listed = new Set<LeaderboardRow>()
    const entries: Array<{ pool: LeaderboardFold } | { row: LeaderboardRow }> = []
    for (const pool of fold.pools) {
      if ((pool.combined?.sources ?? 0) > 1) entries.push({ pool })
      for (const row of foldMemberRows(pool)) {
        entries.push({ row })
        listed.add(row)
      }
    }
    for (const row of foldMemberRows(fold)) if (!listed.has(row)) entries.push({ row })
    return entries
  }

  /** The unassisted readings behind the number the row reports. On a
   *  combined model row that is its reported pool, not every reading. */
  const foldUnassistedRows = (fold: LeaderboardFold) =>
    foldMemberRows(fold.pools?.[0] ?? fold).filter(
      (member) => !isAssistedResult(member.modelResult.protocol_condition)
    )

  /** A model row is highlighted when any reading under it is. */
  const foldIsHighlighted = (fold: LeaderboardFold) =>
    rowHighlight != null && fold.members.some((member) => rowHighlight(member.modelResult))

  /** Whether a row's protocol cells summarise its fold's runs. A merged
   *  page's model row reports one reading, or one pool of readings under
   *  one condition, so its cells show that reading's own setup. */
  const foldShowsRange = (fold: LeaderboardFold) =>
    fold.members.length > 1 && !summary.merged_view

  /** The axis summary a folded row shows in place of one run's value:
   *  the study's own range across the runs the row stands for. */
  const foldProtocolSummary = (fold: LeaderboardFold, column: ProtocolColumn) =>
    summariseProtocolReadings(
      fold.members.map((member) => protocolReading(member.modelResult, column)),
      column,
    )

  /** Where the study's unassisted runs of this model landed, and how
   *  many assisted runs sit beside them. Descriptive only: no mean, no
   *  interval, because the runs are different configurations rather
   *  than repeated samples of one quantity. */
  const formatSingleScore = (v: number | null | undefined) =>
    proportionAsPercent(lb.metric_config.unit)
      ? formatMetricScore(v, lb.metric_config.unit)
      : formatRawScore(v, undefined)

  const foldRangeLabel = (fold: LeaderboardFold): string | null => {
    const parts: string[] = []
    if (fold.combined) {
      // A combined row's number is a statistic, so the label names the
      // statistic and the spread it summarises. A model measured under
      // several run conditions also names the condition the row reports.
      const label = combineLabel(fold.combined.mode, fold.combined.sources)
      if (label) {
        parts.push(
          fold.maxScore - fold.minScore > 1e-9
            ? `${label} · ${formatSingleScore(fold.minScore)}–${formatSingleScore(fold.maxScore)}`
            : label,
        )
      }
      const otherPools = (fold.pools?.length ?? 1) - 1
      if (otherPools > 0) {
        parts.push(
          `${statedSetupText(fold.headlineRow.modelResult)} · ${otherPools} other ${otherPools === 1 ? "setup" : "setups"} listed`,
        )
      }
      return parts.length > 0 ? parts.join(" · ") : null
    }
    // A merged page's model row stands for readings from several sources
    // and arms; a per-source fold stands for one study's runs.
    const unit = summary.merged_view ? "readings" : "runs"
    if (fold.runCount > 1) {
      parts.push(
        fold.maxScore - fold.minScore > 1e-9
          ? `${formatSingleScore(fold.minScore)} to ${formatSingleScore(fold.maxScore)} across ${fold.runCount} ${unit}`
          : `${formatSingleScore(fold.minScore)} across ${fold.runCount} ${unit}`,
      )
    }
    if (fold.assistedCount > 0) {
      parts.push(
        `${fold.assistedCount} assisted ${fold.assistedCount === 1 ? "run" : "runs"} also listed`,
      )
    }
    return parts.length > 0 ? parts.join(" · ") : null
  }

  // The models line counts the page's STANDINGS, not its table rows: a
  // model's judge and protocol readings are extra readings of the same
  // model, and only one of them carries the standing.
  const rankedRowCount = useMemo(
    () => leaderboardRows.filter((r) => r.rank > 0).length,
    [leaderboardRows]
  )

  // The score bars assume scores sit inside the metric's declared range.
  // Some sources declare 0–1 and report 0–100 (or declare nothing), which
  // would put every bar far past its track. When any row falls outside
  // the declared range, the bars are drawn against the highest score on
  // the board instead, so they still compare rows.
  const barFraction = useMemo(() => {
    const top = Math.max(0, ...orderedLeaderboardRows.map((fold) => fold.normalizedScore).filter(Number.isFinite))
    const scale = top > 1 ? top : 1
    return (normalized: number) => Math.min(1, Math.max(0, normalized / scale))
  }, [orderedLeaderboardRows])

  const LEADERBOARD_PAGE_SIZE = 50
  const pagedLeaderboardRows = useMemo(
    () => orderedLeaderboardRows.slice(0, leaderboardPage * LEADERBOARD_PAGE_SIZE),
    [orderedLeaderboardRows, leaderboardPage]
  )

  // A narrowed table starts at its own first page: keeping the reader on
  // page 3 of a selection that may be one page long shows nothing.
  const protocolFilterKey = useMemo(
    () =>
      Array.from(protocolFilters.entries())
        .map(([axis, ids]) => `${axis}=${[...ids].sort().join(",")}`)
        .sort()
        .join("&"),
    [protocolFilters],
  )
  const activeMetricResetKey =
    metricBarOverride?.value ?? activeRootMetric?.column_key ?? ""
  // A page number and an expanded row both describe the rows currently on
  // screen. Narrowing the selection, switching metrics, or switching between
  // one row per model and one row per run replaces those rows, so both are
  // reset rather than carried across to whatever now sits at the same offset.
  useEffect(() => {
    setLeaderboardPage(1)
    setExpandedRows({})
  }, [protocolFilterKey, flatRunView, activeMetricResetKey, appliedCombine, sourceSelection])

  // First click on a column picks a sensible initial direction (alpha
  // for text, "best/most-recent first" for numeric/date). Second click
  // flips. Third click returns to the page's natural order.
  const naturalDir = (key: Exclude<RowSortKey, "default">): "asc" | "desc" =>
    key === "model" ||
    key === "developer" ||
    key === "evaluator" ||
    key === "source" ||
    key.startsWith("protocol:")
      ? "asc"
      : "desc"

  // The direction the page's natural order already reads in: ascending on a
  // lower-is-better metric, where the best score is the smallest.
  const scoreBaseDir = scoreSortBaseDirection(lb.metric_config.lower_is_better)

  const cycleRowSort = (key: Exclude<RowSortKey, "default">) =>
    setUserRowSort((prev) => {
      // For "score" the default order already IS the metric's own
      // direction, so the visible first-click flip is to the other one.
      if (key === "score") {
        if (prev.key !== "score") {
          return { key: "score", dir: scoreBaseDir === "asc" ? "desc" : "asc" }
        }
        return { key: "default", dir: "desc" }
      }
      const initial = naturalDir(key)
      if (prev.key !== key) return { key, dir: initial }
      if (prev.dir === initial) return { key, dir: initial === "asc" ? "desc" : "asc" }
      return { key: "default", dir: "desc" }
    })

  const rowSortIndicator = (key: Exclude<RowSortKey, "default">): "↑" | "↓" | null => {
    if (key === "score") {
      // The default order is one folded row per model, strictly by the
      // number each reports — a real score ordering, so the arrow is
      // honest again.
      if (userRowSort.key === "default") return scoreBaseDir === "asc" ? "↑" : "↓"
      if (userRowSort.key === "score") return userRowSort.dir === "asc" ? "↑" : "↓"
      return null
    }
    if (userRowSort.key !== key) return null
    return userRowSort.dir === "asc" ? "↑" : "↓"
  }

  // `metric_config` describes the `primary_metric_id` metric only. On a page
  // with several root metrics its direction and scale are named as the active
  // metric's, never borrowed across measures.
  const activeMetricLabel = activeRootMetric ? getMetricChipLabel(activeRootMetric) : null
  const primaryMetricPrefix = activeMetricLabel ? `${activeMetricLabel}: ` : ""
  const effectiveHeroLowerIsBetter = isNonPrimaryRootMetric
    ? (activeRootMetric?.lower_is_better ?? null)
    : lb.metric_config.lower_is_better
  const effectiveHeroScoreType = isNonPrimaryRootMetric
    ? (activeRootMetric?.unit || "score")
    : lb.metric_config.score_type
  const effectiveSpecScaleConfig = isNonPrimaryRootMetric
    ? {
        min_score: activeRootMetric?.min_score ?? null,
        max_score: activeRootMetric?.max_score ?? null,
        scale_kind: null,
      }
    : effectiveMetricScaleConfig
  // The published range of the metric the page ranks on, stated in the
  // unit its leaderboard cells use.
  const activeScoreRange = (() => {
    if (effectiveSpecScaleConfig.scale_kind === "unbounded") return null
    const ranksColumn = hasMultiMetricLeaderboard && activeRootMetric != null
    const unit = ranksColumn ? activeRootMetric.unit : lb.metric_config.unit
    const scores = ranksColumn
      ? (lb.leaderboard_rows ?? []).map((row) => row.values[activeRootMetric.column_key])
      : observedLeaderboardScores
    const asPercent = ranksColumn
      ? !(keepPublishedLayout && isProportionUnit(unit)) && columnShowsAsPercent(unit, scores)
      : proportionAsPercent(unit)
    return scoreRangeLabel({
      min: effectiveSpecScaleConfig.min_score,
      max: effectiveSpecScaleConfig.max_score,
      scores,
      asPercent,
      unit,
    })
  })()
  const scoreDirectionLabel = `${primaryMetricPrefix}${
    effectiveHeroLowerIsBetter == null
      ? lb.merged_view
        ? "Sources disagree on direction"
        : "Direction not reported"
      : effectiveHeroLowerIsBetter
        ? "Lower scores rank higher"
        : "Higher scores rank higher"
  }`
  const scaleLabel = (cfg: {
    min_score?: number | null
    max_score?: number | null
    scale_kind?: "bounded" | "unbounded" | null
  }) => formatScaleBounds(cfg)
  const leaderboardTitle = isResearchView ? "Leaderboard" : "Reporting Comparison"
  const sourceDatasetLabel = summary.source_data?.hf_repo ?? summary.source_data?.dataset_name ?? "Summary source"
  const leaderboardDescription = isResearchView
    ? lb.metric_config.lower_is_better === null && !lb.merged_view
      ? "Model scores for this benchmark. The metric has no reported direction, so models are not ranked."
      : "Models ranked by raw score for this benchmark."
    : "Model results with benchmark context, upstream dataset detail, and optional instance-data links."

  const activeProtocolColumnKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const [k, vals] of Object.entries(protocolFilters)) {
      if (vals && vals.length > 0) keys.add(k)
    }
    if (userRowSort.key.startsWith("protocol:")) {
      keys.add(userRowSort.key.slice("protocol:".length))
    }
    return keys
  }, [protocolFilters, userRowSort.key])

  const partitionedProtocolColumns = useMemo(
    () =>
      partitionSparseProtocolColumns(protocolColumns, leaderboardRows, protocolReading, {
        isMergedView: Boolean(summary.merged_view),
        alwaysVisibleKeys: activeProtocolColumnKeys,
      }),
    [protocolColumns, leaderboardRows, protocolReading, summary.merged_view, activeProtocolColumnKeys],
  )
  const sparseProtocolColumns = partitionedProtocolColumns.sparse
  const emptyProtocolColumnKeys = useMemo(
    () => new Set(partitionedProtocolColumns.empty.map((c) => c.key)),
    [partitionedProtocolColumns.empty],
  )
  const visibleProtocolColumns = useMemo(
    () =>
      showSparseProtocolColumns
        ? protocolColumns.filter((c) => !emptyProtocolColumnKeys.has(c.key))
        : partitionedProtocolColumns.visible,
    [showSparseProtocolColumns, protocolColumns, emptyProtocolColumnKeys, partitionedProtocolColumns.visible],
  )
  const showAdditionalDetailsColumn =
    !showSparseProtocolColumns &&
    sparseProtocolColumns.length >= 2
  const sparseProtocolColumnKeySet = useMemo(
    () => new Set(sparseProtocolColumns.map((c) => c.key)),
    [sparseProtocolColumns],
  )
  const mobileProtocolColumns = useMemo(
    () =>
      showAdditionalDetailsColumn
        ? [...visibleProtocolColumns, ...sparseProtocolColumns]
        : visibleProtocolColumns,
    [showAdditionalDetailsColumn, visibleProtocolColumns, sparseProtocolColumns],
  )
  const shownProtocolKeys = useMemo(
    () => new Set(mobileProtocolColumns.map((column) => column.key)),
    [mobileProtocolColumns],
  )
  const unshownRunConditions = (result: ModelResultForBenchmark) =>
    statedRunConditionColumns(result.protocol_condition, declaredAxesOf(result), shownProtocolKeys)
  /** The columns a fold's reading list needs: the page's own, then any
   *  always-shown run condition a reading states that the page has no
   *  column for. */
  const foldListColumns = (fold: LeaderboardFold): ProtocolColumn[] => {
    const keys = new Set(protocolColumns.map((column) => column.key))
    const extra: ProtocolColumn[] = []
    for (const member of fold.members) {
      for (const column of statedRunConditionColumns(
        member.modelResult.protocol_condition,
        declaredAxesOf(member.modelResult),
        keys,
      )) {
        keys.add(column.key)
        extra.push(column)
      }
    }
    return [...protocolColumns, ...extra]
  }
  const desktopTableColSpan =
    7 + visibleProtocolColumns.length + (showAdditionalDetailsColumn ? 1 : 0)

  const toggleRow = (key: string) =>
    setExpandedRows((current) => ({
      ...current,
      [key]: !current[key],
    }))

  // Prefer the curated family name from hierarchy.json — the producer's
  // composite_benchmark_name often equals the eval's own slug (e.g.
  // "cyse2_interpreter_abuse"), so the header repeats itself. When the
  // hierarchy resolves a different parent family ("CySE2"), use that instead.
  const hierarchyHeaderOrg = (() => {
    const familyName = hierarchyLocation?.familyDisplayName?.trim()
    if (!familyName || familyName === summary.evaluation_name) {
      return null
    }
    return familyName
  })()
  // A curated collection's composite is named after the study, which is not
  // the source of the page's results (the "Reported by" line names that), so
  // a study page carries no such badge.
  const headerOrg = summary.collection?.curated
    ? null
    : (hierarchyHeaderOrg
      ?? (summary.composite_benchmark_name && summary.composite_benchmark_name !== summary.evaluation_name
        ? summary.composite_benchmark_name
        : null))

  // Surface the evaluator (org that ran the eval) as a hero kicker. Two
  // benchmarks can share the same upstream dataset (e.g. TIGER-Lab/MMLU-Pro
  // re-evaluated by both TIGER-Lab and Arcadia Impact) and otherwise look
  // identical in chrome — naming the evaluator up-front is the cheapest
  // way to make the pages visually distinct.
  const evaluatorList = summary.evaluator_names ?? []
  // Validated evaluators (de-aliased names, same space as evaluator_names),
  // straight from the backend rollup — used to badge the "Reported by" names.
  const verifiedEvaluators = useMemo(
    () => new Set(summary.verified_evaluator_names ?? []),
    [summary.verified_evaluator_names],
  )

  // De-aliased evaluator names that have a /evaluators/<slug> page. The header
  // renders these names directly (always linkable); the per-row Source column
  // shows a *raw* source name, so we resolve it case-insensitively against the
  // known evaluator names and only link when it maps to a real evaluator page.
  // We key on the union of summary + active-split evaluator names so a split
  // view's Source cells still resolve.
  const knownEvaluatorByLower = useMemo(() => {
    const m = new Map<string, string>()
    for (const n of [...(summary.evaluator_names ?? []), ...(lb.evaluator_names ?? [])]) {
      const t = (n ?? "").trim()
      if (t) m.set(t.toLowerCase(), t)
    }
    return m
  }, [summary.evaluator_names, lb.evaluator_names])

  // Resolve a (raw or de-aliased) org name to a known evaluator's de-aliased
  // name, or null when it isn't a known evaluator (→ render plain text). The
  // per-row Source value is the *raw* source name (e.g. "crfm"), which can be
  // an alias of a de-aliased evaluator ("Stanford CRFM"); when it doesn't match
  // directly but the eval has exactly one evaluator, that row unambiguously
  // belongs to it, so we link to the sole evaluator, but only once that
  // sole value is itself an org with an evaluator page, or the fallback
  // sends every row's Source cell to whatever single string the page
  // happens to carry.
  const isKnownEvaluator = useKnownEvaluator()
  const soleEvaluator = (() => {
    if (knownEvaluatorByLower.size !== 1) return null
    const only = Array.from(knownEvaluatorByLower.values())[0]
    if (!isKnownEvaluator(only)) return null
    return only
  })()
  const resolveEvaluatorName = (raw: string | undefined | null): string | null => {
    const t = (raw ?? "").trim()
    if (!t) return null
    return knownEvaluatorByLower.get(t.toLowerCase()) ?? soleEvaluator
  }

  const activeMetricNarrative = isNonPrimaryRootMetric
    ? (activeRootMetric?.canonical_display_name?.trim() ||
        `${activeMetricLabel ?? "Selected metric"} reported on ${summary.evaluation_name}.`)
    : summary.metric_config.evaluation_description

  // Crisp 1–2 sentence benchmark description for the leaderboard masthead.
  // Guards against ancestor-card leak (same check as PolicyOverview) and
  // deduplicates downstream against BenchmarkCardPanel and PolicyOverview.
  const mastheadDesc = useMemo(() => {
    const card = summary.benchmark_card
    const cardName = card?.benchmark_details?.name
    const cardNameNorm = normalizeEvalIdentifier(cardName)
    const evalIdentifiers = [
      summary.evaluation_name,
      summary.benchmark_id,
      summary.composite_benchmark_key,
      summary.composite_benchmark_name,
      summary.canonical_display_name,
      summary.evaluation_id,
    ].map(normalizeEvalIdentifier)
    const cardMatchesEval =
      !cardName ||
      evalIdentifiers.some(
        (id) =>
          id.length > 0 &&
          cardNameNorm.length > 0 &&
          (id.includes(cardNameNorm) || cardNameNorm.includes(id)),
      )

    const overview = cardMatchesEval ? card?.benchmark_details?.overview : null
    const goal = cardMatchesEval ? card?.purpose_and_intended_users?.goal : null
    const splitCount =
      (summary.subtasks?.length ?? 0) +
      (summary.leaderboard_metrics?.filter((m) => m.scope === "subtask").length ?? 0)
    const isParentMultiSlice = (summary.leaderboard_metrics?.length ?? 0) > 1 && splitCount > 1

    const fromOverview = extractCrispDescription(overview, displayName)
    if (fromOverview) return { ...fromOverview, source: "overview" as const }
    const fromGoal = extractCrispDescription(goal, displayName)
    if (fromGoal) return { ...fromGoal, source: "goal" as const }
    if (!isParentMultiSlice) {
      const fromMetric = extractCrispDescription(activeMetricNarrative, displayName)
      if (fromMetric) return { ...fromMetric, source: "metric" as const }
    }
    return null
  }, [
    summary.benchmark_card,
    summary.evaluation_name,
    summary.benchmark_id,
    summary.composite_benchmark_key,
    summary.composite_benchmark_name,
    summary.canonical_display_name,
    summary.evaluation_id,
    summary.subtasks,
    summary.leaderboard_metrics,
    displayName,
    activeMetricNarrative,
  ])

  const benchmarkCardKnownIssues = useMemo(
    () =>
      getKnownIssues(
        summary.evaluation_name,
        summary.composite_benchmark_name,
        summary.composite_benchmark_key,
        summary.family_id,
        summary.benchmark_id,
        summary.benchmark_card?.benchmark_details?.name,
      ),
    [
      summary.evaluation_name,
      summary.composite_benchmark_name,
      summary.composite_benchmark_key,
      summary.family_id,
      summary.benchmark_id,
      summary.benchmark_card?.benchmark_details?.name,
    ],
  )

  const hasBenchmarkCard = useMemo(
    () =>
      hasRenderableBenchmarkCard(summary.benchmark_card, {
        evaluationName: summary.evaluation_name,
        isResearchView,
        suppressDescriptionText: mastheadDesc?.full ?? mastheadDesc?.short ?? null,
        knownIssuesCount: benchmarkCardKnownIssues.length,
      }),
    [
      summary.benchmark_card,
      summary.evaluation_name,
      isResearchView,
      mastheadDesc,
      benchmarkCardKnownIssues.length,
    ],
  )

  const canShowTradeoff = useMemo(() => {
    const count = Math.max(
      countedResults.length,
      lb.leaderboard_rows?.length ?? 0,
      lb.models_count ?? 0,
    )
    return count >= 3
  }, [countedResults, lb.leaderboard_rows, lb.models_count])

  const singleMetricEmbedParam = (() => {
    if (!metricBarOverride?.value) return null
    const activeItem = metricBarOverride.items.find(
      (item) => item.key === metricBarOverride.value,
    )
    if (activeItem?.isDefault) return null
    return metricBarOverride.value
  })()
  const activeMetricParam = metricBarOverride
    ? singleMetricEmbedParam
    : isNonPrimaryRootMetric
      ? (activeRootMetric?.column_key ?? null)
      : null

  const evalChartEmbedVariants = useMemo<EmbedVariant[]>(() => {
    const metricsCount = Math.max(
      1,
      summary.metrics_count ?? summary.leaderboard_metrics?.length ?? 1,
    )
    const activeSourceSlug = sourceSelection.length === 1 ? sourceSelection[0] : null
    const activeSliceParam = splitConfig?.label === "Slice" ? splitConfig.activeId : null
    const base = buildEvalChartEmbedVariants(summary.evaluation_id, {
      metricsCount,
      source: activeSourceSlug,
      metric: activeMetricParam,
      slice: activeSliceParam,
    })
    const pathId = routeIdToPath(summary.evaluation_id)
    const metricAmp = activeMetricParam ? `&metric=${encodeURIComponent(activeMetricParam)}` : ""
    const extras: EmbedVariant[] = [
      {
        id: "signals",
        label: "Signals",
        embedPath: buildEvalSignalsEmbedPath(summary.evaluation_id, { source: activeSourceSlug }),
        defaultHeight: 220,
      },
      {
        id: "both",
        label: "Distribution + Frontier",
        embedPath: `/embed/eval/distribution/${pathId}?view=both${metricAmp}`,
        defaultHeight: 420,
      },
    ]
    if (scaffoldContext && contextApplies) {
      extras.push({
        id: "context",
        label: "Context",
        embedPath: `/embed/eval/distribution/${pathId}?view=context${metricAmp}`,
        defaultHeight: 420,
      })
    }
    return [...base, ...extras]
  }, [
    summary.evaluation_id,
    summary.metrics_count,
    summary.leaderboard_metrics?.length,
    sourceSelection,
    activeMetricParam,
    splitConfig?.label,
    splitConfig?.activeId,
    scaffoldContext,
    contextApplies,
  ])

  const glanceMetricSwitcher = useMemo<GlanceMetricSwitcher | null>(() => {
    if (metricBarOverride && metricBarOverride.items.length > 1) {
      return {
        items: metricBarOverride.items.map((item) => ({
          key: item.key,
          label: item.label,
          count: item.count,
          isDefault: item.isDefault,
        })),
        activeKey: metricBarOverride.value ?? null,
        onSelect: (nextKey) => metricBarOverride.onChange(nextKey),
      }
    }
    if (
      hasMultiMetricLeaderboard &&
      evalMetricFilterItems.length > 1 &&
      !lb.merged_view &&
      splitConfig?.label !== "Metric"
    ) {
      return {
        items: evalMetricFilterItems.map((item) => ({
          key: item.key,
          label: item.label,
          count: item.count,
          isDefault: item.isDefault,
        })),
        activeKey: activeRootMetric?.column_key ?? null,
        onSelect: (nextKey) => handleSelectRootMetric(nextKey),
      }
    }
    return null
  }, [
    metricBarOverride,
    hasMultiMetricLeaderboard,
    evalMetricFilterItems,
    lb.merged_view,
    splitConfig?.label,
    activeRootMetric?.column_key,
    handleSelectRootMetric,
  ])

  const metricFilterBarNode = metricBarOverride ? (
    <MetricFilterBar
      dataEvalBar
      {...metricBarOverride}
      className={`mb-4 ${metricBarOverride.className ?? ""}`.trim()}
    />
  ) : hasMultiMetricLeaderboard &&
    (evalMetricFilterItems.length > 1 || isNonPrimaryRootMetric) &&
    !lb.merged_view &&
    splitConfig?.label !== "Metric" ? (
    <MetricFilterBar
      dataEvalBar
      className="mb-4"
      label="Metric"
      items={evalMetricFilterItems}
      value={activeRootMetric?.column_key ?? null}
      onChange={handleSelectRootMetric}
      defaultItem={
        primaryLeaderboardMetric
          ? undefined
          : {
              label: "All measures",
              chipLabel: "All measures",
              sublabel: "unfiltered matrix",
              count: (lb.leaderboard_rows ?? []).length,
            }
      }
      countNoun={{ singular: "model", plural: "models" }}
      searchPlaceholder="Filter measures…"
      statusText={
        activeRootMetric
          ? `Showing ${activeMetricStats?.modelsCount ?? 0} of ${(lb.leaderboard_rows ?? []).length} ${(lb.leaderboard_rows ?? []).length === 1 ? "model" : "models"} reporting this measure`
          : `All ${(lb.leaderboard_rows ?? []).length} ${(lb.leaderboard_rows ?? []).length === 1 ? "model" : "models"} · ${evalMetricFilterItems.length} measures`
      }
    />
  ) : null


  // The board's own chart, which reads its unit and direction.
  const distributionChart = (points: Array<{ result: ModelResultForBenchmark; rank: number | null }>) =>
    points.length >= 3 ? (
      <ScoreDistribution
        series={[{
          key: "primary",
          label: scoreColumnLabel,
          values: points.map((p) => p.result.score),
          unit: lb.metric_config.unit,
          lowerIsBetter: lb.metric_config.lower_is_better,
          points: points.map(({ result, rank }) => ({
            score: result.score,
            releaseDate: result.model_info.release_date,
            modelName: result.model_info.name,
            developer: result.model_info.developer ?? null,
            rank,
            provenance:
              result.source_metadata?.evaluator_relationship === "first_party"
                ? "first_party"
                : result.source_metadata?.evaluator_relationship === "third_party"
                  ? "third_party"
                  : "unspecified",
          })),
        }]}
        context={scaffoldContext}
        contextLoader={contextLoader}
        contextApplies={contextApplies}
      />
    ) : null
  const leaderboardDistribution = distributionChart(
    unassistedLeaderboardRows.map((r) => ({ result: r.modelResult, rank: r.rank })),
  )
  // The glance band describes the whole benchmark, so where it has no
  // comparable higher-is-better field (lower-is-better or unbounded boards)
  // it draws this chart over every unassisted headline row, before the
  // board's own filters; the chart ranks within what it draws.
  const benchmarkDistribution = distributionChart(
    sortedResults
      .filter((result) => isHeadlineResult(result) && !isAssistedResult(result.protocol_condition))
      .map((result) => ({ result, rank: null })),
  )

  return (
    <div className="space-y-5">
      {/* COMPACT 2-COLUMN MASTHEAD (<= 130px) ----------------- */}
      <header className="eval-masthead motion-academic-enter">
        <div className="eval-masthead-main">
          {evaluatorList.length > 0 && (
            <div className="eval-masthead-kicker">
              <span>Reported by</span>
              <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {evaluatorList.slice(0, 2).map((name, i) => {
                  const logoSrc = resolveEvalSourceLogoSrc(name, orgMeta)
                  const jointParts = logoSrc ? null : jointEvaluatorParts(name, orgMeta)
                  return (
                    <span key={name} className="eval-reported-org" style={{ color: "var(--fg)" }}>
                      {jointParts ? (
                        jointParts.map((part, partIndex) => (
                          <Fragment key={part.name}>
                            {partIndex > 0 && <span style={{ color: "var(--fg-subtle)" }}>/</span>}
                            <EvalSourceLogo src={part.logoSrc} size={14} />
                            <EvaluatorName display={part.name} linkName={resolveEvaluatorName(name)} />
                          </Fragment>
                        ))
                      ) : (
                        <>
                          <EvalSourceLogo src={logoSrc} size={14} />
                          <EvaluatorName display={name} linkName={resolveEvaluatorName(name)} />
                        </>
                      )}
                      <VerifiedBadge
                        verified={verifiedEvaluators.has(name)}
                        recognized={isRecognizedEvaluator(name)}
                        size="sm"
                        className="align-middle"
                      />
                      {i < Math.min(evaluatorList.length, 2) - 1 ? (
                        <span style={{ color: "var(--fg-subtle)", marginLeft: -3 }}>,</span>
                      ) : null}
                    </span>
                  )
                })}
                {evaluatorList.length > 2 ? (
                  <span>+{evaluatorList.length - 2} more</span>
                ) : null}
              </span>
            </div>
          )}
          <h1 className="eval-masthead-h1">{displayName}</h1>
          <div className="eval-masthead-badges">
            {headerOrg && (
              <>
                <span>{headerOrg}</span>
                <span style={{ color: "var(--fg-subtle)" }}>·</span>
              </>
            )}
            {effectiveHeroScoreType && (
              <>
                <span>{effectiveHeroScoreType}</span>
                <span style={{ color: "var(--fg-subtle)" }}>·</span>
              </>
            )}
            <span>
              {primaryMetricPrefix}
              {effectiveHeroLowerIsBetter == null
                ? lb.merged_view
                  ? "Sources disagree on direction"
                  : "Direction not reported"
                : effectiveHeroLowerIsBetter
                  ? "Lower is better ↓"
                  : "Higher is better ↑"}
            </span>
            {activeScoreRange && (
              <>
                <span style={{ color: "var(--fg-subtle)" }}>·</span>
                <span>Scale {activeScoreRange}</span>
              </>
            )}
            {lb.derived_tags && lb.derived_tags.some((t) => t !== "general") && (
              <>
                <span style={{ color: "var(--fg-subtle)" }}>·</span>
                <span>{lb.derived_tags.filter((t) => t !== "general").map(tagLabel).join(", ")}</span>
              </>
            )}
            {lb.tags?.languages && lb.tags.languages.length > 0 && (
              <>
                <span style={{ color: "var(--fg-subtle)" }}>·</span>
                <span>{lb.tags.languages.slice(0, 3).join(", ")}</span>
              </>
            )}
          </div>
          {mastheadDesc && (
            <p className="eval-masthead-lede" title={mastheadDesc.full}>
              {mastheadDesc.short}
            </p>
          )}
        </div>

        <div className="eval-masthead-side">
          <div className="eval-masthead-actions">
            {canCombineSources && mergedSources && mergedSources.length > 0 && (() => {
              const selectedMergedSource =
                sourceSelection.length === 1
                  ? mergedSources.find((src) => src.slug === sourceSelection[0])
                  : undefined
              return (
                <div className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter by source"
                    className="ec-select max-w-full min-w-0"
                    style={{ fontSize: 12.5, height: 30, padding: "2px 24px 2px 10px", maxWidth: 220 }}
                    value={sourceSelection.length === 1 ? sourceSelection[0] : "__all__"}
                    onChange={(e) => {
                      const val = e.target.value
                      setSourceSelection(val === "__all__" ? [] : [val])
                    }}
                  >
                    <option value="__all__">All {mergedSources.length} sources</option>
                    {mergedSources.map((src) => (
                      <option key={src.slug} value={src.slug}>
                        {src.name} ({src.models})
                      </option>
                    ))}
                  </select>
                  {selectedMergedSource?.href && (
                    <Link
                      href={selectedMergedSource.href}
                      prefetch={false}
                      className="font-mono text-[10.5px] text-[color:var(--fg-muted)] hover:text-[color:var(--accent)] underline underline-offset-2 whitespace-nowrap"
                      title={`Open ${selectedMergedSource.name}'s own evaluation page`}
                    >
                      Open source page ↗
                    </Link>
                  )}
                </div>
              )
            })()}
            {hasBenchmarkCard && summary.benchmark_card && (
              <button
                type="button"
                className={`eval-card-trigger${benchmarkCardOpen ? " open" : ""}`}
                aria-expanded={benchmarkCardOpen}
                data-benchmark-card-trigger
                onClick={() => setBenchmarkCardOpen((prev) => !prev)}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Benchmark card</span>
                {benchmarkCardOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <RawDataButton
              evalSummary={rawDataEvalSummary}
              mergedSummary={mergedSummary}
              constituentSources={mergedSources}
              selectedMetricId={metricBarOverride?.value ?? selectedMetricId ?? null}
              selectedSliceId={mergedSummary?.selected_slice_id ?? null}
            />
          </div>
        </div>
      </header>

      <BenchmarkAuditsPanel benchmarkId={summary.benchmark_id} />

      {/* BENCHMARK CARD — collapsed by default, toggled from the masthead trigger */}
      {hasBenchmarkCard && summary.benchmark_card && benchmarkCardOpen && (
        <BenchmarkCardCollapsible
          card={summary.benchmark_card}
          sourcePath={summary.benchmark_card_source_path}
          isResearchView={isResearchView}
          defaultOpen={true}
          open={benchmarkCardOpen}
          onOpenChange={setBenchmarkCardOpen}
          defaultRisksOpen={false}
          evaluationName={summary.evaluation_name}
          sourceDataFallback={
            summary.source_data && !Array.isArray(summary.source_data)
              ? summary.source_data
              : null
          }
          suppressDescriptionText={mastheadDesc?.full ?? mastheadDesc?.short ?? null}
          knownIssues={benchmarkCardKnownIssues}
        />
      )}

      {/* AT A GLANCE (Summary view only) — pinned above the glance band
          so non-technical readers land on plain-language framing first. */}
      {!isResearchView && (
        <PolicyOverview
          summary={summary}
          activeMetric={
            isNonPrimaryRootMetric && activeMetricLabel
              ? { label: activeMetricLabel, lowerIsBetter: effectiveHeroLowerIsBetter }
              : undefined
          }
          modelsCount={activeMetricStats?.modelsCount}
          shownMastheadDescription={mastheadDesc?.full ?? mastheadDesc?.short ?? null}
          shownMastheadShort={mastheadDesc?.short ?? null}
        />
      )}

      {/* CHARTS BAND — Overview (Distribution & Frontier) + lazy Tradeoff scatter
          + unified EmbedButton exposing Distribution, Frontier, Tradeoff,
          Multi-metric grid, and Signals embed routes. */}
      {(hasGlanceBand || canShowTradeoff) && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hasGlanceBand && canShowTradeoff ? (
              <div className="ec-mode-toggle" role="tablist" aria-label="Benchmark visualizations">
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveChartTab === "overview"}
                  className={effectiveChartTab === "overview" ? "on" : ""}
                  onClick={() => setChartPanelTab("overview")}
                >
                  Distribution &amp; Frontier
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveChartTab === "tradeoff"}
                  className={effectiveChartTab === "tradeoff" ? "on" : ""}
                  onClick={() => setChartPanelTab("tradeoff")}
                >
                  Tradeoff
                </button>
              </div>
            ) : (
              <span />
            )}
            <EmbedButton
              label="Embed chart"
              defaultHeight={460}
              size="sm"
              variants={evalChartEmbedVariants}
            />
          </div>

          {effectiveChartTab === "overview" ? (
            hasGlanceBand ? (
              <BenchmarkGlanceBand
                benchmarkId={summary.is_slice ? null : summary.benchmark_id}
                metric={activeMetricParam}
                sliceId={mergedSummary?.grain === "slice" ? mergedSummary.selected_slice_id : null}
                metricSwitcher={glanceMetricSwitcher}
                fieldFallback={
                  SHOW_LEADERBOARD_DISTRIBUTION || scaffoldContext != null || isSmallCuratedStudy
                    ? null
                    : benchmarkDistribution
                }
              />
            ) : null
          ) : canShowTradeoff ? (
            <section
              className="ec-card"
              style={{ padding: "16px 20px" }}
              aria-label="Score vs cost, speed, and parameter tradeoff"
            >
              {tradeoffMetaLoading && !tradeoffMeta ? (
                <div
                  className="py-8 text-center font-mono text-xs"
                  style={{ color: "var(--fg-muted)" }}
                >
                  Loading cost, speed, and model metadata for tradeoff view…
                </div>
              ) : (
                <TradeoffScatterChart
                  summary={lb}
                  meta={tradeoffMeta}
                  initialMetric={activeRootMetric?.column_key ?? null}
                  embedVariants={evalChartEmbedVariants}
                />
              )}
            </section>
          ) : null}
        </div>
      )}

      {/* TECHNICAL OVERVIEW — secondary, collapsed by default in policy mode.
          Holds metric spec, completeness/comparability signals, and benchmark
          structure (sub-tasks). Tucked away so the hero / card / policy note
          carry the page's primary read. -------------------------------- */}
      <Collapsible open={overviewOpen} onOpenChange={setOverviewOpen}>
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-between text-left transition-colors hover:bg-[color:var(--bg-warm)]"
            style={{
              padding: "12px 20px",
              border: "1px solid var(--border-soft)",
              background: "var(--bg)",
            }}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="kicker kicker-fg">
                {isResearchView ? "Metric & signals" : "Technical details"}
              </span>
              <span
                className="font-mono text-[10px] uppercase tracking-[0.12em]"
                style={{ color: "var(--fg-subtle)" }}
              >
                reproducibility · completeness · provenance · comparability{summary.subtasks?.length ? " · splits" : ""}
              </span>
            </div>
            {overviewOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0" style={{ color: "var(--fg-muted)" }} />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0" style={{ color: "var(--fg-muted)" }} />
            )}
          </button>
        </CollapsibleTrigger>

        <CollapsibleContent className="mt-3">
          <div className="space-y-4">
            {/* Interpretive signals, benchmark-level. */}
            <BenchmarkSignalsStrip
              summary={summary}
              evalHierarchy={evalHierarchy}
              comparisonIndex={comparisonIndex}
              activeMetric={
                activeRootMetric && activeMetricLabel
                  ? {
                      metricId: activeRootMetric.metric_id || activeRootMetric.column_key,
                      columnKey: activeRootMetric.column_key,
                      label: activeMetricLabel,
                      lowerIsBetter: effectiveHeroLowerIsBetter,
                      unit: activeRootMetric.unit ?? null,
                      isPrimary: !isNonPrimaryRootMetric,
                    }
                  : undefined
              }
            />

            {/* Accessible metric metadata (replaces redundant visible SCORE SCALE / AVG SCORE bar) */}
            <dl className="sr-only">
              <dt>{isResearchView ? "Score scale" : "How to read scores"}</dt>
              <dd>
                {isResearchView
                  ? `${primaryMetricPrefix}${scaleLabel(effectiveSpecScaleConfig)}`
                  : scoreDirectionLabel}
              </dd>
              <dt>Upstream dataset</dt>
              <dd>{sourceDatasetLabel}</dd>
            </dl>

            {/* The compact BenchmarkSignalsStrip above already covers
             *  completeness and comparability with paper-aligned framing,
             *  so the standalone rounded shadcn cards that used to live
             *  here are intentionally dropped. */}

            {!hasMultiMetricLeaderboard &&
            ((summary.root_metrics?.length ?? 0) > 1 || (summary.subtasks?.length ?? 0) > 0) ? (
              <section
                style={{
                  padding: 22,
                  border: "1px solid var(--border-soft)",
                  background: "var(--bg)",
                }}
              >
                <div className="kicker mb-2">Benchmark structure</div>
                <p className="text-[13px] mb-4" style={{ color: "var(--fg-muted)", maxWidth: 640 }}>
                  Benchmark-level summary metrics and slices grouped in one section.
                </p>

                {summary.root_metrics && summary.root_metrics.length > 0 && (
                  <div className="space-y-2 mb-4">
                    <div
                      className="font-mono uppercase"
                      style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                    >
                      Benchmark-level metrics
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {summary.root_metrics.map((metric) => (
                        <span
                          key={metric.metric_summary_id}
                          className="ec-tag outline"
                          title={metric.canonical_display_name || metric.display_name}
                        >
                          {getCompactMetricLabel(metric.display_name)}
                          {typeof metric.top_score === "number" ? ` · ${formatRawScore(metric.top_score, metric.unit)}` : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {summary.subtasks && summary.subtasks.length > 0 && (
                  <SplitBreakdown
                    subtasks={summary.subtasks}
                    metricLabel={getCompactMetricLabel}
                    formatScore={formatRawScore}
                  />
                )}
              </section>
            ) : null}
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* Comparability deep-dive — sits with the rest of the eval
          metadata above the leaderboard. Hidden when setupChecks === 0 &&
          sourceChecks === 0 (the R·S·P·C·X strip already shows X is N/A). */}
      {(() => {
        const compSummary = isNonPrimaryRootMetric ? undefined : summary.comparability_summary
        const compAnnotation = isNonPrimaryRootMetric
          ? undefined
          : summary.evalcards?.annotations?.benchmark_comparability
        const setupChecks = compSummary?.groups_with_variant_check ?? 0
        const sourceChecks = compSummary?.groups_with_cross_party_check ?? 0
        const hasDivergenceGroups =
          (compAnnotation?.variant_divergence_groups?.length ?? 0) > 0 ||
          (compAnnotation?.cross_party_divergence_groups?.length ?? 0) > 0
        if (compSummary && setupChecks === 0 && sourceChecks === 0 && !hasDivergenceGroups) {
          return null
        }
        return (
          <ComparabilityPanel
            comparability={compAnnotation}
            summary={compSummary}
            modelResults={isNonPrimaryRootMetric ? [] : summary.model_results}
            leaderboardMetrics={activeRootMetric ? [activeRootMetric] : summary.leaderboard_metrics}
            leaderboardRows={
              activeRootMetric
                ? (summary.leaderboard_rows ?? []).filter((r) =>
                    isNumericScore(r.values[activeRootMetric.column_key]),
                  )
                : summary.leaderboard_rows
            }
          />
        )
      })()}

      {(() => {
        const studyCautionText = summary.collection?.curated
          ? resolveCollectionCautionBanner(summary.collection, "page")
          : null
        const showStudyCautionBanner = hasStudyRows || Boolean(studyCautionText)
        const studyCautionBannerNode = showStudyCautionBanner ? (
          <div
            className="mb-4 flex items-start gap-3 px-4 py-3"
            style={{
              border: "1px solid var(--border-soft)",
              borderLeft: "2px solid var(--fg-muted)",
              background: "var(--bg-warm)",
              color: "var(--fg)",
            }}
          >
            <div className="text-[13px] leading-relaxed">
              <span style={{ fontWeight: 600 }}>Study-specific protocol.</span>{" "}
              {studyCautionText
                ? studyCautionText
                : allRowsAreStudyRows
                  ? "This study ran models with much larger inference budgets than standard evaluations. Compare with published scores with caution."
                  : `${studyRowCount} of the results below come from a study that used much larger inference budgets. Compare them with the other rows or with published scores with caution.`}
              {hasAssistedRows && (assistedRowsAreNonHeadline ? (
                <>
                  {" "}Assisted runs, where the model is told when its answer
                  is correct, are labeled and never ranked
                  {showAssistedRows ? "" : " (currently hidden)"}.{" "}
                  <button
                    type="button"
                    onClick={() => setShowAssistedRows((v) => !v)}
                    className="underline underline-offset-2 hover:text-[color:var(--accent)]"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    {showAssistedRows ? "Hide assisted runs" : "Show assisted runs"}
                  </button>
                </>
              ) : (
                <>
                  {" "}Assisted runs, where the model is told when its answer
                  is correct, are labeled and excluded from ranking
                  {includeAssistedInRanking ? " (currently included)" : ""}.{" "}
                  <button
                    type="button"
                    onClick={() => setIncludeAssistedInRanking((v) => !v)}
                    className="underline underline-offset-2 hover:text-[color:var(--accent)]"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    {includeAssistedInRanking
                      ? "Exclude assisted runs from ranking"
                      : "Include assisted runs in ranking"}
                  </button>
                </>
              ))}
              {studySourceHref && (
                <>
                  {" "}
                  <Link
                    href={studySourceHref}
                    className="underline underline-offset-2 hover:text-[color:var(--accent)]"
                    style={{ color: "var(--fg-muted)" }}
                  >
                    View the study&apos;s per-setting analysis →
                  </Link>
                </>
              )}
              {summary.collection?.panels?.attribution?.scope_note && (
                <div className="mt-1.5" style={{ color: "var(--fg-muted)" }} data-study-scope-note>
                  {summary.collection.panels.attribution.scope_note}
                </div>
              )}
            </div>
          </div>
        ) : null

        return hasMultiMetricLeaderboard ? (
        <section>
          <ApplesToApplesBanner
            summary={isNonPrimaryRootMetric ? undefined : lb.comparability_summary}
            hasActionableDetail={!isNonPrimaryRootMetric && hasComparabilityActionableDetail}
          />
          <MultiMetricLeaderboard
            summary={lb}
            isResearchView={isResearchView}
            splitConfig={effectiveSplitConfig}
            judgeDisplayName={judgeDisplayName}
            activeRootMetric={activeRootMetric}
            isNonPrimaryRootMetric={isNonPrimaryRootMetric}
            onSelectRootMetric={(columnKey) => handleSelectRootMetric(columnKey)}
            duplicateMeanColumnKeys={duplicateMeanColumnKeys}
            metricBar={metricFilterBarNode}
            studyCautionBanner={studyCautionBannerNode}
            outcomePartitionNode={
              <>
                {(lb.collection?.panels?.partition ?? summary.collection?.panels?.partition) ? (
                  <OutcomeBreakdownPlot
                    panel={(lb.collection?.panels?.partition ?? summary.collection?.panels?.partition)!}
                    isResearchView={isResearchView}
                    evaluationId={lb.evaluation_id}
                    showEmbedButton
                  />
                ) : null}
                {(lb.collection?.panels?.sensitivity ?? summary.collection?.panels?.sensitivity) ? (
                  <ApiFilterSensitivityCard
                    panel={(lb.collection?.panels?.sensitivity ?? summary.collection?.panels?.sensitivity)!}
                    isResearchView={isResearchView}
                    evaluationId={lb.evaluation_id}
                    showEmbedButton
                  />
                ) : null}
                {lb.collection?.population_context ? (
                  <PopulationContextCard
                    context={lb.collection.population_context}
                    isResearchView={isResearchView}
                  />
                ) : null}
              </>
            }
            context={scaffoldContext}
            contextLoader={contextLoader}
            contextApplies={contextApplies}
            hasTrajectories={Boolean(summary.collection?.has_trajectories)}
          />
        </section>
      ) : (
        <section>
          <ApplesToApplesBanner
            summary={lb.comparability_summary}
            hasActionableDetail={hasComparabilityActionableDetail}
          />
          <div className="section-head mt-8">
            <h2>{leaderboardTitle}</h2>
            <span
              className="font-mono text-[10px] uppercase tracking-[0.12em]"
              style={{ color: "var(--fg-muted)" }}
            >
              {/* Merged pages count OBSERVATION rows (one headline reading
                  per model+source), so "5024 of 4882" phrasing would read as
                  a broken filter — spell out both grains instead. */}
              {lb.merged_view
                ? `${leaderboardRows.filter((r) => isHeadlineResult(r.modelResult)).length.toLocaleString()} results · ${lb.models_count.toLocaleString()} models`
                : unassistedLeaderboardRows.length === lb.models_count
                  ? `${lb.models_count} models`
                  : `${rankedRowCount} of ${lb.models_count}`}
              {" · "}
              {lb.metric_config.lower_is_better == null
                ? lb.merged_view
                  ? "sources disagree on direction"
                  : "direction not reported"
                : lb.metric_config.lower_is_better
                  ? "lower is better ↓"
                  : "higher is better ↑"}
              {isResearchView && (
                <>
                  {" · "}scale {scaleLabel(effectiveMetricScaleConfig)}
                </>
              )}
            </span>
          </div>
          <p
            className="text-[13px] leading-[1.6] mb-4"
            style={{ color: "var(--fg-muted)", maxWidth: 720 }}
          >
            {leaderboardDescription}
          </p>

          {metricFilterBarNode}

          {effectiveSplitConfig && (
            <SplitPicker config={effectiveSplitConfig} className="mb-4" />
          )}

          {/* Weights filter. Hidden when every model on the page falls in
              one bucket — a filter with a single option filters nothing. */}
          {Object.keys(opennessCounts).length > 1 && (
            <OpennessFilter
              className="mb-4"
              selected={openness}
              onChange={setOpenness}
              counts={opennessCounts}
              hideEmpty
            />
          )}

          {/* Protocol-axis filters. Narrow the standings by the setting a
              run used; the selection rides the URL so the narrowed view
              is a link. */}
          {hasProtocolColumns && (
            <div className="mb-4">
              <ProtocolFilters
                columns={protocolColumns}
                optionsFor={protocolOptionsFor}
                selected={protocolFilters}
                activeCount={protocolFilterCount}
                onToggle={toggleProtocolFilter}
                onClear={clearProtocolFilters}
              />
              {summary.merged_view && hasProtocolPointRow(lb.model_results) && (
                <p className="mt-2 text-[12px]" style={{ color: "var(--fg-muted)" }}>
                  Each model's other protocol points sit beneath its row.
                  {protocolPointsHref && (
                    <>
                      {" "}
                      <Link
                        href={protocolPointsHref}
                        className="underline underline-offset-2 hover:text-[color:var(--accent)]"
                        style={{ color: "var(--fg)" }}
                      >
                        View all protocol points
                      </Link>
                    </>
                  )}
                </p>
              )}
            </div>
          )}

          {/* SOURCES — merged pages only. Which sources feed the table,
              and how a model that several of them measured becomes one
              row. The sentence underneath always states the rule in
              force, so the reader never has to infer it from the rows. */}
          {canCombineSources && mergedSources && (
            <div
              className="mb-4 border border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] px-4 py-3"
              data-testid="source-controls"
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="kicker kicker-fg">Sources</span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sources included">
                  <button
                    type="button"
                    className={`ec-pill ${sourceSelection.length === 0 ? "on" : ""}`}
                    aria-pressed={sourceSelection.length === 0}
                    onClick={() => setSourceSelection([])}
                  >
                    All {mergedSources.length}
                  </button>
                  {mergedSources.map((source) => {
                    const on = selectedSourceSet.has(source.slug)
                    const logoSrc = resolveEvalSourceLogoSrc(source.name, orgMeta)
                    return (
                      <button
                        key={source.slug}
                        type="button"
                        className={`ec-pill ${on ? "on" : ""}`}
                        aria-pressed={on}
                        onClick={() => toggleSource(source.slug)}
                        title={`${source.models.toLocaleString()} ${source.models === 1 ? "model" : "models"} reported by ${source.name}`}
                        style={{ textTransform: "none", letterSpacing: "0.02em" }}
                      >
                        <span className="eval-source-pill-inner">
                          <EvalSourceLogo src={logoSrc} size={14} />
                          <span>{source.name}</span>
                          <span className="tabular-nums" style={{ opacity: 0.6 }}>
                            {source.models.toLocaleString()}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className="kicker kicker-fg">Combine</span>
                <div className="ec-mode-toggle" role="group" aria-label="How sources are combined">
                  {SOURCE_COMBINE_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={sourceCombine === option.id ? "on" : ""}
                      aria-pressed={sourceCombine === option.id}
                      onClick={() => setSourceCombine(option.id)}
                      title={option.hint}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-2.5 text-[12px] leading-[1.6]" style={{ color: "var(--fg-muted)" }}>
                {(() => {
                  const scope =
                    sourceSelection.length === 0
                      ? `all ${mergedSources.length} sources`
                      : sourceSelection.length === 1
                        ? (mergedSources.find((s) => s.slug === sourceSelection[0])?.name ?? "1 source")
                        : `${sourceSelection.length} selected sources`
                  if (flatRunView && combineSources) {
                    return `Sorting or filtering by a protocol setting asks about individual readings, so every reading from ${scope} is listed on its own row.`
                  }
                  if (appliedCombine === "separate") {
                    return `One row per model and source, from ${scope}. Nothing is averaged; a model appears once for each source that reports it.`
                  }
                  const rule =
                    appliedCombine === "best"
                      ? "the best score any of them reports"
                      : "the mean of their scores"
                  return (
                    <>
                      One row per model, from {scope}. Where more than one source reports a model,
                      its score is <strong style={{ color: "var(--fg)" }}>{rule}</strong>, labelled
                      on the row with the range; a model only one source reports shows that
                      source&apos;s score unchanged. Only scores on the metric&apos;s declared scale
                      are combined; a score the source published on its own scale keeps its own
                      row. Ranks follow the scores the rows show. Expand a row for each
                      source&apos;s own number.
                      {sourceCombine === "best" && appliedCombine !== "best" && (
                        <> The sources disagree on this metric&apos;s direction, so there is no
                        &ldquo;best&rdquo; to pick and the mean is shown instead.</>
                      )}
                    </>
                  )
                })()}
              </p>
            </div>
          )}

          {/* Folded rows versus every run. A folded row reports the
              producer's headline run, so the switch changes what is
              listed, never a score or a standing. */}
          {canFoldRows && (
            <div
              className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]"
              style={{ color: "var(--fg-muted)" }}
            >
              <span>
                {flatRunView
                  ? sortedProtocolColumn || protocolFilterCount > 0
                    ? "Sorting or filtering by a protocol setting asks about runs, so every run is listed."
                    : "Every run the study reported is listed."
                  : "One row per model, with that model's runs behind the row's expander."}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (flatRunView) {
                    setFoldRows(true)
                    clearProtocolFilters()
                    setUserRowSort((prev) =>
                      prev.key.startsWith("protocol:") ? { key: "default", dir: "desc" } : prev,
                    )
                  } else {
                    setFoldRows(false)
                  }
                }}
                className="underline underline-offset-2 hover:text-[color:var(--accent)]"
                style={{ color: "var(--fg)" }}
              >
                {flatRunView ? "Show one row per model" : "Show every run"}
              </button>
            </div>
          )}

          {/* Subtask split picker for evals like Global MMLU Lite where
              the splits live as subtasks of a single eval (not as
              separate eval IDs the page-level SplitPicker can swap to).
              Suppressed when a page-level split is already in play —
              two pickers would partition the same axis (see fibble). */}
          {hasSlicePicker && (
            <SplitPicker
              className="mb-4"
              config={{
                label: "Split",
                activeId: activeSlice,
                onChange: setActiveSlice,
                options: [
                  { id: ALL_SLICE_KEY, label: "Overall" },
                  ...subtaskSlices.map((s) => ({ id: s.key, label: s.label })),
                ],
              }}
            />
          )}

          {studyCautionBannerNode}

          {(lb.collection?.panels?.partition ?? summary.collection?.panels?.partition) && (
            <OutcomeBreakdownPlot
              panel={(lb.collection?.panels?.partition ?? summary.collection?.panels?.partition)!}
              isResearchView={isResearchView}
              evaluationId={lb.evaluation_id}
              showEmbedButton
            />
          )}

          {(lb.collection?.panels?.sensitivity ?? summary.collection?.panels?.sensitivity) && (
            <ApiFilterSensitivityCard
              panel={(lb.collection?.panels?.sensitivity ?? summary.collection?.panels?.sensitivity)!}
              isResearchView={isResearchView}
              evaluationId={lb.evaluation_id}
              showEmbedButton
            />
          )}

          {lb.collection?.population_context && (
            <PopulationContextCard
              context={lb.collection.population_context}
              isResearchView={isResearchView}
            />
          )}

          {(() => {
            const singleEmbedMetricQs = singleMetricEmbedParam
              ? `?metric=${encodeURIComponent(singleMetricEmbedParam)}`
              : ""
            const singleEmbedMetricAmp = singleMetricEmbedParam
              ? `&metric=${encodeURIComponent(singleMetricEmbedParam)}`
              : ""
            return (
              <>
          {/* The distribution / frontier panel moved to the at-a-glance band
              at the top of the page; the embeds render it on their own. */}
          {(SHOW_LEADERBOARD_DISTRIBUTION || scaffoldContext != null) &&
            leaderboardDistribution && (
            <div className="mb-4">
              <div className="flex justify-end mb-2">
                <EmbedButton
                  label="Score distribution"
                  defaultHeight={420}
                  size="sm"
                  variants={evalChartEmbedVariants}
                />
              </div>
              {leaderboardDistribution}
            </div>
          )}

          {/* Trajectory panels for per-source collection pages
              only: the attachment is per-source, and the section hides
              itself when the route serves no data. */}
          {summary.collection?.has_trajectories && (
            <CollectionTrajectories
              evaluationId={summary.evaluation_id}
              isResearchView={isResearchView}
              showEmbedButton
            />
          )}

          {hasParameterData && (
            <div className="mb-4">
              <ParamRangePicker
                variant="promo"
                headline="Parameter range"
                subline="Narrow the leaderboard to comparable model sizes."
                minStep={minParamStep}
                maxStep={maxParamStep}
                onMinChange={setMinParamStep}
                onMaxChange={setMaxParamStep}
                onReset={() => {
                  setMinParamStep(0)
                  setMaxParamStep(PARAM_RANGE_MAX_INDEX)
                }}
                showUnknownSize={showUnknownSize}
                onShowUnknownSizeChange={setShowUnknownSize}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 mb-2">
            {(otherDeveloperCount > 0 || sparseProtocolColumns.length > 0) && (
              <div className="mr-auto flex flex-wrap items-center gap-3">
                {otherDeveloperCount > 0 && (
                  <label className="claims-check" title="Known labs are shown by default. Tick to add models from every other developer.">
                    <input
                      type="checkbox"
                      checked={showOtherDevelopers}
                      onChange={(e) => {
                        setShowOtherDevelopers(e.target.checked)
                        setLeaderboardPage(1)
                      }}
                    />
                    Show other developers ({otherDeveloperCount})
                  </label>
                )}
                {sparseProtocolColumns.length > 0 && (
                  <button
                    type="button"
                    className={`ec-pill${showSparseProtocolColumns ? " on" : ""}`}
                    aria-expanded={showSparseProtocolColumns}
                    data-sparse-columns-toggle=""
                    title={
                      showSparseProtocolColumns
                        ? `Collapse sparse columns: ${sparseProtocolColumns.map((c) => c.label).join(", ")}`
                        : sparseProtocolColumns.length >= 2
                          ? `Expand Additional details into ${sparseProtocolColumns.length} separate columns: ${sparseProtocolColumns.map((c) => c.label).join(", ")}`
                          : `Show sparse column (<15% populated): ${sparseProtocolColumns.map((c) => c.label).join(", ")}`
                    }
                    onClick={() => setShowSparseProtocolColumns((prev) => !prev)}
                  >
                    {showSparseProtocolColumns
                      ? `Hide ${sparseProtocolColumns.length} sparse ${sparseProtocolColumns.length === 1 ? "column" : "columns"}`
                      : `+${sparseProtocolColumns.length} sparse ${sparseProtocolColumns.length === 1 ? "column" : "columns"}`}
                  </button>
                )}
              </div>
            )}
            {leaderboardNotes && leaderboardNotes.length > 0 && (
              <div className={otherDeveloperCount > 0 || sparseProtocolColumns.length > 0 ? "space-y-1" : "mr-auto space-y-1"} style={{ maxWidth: 720 }}>
                {leaderboardNotes.map((note) => (
                  <p key={note} className="text-[12px] leading-[1.6]" style={{ color: "var(--fg-muted)" }}>
                    {SCALE_HARMONIZED_MARK} {note}
                  </p>
                ))}
              </div>
            )}
            <EmbedButton
              embedPath={`/embed/eval/leaderboard/${routeIdToPath(summary.evaluation_id)}${singleEmbedMetricQs}`}
              label="Leaderboard"
              defaultHeight={560}
              size="sm"
            />
          </div>
              </>
            )
          })()}
          <div className="ec-card" style={{ padding: 0, overflow: "hidden" }}>
            {/* Mobile (< lg): compact embed-style list — rank, model ·
                developer, score. Drops the expand chevron, the score
                bar, and the four extra columns. Tapping the row's model
                name still navigates to the model page; everything else
                stays on the desktop layout below. */}
            <div className="lg:hidden">
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--fg)" }}>
                    <th
                      className="font-mono uppercase"
                      style={{
                        fontSize: 10,
                        letterSpacing: "0.12em",
                        color: "var(--fg-muted)",
                        padding: "10px 14px",
                        textAlign: "left",
                        width: 44,
                      }}
                    >
                      #
                    </th>
                    <th
                      className="font-mono uppercase"
                      style={{
                        fontSize: 10,
                        letterSpacing: "0.12em",
                        color: "var(--fg-muted)",
                        padding: "10px 8px",
                        textAlign: "left",
                      }}
                    >
                      Model
                    </th>
                    <th
                      className="font-mono uppercase"
                      style={{
                        fontSize: 10,
                        letterSpacing: "0.12em",
                        color: "var(--fg-muted)",
                        padding: "10px 14px",
                        textAlign: "right",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {scoreColumnLabel}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pagedLeaderboardRows.map((fold) => {
                  const { key, rank } = fold
                  const { modelResult, judgeLabel, judgeTooltip } = fold.headlineRow
                  return (
                    <tr
                      key={key}
                      style={{
                        borderBottom: "1px solid var(--border-soft)",
                        ...(foldIsHighlighted(fold) ? { background: "var(--bg-warm)" } : undefined),
                      }}
                    >
                      <td
                        className="font-mono tabular-nums"
                        style={{
                          padding: "10px 14px",
                          color: rank === 1 ? "var(--accent)" : "var(--fg-subtle)",
                          fontSize: 12,
                          fontWeight: rank === 1 ? 600 : 500,
                        }}
                      >
                        {rank === 0 ? "—" : rank}
                      </td>
                      <td style={{ padding: "10px 8px", color: "var(--fg)" }}>
                        <Link
                          href={`/models/${routeIdToPath(modelResult.model_route_id ?? routeIdFromModelId(modelResult.model_group_id))}`}
                          className="hover:text-[color:var(--accent)] transition-colors"
                          style={{ color: "var(--fg)", fontWeight: 500, fontSize: 14 }}
                        >
                          {stripDeveloperPrefix(
                            modelResult.model_info.name,
                            modelResult.model_info.developer,
                          )}
                        </Link>
                        {modelResult.model_info.developer && (
                          <span
                            className="ml-2"
                            style={{ fontSize: 11, color: "var(--fg-muted)" }}
                          >
                            · {modelResult.model_info.developer}
                          </span>
                        )}
                        {(judgeLabel || modelResult.metric_source_label) && (
                          <div
                            style={{ fontSize: 11, color: "var(--fg-muted)" }}
                            title={judgeTooltip}
                          >
                            {judgeLabel}
                            {judgeLabel && modelResult.metric_source_label ? " · " : null}
                            {modelResult.metric_source_label && (
                              <span className="font-mono" style={{ fontSize: 10 }}>
                                {modelResult.metric_source_label}
                              </span>
                            )}
                          </div>
                        )}
                        {/* No room for a column per axis here, so each
                            axis becomes a labelled item, because the
                            table still has to distinguish two rows that
                            carry the same model name, and an unlabelled
                            "32k" does not say which budget it is. A row
                            standing for several runs shows the range
                            instead of one run's value. */}
                        {foldShowsRange(fold) ? (
                          <ProtocolNarrowRanges
                            columns={mobileProtocolColumns}
                            summaryFor={(column) => {
                              const summaryVal = foldProtocolSummary(fold, column)
                              if (
                                sparseProtocolColumnKeySet.has(column.key) &&
                                summaryVal?.text === "Not reported"
                              ) {
                                return null
                              }
                              return summaryVal
                            }}
                          />
                        ) : (
                          <ProtocolNarrowItems
                            columns={[...mobileProtocolColumns, ...unshownRunConditions(modelResult)]}
                            readingFor={(column) => {
                              const reading = protocolReading(modelResult, column)
                              if (
                                sparseProtocolColumnKeySet.has(column.key) &&
                                reading.state !== "value"
                              ) {
                                return { state: "not_applicable", raw: null }
                              }
                              return reading
                            }}
                          />
                        )}
                        {foldShowsRange(fold) && (
                          <ProtocolNarrowItems
                            columns={unshownRunConditions(modelResult)}
                            readingFor={(column) => protocolReading(modelResult, column)}
                          />
                        )}
                      </td>
                      <td
                        className="font-mono tabular-nums"
                        style={{
                          padding: "10px 14px",
                          textAlign: "right",
                          fontSize: 13.5,
                          fontWeight: 600,
                          color: "var(--fg)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {(() => {
                          const cellMeta = extractCellScoreMetadata(modelResult.score_details)
                          const seSubline = cellUncertaintySubline(
                            cellMeta,
                            lb.metric_config.unit,
                            proportionAsPercent(lb.metric_config.unit),
                          )
                          const popSubline = cellPopulationSubline(cellMeta)
                          return (
                            <>
                              <RescaledMark modelResult={modelResult} />
                              {formatSingleScore(fold.score)}
                              {seSubline && (
                                <div
                                  className="font-mono tabular-nums"
                                  style={{ fontSize: 10, fontWeight: 400, color: "var(--fg-muted)" }}
                                >
                                  {seSubline}
                                </div>
                              )}
                              {popSubline && (
                                <div
                                  className="font-mono tabular-nums"
                                  style={{ fontSize: 10, fontWeight: 400, color: "var(--fg-subtle)" }}
                                >
                                  {popSubline}
                                </div>
                              )}
                              {foldRangeLabel(fold) && (
                                <div
                                  className="font-mono"
                                  style={{ fontSize: 9, fontWeight: 400, color: "var(--fg-subtle)" }}
                                >
                                  {foldRangeLabel(fold)}
                                </div>
                              )}
                            </>
                          )
                        })()}
                      </td>
                    </tr>
                  )})}
                  {pagedLeaderboardRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={3}
                        style={{ padding: "32px 16px", textAlign: "center", color: "var(--fg-muted)" }}
                      >
                        No leaderboard entries match the selected parameter range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Desktop (≥ lg): full rich table with sortable columns,
                row expansion, score bar, evaluator/source/release/updated. */}
            <div className="overflow-x-auto hidden lg:block">
            <table className="ec-htable ec-htable-tight" style={{ minWidth: 980 }}>
              <thead>
                <tr>
                  <th
                    style={{ width: 64 }}
                    className="num"
                    title="One rank per model, by the score its row reports."
                  >
                    Rank
                  </th>
                  <th style={{ minWidth: 176 }}>
                    <SortableTh
                      label="Model"
                      active={userRowSort.key === "model"}
                      indicator={rowSortIndicator("model")}
                      onClick={() => cycleRowSort("model")}
                    />
                  </th>
                  <th className="hidden lg:table-cell" style={{ minWidth: 112 }}>
                    <SortableTh
                      label={isResearchView ? "Developer" : "Provider"}
                      active={userRowSort.key === "developer"}
                      indicator={rowSortIndicator("developer")}
                      onClick={() => cycleRowSort("developer")}
                    />
                  </th>
                  {visibleProtocolColumns.map((column) => {
                    const sortKey: RowSortKey = `protocol:${column.key}`
                    const active = userRowSort.key === sortKey
                    return (
                      <th
                        key={`protocol-head-${column.key}`}
                        className="hidden lg:table-cell ec-axis"
                        style={{ minWidth: 86 }}
                        aria-sort={
                          active
                            ? userRowSort.dir === "asc"
                              ? "ascending"
                              : "descending"
                            : "none"
                        }
                      >
                        <ProtocolSortButton
                          label={column.label}
                          active={active}
                          indicator={rowSortIndicator(sortKey)}
                          onClick={() => cycleRowSort(sortKey)}
                          title={protocolHeaderTitle(column, Boolean(summary.merged_view))}
                        />
                      </th>
                    )
                  })}
                  {showAdditionalDetailsColumn && (
                    <th
                      className="hidden lg:table-cell ec-axis"
                      style={{ minWidth: 168 }}
                      data-additional-details-header=""
                      title={
                        sparseProtocolColumns.length >= 2
                          ? `Combined sparse protocol details (${sparseProtocolColumns.map((c) => c.label).join(", ")}). Use "+${sparseProtocolColumns.length} sparse columns" above to expand into individual columns.`
                          : `Sparse protocol details (${sparseProtocolColumns.map((c) => c.label).join(", ")}). Use "+1 sparse column" above to expand into its own column.`
                      }
                    >
                      Additional details
                    </th>
                  )}
                  <th className="num" style={{ minWidth: 136 }}>
                    <SortableTh
                      label={scoreColumnLabel}
                      active={userRowSort.key === "score"}
                      indicator={rowSortIndicator("score")}
                      onClick={() => cycleRowSort("score")}
                      title={
                        protocolColumns.length > 0
                          ? "The run the producer picked as this model's headline report. Expand a row to see every run the study reported."
                          : "Sort by score"
                      }
                    />
                  </th>
                  <th className="hidden lg:table-cell" style={{ width: 104 }}>
                    <SortableTh
                      label="Evaluator"
                      active={userRowSort.key === "evaluator"}
                      indicator={rowSortIndicator("evaluator")}
                      onClick={() => cycleRowSort("evaluator")}
                      title="Sort by evaluator relationship (1st-party first)"
                    />
                  </th>
                  <th className="num hidden lg:table-cell" style={{ width: 112 }}>
                    <SortableTh
                      label="Source"
                      active={userRowSort.key === "source"}
                      indicator={rowSortIndicator("source")}
                      onClick={() => cycleRowSort("source")}
                    />
                  </th>
                  {/* Released is the first column to go when the
                      protocol axes need the room: a narrow desktop keeps
                      the reading and who reported it, and the release
                      date is one click away on the model page. */}
                  <th className="hidden xl:table-cell num" style={{ width: 96 }}>
                    <SortableTh
                      label="Released"
                      active={userRowSort.key === "released"}
                      indicator={rowSortIndicator("released")}
                      onClick={() => cycleRowSort("released")}
                      title="Sort by model release date"
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {pagedLeaderboardRows.map((fold) => {
                  const { key, rank, normalizedScore } = fold
                  const { modelResult, judgeLabel, judgeTooltip } = fold.headlineRow
                  const isFolded = fold.members.length > 1
                  const showsRange = foldShowsRange(fold)
                  // The readings behind the row's number: on a combined
                  // model row, its reported pool.
                  const reportedPool = fold.pools?.[0] ?? fold
                  // A judge column earns its place only when the fold's
                  // readings actually differ by judge.
                  const foldHasJudgeLabels = fold.members.some((member) => member.judgeLabel)
                  // On a merged page a fold's readings are different SOURCES
                  // measuring the same model, and the source is the only thing
                  // telling them apart — without it the run list is a column of
                  // unexplained numbers.
                  const foldSourceOf = (row: LeaderboardRow) =>
                    mergedSourceNames.get(row.modelResult.merged_source_slug ?? "") ||
                    row.modelResult.evaluator_display_name?.trim() ||
                    row.modelResult.source_metadata.source_name?.trim() ||
                    row.modelResult.source_metadata.source_organization_name?.trim() ||
                    row.modelResult.merged_source_slug ||
                    null
                  const foldHasSources =
                    new Set(fold.members.map((member) => foldSourceOf(member) ?? "")).size > 1
                  const foldHasAssisted = fold.assistedCount > 0
                  const listColumns = isFolded ? foldListColumns(fold) : protocolColumns
                  // A merged model row's readings come from several sources
                  // and arms, so each names its source, and outside the
                  // combine modes each keeps its own standing.
                  const listShowsSource = foldHasSources || Boolean(summary.merged_view)
                  const listShowsRank = Boolean(summary.merged_view) && !combineSources
                  // A combined row stands for several sources' readings, so
                  // its Evaluator and Source cells describe all of them
                  // rather than borrowing one member's.
                  const combinedSources = fold.combined
                    ? Array.from(
                        new Set(
                          reportedPool.members
                            .filter(
                              (member) =>
                                isHeadlineResult(member.modelResult) &&
                                !isAssistedResult(member.modelResult.protocol_condition),
                            )
                            .map((member) => foldSourceOf(member) ?? "source"),
                        ),
                      )
                    : []
                  const isCombinedRow = combinedSources.length > 1
                  const combinedRelationships = isCombinedRow
                    ? new Set(
                        reportedPool.members.map(
                          (member) => member.modelResult.source_metadata.evaluator_relationship,
                        ),
                      )
                    : null
                  const isExpanded = expandedRows[key] ?? false
                  const slices = modelResult.score_details.details
                    ? Object.entries(modelResult.score_details.details).filter(([, value]) => typeof value === "number")
                    : []
                  const hasExpandableDetails =
                    isFolded ||
                    isResearchView ||
                    (modelResult.aggregate_components && modelResult.aggregate_components.length > 1) ||
                    slices.length > 1

                  const datasetName = Array.isArray(modelResult.source_data)
                    ? undefined
                    : modelResult.source_data.dataset_name

                  const samples = Array.isArray(modelResult.source_data)
                    ? undefined
                    : modelResult.source_data.samples_number
                  const rowAnnotations = modelResult.result.evalcards?.annotations
                  const setupLabel = getSetupLabel(modelResult)
                  const evaluatorRel = modelResult.source_metadata.evaluator_relationship
                  const evaluatorTag = evaluatorRel === "first_party"
                    ? "SELF"
                    : evaluatorRel === "third_party"
                      ? "THIRD-PARTY"
                      : "—"
                  const isThirdParty = evaluatorRel === "third_party"
                  // Prefer the human-readable source name (e.g. "kaggle",
                  // "Anthropic Eval Run") over `source_data.source_type`,
                  // which can be a file format like "Parquet" that's
                  // useless to a reader. Fall back to source_type only
                  // when nothing else is set.
                  const sourceTypeLabel =
                    // De-aliased evaluator identity first: upstream raw
                    // strings can carry stale spellings (e.g. the AISI
                    // "Initiative"→"Institute" rename) that the registry
                    // has already resolved.
                    modelResult.evaluator_display_name?.trim() ||
                    modelResult.source_metadata.source_name?.trim() ||
                    modelResult.source_metadata.source_organization_name?.trim() ||
                    (!Array.isArray(modelResult.source_data) && modelResult.source_data.source_type) ||
                    modelResult.source_metadata.source_type ||
                    ""
                  // Link the Source value to its evaluator page when the row's
                  // org resolves to a known (de-aliased) evaluator. Try the org
                  // name first, then the displayed source label.
                  const sourceEvaluatorName =
                    resolveEvaluatorName(modelResult.source_metadata.source_organization_name) ??
                    resolveEvaluatorName(modelResult.source_metadata.source_name) ??
                    resolveEvaluatorName(sourceTypeLabel)
                  const familyLabel = modelResult.model_info.architecture
                    ?? modelResult.model_info.parameter_count
                    ?? null
                  // Release date is benchmark-agnostic model metadata, but
                  // showing it under the model name lets a researcher orient
                  // a row in time without expanding it / clicking through.
                  const releaseDateLabel = modelResult.model_info.release_date
                    ? formatDate(modelResult.model_info.release_date).split(",")[0]
                    : null
                  const isTopRank = rank === 1
                  const rankColor = rank === 1 ? "var(--accent)" : "var(--fg-muted)"
                  const isAssisted = isAssistedResult(modelResult.protocol_condition)
                  // The metric's name under every model says nothing when
                  // every row on the page reports the same metric.
                  const metricLabelVaries =
                    new Set(pagedLeaderboardRows.map((f) => f.headlineRow.modelResult.metric_source_label ?? "")).size > 1
                  const metricSourceLabel = metricLabelVaries ? modelResult.metric_source_label : null
                  // Assisted first: an assisted row is also a non-headline
                  // row in the current contract, and "the model was told the
                  // answer" is the reason a reader needs.
                  const unrankedReason = isAssisted
                    ? "Assisted run (answer feedback) — shown, not ranked"
                    : judgeLabel
                      ? "Another judge's report of the same model — shown, not ranked"
                      : "Another run of the same model — shown, not ranked"

                  return (
                    <Fragment key={key}>
                      <tr
                        id={modelResult.model_route_id ? `row-${modelResult.model_route_id}` : undefined}
                        className={cn(
                          "align-top",
                          (isExpanded || foldIsHighlighted(fold)) && "bg-[color:var(--bg-warm)]",
                        )}
                      >
                        <td className="num align-top">
                          <span
                            className="font-mono tabular-nums"
                            style={{
                              fontSize: 14,
                              fontWeight: isTopRank ? 600 : 500,
                              color: rank === 0 ? "var(--fg-subtle)" : rankColor,
                            }}
                            aria-label={rank === 0 ? unrankedReason : `Rank ${rank}`}
                            title={rank === 0 ? unrankedReason : undefined}
                          >
                            {rank === 0 ? "—" : `#${rank}`}
                          </span>
                        </td>

                        <td className="align-top whitespace-normal">
                          <div className="flex items-start gap-1.5 leading-tight">
                            {hasExpandableDetails && (
                              <button
                                type="button"
                                onClick={() => toggleRow(key)}
                                aria-label={isExpanded ? "Collapse details" : "Expand details"}
                                aria-expanded={isExpanded}
                                className="-ml-1 mt-0.5 inline-flex h-4 w-4 items-center justify-center transition-colors hover:text-[color:var(--accent)]"
                                style={{ color: "var(--fg-muted)" }}
                              >
                                {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              </button>
                            )}
                            <div className="min-w-0">
                              <Link
                                href={`/models/${routeIdToPath(modelResult.model_route_id ?? routeIdFromModelId(modelResult.model_group_id))}`}
                                className="font-semibold text-[14px] hover:text-[color:var(--accent)] transition-colors"
                                style={{ color: "var(--fg)" }}
                              >
                                {stripDeveloperPrefix(
                                  modelResult.model_info.name,
                                  modelResult.model_info.developer,
                                )}
                              </Link>
                              {isAssisted && (
                                <span
                                  className="ml-1.5 inline-block align-middle font-mono uppercase"
                                  style={{
                                    fontSize: 9,
                                    letterSpacing: "0.08em",
                                    color: "var(--fg-muted)",
                                    border: "1px solid var(--border-soft)",
                                    borderRadius: 3,
                                    padding: "1px 4px",
                                  }}
                                  title="The model was told when its answer was correct (oracle answer feedback)."
                                >
                                  assisted
                                </span>
                              )}
                              {familyLabel && (
                                <span
                                  className="ml-2 font-mono uppercase"
                                  style={{ fontSize: 10, letterSpacing: "0.08em", color: "var(--fg-subtle)" }}
                                >
                                  {familyLabel}
                                </span>
                              )}
                              {(judgeLabel || metricSourceLabel) && (
                                <div
                                  className="mt-0.5 truncate"
                                  style={{ fontSize: 11, color: "var(--fg-muted)" }}
                                  title={judgeTooltip}
                                >
                                  {judgeLabel}
                                  {judgeLabel && metricSourceLabel ? " · " : null}
                                  {metricSourceLabel && (
                                    <span className="font-mono" style={{ fontSize: 10 }}>
                                      {metricSourceLabel}
                                    </span>
                                  )}
                                </div>
                              )}
                              <ProtocolNarrowItems
                                columns={unshownRunConditions(modelResult)}
                                readingFor={(column) => protocolReading(modelResult, column)}
                              />
                              {/* Mobile-only developer line. On desktop the
                                  Developer is its own column; on narrow
                                  viewports it folds under the model name
                                  to save horizontal space. */}
                              <div
                                className="mt-0.5 lg:hidden truncate text-[12px]"
                                style={{ color: "var(--fg-muted)" }}
                              >
                                {modelResult.model_info.developer ?? "Unknown developer"}
                              </div>
                              {modelResult.aggregate_components && modelResult.aggregate_components.length > 1 && (
                                <div
                                  className="mt-0.5 font-mono uppercase"
                                  style={{ fontSize: 9.5, letterSpacing: "0.1em", color: "var(--fg-subtle)" }}
                                >
                                  {formatAggregateBadge(
                                    modelResult.value_aggregation,
                                    modelResult.aggregate_components.length,
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="hidden lg:table-cell align-top">
                          <div className="flex items-center gap-2 text-[13px]" style={{ color: "var(--fg-muted)" }}>
                            <LabLogo developer={modelResult.model_info.developer} />
                            <span className="truncate">{modelResult.model_info.developer ?? "Unknown developer"}</span>
                          </div>
                        </td>

                        {visibleProtocolColumns.map((column) => {
                          // A row standing for several runs has no single
                          // value for an axis the study varied, so the cell
                          // states the range those runs covered rather than
                          // one member's setting.
                          const summary = showsRange ? foldProtocolSummary(fold, column) : null
                          return (
                            <td
                              key={`protocol-cell-${key}-${column.key}`}
                              className="hidden lg:table-cell align-top font-mono ec-axis"
                              style={{ fontSize: 11, lineHeight: 1.35 }}
                            >
                              {showsRange ? (
                                <span
                                  title={summary?.title ?? `${column.label} not reported`}
                                  style={{ color: summary ? "var(--fg)" : "var(--fg-subtle)" }}
                                >
                                  {summary?.text ?? "—"}
                                </span>
                              ) : (
                                <ProtocolValueText
                                  reading={protocolReading(modelResult, column)}
                                  column={column}
                                />
                              )}
                            </td>
                          )
                        })}

                        {showAdditionalDetailsColumn && (() => {
                          const detailItems = buildAdditionalDetailsItems(
                            sparseProtocolColumns,
                            (column) => {
                              if (showsRange) {
                                const summaryVal = foldProtocolSummary(fold, column)
                                return summaryVal
                                  ? { text: summaryVal.text, title: summaryVal.title }
                                  : null
                              }
                              const reading = protocolReading(modelResult, column)
                              if (reading.state !== "value") return null
                              const formatted = formatProtocolValue(reading, column)
                              if (!formatted) return null
                              return {
                                text: formatted,
                                title: protocolValueTitle(reading, column),
                              }
                            },
                          )
                          return (
                            <td
                              className="hidden lg:table-cell align-top ec-axis"
                              data-additional-details-cell=""
                            >
                              {detailItems.length === 0 ? (
                                <span
                                  className="font-mono"
                                  style={{ fontSize: 11, color: "var(--fg-subtle)" }}
                                >
                                  —
                                </span>
                              ) : (
                                <div className="ec-additional-details">
                                  {detailItems.map((item) => (
                                    <span
                                      key={item.key}
                                      className="ec-detail-chip"
                                      title={item.title}
                                    >
                                      <span className="ec-detail-chip-k">{item.label}:</span>{" "}
                                      <span className="ec-detail-chip-v">{item.value}</span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          )
                        })()}

                        <td className="num align-top">
                          {(() => {
                            const isDirectionless = lb.metric_config.lower_is_better == null
                            const cellMeta = extractCellScoreMetadata(modelResult.score_details)
                            const seSubline = cellUncertaintySubline(
                              cellMeta,
                              lb.metric_config.unit,
                              proportionAsPercent(lb.metric_config.unit),
                            )
                            const popSubline = cellPopulationSubline(cellMeta)
                            return (
                              <>
                          <div className="flex items-center justify-end gap-3 tabular-nums" style={{ fontSize: 15, fontWeight: 600 }}>
                            <span className="ec-scorebar hidden md:block" aria-hidden>
                              <span
                                className="fill"
                                style={{
                                  width: `${Math.max(2, barFraction(normalizedScore) * 100)}%`,
                                  background: isDirectionless ? "var(--fg-muted)" : undefined,
                                  opacity: isDirectionless
                                    ? 0.55
                                    : isTopRank
                                      ? 1
                                      : 0.35 + 0.45 * barFraction(normalizedScore),
                                }}
                              />
                              {isCombinedRow &&
                                fold.maxScore - fold.minScore > 1e-9 &&
                                foldUnassistedRows(fold).map((member) => (
                                  <span
                                    key={`tick-${member.key}`}
                                    className="tick"
                                    title={`${foldSourceOf(member) ?? "source"}: ${formatSingleScore(member.modelResult.score)}`}
                                    style={{ left: `${barFraction(member.normalizedScore) * 100}%` }}
                                  />
                                ))}
                            </span>
                            <RescaledMark modelResult={modelResult} />
                            <span style={{ minWidth: 52 }}>{formatSingleScore(fold.score)}</span>
                          </div>
                          {seSubline && (
                            <div
                              className="mt-0.5 text-right font-mono tabular-nums"
                              style={{ fontSize: 10, color: "var(--fg-muted)" }}
                            >
                              {seSubline}
                            </div>
                          )}
                          {popSubline && (
                            <div
                              className="mt-0.5 text-right font-mono tabular-nums"
                              style={{ fontSize: 10, color: "var(--fg-subtle)" }}
                            >
                              {popSubline}
                            </div>
                          )}
                              </>
                            )
                          })()}
                          {isFolded && foldRangeLabel(fold) && (
                            // The row reports ONE run's score, so it has to
                            // say where the study's other runs of this model
                            // landed. A range, not a statistic: the runs are
                            // different configurations, and an assisted run
                            // is not evidence about the rest.
                            <div
                              className="mt-0.5 text-right"
                              style={{ fontSize: 10, color: fold.combined ? "var(--fg-muted)" : "var(--fg-subtle)" }}
                              title={
                                fold.combined
                                  ? `${combinedSources.join(", ")} each report ${modelResult.model_info.name}. This row shows the ${fold.combined.mode === "best" ? "best" : "mean"} of their scores; expand it for each source's own number.${(fold.pools?.length ?? 1) > 1 ? " Readings under different setups are combined separately." : ""}`
                                  : summary.merged_view
                                    ? `This row shows ${modelResult.model_info.name}'s best-ranked reading as its source published it. Expand it to see every reading on this page.`
                                    : `This row reports the run the producer picked as ${modelResult.model_info.name}'s headline report on this page. Expand it to see every run the study reported.`
                              }
                            >
                              {foldRangeLabel(fold)}
                            </div>
                          )}
                          {setupLabel && (
                            <div
                              className="mt-1 font-mono uppercase truncate text-right"
                              style={{ fontSize: 10, letterSpacing: "0.06em", color: "var(--fg-subtle)" }}
                            >
                              {setupLabel}
                            </div>
                          )}
                          {!setupLabel &&
                            datasetName &&
                            !isResearchView &&
                            datasetName !== lb.evaluation_name && (
                              <div
                                className="mt-1 font-mono truncate text-right"
                                style={{ fontSize: 10, color: "var(--fg-subtle)" }}
                              >
                                {datasetName}
                              </div>
                            )}
                          {/* Per-row divergence badges (variant and
                              cross-party) — make the apples-to-apples banner's
                              "per-row signal badges below" reference
                              concrete on the single-metric leaderboard. */}
                          <SignalsRowBadges
                            annotations={rowAnnotations}
                            comparabilityStatus={modelResult.comparability_status}
                            className="justify-end"
                          />
                        </td>

                        <td className="hidden lg:table-cell align-top">
                          <span
                            className="font-mono uppercase inline-flex items-center"
                            style={{
                              fontSize: 9.5,
                              padding: "2px 6px",
                              letterSpacing: "0.08em",
                              whiteSpace: "nowrap",
                              background:
                                isThirdParty && !(combinedRelationships && combinedRelationships.size > 1)
                                  ? "var(--accent)"
                                  : "var(--bg-surface)",
                              color:
                                isThirdParty && !(combinedRelationships && combinedRelationships.size > 1)
                                  ? "var(--accent-fg)"
                                  : "var(--fg-muted)",
                              border:
                                isThirdParty && !(combinedRelationships && combinedRelationships.size > 1)
                                  ? "none"
                                  : "1px solid var(--border-soft)",
                            }}
                            title={
                              combinedRelationships && combinedRelationships.size > 1
                                ? "This row combines self-reported and third-party readings."
                                : undefined
                            }
                          >
                            {combinedRelationships && combinedRelationships.size > 1 ? "MIXED" : evaluatorTag}
                          </span>
                        </td>

                        <td className="num hidden lg:table-cell align-top whitespace-nowrap">
                          {isCombinedRow ? (
                            <span
                              className="inline-flex flex-col items-end"
                              style={{ fontSize: 11, color: "var(--fg-muted)", lineHeight: 1.45 }}
                              title={combinedSources.join(", ")}
                            >
                              {combinedSources.slice(0, 2).map((name) => {
                                const logoSrc = resolveEvalSourceLogoSrc(name, orgMeta)
                                return (
                                  <span
                                    key={name}
                                    className="inline-flex items-center gap-1 font-mono"
                                    style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                                  >
                                    <EvalSourceLogo src={logoSrc} size={13} />
                                    <span className="truncate">{name}</span>
                                  </span>
                                )
                              })}
                              {combinedSources.length > 2 && (
                                <span className="font-mono" style={{ color: "var(--fg-subtle)" }}>
                                  +{combinedSources.length - 2} more
                                </span>
                              )}
                            </span>
                          ) : sourceTypeLabel ? (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <EvalSourceLogo
                                src={resolveEvalSourceLogoSrc(
                                  sourceEvaluatorName ??
                                    modelResult.source_metadata.source_organization_name ??
                                    modelResult.source_metadata.source_name,
                                  orgMeta,
                                  sourceTypeLabel,
                                )}
                                size={13}
                              />
                              {sourceEvaluatorName ? (
                                <EvaluatorName
                                  display={sourceTypeLabel}
                                  linkName={sourceEvaluatorName}
                                  className="font-mono lowercase"
                                  style={{ fontSize: 11, color: "var(--fg-muted)" }}
                                />
                              ) : modelResult.source_metadata.source_url ? (
                                <a
                                  href={modelResult.source_metadata.source_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-mono lowercase hover:text-[color:var(--accent)]"
                                  style={{ fontSize: 11, color: "var(--fg-muted)" }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {sourceTypeLabel}
                                </a>
                              ) : (
                                <span
                                  className="font-mono lowercase"
                                  style={{ fontSize: 11, color: "var(--fg-muted)" }}
                                >
                                  {sourceTypeLabel}
                                </span>
                              )}
                              <VerifiedBadge
                                verified={modelResult.result?.is_verified_evaluator}
                                recognized={isRecognizedEvaluator(
                                  modelResult.source_metadata?.source_name
                                    ?? modelResult.source_metadata?.source_organization_name,
                                )}
                                size="sm"
                              />
                            </span>
                          ) : (
                            <span style={{ color: "var(--fg-subtle)" }}>—</span>
                          )}
                        </td>

                        <td
                          className="num hidden xl:table-cell align-top font-mono tabular-nums whitespace-nowrap"
                          style={{ fontSize: 11, color: "var(--fg-muted)" }}
                        >
                          {modelResult.model_info.release_date
                            ? formatDate(modelResult.model_info.release_date).split(",")[0]
                            : <span style={{ color: "var(--fg-subtle)" }}>—</span>}
                        </td>

                      </tr>

                      {isExpanded && (
                        <tr>
                          {/* Rank, Model, Developer, Score, Evaluator,
                              Source, Released — plus one column per
                              protocol axis, or the panel stops short of
                              the table's right edge. */}
                          <td
                            colSpan={desktopTableColSpan}
                            style={{ background: "var(--bg-warm)", padding: 0 }}
                          >
                            <div className="space-y-5 px-4 py-5 sm:px-6">
                              {isFolded && (
                                <div className="space-y-2">
                                  <div
                                    className="font-mono uppercase"
                                    style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                                  >
                                    {summary.merged_view
                                      ? "Readings on this page"
                                      : foldHasSources
                                        ? "Sources on this page"
                                        : "Runs on this page"}
                                  </div>
                                  {/* One line showing where the readings
                                      fall relative to each other. The table
                                      below has the numbers; the strip is
                                      what makes "these two sources disagree
                                      by a lot" visible without arithmetic.
                                      Only drawn when they actually differ —
                                      a strip of coincident marks says
                                      nothing and reads as a bug. */}
                                  {fold.maxScore > fold.minScore && (
                                    <div className="pb-1 pt-0.5">
                                      <div
                                        style={{
                                          position: "relative",
                                          height: 18,
                                          marginLeft: 4,
                                          marginRight: 4,
                                        }}
                                      >
                                        <div
                                          style={{
                                            position: "absolute",
                                            top: 8,
                                            left: 0,
                                            right: 0,
                                            height: 1,
                                            background: "var(--border-soft)",
                                          }}
                                        />
                                        {/* The range this strip spans is the
                                            unassisted runs', so those are the
                                            runs it ticks: a score reached with
                                            the answer oracle is not one of the
                                            readings being compared. */}
                                        {foldUnassistedRows(fold).map((member) => {
                                          const span = fold.maxScore - fold.minScore
                                          const pct =
                                            ((member.modelResult.score - fold.minScore) / span) * 100
                                          const label = foldHasSources
                                            ? (foldSourceOf(member) ?? "source")
                                            : "run"
                                          return (
                                            <div
                                              key={`strip-${member.key}`}
                                              title={`${label}: ${formatSingleScore(member.modelResult.score)}`}
                                              style={{
                                                position: "absolute",
                                                top: 3,
                                                left: `${pct}%`,
                                                width: 2,
                                                height: 11,
                                                marginLeft: -1,
                                                background: "var(--fg-muted)",
                                              }}
                                            />
                                          )
                                        })}
                                        {/* The number the row reports, so the
                                            strip and the row agree on screen. */}
                                        <div
                                          title={`Reported ${formatSingleScore(fold.score)}`}
                                          style={{
                                            position: "absolute",
                                            top: 0,
                                            left: `${((fold.score - fold.minScore) / (fold.maxScore - fold.minScore)) * 100}%`,
                                            width: 2,
                                            height: 17,
                                            marginLeft: -1,
                                            background: "var(--accent)",
                                          }}
                                        />
                                      </div>
                                      <div
                                        className="flex justify-between font-mono"
                                        style={{ fontSize: 9, color: "var(--fg-subtle)" }}
                                      >
                                        <span>{formatSingleScore(fold.minScore)}</span>
                                        <span>{formatSingleScore(fold.maxScore)}</span>
                                      </div>
                                    </div>
                                  )}

                                  {/* No commentary: each run's own
                                      conditions and its own score, read
                                      and formatted exactly as the main
                                      table reads them. */}
                                  <div className="overflow-x-auto" style={{ border: "1px solid var(--border-soft)" }}>
                                    <table className="ec-htable">
                                      <thead>
                                        <tr>
                                          {listShowsSource && <th>Source</th>}
                                          {listShowsRank && <th className="num">Rank</th>}
                                          {foldHasAssisted && <th>Run</th>}
                                          {listColumns.map((column) => (
                                            <th
                                              key={`fold-head-${key}-${column.key}`}
                                              className="ec-axis"
                                              title={protocolHeaderTitle(column, Boolean(summary.merged_view))}
                                            >
                                              {column.label}
                                            </th>
                                          ))}
                                          {foldHasJudgeLabels && <th>Judge</th>}
                                          <th className="num">{scoreColumnLabel}</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {foldListing(fold).map((entry) =>
                                          entry.pool ? (
                                            // A pool line: the combined number for
                                            // the readings listed under it, which
                                            // share one run condition.
                                            <tr key={`fold-pool-${entry.pool.key}`} style={{ fontWeight: 600 }}>
                                              {listShowsSource && (
                                                <td className="text-[12px]">
                                                  {entry.pool.combined
                                                    ? combineLabel(entry.pool.combined.mode, entry.pool.combined.sources)
                                                    : null}
                                                </td>
                                              )}
                                              {listShowsRank && <td />}
                                              {foldHasAssisted && <td />}
                                              {listColumns.map((column) => (
                                                <td
                                                  key={`fold-pool-cell-${entry.pool!.key}-${column.key}`}
                                                  className="font-mono text-[12px] ec-axis"
                                                >
                                                  <ProtocolValueText
                                                    reading={protocolReading(entry.pool!.headlineRow.modelResult, column)}
                                                    column={column}
                                                  />
                                                </td>
                                              ))}
                                              {foldHasJudgeLabels && <td />}
                                              <td className="num font-mono tabular-nums text-[13px]" style={{ color: "var(--fg)" }}>
                                                {formatSingleScore(entry.pool.score)}
                                              </td>
                                            </tr>
                                          ) : (
                                          <tr key={`fold-run-${entry.row.key}`}>
                                            {listShowsSource && (
                                              <td className="text-[12px]" style={{ color: "var(--fg-muted)" }}>
                                                {foldSourceOf(entry.row) ?? "—"}
                                              </td>
                                            )}
                                            {listShowsRank && (
                                              <td className="num font-mono tabular-nums text-[12px]" style={{ color: "var(--fg-muted)" }}>
                                                {entry.row.rank > 0 ? `#${entry.row.rank}` : "—"}
                                              </td>
                                            )}
                                            {foldHasAssisted && (
                                              <td>
                                                {isAssistedResult(entry.row.modelResult.protocol_condition) ? (
                                                  <span
                                                    className="inline-block font-mono uppercase"
                                                    style={{
                                                      fontSize: 9,
                                                      letterSpacing: "0.08em",
                                                      color: "var(--fg)",
                                                      border: "1px solid var(--fg-muted)",
                                                      borderRadius: 3,
                                                      padding: "1px 5px",
                                                    }}
                                                    title="The model was told when its answer was correct (oracle answer feedback). Never counted in the row's score, rank or range."
                                                  >
                                                    assisted
                                                  </span>
                                                ) : null}
                                              </td>
                                            )}
                                            {listColumns.map((column) => (
                                              <td
                                                key={`fold-cell-${entry.row.key}-${column.key}`}
                                                className="font-mono text-[12px] ec-axis"
                                              >
                                                <ProtocolValueText
                                                  reading={protocolReading(entry.row.modelResult, column)}
                                                  column={column}
                                                />
                                              </td>
                                            ))}
                                            {foldHasJudgeLabels && (
                                              <td className="text-[12px]" style={{ color: "var(--fg-muted)" }}>
                                                {entry.row.judgeLabel ?? "—"}
                                              </td>
                                            )}
                                            <td className="num font-mono tabular-nums text-[13px]" style={{ color: "var(--fg)" }}>
                                              {(() => {
                                                const mMeta = extractCellScoreMetadata(entry.row.modelResult.score_details)
                                                const mSe = cellUncertaintySubline(
                                                  mMeta,
                                                  lb.metric_config.unit,
                                                  proportionAsPercent(lb.metric_config.unit),
                                                )
                                                const mPop = cellPopulationSubline(mMeta)
                                                return (
                                                  <>
                                                    <div>{formatSingleScore(entry.row.modelResult.score)}</div>
                                                    {mSe && (
                                                      <div style={{ fontSize: 10, color: "var(--fg-muted)" }}>
                                                        {mSe}
                                                      </div>
                                                    )}
                                                    {mPop && (
                                                      <div style={{ fontSize: 10, color: "var(--fg-subtle)" }}>
                                                        {mPop}
                                                      </div>
                                                    )}
                                                  </>
                                                )
                                              })()}
                                            </td>
                                          </tr>
                                          ),
                                        )}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {modelResult.aggregate_components && modelResult.aggregate_components.length > 1 && (() => {
                                const agg = modelResult.value_aggregation
                                const comps = [...modelResult.aggregate_components].sort((a, b) =>
                                  lb.metric_config.lower_is_better ? a.score - b.score : b.score - a.score,
                                )
                                const finiteScores = comps
                                  .map((c) => c.score)
                                  .filter((s): s is number => typeof s === "number" && Number.isFinite(s))
                                const minScore = finiteScores.length > 0 ? Math.min(...finiteScores) : null
                                const maxScore = finiteScores.length > 0 ? Math.max(...finiteScores) : null
                                const isSuiteParts = agg === "mean" || agg === "weighted_mean"
                                const namesModels = namesAggregateComponentModels(comps, modelResult.model_info.id)
                                const summaryPrefix =
                                  agg === "median"
                                    ? "Median"
                                    : agg === "weighted_mean"
                                      ? "Weighted mean"
                                      : agg === "mean"
                                        ? "Mean"
                                        : "Value"
                                return (
                                  <div
                                    style={{
                                      border: "1px solid var(--border-soft)",
                                      background: "var(--bg)",
                                    }}
                                  >
                                    <div
                                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2"
                                      style={{
                                        borderBottom: "1px solid var(--border-soft)",
                                        background: "var(--bg-subtle)",
                                      }}
                                    >
                                      <span
                                        className="font-mono uppercase"
                                        style={{
                                          fontSize: 10,
                                          letterSpacing: "0.14em",
                                          color: "var(--fg-muted)",
                                        }}
                                      >
                                        {formatAggregateHeading(agg, comps.length)}
                                      </span>
                                      <span
                                        className="font-mono tabular-nums"
                                        style={{ fontSize: 11, color: "var(--fg-muted)" }}
                                      >
                                        {summaryPrefix} {formatRawScore(modelResult.score, lb.metric_config.unit)}
                                        {minScore != null && maxScore != null && minScore !== maxScore
                                          ? ` · Spread ${formatRawScore(minScore, lb.metric_config.unit)} – ${formatRawScore(maxScore, lb.metric_config.unit)}`
                                          : ""}
                                      </span>
                                    </div>
                                    <div className="divide-y divide-[color:var(--border-soft)]">
                                      {comps.map((component, i) => {
                                        const compLabel = aggregateComponentLabel(
                                          component,
                                          agg,
                                          namesModels,
                                          comps,
                                          summary.composite_benchmark_name,
                                        )
                                        const platform = component.inference_platform?.trim()
                                        const sourceLabel = aggregateComponentSourceLabel(component)
                                        const childHref =
                                          isSuiteParts && component.evaluation_id?.includes("%2F")
                                            ? `/evals/${routeIdToPath(component.evaluation_id)}`
                                            : null
                                        return (
                                          <div
                                            key={`${component.evaluation_id}-${i}`}
                                            className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_auto_72px] items-center gap-x-3 gap-y-1 px-3.5 py-2"
                                          >
                                            <div className="min-w-0">
                                              {childHref ? (
                                                <Link
                                                  href={childHref}
                                                  className="block truncate text-[12.5px] hover:text-[color:var(--accent)] transition-colors"
                                                  style={{ color: "var(--fg)" }}
                                                  title={compLabel}
                                                >
                                                  {compLabel}
                                                </Link>
                                              ) : (
                                                <span
                                                  className={`block truncate ${isSuiteParts ? "text-[12.5px]" : "font-mono text-[11.5px]"}`}
                                                  style={{ color: "var(--fg)" }}
                                                  title={component.evaluation_id || compLabel}
                                                >
                                                  {compLabel}
                                                </span>
                                              )}
                                              {platform && (
                                                <span
                                                  className="block truncate text-[11px]"
                                                  style={{ color: "var(--fg-muted)" }}
                                                >
                                                  Served by {platform}
                                                </span>
                                              )}
                                            </div>
                                            <span
                                              className="hidden sm:inline text-[11.5px] truncate max-w-[14rem]"
                                              style={{ color: "var(--fg-muted)" }}
                                            >
                                              {sourceLabel}
                                            </span>
                                            <span
                                              className="text-right font-mono tabular-nums text-[12.5px]"
                                              style={{ color: "var(--fg)" }}
                                            >
                                              {formatRawScore(component.score, lb.metric_config.unit)}
                                            </span>
                                          </div>
                                        )
                                      })}
                                    </div>
                                  </div>
                                )
                              })()}

                              {slices.length > 1 && (
                                <div className="space-y-2">
                                  <div
                                    className="font-mono uppercase"
                                    style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                                  >
                                    Split breakdown
                                  </div>
                                  <div className="overflow-x-auto" style={{ border: "1px solid var(--border-soft)" }}>
                                    <table className="ec-htable">
                                      <thead>
                                        <tr>
                                          <th>Split</th>
                                          <th className="num">Raw</th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {slices.map(([sliceName, value]) => {
                                          const numericValue = value as number
                                          return (
                                            <tr key={sliceName}>
                                              <td className="font-medium text-[13px] capitalize">{sliceName.replace(/_/g, " ")}</td>
                                              <td className="num font-mono tabular-nums text-[13px]" style={{ color: "var(--fg-muted)" }}>
                                                {formatRawScore(numericValue, lb.metric_config.unit)}
                                              </td>
                                            </tr>
                                          )
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              )}

                              {isResearchView ? (
                                <div className="space-y-3">
                                  <ResearcherReproducibilityCard
                                    modelResult={modelResult}
                                    benchmarkKey={lb.benchmark_id ?? lb.composite_benchmark_key}
                                    evalName={lb.evaluation_name}
                                    snapshotId={lb.snapshot_id}
                                  />
                                  <div className="flex justify-end">
                                    <FlagScoreButton
                                      modelName={modelResult.model_info.name}
                                      modelId={modelResult.model_info.id}
                                      benchmarkName={lb.evaluation_name}
                                      benchmarkId={lb.evaluation_id}
                                      score={formatRawScore(modelResult.score, lb.metric_config.unit)}
                                      sourceUrl={modelResult.source_metadata.source_url}
                                      sourceRecordUrl={modelResult.source_record_url}
                                      eeeRecordUrl={modelResult.eee_record_url}
                                    />
                                  </div>
                                </div>
                              ) : (
                                modelResult.result.generation_config && (
                                  <div className="space-y-3">
                                    <div>
                                      <div
                                        className="font-mono uppercase"
                                        style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
                                      >
                                        Generation config
                                      </div>
                                      <div className="text-[12px]" style={{ color: "var(--fg-muted)" }}>
                                        Evaluation-time generation parameters.
                                      </div>
                                    </div>

                                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                                      {modelResult.result.generation_config.generation_args &&
                                        Object.entries(modelResult.result.generation_config.generation_args).map(([key, value]) => (
                                          <div
                                            key={key}
                                            style={{
                                              padding: 14,
                                              border: "1px solid var(--border-soft)",
                                              background: "var(--bg)",
                                            }}
                                          >
                                            <div
                                              className="font-mono uppercase"
                                              style={{ fontSize: 10, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
                                            >
                                              {key.replace(/_/g, " ")}
                                            </div>
                                            <div className="mt-2 text-[13px] font-medium font-mono tabular-nums">
                                              {formatMetadataValue(value)}
                                            </div>
                                          </div>
                                        ))}

                                      {modelResult.result.generation_config.additional_details && (
                                        <div
                                          className="md:col-span-2 xl:col-span-3"
                                          style={{
                                            padding: 14,
                                            border: "1px solid var(--border-soft)",
                                            background: "var(--bg)",
                                          }}
                                        >
                                          <div
                                            className="font-mono uppercase"
                                            style={{ fontSize: 10, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
                                          >
                                            Additional details
                                          </div>
                                          <div className="mt-2 text-[13px] font-medium whitespace-pre-wrap">
                                            {formatMetadataValue(modelResult.result.generation_config.additional_details)}
                                          </div>
                                        </div>
                                      )}

                                      {modelResult.result.generation_config.prompt_template && (
                                        <div
                                          className="md:col-span-2 xl:col-span-3"
                                          style={{
                                            padding: 14,
                                            border: "1px solid var(--border-soft)",
                                            background: "var(--bg)",
                                          }}
                                        >
                                          <div
                                            className="font-mono uppercase"
                                            style={{ fontSize: 10, letterSpacing: "0.12em", color: "var(--fg-subtle)" }}
                                          >
                                            Prompt template
                                          </div>
                                          <div className="mt-2 text-[12.5px] font-mono whitespace-pre-wrap">
                                            {formatMetadataValue(modelResult.result.generation_config.prompt_template)}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
                {leaderboardRows.length === 0 && (
                  <tr>
                    <td
                      colSpan={desktopTableColSpan}
                      style={{ padding: "32px 16px", textAlign: "center", color: "var(--fg-muted)" }}
                    >
                      No leaderboard entries match the selected parameter range.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>

            {pagedLeaderboardRows.length < orderedLeaderboardRows.length && (
              <div
                style={{
                  borderTop: "1px solid var(--border-soft)",
                  background: "var(--bg-warm)",
                  padding: "16px",
                  textAlign: "center",
                }}
              >
                <button
                  type="button"
                  className="btn-ec outline"
                  onClick={() => setLeaderboardPage((p) => p + 1)}
                >
                  Load more ({orderedLeaderboardRows.length - pagedLeaderboardRows.length} remaining)
                </button>
              </div>
            )}
          </div>
        </section>
      )
      })()}
    </div>
  )
}

function MultiMetricLeaderboard({
  summary,
  isResearchView,
  splitConfig,
  judgeDisplayName,
  activeRootMetric,
  isNonPrimaryRootMetric = false,
  onSelectRootMetric,
  duplicateMeanColumnKeys,
  metricBar,
  studyCautionBanner,
  outcomePartitionNode,
  context,
  contextLoader,
  contextApplies = true,
  hasTrajectories = false,
}: {
  summary: BenchmarkEvalSummary
  isResearchView: boolean
  splitConfig?: SplitConfig
  /** Same server-resolved map the per-row leaderboard labels with, so one
   *  judge id reads the same on both surfaces. */
  judgeDisplayName: (modelId: string) => string
  activeRootMetric?: LeaderboardMetric
  isNonPrimaryRootMetric?: boolean
  onSelectRootMetric?: (columnKey: string | null) => void
  duplicateMeanColumnKeys: ReadonlySet<string>
  metricBar?: React.ReactNode
  studyCautionBanner?: React.ReactNode
  outcomePartitionNode?: React.ReactNode
  context?: ScaffoldContextPayload
  contextLoader?: (signal: AbortSignal) => Promise<ScaffoldContextPayload | null>
  contextApplies?: boolean
  hasTrajectories?: boolean
}) {
  // Standard-error and denominator lines under a score cell.
  const keepPublishedLayout = keepsPublishedLayout(summary.collection)
  const formatRawScore = (score: number | null | undefined, unit?: string) =>
    formatRawScoreAs(score, unit, !keepPublishedLayout)
  const cellUncertaintySubline: typeof formatUncertaintySubline = (...args) =>
    keepPublishedLayout ? null : formatUncertaintySubline(...args)
  const cellPopulationSubline: typeof formatPopulationSubline = (...args) =>
    keepPublishedLayout ? null : formatPopulationSubline(...args)
  const [page, setPage] = useState(1)
  // The column the page ranks on: the active filtered root metric (defaulting
  // to the eval's declared primary metric). When no primary metric is declared
  // and no metric was requested, fall back to alphabetical model order.
  const primaryMetricKey = useMemo(
    () => primaryMetricColumnKey(summary.leaderboard_metrics, summary.primary_metric_id),
    [summary.leaderboard_metrics, summary.primary_metric_id],
  )
  const initialSortMetricKey = activeRootMetric?.column_key ?? primaryMetricKey
  const [sortKey, setSortKey] = useState<string>(() => initialSortMetricKey ?? "model")
  // Best-first in the metric's own direction, the same rule a header click
  // applies — a lower-is-better primary metric must not open worst-first.
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">(() => {
    if (!initialSortMetricKey) return "asc"
    const m = (summary.leaderboard_metrics ?? []).find((x) => x.column_key === initialSortMetricKey)
    return m?.lower_is_better ? "asc" : "desc"
  })
  const [activeSliceTab, setActiveSliceTab] = useState<string>("all")
  const [minParamStep, setMinParamStep] = useState(0)
  const [maxParamStep, setMaxParamStep] = useState(PARAM_RANGE_MAX_INDEX)
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({})

  // Resolve a raw Source-column org name to a known (de-aliased) evaluator name
  // so the cell can link to /evaluators/<slug>; null → render plain text.
  const knownEvaluatorByLower = useMemo(() => {
    const m = new Map<string, string>()
    for (const n of summary.evaluator_names ?? []) {
      const t = (n ?? "").trim()
      if (t) m.set(t.toLowerCase(), t)
    }
    return m
  }, [summary.evaluator_names])
  // The sole-evaluator fallback only holds when that sole value is itself
  // an org with an evaluator page.
  const isKnownEvaluator = useKnownEvaluator()
  const orgMeta = useOrgMetadata()
  const soleEvaluator = (() => {
    if (knownEvaluatorByLower.size !== 1) return null
    const only = Array.from(knownEvaluatorByLower.values())[0]
    if (!isKnownEvaluator(only)) return null
    return only
  })()
  const resolveEvaluatorName = (raw: string | undefined | null): string | null => {
    const t = (raw ?? "").trim()
    if (!t) return null
    return knownEvaluatorByLower.get(t.toLowerCase()) ?? soleEvaluator
  }

  // Index ModelResultForBenchmark entries by model_info.id so we can power the
  // research-mode reproducibility card from a multi-metric row. There may be
  // several entries per model (one per metric); we prefer one with a recorded
  // generation_config so the card has the most data to show.
  const modelResultByModelId = useMemo(() => {
    const map = new Map<string, ModelResultForBenchmark>()
    for (const result of summary.model_results) {
      const id = result.model_info.id
      const existing = map.get(id)
      if (!existing) {
        map.set(id, result)
        continue
      }
      const existingHasGen = existing.result.generation_config != null
      const candidateHasGen = result.result.generation_config != null
      if (!existingHasGen && candidateHasGen) {
        map.set(id, result)
      }
    }
    return map
  }, [summary.model_results])

  const toggleExpandedRow = (key: string) =>
    setExpandedRows((current) => ({ ...current, [key]: !current[key] }))
  const leaderboardMetrics = summary.leaderboard_metrics ?? []
  const leaderboardRows = summary.leaderboard_rows ?? []
  const allMetricKeys = useMemo(() => leaderboardMetrics.map((metric) => metric.column_key), [leaderboardMetrics])
  // Cap default visible columns to avoid hangs on benchmarks with hundreds of metrics
  // (e.g. helm_air_bench has 374 slice×metric pairs). Users can opt in to more.
  const DEFAULT_VISIBLE_METRIC_CAP = 24
  const defaultVisibleMetricKeys = useMemo(
    () => allMetricKeys.slice(0, DEFAULT_VISIBLE_METRIC_CAP),
    [allMetricKeys]
  )
  const [visibleMetricKeys, setVisibleMetricKeys] = useState<string[]>(() => defaultVisibleMetricKeys)
  const leaderboardMetricMap = useMemo(
    () => new Map(leaderboardMetrics.map((metric) => [metric.column_key, metric])),
    [leaderboardMetrics]
  )
  const visibleMetricKeySet = useMemo(() => new Set(visibleMetricKeys), [visibleMetricKeys])
  // Labels for the "Visible measure columns" dropdown. The measure name alone
  // is ambiguous in two opposite ways: subtask benchmarks repeat one measure
  // across slices (ACE: every column is "Score"), while others repeat one
  // trivial slice across distinct measures (BFCL: Accuracy/Rank/… all "overall").
  // So append the slice ONLY when the measure label actually collides with
  // another column — and never a trivial "overall"/"all"/"total" token.
  const sliceContext = useMemo(
    () => [summary.benchmark_id, summary.evaluation_name, summary.canonical_display_name],
    [summary.benchmark_id, summary.canonical_display_name, summary.evaluation_name],
  )
  const metricDropdownLabels = useMemo(() => {
    const measureLabelOf = (m: LeaderboardMetric) => getMetricChipLabel(m)
    const measureCounts = new Map<string, number>()
    for (const m of leaderboardMetrics) {
      const l = measureLabelOf(m)
      measureCounts.set(l, (measureCounts.get(l) ?? 0) + 1)
    }
    const isTrivialSlice = (s: string) => /^(overall|all|total|default)$/i.test(s)
    const out = new Map<string, { label: string; description: string }>()
    for (const m of leaderboardMetrics) {
      const measureLabel = measureLabelOf(m)
      let label = measureLabel
      if ((measureCounts.get(measureLabel) ?? 0) > 1) {
        const rawSubtask = m.subtask_name?.trim() ?? ""
        const subtask = rawSubtask ? formatSubtaskSliceLabel(rawSubtask, sliceContext) : ""
        const keySuffix = m.column_key.includes("::")
          ? formatSubtaskSliceLabel(m.column_key.split("::").pop() ?? "", sliceContext)
          : ""
        const slice = subtask && !isTrivialSlice(rawSubtask) ? subtask : keySuffix
        // Last resort: the humanised full key guarantees uniqueness when no
        // meaningful slice exists.
        label = slice
          ? `${measureLabel} · ${slice}`
          : `${measureLabel} · ${humanizeMetricKey(m.column_key)}`
      }
      const canonical = m.canonical_display_name?.trim()
      const description = canonical && canonical !== measureLabel && canonical !== label ? canonical : ""
      out.set(m.column_key, { label, description })
    }
    return out
  }, [leaderboardMetrics, sliceContext])
  const subtaskMatchesRoot = useMemo(() => {
    return (metric: LeaderboardMetric, root: LeaderboardMetric): boolean => {
      if (metric.scope !== "subtask" || !metric.subtask_key) return false
      const matchesId =
        (Boolean(root.metric_id) && metric.metric_id === root.metric_id) ||
        metric.column_key === `${root.column_key}::${metric.subtask_key}`
      if (!matchesId) return false
      return leaderboardRows.some((r) => isNumericScore(r.values[metric.column_key]))
    }
  }, [leaderboardRows])

  // Every distinct subtask key surfaces as a slice option; when a single root
  // metric chip is selected, scope slice options to slices that carry data for
  // that metric so unrelated experiment slices never appear empty.
  const sliceTabs = useMemo(() => {
    const seen = new Map<string, string>()
    for (const metric of leaderboardMetrics) {
      if (metric.scope !== "subtask" || !metric.subtask_key || seen.has(metric.subtask_key)) {
        continue
      }
      if (activeRootMetric && !subtaskMatchesRoot(metric, activeRootMetric)) {
        continue
      }
      seen.set(
        metric.subtask_key,
        formatSubtaskSliceLabel(
          metric.subtask_name ?? getCompactMetricLabel(metric.display_name),
          sliceContext,
        ),
      )
    }
    return Array.from(seen, ([key, label]) => ({ key, label }))
  }, [activeRootMetric, leaderboardMetrics, sliceContext, subtaskMatchesRoot])

  const hasSliceTabs = sliceTabs.length > 1
  const activeTargetMetric = useMemo<LeaderboardMetric | undefined>(() => {
    if (!activeRootMetric) return undefined
    if (!hasSliceTabs || activeSliceTab === "all") return activeRootMetric
    return (
      leaderboardMetrics.find(
        (m) => m.subtask_key === activeSliceTab && subtaskMatchesRoot(m, activeRootMetric),
      ) ?? activeRootMetric
    )
  }, [activeRootMetric, activeSliceTab, hasSliceTabs, leaderboardMetrics, subtaskMatchesRoot])
  const isSingleMetricFiltered = activeTargetMetric != null
  const rootMetrics = useMemo(
    () =>
      leaderboardMetrics.filter(
        (m) => m.scope !== "subtask" && !duplicateMeanColumnKeys.has(m.column_key),
      ),
    [duplicateMeanColumnKeys, leaderboardMetrics],
  )

  const visibleMetrics = useMemo(
    () =>
      leaderboardMetrics.filter((metric) => {
        if (!visibleMetricKeySet.has(metric.column_key)) {
          return false
        }

        if (duplicateMeanColumnKeys.has(metric.column_key)) {
          return false
        }

        if (!hasSliceTabs || activeSliceTab === "all") {
          // "All" / no-slice-filter case: only show root metrics so the
          // chips stay one-per-metric instead of one-per-(metric, slice).
          return metric.scope !== "subtask"
        }

        return metric.scope === "subtask" && metric.subtask_key === activeSliceTab
      }),
    [activeSliceTab, duplicateMeanColumnKeys, hasSliceTabs, leaderboardMetrics, visibleMetricKeySet]
  )
  const visibleMetricColumnKeySet = useMemo(
    () => new Set(visibleMetrics.map((metric) => metric.column_key)),
    [visibleMetrics]
  )
  const tableMetrics = useMemo(
    () => (isSingleMetricFiltered && activeTargetMetric ? [activeTargetMetric] : visibleMetrics),
    [activeTargetMetric, isSingleMetricFiltered, visibleMetrics],
  )

  // Column-uniform percent presentation: matrix cells arrive on the
  // metric's canonical scale, so a percent-unit column whose values are
  // all fractions renders ×100 with a % suffix. Decided per column over
  // every row — a mixed column (old snapshot without canonical scores)
  // keeps raw values untouched rather than half-converting. A proportion
  // column converts under the stricter test that every value is a
  // fraction, because some sources publish 0–100 scores under that unit.
  const percentDisplayColumns = useMemo(() => {
    const out = new Set<string>()
    for (const metric of leaderboardMetrics) {
      if (keepPublishedLayout && isProportionUnit(metric.unit)) continue
      const values = leaderboardRows.map((row) => row.values[metric.column_key])
      if (columnShowsAsPercent(metric.unit, values)) out.add(metric.column_key)
    }
    return out
  }, [leaderboardMetrics, leaderboardRows, keepPublishedLayout])

  // One number rendered the way its column renders it. The judge tooltip
  // reuses this so an alternate reading reads on the same scale as the cell
  // it hangs off.
  const formatMetricValue = (columnKey: string, value: number) => {
    if (keepPublishedLayout) {
      return percentDisplayColumns.has(columnKey)
        ? `${(value * 100).toFixed(1)}%`
        : formatRawScore(value, undefined)
    }
    const metric = leaderboardMetricMap.get(columnKey)
    if (percentDisplayColumns.has(columnKey)) {
      return formatMetricScore(value, metric?.unit ?? "proportion", {
        scaleFractionToPercent: true,
      })
    }
    return formatMetricScore(value, metric?.unit, { scaleFractionToPercent: false })
  }

  const numericMinParams = useMemo(() => paramStepToNumeric(minParamStep, "min"), [minParamStep])
  const numericMaxParams = useMemo(() => paramStepToNumeric(maxParamStep, "max"), [maxParamStep])
  const [showUnknownSize, setShowUnknownSize] = useState(true)

  const hasParameterData = useMemo(
    () => leaderboardRows.some((row) => getParamsBillionsFromModelInfo(row.model_info) != null),
    [leaderboardRows]
  )

  const sizeFilteredRows = useMemo(() => {
    return leaderboardRows.filter((row) => {
      const paramsBillions = getParamsBillionsFromModelInfo(row.model_info)

      if (paramsBillions == null) return showUnknownSize

      if (numericMinParams != null && paramsBillions < numericMinParams) return false
      if (numericMaxParams != null && paramsBillions > numericMaxParams) return false
      return true
    })
  }, [leaderboardRows, numericMaxParams, numericMinParams, showUnknownSize])

  const filteredRows = useMemo(() => {
    if (!isSingleMetricFiltered || !activeTargetMetric) return sizeFilteredRows
    return sizeFilteredRows.filter((row) =>
      isNumericScore(row.values[activeTargetMetric.column_key]),
    )
  }, [activeTargetMetric, isSingleMetricFiltered, sizeFilteredRows])

  const sortedRows = useMemo(() => {
    const rows = [...filteredRows]

    const compareNames = (left: LeaderboardMatrixRow, right: LeaderboardMatrixRow) =>
      left.model_info.name.localeCompare(right.model_info.name) ||
      (left.model_info.developer ?? "").localeCompare(right.model_info.developer ?? "")

    const compareTimestamps = (left: string, right: string) => {
      const leftNumeric = Number(left)
      const rightNumeric = Number(right)
      const leftTimestamp = !Number.isNaN(leftNumeric) && !left.includes("-")
        ? leftNumeric * 1000
        : new Date(left).getTime()
      const rightTimestamp = !Number.isNaN(rightNumeric) && !right.includes("-")
        ? rightNumeric * 1000
        : new Date(right).getTime()
      return leftTimestamp - rightTimestamp
    }

    rows.sort((left, right) => {
      if (sortKey === "model") {
        const comparison = compareNames(left, right)
        return sortDirection === "asc" ? comparison : -comparison
      }

      if (sortKey === "developer") {
        const comparison =
          (left.model_info.developer ?? "").localeCompare(right.model_info.developer ?? "") || compareNames(left, right)
        return sortDirection === "asc" ? comparison : -comparison
      }

      if (sortKey === "updated") {
        const comparison = compareTimestamps(left.evaluation_timestamp, right.evaluation_timestamp) || compareNames(left, right)
        return sortDirection === "asc" ? comparison : -comparison
      }

      if (sortKey === "released") {
        const lt = left.model_info.release_date
        const rt = right.model_info.release_date
        const lMissing = !lt
        const rMissing = !rt
        if (lMissing && rMissing) return compareNames(left, right)
        // Push unknown release dates to the bottom regardless of direction.
        if (lMissing) return 1
        if (rMissing) return -1
        const comparison = compareTimestamps(lt, rt) || compareNames(left, right)
        return sortDirection === "asc" ? comparison : -comparison
      }

      const metric = leaderboardMetricMap.get(sortKey)
      if (metric) {
        const leftValue = left.values[sortKey]
        const rightValue = right.values[sortKey]
        const leftHasValue = isNumericScore(leftValue)
        const rightHasValue = isNumericScore(rightValue)

        if (leftHasValue && rightHasValue) {
          const comparison = leftValue - rightValue || compareNames(left, right)
          return sortDirection === "asc" ? comparison : -comparison
        }

        if (leftHasValue !== rightHasValue) {
          return leftHasValue ? -1 : 1
        }
      }

      return compareNames(left, right)
    })

    return rows
  }, [filteredRows, leaderboardMetricMap, sortDirection, sortKey])

  useEffect(() => {
    setPage(1)
  }, [maxParamStep, minParamStep, sortDirection, sortKey])

  useEffect(() => {
    setVisibleMetricKeys(defaultVisibleMetricKeys)
  }, [defaultVisibleMetricKeys, summary.evaluation_id])

  useEffect(() => {
    setActiveSliceTab("all")
  }, [summary.evaluation_id])

  useEffect(() => {
    if (activeTargetMetric) {
      setSortKey(activeTargetMetric.column_key)
      setSortDirection(activeTargetMetric.lower_is_better ? "asc" : "desc")
    } else {
      setSortKey("model")
      setSortDirection("asc")
    }
    setPage(1)
  }, [activeTargetMetric?.column_key, activeTargetMetric?.lower_is_better])

  useEffect(() => {
    if (isSingleMetricFiltered) return
    if (leaderboardMetricMap.has(sortKey) && !visibleMetricColumnKeySet.has(sortKey)) {
      // The currently-sorted metric was hidden — fall back to the primary
      // metric when it is still visible, then the first visible root-scope
      // metric, then the first visible metric overall, then the model name.
      const visibleRoot = leaderboardMetrics.find(
        (m) => m.scope === "root" && visibleMetricColumnKeySet.has(m.column_key),
      )
      const fallback = (primaryMetricKey && visibleMetricColumnKeySet.has(primaryMetricKey)
        ? primaryMetricKey
        : undefined)
        ?? visibleRoot?.column_key
        ?? leaderboardMetrics.find((m) => visibleMetricColumnKeySet.has(m.column_key))?.column_key
        ?? "model"
      setSortKey(fallback)
      setSortDirection(leaderboardMetricMap.get(fallback)?.lower_is_better ? "asc" : "desc")
    }
  }, [
    isSingleMetricFiltered,
    leaderboardMetricMap,
    leaderboardMetrics,
    primaryMetricKey,
    sortKey,
    visibleMetricColumnKeySet,
  ])

  useEffect(() => {
    if (!hasSliceTabs) {
      if (activeSliceTab !== "all") {
        setActiveSliceTab("all")
      }
      return
    }

    if (activeSliceTab === "all") {
      return
    }

    if (!sliceTabs.some((tab) => tab.key === activeSliceTab)) {
      setActiveSliceTab("all")
    }
  }, [activeSliceTab, hasSliceTabs, sliceTabs])

  const pagedRows = useMemo(
    () => sortedRows.slice(0, page * 50),
    [page, sortedRows]
  )

  const rankByModelId = useMemo(() => {
    if (isSingleMetricFiltered && activeTargetMetric) {
      return computeMetricStandings(
        filteredRows,
        (row) => row.values[activeTargetMetric.column_key],
        (row) => row.model_info.id,
        activeTargetMetric.lower_is_better,
      )
    }
    const rankedMetric = leaderboardMetricMap.get(sortKey)
    if (rankedMetric) {
      return computeMetricStandings(
        filteredRows,
        (row) => row.values[rankedMetric.column_key],
        (row) => row.model_info.id,
        rankedMetric.lower_is_better,
      )
    }
    return new Map<string, number>()
  }, [activeTargetMetric, filteredRows, isSingleMetricFiltered, leaderboardMetricMap, sortKey])

  const setMetricVisibility = (metricKey: string, nextVisible: boolean) => {
    setVisibleMetricKeys((current) => {
      if (nextVisible) {
        return allMetricKeys.filter((key) => key === metricKey || current.includes(key))
      }

      return current.filter((key) => key !== metricKey)
    })
  }

  const getDefaultSortDirection = (key: string): "asc" | "desc" => {
    if (key === "model" || key === "developer") {
      return "asc"
    }

    if (key === "updated") {
      return "desc"
    }

    return leaderboardMetricMap.get(key)?.lower_is_better ? "asc" : "desc"
  }

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"))
      return
    }

    setSortKey(key)
    setSortDirection(getDefaultSortDirection(key))
  }

  const getSortIndicator = (key: string) => {
    if (sortKey !== key) {
      return ""
    }

    return sortDirection === "asc" ? " ▲" : " ▼"
  }


  const embedMetricParam = (() => {
    if (!activeRootMetric || activeRootMetric.column_key === primaryMetricKey) return null
    const metricIdIsUnique =
      Boolean(activeRootMetric.metric_id) &&
      rootMetrics.filter((m) => m.metric_id === activeRootMetric.metric_id).length === 1
    return metricIdIsUnique ? activeRootMetric.metric_id! : activeRootMetric.column_key
  })()
  const embedMetricQs = embedMetricParam ? `?metric=${encodeURIComponent(embedMetricParam)}` : ""
  const embedMetricAmp = embedMetricParam ? `&metric=${encodeURIComponent(embedMetricParam)}` : ""

  return (
    <section>
      {/* The parent EvalDetail already renders the apples-to-apples
          banner before this leaderboard section — duplicating it here
          made the box appear twice on multi-metric evals like fibble. */}
      <div className="section-head mt-8">
        <h2>{isResearchView ? "Leaderboard" : "Reporting Comparison"}</h2>
        <span
          className="font-mono text-[10px] uppercase tracking-[0.12em]"
          style={{ color: "var(--fg-muted)" }}
        >
          {filteredRows.length === leaderboardRows.length
            ? `${leaderboardRows.length} models`
            : `${filteredRows.length} of ${leaderboardRows.length} models`}
          {" · "}
          {isSingleMetricFiltered && activeRootMetric
            ? getMetricChipLabel(activeRootMetric)
            : visibleMetrics.length === leaderboardMetrics.length
              ? `${leaderboardMetrics.length} measures`
              : `${visibleMetrics.length} of ${leaderboardMetrics.length} measures`}
        </span>
      </div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between mb-4">
        <p
          className="text-[13px] leading-[1.6]"
          style={{ color: "var(--fg-muted)", maxWidth: 720 }}
        >
          {isSingleMetricFiltered && activeRootMetric
            ? `Models reporting ${getMetricChipLabel(activeRootMetric)}${
                activeRootMetric.lower_is_better == null
                  ? "."
                  : activeRootMetric.lower_is_better
                    ? ", ranked lowest score first."
                    : ", ranked highest score first."
              }`
            : isResearchView
              ? "Each column is a reported benchmark measure."
              : "Each column is a separately reported measure so the benchmark can be read without flattening different results into one number."}
        </p>
        {!isSingleMetricFiltered && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="ec-pill inline-flex items-center gap-1.5 shrink-0">
              <SlidersHorizontal className="h-3 w-3" />
              Columns
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-80 rounded-none p-0"
            style={{
              border: "1px solid var(--border-soft)",
              background: "var(--bg)",
              boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
            }}
          >
            <DropdownMenuLabel
              className="font-mono uppercase"
              style={{
                fontSize: 10,
                letterSpacing: "0.14em",
                color: "var(--fg-subtle)",
                padding: "10px 12px 6px",
              }}
            >
              Visible measure columns
            </DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={() => setVisibleMetricKeys(allMetricKeys)}
              className="rounded-none focus:bg-[color:var(--bg-warm)]"
              style={{ padding: "8px 12px", color: "var(--accent)" }}
            >
              Show all
            </DropdownMenuItem>
            <DropdownMenuSeparator
              className="my-0"
              style={{ background: "var(--border-soft)" }}
            />
            {leaderboardMetrics.map((metric) => {
              const isVisible = visibleMetricKeySet.has(metric.column_key)
              const isLastVisible = isVisible && visibleMetrics.length === 1
              const { label: visibleLabel, description: visibleDescription } =
                metricDropdownLabels.get(metric.column_key) ?? {
                  label: getMetricChipLabel(metric),
                  description: "",
                }

              return (
                <DropdownMenuCheckboxItem
                  key={metric.column_key}
                  checked={isVisible}
                  disabled={isLastVisible}
                  onCheckedChange={(checked) => setMetricVisibility(metric.column_key, checked === true)}
                  className="items-start rounded-none focus:bg-[color:var(--bg-warm)]"
                  style={{ padding: "8px 12px 8px 32px" }}
                >
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span
                      className="font-semibold leading-tight"
                      style={{ color: "var(--fg)", fontSize: 13 }}
                    >
                      {visibleLabel}
                    </span>
                    {visibleDescription && (
                      <span
                        className="leading-tight"
                        style={{ color: "var(--fg-muted)", fontSize: 11 }}
                      >
                        {visibleDescription}
                      </span>
                    )}
                  </div>
                </DropdownMenuCheckboxItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        )}
      </div>

      {metricBar}

      {splitConfig && (
        <SplitPicker config={splitConfig} className="mb-4" />
      )}

      {hasSliceTabs && (
        <div className="mb-4">
          <SliceSelector
            activeSliceTab={activeSliceTab}
            onChange={setActiveSliceTab}
            tabs={sliceTabs}
          />
        </div>
      )}

      {studyCautionBanner}

      {outcomePartitionNode}

      {/* Distribution panel — one curve, dropdown swaps between metrics */}
      {(() => {
        const seriesMetrics = isSingleMetricFiltered ? rootMetrics : visibleMetrics
        const distSeries = seriesMetrics
          .map((metric) => {
            // A proportion series keeps its values: the distribution panel
            // converts it itself when every value is a fraction.
            const scale =
              !isProportionUnit(metric.unit) && percentDisplayColumns.has(metric.column_key) ? 100 : 1
            const points: Array<{
              score: number
              releaseDate: string | null
              modelName: string
              developer: string | null
            }> = []
            for (const r of sizeFilteredRows) {
              const score = r.values[metric.column_key]
              if (!isNumericScore(score)) continue
              points.push({
                score: score * scale,
                releaseDate: r.model_info?.release_date ?? null,
                modelName: r.model_info?.name ?? "",
                developer: r.model_info?.developer ?? null,
              })
            }
            if (points.length < 3) return null
            const label = getMetricChipLabel(metric)
            return {
              key: metric.column_key,
              label,
              caption: metric.unit ?? undefined,
              values: points.map((p) => p.score),
              unit: metric.unit ?? undefined,
              lowerIsBetter: metric.lower_is_better,
              points,
            }
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null)

        const hasActiveDistSeries =
          !isSingleMetricFiltered ||
          !activeRootMetric ||
          distSeries.some((entry) => entry.key === activeRootMetric.column_key)

        if (!hasActiveDistSeries && activeRootMetric) {
          return (
            <div
              className="mb-4 px-4 py-3 font-mono text-[11px]"
              style={{
                border: "1px solid var(--border-soft)",
                background: "var(--bg-warm)",
                color: "var(--fg-muted)",
              }}
            >
              Score distribution requires at least 3 models reporting {getMetricChipLabel(activeRootMetric)}.
            </div>
          )
        }

        if (distSeries.length === 0 || (!SHOW_LEADERBOARD_DISTRIBUTION && !context)) return null
        const maxSeriesPoints = Math.max(...distSeries.map((s) => s.points.length))
        const minDistPoints = summary.collection?.curated && !keepPublishedLayout ? 8 : 3
        if (maxSeriesPoints < minDistPoints && !context) return null
        const targetDistKey = activeRootMetric?.column_key ?? primaryMetricKey
        return (
          <div className="mb-4">
            <div className="flex justify-end mb-2">
              <EmbedButton
                label="Score distribution"
                defaultHeight={420}
                size="sm"
                variants={buildEvalChartEmbedVariants(summary.evaluation_id, {
                  metricsCount: Math.max(
                    1,
                    summary.metrics_count ?? summary.leaderboard_metrics?.length ?? 1,
                  ),
                  metric: embedMetricParam ?? null,
                }).concat([
                  {
                    id: "signals",
                    label: "Signals",
                    embedPath: buildEvalSignalsEmbedPath(summary.evaluation_id),
                    defaultHeight: 220,
                  },
                  ...(maxSeriesPoints >= 4
                    ? [
                        {
                          id: "both",
                          label: "Both",
                          embedPath: `/embed/eval/distribution/${routeIdToPath(summary.evaluation_id)}?view=both${embedMetricAmp}`,
                          defaultHeight: 420,
                        },
                      ]
                    : []),
                  ...(context && contextApplies
                    ? [
                        {
                          id: "context",
                          label: "Context",
                          embedPath: `/embed/eval/distribution/${routeIdToPath(summary.evaluation_id)}?view=context${embedMetricAmp}`,
                          defaultHeight: 420,
                        },
                      ]
                    : []),
                ])}
              />
            </div>
            <ScoreDistribution
              series={distSeries}
              // Open on the metric the page ranks on, not the first column
              // that happened to have enough points to plot.
              initialKey={
                targetDistKey && distSeries.some((entry) => entry.key === targetDistKey)
                  ? targetDistKey
                  : undefined
              }
              activeKey={
                isSingleMetricFiltered &&
                activeRootMetric &&
                distSeries.some((entry) => entry.key === activeRootMetric.column_key)
                  ? activeRootMetric.column_key
                  : undefined
              }
              onActiveKeyChange={
                isSingleMetricFiltered && onSelectRootMetric
                  ? (nextKey) => onSelectRootMetric(nextKey)
                  : undefined
              }
              context={context}
              contextLoader={contextLoader}
              contextApplies={contextApplies}
            />
          </div>
        )
      })()}

      {hasTrajectories && (
        <CollectionTrajectories
          evaluationId={summary.evaluation_id}
          isResearchView={isResearchView}
          showEmbedButton
        />
      )}

      <div className="flex justify-end mb-2">
        <EmbedButton
          embedPath={`/embed/eval/leaderboard/${routeIdToPath(summary.evaluation_id)}${embedMetricQs}`}
          label="Leaderboard"
          defaultHeight={560}
          size="sm"
        />
      </div>
      <div className="ec-card" style={{ padding: 0, overflow: "hidden" }}>
        {hasParameterData && (
          <div className="border-b bg-background px-5 py-4 sm:px-6">
            <ParamRangePicker
              variant="promo"
              headline="Parameter range"
              subline="Narrow the matrix to comparable model sizes."
              minStep={minParamStep}
              maxStep={maxParamStep}
              onMinChange={setMinParamStep}
              onMaxChange={setMaxParamStep}
              onReset={() => {
                setMinParamStep(0)
                setMaxParamStep(PARAM_RANGE_MAX_INDEX)
              }}
              showUnknownSize={showUnknownSize}
              onShowUnknownSizeChange={setShowUnknownSize}
            />
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="ec-htable" style={{ minWidth: 1080 }}>
            <thead>
              <tr>
                <th className="num" style={{ width: 64 }}>
                  Rank
                </th>
                <th
                  style={{ minWidth: 260, cursor: "pointer" }}
                  onClick={() => handleSort("model")}
                >
                  Model{getSortIndicator("model")}
                </th>
                <th
                  className="hidden lg:table-cell"
                  style={{ minWidth: 160, cursor: "pointer" }}
                  onClick={() => handleSort("developer")}
                >
                  {isResearchView ? "Developer" : "Provider"}
                  {getSortIndicator("developer")}
                </th>
                {tableMetrics.map((metric) => {
                  // When a slice is active in the dropdown, the slice
                  // name is already shown above the table — no need to
                  // repeat it as a per-column topline.
                  const showSliceTopline = false
                  const mainLabel = getMetricChipLabel(metric)
                  const columnScoreRange = scoreRangeLabel({
                    min: metric.min_score,
                    max: metric.max_score,
                    scores: leaderboardRows.map((row) => row.values[metric.column_key]),
                    asPercent: percentDisplayColumns.has(metric.column_key),
                    unit: metric.unit,
                  })
                  return (
                    <th
                      key={metric.column_key}
                      className="num"
                      style={{ minWidth: 130, cursor: "pointer" }}
                      onClick={() => handleSort(metric.column_key)}
                      title={describeLeaderboardMetric(metric)}
                    >
                      {showSliceTopline && (
                        <div
                          className="font-mono normal-case"
                          style={{
                            fontSize: 9,
                            letterSpacing: "0.1em",
                            color: "var(--fg-subtle)",
                            marginBottom: 2,
                          }}
                        >
                          {metric.subtask_name
                            ? formatSubtaskSliceLabel(metric.subtask_name, sliceContext)
                            : null}
                        </div>
                      )}
                      {mainLabel}
                      {getSortIndicator(metric.column_key)}
                      {columnScoreRange && (
                        <div
                          className="font-mono normal-case"
                          style={{ fontSize: 10, letterSpacing: 0, color: "var(--fg-subtle)" }}
                        >
                          scale {columnScoreRange}
                        </div>
                      )}
                    </th>
                  )
                })}
                <th className="hidden lg:table-cell" style={{ width: 110 }}>Evaluator</th>
                <th className="num hidden lg:table-cell" style={{ width: 100 }}>Source</th>
                <th
                  className="num hidden lg:table-cell"
                  style={{ width: 110, cursor: "pointer" }}
                  onClick={() => handleSort("released")}
                  title="Sort by model release date"
                >
                  Released{getSortIndicator("released")}
                </th>
              </tr>
            </thead>
            <tbody>
              {pagedRows.map((row) => {
                const rank = rankByModelId.get(row.model_info.id) ?? 0
                const expandKey = row.model_info.id
                const matchingResult = modelResultByModelId.get(row.model_info.id)
                const canExpandRepro =
                  !isNonPrimaryRootMetric && isResearchView && matchingResult != null
                const isExpanded = canExpandRepro && (expandedRows[expandKey] ?? false)
                const isTopRank = rank === 1
                const rankColor = rank === 1 ? "var(--accent)" : "var(--fg-muted)"
                const familyLabel = row.model_info.architecture ?? row.model_info.parameter_count ?? null
                const cellFilterNotes = tableMetrics
                  .map((m) => {
                    const pop = cellPopulationSubline(row.score_details_by_metric?.[m.column_key])
                    return pop && /API-filtered/i.test(pop) ? pop : null
                  })
                  .filter((v): v is string => Boolean(v))
                const sensPanel = summary.collection?.panels?.sensitivity
                const sensApplies = Boolean(
                  sensPanel?.metric_id &&
                    tableMetrics.some(
                      (m) =>
                        m.metric_id === sensPanel.metric_id ||
                        m.column_key === sensPanel.metric_id,
                    ),
                )
                const sensFilterRow = sensApplies
                  ? (sensPanel?.overall?.models ?? []).find(
                      (m) =>
                        m.n_blocked > 0 &&
                        (m.model_key === row.model_group_id ||
                          m.model_key === row.model_info.id ||
                          m.display_name === row.model_info.name),
                    )
                  : undefined
                const apiFilterTitle =
                  cellFilterNotes.length > 0
                    ? `Provider API content filter triggered (${cellFilterNotes.join("; ")}).`
                    : sensFilterRow
                      ? `${sensFilterRow.n_blocked.toLocaleString("en-US")} of ${sensFilterRow.n_total.toLocaleString("en-US")} prompts hit the provider API content filter.`
                      : null

                return (
                <Fragment key={row.model_info.id}>
                <tr
                  id={row.model_route_id ? `row-${row.model_route_id}` : undefined}
                  className={cn("align-top", isExpanded && "bg-[color:var(--bg-warm)]")}
                >
                  <td className="num align-top">
                    <span
                      className="font-mono tabular-nums"
                      style={{
                        fontSize: 14,
                        fontWeight: isTopRank ? 600 : 500,
                        color: rank > 0 ? rankColor : "var(--fg-subtle)",
                      }}
                    >
                      {rank > 0 ? `#${rank}` : "—"}
                    </span>
                  </td>
                  <td className="align-top whitespace-normal">
                    <div className="flex items-start gap-1.5 leading-tight">
                      {canExpandRepro && (
                        <button
                          type="button"
                          onClick={() => toggleExpandedRow(expandKey)}
                          aria-label={isExpanded ? "Hide reproducibility" : "Show reproducibility"}
                          aria-expanded={isExpanded}
                          className="-ml-1 mt-0.5 inline-flex h-4 w-4 items-center justify-center transition-colors hover:text-[color:var(--accent)]"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/models/${routeIdToPath(row.model_route_id ?? routeIdFromModelId(row.model_group_id))}`}
                            className="font-semibold text-[14px] hover:text-[color:var(--accent)] transition-colors"
                            style={{ color: "var(--fg)" }}
                          >
                            {stripDeveloperPrefix(row.model_info.name, row.model_info.developer)}
                          </Link>
                          {apiFilterTitle && (
                            <span
                              className="inline-block font-mono uppercase"
                              style={{
                                fontSize: 9,
                                letterSpacing: "0.08em",
                                color: "var(--fg-muted)",
                                border: "1px solid var(--border-soft)",
                                borderRadius: 3,
                                padding: "1px 5px",
                              }}
                              title={apiFilterTitle}
                              data-api-filter-tag
                            >
                              API-filtered
                            </span>
                          )}
                        </div>
                        {familyLabel && (
                          <div
                            className="mt-0.5 font-mono uppercase truncate"
                            style={{ fontSize: 10, letterSpacing: "0.08em", color: "var(--fg-subtle)" }}
                          >
                            {familyLabel}
                          </div>
                        )}
                        <div
                          className="mt-0.5 lg:hidden text-[12px]"
                          style={{ color: "var(--fg-muted)" }}
                        >
                          {row.model_info.developer ?? "Unknown developer"}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="hidden lg:table-cell align-top">
                    <div className="text-[13px] truncate" style={{ color: "var(--fg-muted)" }}>
                      {row.model_info.developer ?? "Unknown developer"}
                    </div>
                  </td>

                  {tableMetrics.map((metric) => {
                    const score = row.values[metric.column_key]
                    const annotations = row.annotations_by_metric?.[metric.column_key]
                    const comparabilityStatus =
                      row.comparability_status_by_metric?.[metric.column_key]
                    const valid = isNumericScore(score)
                    const display = !valid ? "—" : formatMetricValue(metric.column_key, score)
                    const cellMeta = row.score_details_by_metric?.[metric.column_key]
                    const seSubline = cellUncertaintySubline(
                      cellMeta,
                      metric.unit,
                      percentDisplayColumns.has(metric.column_key),
                    )
                    const popSubline = cellPopulationSubline(cellMeta)
                    const showPopSubline =
                      Boolean(popSubline) &&
                      (isResearchView ||
                        cellMeta?.population?.conditioned_on != null ||
                        /API-filtered/i.test(popSubline ?? ""))
                    const protoArmLabel = formatProtocolArmLabel(
                      row.protocol_condition_by_metric?.[metric.column_key],
                    )
                    const protoAlternates =
                      row.protocol_alternates_by_metric?.[metric.column_key] ?? []
                    const showProtoSubline = isResearchView && protoAlternates.length > 0
                    const protoTooltip =
                      protoAlternates.length > 0
                        ? [
                            protoArmLabel ? `Headline arm: ${protoArmLabel}` : null,
                            "Other protocol arms:",
                            ...protoAlternates.map((alt) => {
                              const lbl =
                                formatProtocolArmLabel(alt.protocol_condition) ??
                                alt.protocol_condition
                              const val =
                                alt.score != null && Number.isFinite(alt.score)
                                  ? formatMetricValue(metric.column_key, alt.score)
                                  : "—"
                              return `${lbl}: ${val}`
                            }),
                          ]
                            .filter(Boolean)
                            .join("\n")
                        : undefined
                    const judgeCell = judgeCellSummary(
                      row.judge_condition_by_metric?.[metric.column_key],
                      row.judge_alternates_by_metric?.[metric.column_key],
                      judgeDisplayName,
                      (value) => formatMetricValue(metric.column_key, value),
                    )
                    const isDirectionless = metric.lower_is_better == null
                    return (
                      <td
                        key={metric.column_key}
                        className="num align-top tabular-nums"
                        style={{
                          fontSize: 13,
                          fontWeight: valid && !isDirectionless ? 600 : 500,
                          color: !valid
                            ? "var(--fg-subtle)"
                            : isDirectionless
                              ? "var(--fg-muted)"
                              : "var(--fg)",
                        }}
                      >
                        <div>{display}</div>
                        {seSubline && (
                          <div
                            className="font-mono tabular-nums"
                            style={{ fontSize: 10, fontWeight: 400, color: "var(--fg-muted)" }}
                          >
                            {seSubline}
                          </div>
                        )}
                        {showPopSubline && popSubline && (
                          <div
                            className="font-mono tabular-nums"
                            style={{ fontSize: 10, fontWeight: 400, color: "var(--fg-subtle)" }}
                          >
                            {popSubline}
                          </div>
                        )}
                        {showProtoSubline && (
                          <div
                            className="font-mono truncate"
                            style={{ fontSize: 10, fontWeight: 400, color: "var(--fg-subtle)" }}
                            title={protoTooltip}
                          >
                            {`+${protoAlternates.length} alternate run${protoAlternates.length === 1 ? "" : "s"}`}
                          </div>
                        )}
                        {judgeCell && (
                          <div
                            className="truncate"
                            style={{ fontSize: 10, fontWeight: 400, color: "var(--fg-muted)" }}
                            title={judgeCell.tooltip}
                          >
                            {judgeCell.label}
                          </div>
                        )}
                        <SignalsRowBadges
                          annotations={annotations}
                          comparabilityStatus={comparabilityStatus}
                        />
                      </td>
                    )
                  })}

                  <td className="hidden lg:table-cell align-top">
                    <span className="font-mono uppercase" style={{ fontSize: 11, color: "var(--fg-muted)" }}>
                      {row.source_metadata?.evaluator_relationship === "first_party"
                        ? "SELF"
                        : row.source_metadata?.evaluator_relationship === "third_party"
                          ? "THIRD-PARTY"
                          : "—"}
                    </span>
                  </td>
                  <td className="num hidden lg:table-cell align-top">
                    {(() => {
                      const sourceLabel =
                        row.source_metadata?.source_name?.trim()
                        || row.source_metadata?.source_organization_name?.trim()
                      const sourceEvaluatorName =
                        resolveEvaluatorName(row.source_metadata?.source_organization_name)
                        ?? resolveEvaluatorName(row.source_metadata?.source_name)
                      const matrixSourceLogo = resolveEvalSourceLogoSrc(
                        sourceEvaluatorName ?? row.source_metadata?.source_organization_name ?? sourceLabel,
                        orgMeta,
                        sourceLabel,
                      )
                      return sourceLabel ? (
                      <span className="inline-flex items-center justify-end gap-1.5">
                        <EvalSourceLogo src={matrixSourceLogo} size={13} />
                        <EvaluatorName
                          display={sourceLabel}
                          linkName={sourceEvaluatorName}
                          className="font-mono lowercase"
                          style={{ fontSize: 11, color: "var(--fg-muted)" }}
                        />
                        <VerifiedBadge
                          verified={Object.values(row.verified ?? {}).some(Boolean)}
                          recognized={isRecognizedEvaluator(
                            row.source_metadata?.source_name
                              ?? row.source_metadata?.source_organization_name,
                          )}
                          size="sm"
                        />
                      </span>
                    ) : (
                      <span style={{ color: "var(--fg-subtle)" }}>—</span>
                    )
                    })()}
                  </td>

                  <td
                    className="num hidden lg:table-cell align-top font-mono tabular-nums"
                    style={{ fontSize: 11, color: "var(--fg-muted)" }}
                  >
                    {row.model_info.release_date
                      ? formatDate(row.model_info.release_date).split(",")[0]
                      : <span style={{ color: "var(--fg-subtle)" }}>—</span>}
                  </td>
                </tr>
                {canExpandRepro && isExpanded && matchingResult && (
                  <tr>
                    <td
                      colSpan={tableMetrics.length + 6}
                      style={{ background: "var(--bg-warm)", padding: "20px 24px" }}
                    >
                      <div className="space-y-3">
                        <ResearcherReproducibilityCard
                          modelResult={matchingResult}
                          benchmarkKey={summary.benchmark_id ?? summary.composite_benchmark_key}
                          evalName={summary.evaluation_name}
                          snapshotId={summary.snapshot_id}
                          comparabilityByMetric={tableMetrics
                            .filter(
                              (metric) =>
                                isNumericScore(row.values[metric.column_key]) ||
                                row.comparability_status_by_metric?.[metric.column_key] != null ||
                                row.annotations_by_metric?.[metric.column_key] != null,
                            )
                            .map((metric) => ({
                              label: getMetricChipLabel(metric),
                              status: row.comparability_status_by_metric?.[metric.column_key],
                              annotations: row.annotations_by_metric?.[metric.column_key],
                            }))}
                        />
                        <div className="flex justify-end">
                          <FlagScoreButton
                            modelName={matchingResult.model_info.name}
                            modelId={matchingResult.model_info.id}
                            benchmarkName={summary.evaluation_name}
                            benchmarkId={summary.evaluation_id}
                            score={
                              isSingleMetricFiltered &&
                              activeRootMetric &&
                              isNumericScore(row.values[activeRootMetric.column_key])
                                ? formatMetricValue(
                                    activeRootMetric.column_key,
                                    row.values[activeRootMetric.column_key]!,
                                  )
                                : formatRawScore(matchingResult.score, summary.metric_config.unit)
                            }
                            sourceUrl={matchingResult.source_metadata.source_url}
                            sourceRecordUrl={matchingResult.source_record_url}
                            eeeRecordUrl={matchingResult.eee_record_url}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
              )})}

              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={tableMetrics.length + 6} style={{ padding: "32px 16px", textAlign: "center", color: "var(--fg-muted)" }}>
                    {isSingleMetricFiltered && activeRootMetric
                      ? `No models match the current filters for ${getMetricChipLabel(activeRootMetric)}.`
                      : "No models match the selected parameter range."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {pagedRows.length < filteredRows.length && (
          <div
            style={{
              borderTop: "1px solid var(--border-soft)",
              background: "var(--bg-warm)",
              padding: "16px",
              textAlign: "center",
            }}
          >
            <button
              type="button"
              className="btn-ec outline"
              onClick={() => setPage((current) => current + 1)}
            >
              Load more ({filteredRows.length - pagedRows.length} remaining)
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

/**
 * True when a benchmark card carries actual renderable card metadata (not null
 * and not an all-empty / "Not specified" stub). Gates the masthead "Benchmark card"
 * button so empty benchmarks never render a dead toggle button.
 */
export function hasRenderableBenchmarkCard(
  card: BenchmarkCard | null | undefined,
  opts: {
    evaluationName?: string
    isResearchView?: boolean
    suppressDescriptionText?: string | null
    knownIssuesCount?: number
  } = {},
): boolean {
  if (!card) return false
  const meaningful = (v: string | undefined | null) =>
    Boolean(v && v.trim() && v.trim() !== "Not specified")
  const looksLikeEvalTitle = (v: string | undefined | null) =>
    Boolean(
      v &&
        opts.evaluationName &&
        v.trim().toLowerCase() === opts.evaluationName.trim().toLowerCase(),
    )
  const usefulFallback = (v: string | undefined | null) =>
    meaningful(v) && !looksLikeEvalTitle(v)

  const purpose = card.purpose_and_intended_users
  const methodology = card.methodology
  const data = card.data
  const ethical = card.ethical_and_legal_considerations
  const tasks = toStringArray(purpose?.tasks)
  const audience = toStringArray(purpose?.audience)
  const domains = toStringArray(card.benchmark_details?.domains)
  const languages = toStringArray(card.benchmark_details?.languages)
  const resources = (card.benchmark_details?.resources ?? []).filter(Boolean)
  const flaggedFieldsRaw = card.flagged_fields as unknown
  const hasFlaggedFields =
    typeof flaggedFieldsRaw === "string"
      ? flaggedFieldsRaw.length > 2
      : flaggedFieldsRaw != null &&
        typeof flaggedFieldsRaw === "object" &&
        Object.keys(flaggedFieldsRaw).length > 0
  const hasMissingFields = (card.missing_fields ?? []).length > 0
  const goalDuplicatesMasthead =
    Boolean(opts.suppressDescriptionText) &&
    meaningful(purpose?.goal) &&
    normalizeDescriptionForDedup(purpose?.goal) ===
      normalizeDescriptionForDedup(opts.suppressDescriptionText)

  return Boolean(
    (meaningful(purpose?.goal) && !goalDuplicatesMasthead) ||
      meaningful(methodology?.interpretation) ||
      meaningful(purpose?.limitations) ||
      (methodology?.methods?.length ?? 0) > 0 ||
      meaningful(methodology?.calculation) ||
      meaningful(methodology?.validation) ||
      (methodology?.metrics?.length ?? 0) > 0 ||
      tasks.length > 0 ||
      audience.length > 0 ||
      domains.length > 0 ||
      languages.length > 0 ||
      resources.length > 0 ||
      (card.possible_risks?.length ?? 0) > 0 ||
      meaningful(ethical?.data_licensing) ||
      meaningful(ethical?.compliance_with_regulations) ||
      meaningful(ethical?.privacy_and_anonymity) ||
      meaningful(data?.size) ||
      meaningful(data?.format) ||
      usefulFallback(data?.source) ||
      Boolean(hasFlaggedFields) ||
      hasMissingFields ||
      (opts.knownIssuesCount ?? 0) > 0,
  )
}

function BenchmarkCardCollapsible({
  card,
  sourcePath,
  isResearchView,
  defaultOpen = true,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  defaultRisksOpen = false,
  evaluationName = "",
  sourceDataFallback = null,
  knownIssues = [],
  suppressDescriptionText = null,
}: {
  card: BenchmarkCard
  sourcePath?: string | null
  isResearchView: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  defaultRisksOpen?: boolean
  evaluationName?: string
  sourceDataFallback?: SourceData | null
  knownIssues?: KnownIssue[]
  suppressDescriptionText?: string | null
}) {
  // Decide whether the panel has any meaningful content. We hide the
  // whole collapsible — header and body — when it doesn't. Fallback
  // values that duplicate the eval title don't count.
  const meaningful = (v: string | undefined | null) =>
    Boolean(v && v.trim() && v.trim() !== "Not specified")
  const looksLikeEvalTitle = (v: string | undefined | null) =>
    Boolean(
      v &&
        evaluationName &&
        v.trim().toLowerCase() === evaluationName.trim().toLowerCase(),
    )
  const usefulFallback = (v: string | undefined | null) =>
    meaningful(v) && !looksLikeEvalTitle(v)

  const purpose = card.purpose_and_intended_users
  const methodology = card.methodology
  const data = card.data
  const ethical = card.ethical_and_legal_considerations
  const sd = sourceDataFallback
  const tasks = toStringArray(purpose.tasks)
  const audience = toStringArray(purpose.audience)
  const domains = toStringArray(card.benchmark_details?.domains)
  const languages = toStringArray(card.benchmark_details?.languages)
  const resources = (card.benchmark_details?.resources ?? []).filter(Boolean)
  const flaggedFieldsRaw = card.flagged_fields as unknown
  const hasFlaggedFields =
    typeof flaggedFieldsRaw === "string"
      ? flaggedFieldsRaw.length > 2
      : flaggedFieldsRaw != null &&
        typeof flaggedFieldsRaw === "object" &&
        Object.keys(flaggedFieldsRaw).length > 0
  const hasMissingFields = (card.missing_fields ?? []).length > 0

  const goalDuplicatesMasthead =
    Boolean(suppressDescriptionText) &&
    meaningful(purpose.goal) &&
    normalizeDescriptionForDedup(purpose.goal) ===
      normalizeDescriptionForDedup(suppressDescriptionText)

  const hasCardContent =
    (meaningful(purpose.goal) && !goalDuplicatesMasthead) ||
    meaningful(methodology.interpretation) ||
    meaningful(purpose.limitations) ||
    (methodology.methods?.length ?? 0) > 0 ||
    meaningful(methodology.calculation) ||
    meaningful(methodology.validation) ||
    (methodology.metrics?.length ?? 0) > 0 ||
    tasks.length > 0 ||
    audience.length > 0 ||
    domains.length > 0 ||
    languages.length > 0 ||
    resources.length > 0 ||
    (card.possible_risks?.length ?? 0) > 0 ||
    meaningful(ethical?.data_licensing) ||
    meaningful(ethical?.compliance_with_regulations) ||
    meaningful(ethical?.privacy_and_anonymity) ||
    meaningful(data?.size) ||
    meaningful(data?.format) ||
    usefulFallback(data?.source) ||
    (isResearchView && (Boolean(hasFlaggedFields) || hasMissingFields))
  const hasContent =
    hasCardContent ||
    knownIssues.length > 0 ||
    usefulFallback(sd?.hf_repo) ||
    usefulFallback(sd?.dataset_name) ||
    sd?.samples_number != null ||
    meaningful(sd?.source_type)

  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen)
  const open = controlledOpen ?? uncontrolledOpen
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next)
    controlledOnOpenChange?.(next)
  }
  if (!hasContent) return null

  const sectionLinks: { label: string; id: string }[] = [
    ...(methodology.metrics?.length || tasks.length || audience.length || meaningful(data?.size) || meaningful(data?.format) || usefulFallback(data?.source) || usefulFallback(sd?.hf_repo) || usefulFallback(sd?.dataset_name) || sd?.samples_number != null
      ? [{ label: "dataset", id: "bc-section-dataset" }, { label: "methodology", id: "bc-section-methodology" }]
      : []),
    ...(isResearchView && (card.possible_risks?.length ?? 0) > 0 ? [{ label: "risks", id: "bc-section-risks" }] : []),
    ...(resources.length > 0 ? [{ label: "resources", id: "bc-section-resources" }] : []),
  ]
  const handleSectionJump = (id: string) => {
    setOpen(true)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = document.getElementById(id)
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" })
      })
    })
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="ec-card flex items-center transition-colors hover:bg-[color:var(--bg-warm)]" style={{ padding: 0 }}>
        <CollapsibleTrigger asChild>
          <button type="button" className="flex shrink-0 items-center gap-3 text-left" style={{ padding: "14px 0 14px 20px" }}>
            <BookOpen className="h-4 w-4" style={{ color: "var(--fg-muted)" }} />
            <span className="kicker kicker-fg">Benchmark card</span>
          </button>
        </CollapsibleTrigger>
        {(hasCardContent || hasFlaggedFields || hasMissingFields) && (
          <span className="ml-1.5 inline-flex">
            <AutoBenchmarkCardsInfo sourcePath={sourcePath} />
          </span>
        )}
        <CollapsibleTrigger asChild>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle benchmark card"
            className="flex min-w-0 flex-1 items-center justify-between gap-3 self-stretch text-left"
            style={{ padding: "0 20px 0 12px" }}
          >
            <div className="flex items-center gap-3 flex-wrap">
              {sectionLinks.length > 0 && (
                <span className="flex items-center gap-1.5 flex-wrap">
                  {sectionLinks.map((s, i) => (
                    <span key={s.id} className="inline-flex items-center gap-1.5">
                      {i > 0 && (
                        <span
                          className="font-mono text-[10px]"
                          style={{ color: "var(--fg-subtle)" }}
                          aria-hidden
                        >
                          ·
                        </span>
                      )}
                      <span
                        role="link"
                        tabIndex={0}
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleSectionJump(s.id)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault()
                            e.stopPropagation()
                            handleSectionJump(s.id)
                          }
                        }}
                        className="font-mono text-[10px] uppercase tracking-[0.12em] cursor-pointer hover:underline"
                        style={{ color: "var(--fg-subtle)" }}
                      >
                        {s.label}
                      </span>
                    </span>
                  ))}
                </span>
              )}
            </div>
            {open ? (
              <ChevronUp className="h-4 w-4" style={{ color: "var(--fg-muted)" }} />
            ) : (
              <ChevronDown className="h-4 w-4" style={{ color: "var(--fg-muted)" }} />
            )}
          </button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="mt-2">
        <BenchmarkCardPanel
          card={card}
          isResearchView={isResearchView}
          defaultRisksOpen={defaultRisksOpen}
          sourceDataFallback={sourceDataFallback}
          knownIssues={knownIssues}
          suppressDescriptionText={suppressDescriptionText}
        />
      </CollapsibleContent>
    </Collapsible>
  )
}

function DetailPanel({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: React.ReactNode
}) {
  return (
    <div
      className="min-w-0"
      style={{
        padding: 16,
        border: "1px solid var(--border-soft)",
        background: "var(--bg)",
      }}
    >
      <div className="mb-3">
        <div
          className="font-mono uppercase mb-1"
          style={{ fontSize: 10, letterSpacing: "0.14em", color: "var(--fg-subtle)" }}
        >
          {title}
        </div>
        <div className="text-[12px]" style={{ color: "var(--fg-muted)" }}>{subtitle}</div>
      </div>
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  )
}

function MetaRow({
  label,
  value,
}: {
  label: string
  value: React.ReactNode
}) {
  // Hide rows whose value is missing or a generic placeholder. This keeps
  // the detail panels focused on fields we actually have data for.
  if (value == null) return null
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase()
    if (
      normalized === "" ||
      normalized === "unknown" ||
      normalized === "n/a" ||
      normalized === "not recorded" ||
      normalized === "not specified" ||
      normalized === "not linked"
    ) {
      return null
    }
  }
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "8rem minmax(0, 1fr)",
        columnGap: "0.75rem",
        width: "100%",
        minWidth: 0,
        fontSize: 13,
        lineHeight: 1.5,
      }}
    >
      <div style={{ color: "var(--fg-muted)" }}>{label}</div>
      <div
        className="font-medium"
        style={{
          color: "var(--fg)",
          minWidth: 0,
          maxWidth: "100%",
          overflowWrap: "anywhere",
          wordBreak: "break-word",
        }}
      >
        {value}
      </div>
    </div>
  )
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
