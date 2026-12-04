import type { ReactNode } from "react"
import Link from "next/link"
import { ArrowRight, Search } from "lucide-react"

import "@/components/home-polish.css"
import { AreaShareChart, type AreaSharePeriod } from "@/components/area-share-chart"
import { LabLogo } from "@/components/lab-logo"
import { Navigation } from "@/components/navigation"
import {
  computeCorpusSaturationRollup,
  CorpusSignalsStrip,
} from "@/components/signals/corpus-signals-strip"
import { AREAS, areaColor, areaOf, type AreaId } from "@/lib/benchmark-areas"
import {
  DORMANT_AFTER_MONTHS,
  isSaturated,
  SATURATED_AT,
  type BenchmarkIndexEntry,
} from "@/lib/benchmark-index"
import {
  getBenchmarkIndex,
  getBenchmarkSpreads,
  getDeveloperList,
  getResultsByReleasePeriod,
} from "@/lib/data-backend"
import { monogramFor } from "@/lib/evaluator-logo"
import { fetchBackendManifest, fetchCorpusAggregates } from "@/lib/hf-data"
import { isOfficialDeveloper } from "@/lib/known-developers"
import { labLogoSrc } from "@/lib/lab-logos"

function formatGeneratedAt(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
}

function n(value: number | undefined | null): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US")
}

function monthYear(date: string | null): string {
  if (!date) return "—"
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return "—"
  return parsed.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

type WaffleCellKind = "third-party" | "first-party" | "other"

function buildWaffleCells(
  primary: number,
  secondary: number,
  total: number,
  cellCount = 50,
): WaffleCellKind[] {
  if (total <= 0) return Array.from({ length: cellCount }, () => "other")
  const primaryCells = Math.max(0, Math.min(cellCount, Math.round((primary / total) * cellCount)))
  const secondaryCells = Math.max(
    0,
    Math.min(cellCount - primaryCells, Math.round((secondary / total) * cellCount)),
  )
  const otherCells = Math.max(0, cellCount - primaryCells - secondaryCells)
  return [
    ...Array.from({ length: primaryCells }, (): WaffleCellKind => "third-party"),
    ...Array.from({ length: secondaryCells }, (): WaffleCellKind => "first-party"),
    ...Array.from({ length: otherCells }, (): WaffleCellKind => "other"),
  ]
}

export default async function HomePage() {
  const [aggregates, manifest, index, developers, byPeriod, spreads] = await Promise.all([
    fetchCorpusAggregates(),
    fetchBackendManifest(),
    getBenchmarkIndex().catch(() => ({ asOf: null, entries: [] as BenchmarkIndexEntry[] })),
    getDeveloperList().catch(() => []),
    getResultsByReleasePeriod().catch(() => []),
    getBenchmarkSpreads().catch(() => new Map<string, { max: number }>()),
  ])

  const entries = index.entries
  const generatedAt = formatGeneratedAt(manifest?.generated_at)
  const corpusSaturation = computeCorpusSaturationRollup(entries, spreads)

  // ---- Corpus facts ------------------------------------------------------
  const sourceCounts = new Map<string, { name: string; benchmarks: number }>()
  for (const entry of entries) {
    for (const source of entry.sources) {
      const hit = sourceCounts.get(source.slug)
      if (hit) hit.benchmarks += 1
      else sourceCounts.set(source.slug, { name: source.name, benchmarks: 1 })
    }
  }
  const topSources = [...sourceCounts.entries()]
    .map(([slug, v]) => ({ slug, ...v }))
    .sort((a, b) => b.benchmarks - a.benchmarks)
    .slice(0, 8)

  const multiSource = entries.filter((e) => e.sources.length >= 2)
  const active = entries.filter((e) => e.activity === "active")
  const dormant = entries.filter((e) => e.activity === "dormant")
  const undated = entries.filter((e) => e.activity === "unknown")
  const withSaturation = entries.filter((e) => e.signals.saturation != null)
  const saturated = withSaturation.filter(isSaturated)

  // ---- Provenance split (for hero waffle + evaluators split bar) ---------
  const prov = aggregates?.provenance?.overall ?? null
  const totalTriples = prov?.total_triples ?? 0
  const thirdPartyTriples = prov?.source_type_distribution?.third_party ?? 0
  const firstPartyTriples = prov?.source_type_distribution?.first_party ?? 0
  const otherTriples = Math.max(0, totalTriples - thirdPartyTriples - firstPartyTriples)
  const hasProvenanceSplit = totalTriples > 0
  const thirdPartyPct = pct(thirdPartyTriples, totalTriples)
  const firstPartyPct = pct(firstPartyTriples, totalTriples)
  const otherPct = Math.max(0, 100 - thirdPartyPct - firstPartyPct)

  const waffleCells = hasProvenanceSplit
    ? buildWaffleCells(thirdPartyTriples, firstPartyTriples, totalTriples, 50)
    : buildWaffleCells(active.length, dormant.length, entries.length, 50)

  // ---- Capability areas (7 canonical areas + uncategorised) --------------
  const areaStats = new Map<AreaId, { total: number; active: number; results: number }>()
  for (const entry of entries) {
    const areaId = areaOf(entry.category)
    const stat = areaStats.get(areaId) ?? { total: 0, active: 0, results: 0 }
    stat.total += 1
    if (entry.activity === "active") stat.active += 1
    stat.results += entry.resultsCount ?? 0
    areaStats.set(areaId, stat)
  }
  const areaItems: Array<{
    id: AreaId
    label: string
    total: number
    active: number
    results: number
    href: string
  }> = [
    ...AREAS.map((a) => ({
      id: a.id as AreaId,
      label: a.label,
      total: areaStats.get(a.id)?.total ?? 0,
      active: areaStats.get(a.id)?.active ?? 0,
      results: areaStats.get(a.id)?.results ?? 0,
      href: `/evals?area=${encodeURIComponent(a.id)}`,
    })),
    ...(areaStats.get("other")?.total
      ? [
          {
            id: "other" as AreaId,
            label: "General & other",
            total: areaStats.get("other")!.total,
            active: areaStats.get("other")!.active,
            results: areaStats.get("other")!.results,
            href: "/evals?group=category",
          },
        ]
      : []),
  ].filter((a) => a.total > 0)

  const sortedAreaItems = [...areaItems].sort((a, b) => b.total - a.total)

  // ---- Varied evidence lists ---------------------------------------------
  const rows = entries
  const mostModels = [...rows].sort((a, b) => b.modelsCount - a.modelsCount).slice(0, 8)
  const mostCorroborated = [...rows]
    .filter((e) => e.sources.length >= 2)
    .sort((a, b) => b.sources.length - a.sources.length || b.modelsCount - a.modelsCount)
    .slice(0, 8)

  const MIN_CHECKS = 20
  const mostContested = [...rows]
    .filter((e) => e.signals.comparability.checks >= MIN_CHECKS)
    .map((e) => ({
      entry: e,
      rate: e.signals.comparability.divergent / e.signals.comparability.checks,
    }))
    .filter((x) => x.rate > 0)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 8)

  const recentCutoff = (() => {
    const asOf = index.asOf ? new Date(index.asOf.replace(" ", "T")) : new Date()
    if (Number.isNaN(asOf.getTime())) return ""
    asOf.setUTCMonth(asOf.getUTCMonth() - 3)
    return asOf.toISOString().slice(0, 10)
  })()
  const frontier = [...rows]
    .filter(
      (e) =>
        e.activity === "active" &&
        !isSaturated(e) &&
        (e.newestModelDate ?? "") >= recentCutoff,
    )
    .sort((a, b) => b.modelsCount - a.modelsCount)
    .slice(0, 6)

  const saturatedTop = [...rows]
    .filter(isSaturated)
    .sort((a, b) => b.modelsCount - a.modelsCount)
    .slice(0, 6)

  // ---- Over time: where evaluation effort goes, by model generation ------
  const areaById = new Map(entries.map((e) => [e.id, areaOf(e.category)]))
  const periodMap = new Map<string, AreaSharePeriod>()
  for (const row of byPeriod) {
    const area = areaById.get(row.benchmark_id)
    if (!area) continue
    const p = periodMap.get(row.period) ?? { period: row.period, total: 0, byArea: {} }
    p.total += row.results
    p.byArea[area] = (p.byArea[area] ?? 0) + row.results
    periodMap.set(row.period, p)
  }
  const periods = [...periodMap.values()]
    .filter((p) => p.total >= 200)
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-8)

  // Official labs only (curated registry set)
  const topDevelopers = developers
    .filter((d) => isOfficialDeveloper(d.developer))
    .sort((a, b) => b.model_count - a.model_count)
    .slice(0, 8)

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="hp-main">
        {/* HERO ----------------------------------------------------------- */}
        <section className="hp-hero">
          <div>
            <div className="hp-eyebrow">
              <span className="hp-eyebrow-dot" aria-hidden />
              <span>
                EvalEval Coalition
                {generatedAt ? ` · Corpus snapshot ${generatedAt}` : " · Evaluation Almanac"}
              </span>
            </div>

            <h1 className="hp-h1">
              Every reported AI benchmark result,{" "}
              <span className="hp-h1-accent">in one place.</span>
            </h1>

            <p className="hp-lede">
              <strong>Evaluation Cards</strong> gathers the scores that labs, leaderboards and
              papers report for AI models, places every source of a benchmark on{" "}
              <strong>one leaderboard</strong>, and shows how far each number can be trusted.
            </p>

            <form action="/evals" method="get" className="hp-search" role="search">
              <Search className="h-4 w-4 shrink-0 text-[color:var(--fg-subtle)]" aria-hidden />
              <input
                type="search"
                name="q"
                placeholder="Find a benchmark: MMLU-Pro, SWE-bench, safety…"
                aria-label="Search benchmarks"
                autoComplete="off"
              />
              <button type="submit" className="hp-search-btn">
                Search
              </button>
            </form>

            <div className="hp-actions">
              <Link href="/evals" className="hp-action-link">
                All {n(entries.length)} benchmarks
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/models" className="hp-action-link">
                All {n(manifest?.model_count)} models
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/help" className="hp-action-ghost">
                How to read this
              </Link>
            </div>

            <blockquote className="hp-pullquote">
              <p>
                {hasProvenanceSplit ? (
                  <>
                    Across <strong>{n(totalTriples)}</strong> scored results,{" "}
                    <strong>{thirdPartyPct}%</strong> are reported by independent third parties and{" "}
                    <strong>{pct(multiSource.length, entries.length)}%</strong> of benchmarks can be
                    cross-checked across multiple sources.
                  </>
                ) : (
                  <>
                    <strong>{n(multiSource.length)}</strong> of {n(entries.length)} benchmarks are
                    reported by two or more independent sources, letting readers separate model
                    gains from evaluation setup.
                  </>
                )}
              </p>
            </blockquote>
          </div>

          {/* Borderless typographic KPIs + Signature 10×5 Waffle + Hairline summary */}
          <div className="hp-snapshot">
            <div className="hp-kpi-row">
              <Link href="/evals" className="hp-kpi">
                <div className="hp-kpi-val">{n(entries.length)}</div>
                <div className="hp-kpi-label">Benchmarks</div>
                <div className="hp-kpi-sub">{n(multiSource.length)} by 2+ sources</div>
              </Link>
              <Link href="/models" className="hp-kpi">
                <div className="hp-kpi-val">{n(manifest?.model_count)}</div>
                <div className="hp-kpi-label">Models</div>
                <div className="hp-kpi-sub">from {n(developers.length)} developers</div>
              </Link>
              <div className="hp-kpi">
                <div className="hp-kpi-val">{n(totalTriples || null)}</div>
                <div className="hp-kpi-label">Reported results</div>
                <div className="hp-kpi-sub">Scored triples</div>
              </div>
            </div>

            {/* Signature EvalEval 10×5 unit waffle grid */}
            <div className="hp-waffle-block">
              <div
                className="hp-waffle-grid"
                role="img"
                aria-label={
                  hasProvenanceSplit
                    ? `Evaluation provenance waffle: ${thirdPartyPct}% independent third-party, ${firstPartyPct}% lab self-reported, ${otherPct}% other or unspecified`
                    : `Corpus currency waffle: ${pct(active.length, entries.length)}% active, ${pct(dormant.length, entries.length)}% dormant, ${pct(undated.length, entries.length)}% undated`
                }
              >
                {waffleCells.map((kind, i) => (
                  <span key={i} className={`hp-waffle-cell is-${kind}`} aria-hidden />
                ))}
              </div>

              <div className="hp-waffle-meta">
                <h2 className="hp-waffle-title">
                  {hasProvenanceSplit ? "Who reports the scores" : "Corpus benchmark currency"}
                </h2>
                <p className="hp-waffle-caption">
                  {hasProvenanceSplit
                    ? "Each square represents 2% of all reported model–benchmark results."
                    : `Each square represents 2% of benchmarks (active within ${DORMANT_AFTER_MONTHS} months).`}
                </p>
                <div className="hp-waffle-legend">
                  {hasProvenanceSplit ? (
                    <>
                      <span className="hp-waffle-legend-item">
                        <span
                          className="hp-waffle-swatch"
                          style={{ background: "var(--accent, #2A82C4)" }}
                          aria-hidden
                        />
                        Third-party <strong>{thirdPartyPct}%</strong>
                      </span>
                      <span className="hp-waffle-legend-item">
                        <span
                          className="hp-waffle-swatch hp-waffle-swatch-ochre"
                          aria-hidden
                        />
                        Lab-reported <strong>{firstPartyPct}%</strong>
                      </span>
                      {otherPct > 0 && (
                        <span className="hp-waffle-legend-item">
                          <span
                            className="hp-waffle-swatch"
                            style={{ background: "var(--border-strong)", opacity: 0.55 }}
                            aria-hidden
                          />
                          Other <strong>{otherPct}%</strong>
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="hp-waffle-legend-item">
                        <span
                          className="hp-waffle-swatch"
                          style={{ background: "var(--accent, #2A82C4)" }}
                          aria-hidden
                        />
                        Active <strong>{pct(active.length, entries.length)}%</strong>
                      </span>
                      <span className="hp-waffle-legend-item">
                        <span
                          className="hp-waffle-swatch"
                          style={{ background: "var(--accent-ochre, #E0A526)" }}
                          aria-hidden
                        />
                        Dormant <strong>{pct(dormant.length, entries.length)}%</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Clean hairline 2-column corpus summary table */}
            <div className="hp-summary-table">
              <Link href="/evals?sort=sources" className="hp-summary-row">
                <span className="hp-summary-k">Sources indexed</span>
                <span className="hp-summary-v">{n(sourceCounts.size)}</span>
              </Link>
              <Link href="/evals?tab=evaluators" className="hp-summary-row">
                <span className="hp-summary-k">Reporting orgs</span>
                <span className="hp-summary-v">{n(aggregates?.reporting_org_count)}</span>
              </Link>
              <Link href="/evals?hideDormant=1" className="hp-summary-row">
                <span className="hp-summary-k">Active benchmarks</span>
                <span className="hp-summary-v">
                  {n(active.length)} ({pct(active.length, entries.length)}%)
                </span>
              </Link>
              <Link href="/evals?multi=1&sort=sources" className="hp-summary-row">
                <span className="hp-summary-k">Cross-checked (2+ sources)</span>
                <span className="hp-summary-v">
                  {n(multiSource.length)} ({pct(multiSource.length, entries.length)}%)
                </span>
              </Link>
            </div>
          </div>
        </section>

        {/* WHERE THE EVIDENCE IS ------------------------------------------ */}
        <section className="hp-section">
          <div className="hp-section-head">
            <h2>Where the evidence is</h2>
            <Link href="/insights" className="hp-section-link">
              More in Insights
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <div className="hp-evidence-grid">
            {/* 1. Capability areas: ONE segmented 100% composition strip + 2-column list */}
            <EvidenceCard
              span="12"
              title="Capability areas"
              count={`${n(entries.length)} benchmarks`}
              description="How the benchmark corpus distributes across seven evaluation domains. Click any area to browse its leaderboards."
              href="/evals?group=category"
              cta="Browse all benchmarks by area"
            >
              <div
                className="hp-comp-strip"
                role="img"
                aria-label={`Capability areas composition: ${areaItems.map((a) => `${a.label} ${pct(a.total, entries.length)}%`).join(", ")}`}
              >
                {areaItems.map((area) => (
                  <span
                    key={area.id}
                    style={{
                      flexGrow: area.total,
                      background: areaColor(area.id),
                    }}
                    title={`${area.label}: ${n(area.total)} benchmarks (${pct(area.total, entries.length)}%)`}
                  />
                ))}
              </div>

              <div className="hp-area-grid">
                {sortedAreaItems.map((area) => (
                  <Link key={area.id} href={area.href} className="hp-area-row">
                    <span className="hp-area-left">
                      <span
                        className="hp-area-dot"
                        style={{ background: areaColor(area.id) }}
                        aria-hidden
                      />
                      <span className="hp-area-name">{area.label}</span>
                    </span>
                    <span className="hp-area-meta">
                      <span>{n(area.total)}</span>
                      <span className="hp-area-share">
                        {pct(area.total, entries.length)}% · {pct(area.active, area.total)}% active
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </EvidenceCard>

            {/* 2. Top benchmarks: tight editorial leaderboard list (no bars) */}
            <EvidenceCard
              span="4"
              title="Most-reported benchmarks"
              description="Benchmarks with results for the most models—the widest basis for cross-model comparison."
              href="/evals?sort=models"
              cta="Sort all by models"
            >
              <div className="hp-list">
                {mostModels.map((entry, idx) => (
                  <Link key={entry.id} href={entry.href} className="hp-list-row">
                    <span className="hp-list-left">
                      <span className="hp-rank">{String(idx + 1).padStart(2, "0")}</span>
                      <span
                        className="hp-area-dot"
                        style={{ background: areaColor(areaOf(entry.category)) }}
                        aria-hidden
                      />
                      <span className="hp-list-name">{entry.name}</span>
                    </span>
                    <span className="hp-list-right">
                      {n(entry.modelsCount)} <span className="hp-list-unit">models</span>
                    </span>
                  </Link>
                ))}
              </div>
            </EvidenceCard>

            {/* 3. Corroborated benchmarks: clean source-count pills (no bars) */}
            <EvidenceCard
              span="4"
              title="Most independently reported"
              description={`${n(multiSource.length)} benchmarks (${pct(multiSource.length, entries.length)}%) have two or more sources so scores can be cross-checked.`}
              href="/evals?multi=1&sort=sources"
              cta="All multi-source benchmarks"
            >
              <div className="hp-list">
                {mostCorroborated.map((entry) => (
                  <Link key={entry.id} href={entry.href} className="hp-list-row">
                    <span className="hp-list-left">
                      <span
                        className="hp-area-dot"
                        style={{ background: areaColor(areaOf(entry.category)) }}
                        aria-hidden
                      />
                      <span className="hp-list-name">{entry.name}</span>
                    </span>
                    <span className="hp-badge-pill">{entry.sources.length} sources</span>
                  </Link>
                ))}
              </div>
            </EvidenceCard>

            {/* 4. Disagreement: clean contested badges (no bars) */}
            <EvidenceCard
              span="4"
              title="Where sources disagree"
              description="Share of repeated model measurements that diverge beyond threshold—where setup matters as much as the model."
              href="/insights"
              cta="Who checks the labs' numbers?"
              note={`Benchmarks with at least ${MIN_CHECKS} repeated measurements.`}
            >
              {mostContested.length === 0 ? (
                <p className="hp-card-note">No benchmark has enough repeated measurements yet.</p>
              ) : (
                <div className="hp-list">
                  {mostContested.map(({ entry, rate }) => (
                    <Link key={entry.id} href={entry.href} className="hp-list-row">
                      <span className="hp-list-left">
                        <span
                          className="hp-area-dot"
                          style={{ background: areaColor(areaOf(entry.category)) }}
                          aria-hidden
                        />
                        <span className="hp-list-name">{entry.name}</span>
                      </span>
                      <span className="hp-list-right">
                        <span className="hp-badge-warn">{Math.round(rate * 100)}%</span>
                        <span className="hp-list-unit">
                          of {n(entry.signals.comparability.checks)}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </EvidenceCard>

            {/* 5. Still moving */}
            <EvidenceCard
              span="6"
              title="Still moving"
              description="Widely reported benchmarks with models released in the last three months, excluding saturated ones."
              href="/evals?sort=recent&hideDormant=1"
              cta="Newest activity first"
            >
              <div className="hp-list">
                {frontier.map((entry) => (
                  <Link key={entry.id} href={entry.href} className="hp-list-row">
                    <span className="hp-list-left">
                      <span
                        className="hp-area-dot"
                        style={{ background: areaColor(areaOf(entry.category)) }}
                        aria-hidden
                      />
                      <span className="hp-list-name">{entry.name}</span>
                    </span>
                    <span className="hp-list-right">
                      <span>{n(entry.modelsCount)} models</span>
                      <span className="hp-list-unit">· {monthYear(entry.newestModelDate)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </EvidenceCard>

            {/* 6. Running out of headroom */}
            <EvidenceCard
              span="6"
              title="Running out of headroom"
              description={
                withSaturation.length > 0
                  ? `Of ${n(withSaturation.length)} benchmarks where statistical saturation can be computed, ${n(saturated.length)} have a top five hard to separate (index ≥ ${SATURATED_AT}).`
                  : "Saturation cannot be computed for any benchmark in this snapshot."
              }
              href="/evals?hideSaturated=1"
              cta="Hide saturated benchmarks"
              note={`Requires a recorded test-set size (${pct(withSaturation.length, entries.length)}% of benchmarks).`}
            >
              <div className="hp-list">
                {saturatedTop.map((entry) => (
                  <Link key={entry.id} href={entry.href} className="hp-list-row">
                    <span className="hp-list-left">
                      <span
                        className="hp-area-dot"
                        style={{ background: areaColor(areaOf(entry.category)) }}
                        aria-hidden
                      />
                      <span className="hp-list-name">{entry.name}</span>
                    </span>
                    <span className="hp-list-right">
                      <span>S {Math.round((entry.signals.saturation?.index ?? 0) * 100)}%</span>
                      <span className="hp-list-unit">· {n(entry.modelsCount)} models</span>
                    </span>
                  </Link>
                ))}
              </div>
            </EvidenceCard>
          </div>

          {/* Bar-free inline Corpus Currency ribbon */}
          <div
            className="hp-currency-strip"
            title={`Dormant: no newly released model and no new evaluation run in ${DORMANT_AFTER_MONTHS} months.`}
          >
            <span className="hp-currency-label">Corpus currency</span>
            <div className="hp-currency-items">
              <span className="hp-currency-item">
                <span
                  className="hp-currency-dot"
                  style={{ background: "var(--accent, #2A82C4)" }}
                  aria-hidden
                />
                Active <strong>{n(active.length)}</strong> ({pct(active.length, entries.length)}%)
              </span>
              <span className="hp-currency-item">
                <span
                  className="hp-currency-dot"
                  style={{ background: "var(--accent-ochre, #E0A526)" }}
                  aria-hidden
                />
                Dormant <strong>{n(dormant.length)}</strong> ({pct(dormant.length, entries.length)}
                %)
              </span>
              <span className="hp-currency-item">
                <span
                  className="hp-currency-dot"
                  style={{ background: "var(--fg-subtle)" }}
                  aria-hidden
                />
                Undated <strong>{n(undated.length)}</strong> ({pct(undated.length, entries.length)}
                %)
              </span>
            </div>
            <Link href="/evals?hideDormant=1" className="hp-section-link ml-auto">
              Hide dormant
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
        </section>

        {/* OVER TIME ------------------------------------------------------ */}
        {periods.length >= 3 && (
          <section className="hp-section">
            <div className="hp-section-head">
              <h2>What newer models get tested on</h2>
              <Link href="/evals?group=category" className="hp-section-link">
                Browse by area
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
            <p className="mb-6 max-w-[72ch] text-[14px] leading-[1.6] text-[color:var(--fg-muted)]">
              Share of reported results in each area, grouped by when the model was released. It
              shows where evaluation effort goes as models change, not which areas are harder.
              Results from models without a release date are left out.
            </p>
            <AreaShareChart periods={periods} />
          </section>
        )}

        {/* WHO BUILDS & WHO EVALUATES ------------------------------------- */}
        <section className="hp-section">
          <div className="hp-section-head">
            <h2>Who builds &amp; who evaluates</h2>
            <Link href="/developers" className="hp-section-link">
              All {n(developers.length)} developers
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <div className="hp-split-section">
            {/* Logo-forward developer grid (zero bars) */}
            <EvidenceCard
              span="6"
              title="Labs with the most models"
              count={`Top ${topDevelopers.length} official labs`}
              description="Canonical model developers ranked by distinct models tracked in the corpus."
              href="/developers"
              cta={`Browse all ${n(developers.length)} developers`}
            >
              <div className="hp-dev-grid">
                {topDevelopers.map((developer) => (
                  <Link
                    key={developer.route_id}
                    href={`/developers/${developer.route_id}`}
                    className="hp-dev-tile"
                  >
                    <LabLogo developer={developer.developer} size={26} />
                    <div className="hp-dev-info">
                      <div className="hp-dev-name">{developer.developer}</div>
                      <div className="hp-dev-meta">
                        {n(developer.model_count)} models · {n(developer.benchmark_count)} evals
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </EvidenceCard>

            {/* Split 3rd-party vs lab ratio bar + logo-paired evaluator list (zero per-row bars) */}
            <EvidenceCard
              span="6"
              title="Who runs evaluations"
              count={`${n(sourceCounts.size)} sources`}
              description="Balance of independent third-party reporting versus first-party lab disclosures, and the largest indexed sources."
              href="/evals?tab=evaluators"
              cta="All reporting organizations"
            >
              {hasProvenanceSplit && (
                <div className="hp-ratio-wrap">
                  <div
                    className="hp-ratio-bar"
                    role="img"
                    aria-label={`${thirdPartyPct}% third-party vs ${firstPartyPct}% first-party lab evaluations`}
                  >
                    <span
                      className="hp-ratio-tp"
                      style={{ flexGrow: Math.max(1, thirdPartyTriples) }}
                    />
                    <span
                      className="hp-ratio-fp"
                      style={{ flexGrow: Math.max(1, firstPartyTriples) }}
                    />
                    {otherTriples > 0 && (
                      <span
                        style={{
                          flexGrow: otherTriples,
                          background: "var(--border-strong)",
                        }}
                      />
                    )}
                  </div>
                  <div className="hp-ratio-legend">
                    <span className="hp-waffle-legend-item">
                      <span className="hp-waffle-swatch hp-ratio-tp" aria-hidden />
                      Third-party <strong>{thirdPartyPct}%</strong>
                    </span>
                    <span className="hp-waffle-legend-item">
                      <span className="hp-waffle-swatch hp-ratio-fp" aria-hidden />
                      Lab-reported <strong>{firstPartyPct}%</strong>
                    </span>
                  </div>
                </div>
              )}

              <div className="hp-list">
                {topSources.map((source) => (
                  <Link
                    key={source.slug}
                    href={`/evals?source=${encodeURIComponent(source.slug)}`}
                    className="hp-list-row"
                  >
                    <span className="hp-list-left">
                      <SourceMark name={source.name} />
                      <span className="hp-list-name">{source.name}</span>
                    </span>
                    <span className="hp-list-right">
                      {n(source.benchmarks)}{" "}
                      <span className="hp-list-unit">
                        benchmarks ({pct(source.benchmarks, entries.length)}%)
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </EvidenceCard>
          </div>
        </section>

        {/* INTERPRETIVE SIGNALS (R · S · P · C · X) ----------------------- */}
        <section className="hp-signals-section">
          <h2 className="hp-signals-h2">How far to trust a score</h2>
          <p className="hp-signals-lede">
            Every benchmark page carries five interpretive signals, shown as{" "}
            <em>R · S · P · C · X</em>: reproducibility, saturation, provenance, completeness and
            comparability. All five roll up across the corpus below.
          </p>

          {aggregates ? (
            <CorpusSignalsStrip aggregates={aggregates} saturation={corpusSaturation} />
          ) : (
            <div className="rounded-md border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] p-8 text-center">
              <h3 className="text-lg font-semibold tracking-tight">
                Corpus aggregates unavailable
              </h3>
              <p className="mx-auto mt-2 max-w-2xl text-sm leading-6 text-[color:var(--fg-muted)]">
                The current snapshot does not include the corpus-level rollups.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

function EvidenceCard({
  span,
  title,
  count,
  description,
  href,
  cta,
  note,
  children,
}: {
  span: "12" | "6" | "4"
  title: string
  count?: string
  description: string
  href: string
  cta: string
  note?: string
  children: ReactNode
}) {
  return (
    <article className={`hp-card hp-card-span-${span}`}>
      <div className="hp-card-head">
        <h3 className="hp-card-title">{title}</h3>
        {count && <span className="hp-card-count">{count}</span>}
      </div>
      <p className="hp-card-desc">{description}</p>
      <div className="hp-card-body">{children}</div>
      {note && <p className="hp-card-note">{note}</p>}
      <div className="hp-card-foot">
        <Link href={href} className="hp-card-cta">
          {cta}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    </article>
  )
}

function SourceMark({ name }: { name: string }) {
  const src = labLogoSrc(name)
  return (
    <span className="hp-org-mark" aria-hidden>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={16} height={16} loading="lazy" />
      ) : (
        monogramFor(name)
      )}
    </span>
  )
}
