import Link from "next/link"
import { ArrowRight } from "lucide-react"

import "@/components/home-polish.css"
import {
  AreaShareChart,
  type AreaCorpusSummary,
  type AreaSharePeriod,
} from "@/components/area-share-chart"
import { HomeBenchmarkTabs } from "@/components/home-benchmark-tabs"
import { LabLogo } from "@/components/lab-logo"
import { Navigation } from "@/components/navigation"
import { PageHeader } from "@/components/page-header"
import {
  computeCorpusSaturationRollup,
  CorpusSignalsStrip,
} from "@/components/signals/corpus-signals-strip"
import { AREAS, areaOf, type AreaId } from "@/lib/benchmark-areas"
import { DORMANT_AFTER_MONTHS, type BenchmarkIndexEntry } from "@/lib/benchmark-index"
import {
  getBenchmarkIndex,
  getBenchmarkSpreads,
  getDeveloperList,
  getOrganizationsData,
  getResultsByReleasePeriod,
} from "@/lib/data-backend"
import { monogramFor } from "@/lib/evaluator-logo"
import { rollupReportingOrgs } from "@/lib/evaluator-rollup"
import { formatSnapshotTimestamp } from "@/lib/format-snapshot-date"
import { fetchBackendManifest, fetchCorpusAggregates } from "@/lib/hf-data"
import { isOfficialDeveloper } from "@/lib/known-developers"

function n(value: number | undefined | null): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US")
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

type WaffleCellKind = "primary" | "secondary" | "other"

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
    ...Array.from({ length: primaryCells }, (): WaffleCellKind => "primary"),
    ...Array.from({ length: secondaryCells }, (): WaffleCellKind => "secondary"),
    ...Array.from({ length: otherCells }, (): WaffleCellKind => "other"),
  ]
}

export default async function HomePage() {
  const [aggregates, manifest, index, developers, byPeriod, spreads, orgMeta] = await Promise.all([
    fetchCorpusAggregates(),
    fetchBackendManifest(),
    getBenchmarkIndex().catch(() => ({ asOf: null, entries: [] as BenchmarkIndexEntry[] })),
    getDeveloperList().catch(() => []),
    getResultsByReleasePeriod().catch(() => []),
    getBenchmarkSpreads().catch(() => new Map<string, { max: number }>()),
    getOrganizationsData().catch(() => ({})),
  ])

  const entries = index.entries
  const corpusSaturation = computeCorpusSaturationRollup(entries, spreads)

  // ---- Canonical reporting organizations (unified aiXamine, filtered single-model runs) ----
  const orgRollup = rollupReportingOrgs(entries, { orgMeta, limit: 8, minMaxModels: 2 })
  const topReportingOrgs = orgRollup.topOrgs

  const multiSource = entries.filter((e) => e.sources.length >= 2)
  const active = entries.filter((e) => e.activity === "active")
  const dormant = entries.filter((e) => e.activity === "dormant")
  const undated = entries.filter((e) => e.activity === "unknown")

  // ---- Provenance split (for "Who runs evaluations" ratio bar) -----------
  const prov = aggregates?.provenance?.overall ?? null
  const totalTriples = prov?.total_triples ?? 0
  // Headline "Reported results" count includes all slices and setups (matching
  // pre-b6e2896 `metric_rows_scanned`, ~365k), while signal percentages keep
  // their own triple denominators.
  const totalReportedResults = manifest?.raw_verified_coverage?.total_rows || totalTriples
  const thirdPartyTriples = prov?.source_type_distribution?.third_party ?? 0
  const firstPartyTriples = prov?.source_type_distribution?.first_party ?? 0
  const otherTriples = Math.max(0, totalTriples - thirdPartyTriples - firstPartyTriples)
  const hasProvenanceSplit = totalTriples > 0
  const thirdPartyPct = pct(thirdPartyTriples, totalTriples)
  const firstPartyPct = pct(firstPartyTriples, totalTriples)

  // ---- Hero 10×5 Reproducibility Waffle Grid -----------------------------
  const repro = aggregates?.reproducibility?.overall ?? null
  const reproGapRate = repro?.reproducibility_gap_rate ?? null
  const hasReproSplit = reproGapRate != null && Number.isFinite(reproGapRate)
  const reproDocumentedPct = hasReproSplit
    ? Math.max(0, Math.min(100, Math.round((1 - reproGapRate) * 100)))
    : 0
  const reproGapPct = hasReproSplit ? Math.max(0, 100 - reproDocumentedPct) : 0

  const waffleCells = hasReproSplit
    ? buildWaffleCells(reproDocumentedPct, reproGapPct, 100, 50)
    : hasProvenanceSplit
      ? buildWaffleCells(thirdPartyTriples, firstPartyTriples, totalTriples, 50)
      : buildWaffleCells(active.length, dormant.length, entries.length, 50)

  // ---- Capability areas (fused into "What newer models get tested on") ---
  const areaStats = new Map<AreaId, { total: number; active: number; results: number }>()
  for (const entry of entries) {
    const areaId = areaOf(entry.category)
    const stat = areaStats.get(areaId) ?? { total: 0, active: 0, results: 0 }
    stat.total += 1
    if (entry.activity === "active") stat.active += 1
    stat.results += entry.resultsCount ?? 0
    areaStats.set(areaId, stat)
  }
  const areaCorpusSummary: AreaCorpusSummary[] = [
    ...AREAS.map((a) => {
      const s = areaStats.get(a.id) ?? { total: 0, active: 0, results: 0 }
      return {
        id: a.id as AreaId,
        label: a.label,
        benchmarks: s.total,
        active: s.active,
        results: s.results,
        sharePct: pct(s.total, entries.length),
        href: `/evals?area=${encodeURIComponent(a.id)}`,
      }
    }),
    ...(areaStats.get("other")?.total
      ? [
          {
            id: "other" as AreaId,
            label: "General & other",
            benchmarks: areaStats.get("other")!.total,
            active: areaStats.get("other")!.active,
            results: areaStats.get("other")!.results,
            sharePct: pct(areaStats.get("other")!.total, entries.length),
            href: "/evals?group=category",
          },
        ]
      : []),
  ]
    .filter((a) => a.benchmarks > 0)
    .sort((a, b) => b.benchmarks - a.benchmarks)

  // ---- Over time: where evaluation effort goes, by model generation ------
  // Exclude non-capability telemetry rows (e.g. pricing/speed/latency table).
  const NON_CAPABILITY_BENCHMARKS = new Set(["artificial-analysis-llms"])
  const areaById = new Map(
    entries
      .filter((e) => !NON_CAPABILITY_BENCHMARKS.has(e.id))
      .map((e) => [e.id, areaOf(e.category)]),
  )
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

  // ---- Band 2 Right: Tabbed Benchmark Spotlight (Top 7 each) -------------
  const SPOTLIGHT_LIMIT = 7
  const MIN_CHECKS = 20

  const mostReported = [...entries]
    .sort((a, b) => b.modelsCount - a.modelsCount)
    .slice(0, SPOTLIGHT_LIMIT)
    .map((e) => ({
      id: e.id,
      name: e.name,
      href: e.href,
      area: areaOf(e.category),
      modelsCount: e.modelsCount,
    }))

  const mostIndependent = [...entries]
    .filter((e) => e.sources.length >= 2)
    .sort((a, b) => b.sources.length - a.sources.length || b.modelsCount - a.modelsCount)
    .slice(0, SPOTLIGHT_LIMIT)
    .map((e) => ({
      id: e.id,
      name: e.name,
      href: e.href,
      area: areaOf(e.category),
      sourcesCount: e.sources.length,
    }))

  const disagreements = [...entries]
    .filter((e) => e.signals.comparability.checks >= MIN_CHECKS)
    .map((e) => ({
      entry: e,
      rate: e.signals.comparability.divergent / e.signals.comparability.checks,
    }))
    .filter((x) => x.rate > 0)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, SPOTLIGHT_LIMIT)
    .map(({ entry, rate }) => ({
      id: entry.id,
      name: entry.name,
      href: entry.href,
      area: areaOf(entry.category),
      ratePct: Math.round(rate * 100),
      checks: entry.signals.comparability.checks,
    }))

  // ---- Band 4 Left: Official labs only (curated registry set) ------------
  const topDevelopers = developers
    .filter((d) => isOfficialDeveloper(d.developer))
    .sort((a, b) => b.model_count - a.model_count)
    .slice(0, 8)

  const refreshedIso = manifest?.generated_at ?? aggregates?.generated_at ?? null
  const refreshedLabel = formatSnapshotTimestamp(refreshedIso)
  const upstreamPins = (
    manifest as { upstream_pins?: { eee_datastore?: { last_modified?: string } } } | null
  )?.upstream_pins
  const eeePinLabel = formatSnapshotTimestamp(upstreamPins?.eee_datastore?.last_modified ?? null)
  const refreshedTitle =
    refreshedLabel && eeePinLabel
      ? `Snapshot built ${refreshedLabel} · EEE datastore commit ${eeePinLabel}`
      : refreshedIso ?? undefined

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="ee-page-shell">
        {/* BAND 1 — CALM EDITORIAL HERO (unified PageHeader hero variant) --- */}
        <PageHeader
          variant="hero"
          leading={
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src="/branding/evalcards-avatar.svg"
              alt="Eval Cards mascot"
              width={146}
              height={196}
              className="hp-hero-avatar"
            />
          }
          title={
            <>
              Every reported AI benchmark result,{" "}
              <span className="hp-h1-accent">in one place.</span>
            </>
          }
          description={
            <>
              <strong>Evaluation Cards</strong> brings scores from labs, leaderboards, and papers
              onto one comparable record—and shows how far each number can be trusted.
            </>
          }
          actions={
            <div className="hp-cta-row">
              <Link href="/models" className="hp-cta-primary">
                Explore models
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/evals" className="hp-cta-secondary">
                Browse evals
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/about#guides" className="hp-cta-ghost">
                How to read this
              </Link>
            </div>
          }
          aside={
            <div className="hp-snapshot">
              <div className="hp-kpi-row">
                <Link href="/evals" className="hp-kpi">
                  <div className="hp-kpi-val">{n(aggregates?.total_benchmarks)}</div>
                  <div className="hp-kpi-label">Evals</div>
                  <div className="hp-kpi-sub">{n(multiSource.length)} by 2+ sources</div>
                </Link>
                <Link href="/models" className="hp-kpi">
                  <div className="hp-kpi-val">{n(manifest?.model_count)}</div>
                  <div className="hp-kpi-label">Models</div>
                  <div className="hp-kpi-sub">from {n(developers.length)} developers</div>
                </Link>
                <div className="hp-kpi">
                  <div className="hp-kpi-val">{n(totalReportedResults || null)}</div>
                  <div className="hp-kpi-label">Reported results</div>
                  <div className="hp-kpi-sub">
                    {n(aggregates?.reporting_org_count ?? orgRollup.totalOrgs)} reporting orgs
                  </div>
                </div>
              </div>

              <div className="hp-waffle-block">
                <div
                  className="hp-waffle-grid"
                  role="img"
                  aria-label={
                    hasReproSplit
                      ? `Reproducibility waffle: ${reproDocumentedPct}% of results, by model, benchmark, split and metric, disclose every setup item that applies, ${reproGapPct}% leave at least one setup item undisclosed`
                      : hasProvenanceSplit
                        ? `Evaluation provenance waffle: ${thirdPartyPct}% independent third-party, ${firstPartyPct}% lab self-reported`
                        : `Corpus currency waffle: ${pct(active.length, entries.length)}% active, ${pct(dormant.length, entries.length)}% dormant`
                  }
                >
                  {waffleCells.map((kind, i) => (
                    <span key={i} className={`hp-waffle-cell is-${kind}`} aria-hidden />
                  ))}
                </div>

                <div className="hp-waffle-meta">
                  <h2 className="hp-waffle-title">
                    {hasReproSplit
                      ? "How many results disclose every setup item that applies"
                      : hasProvenanceSplit
                        ? "Who reports the scores"
                        : "Corpus benchmark currency"}
                  </h2>
                  <p className="hp-waffle-caption">
                    {hasReproSplit
                      ? "Each square represents 2% of results, by model, benchmark, split and metric."
                      : hasProvenanceSplit
                        ? "Each square represents 2% of all reported model–benchmark results."
                        : `Each square represents 2% of benchmarks (active within ${DORMANT_AFTER_MONTHS} months).`}
                  </p>
                  <div className="hp-waffle-legend">
                    {hasReproSplit ? (
                      <>
                        <span className="hp-waffle-legend-item">
                          <span
                            className="hp-waffle-swatch"
                            style={{ background: "var(--accent, #2A82C4)" }}
                            aria-hidden
                          />
                          Every setup item disclosed <strong>{reproDocumentedPct}%</strong>
                        </span>
                        <span className="hp-waffle-legend-item">
                          <span className="hp-waffle-swatch hp-waffle-swatch-ochre" aria-hidden />
                          At least one setup item undisclosed <strong>{reproGapPct}%</strong>
                        </span>
                      </>
                    ) : hasProvenanceSplit ? (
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
                          <span className="hp-waffle-swatch hp-waffle-swatch-ochre" aria-hidden />
                          Lab-reported <strong>{firstPartyPct}%</strong>
                        </span>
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
                          <span className="hp-waffle-swatch hp-waffle-swatch-ochre" aria-hidden />
                          Dormant <strong>{pct(dormant.length, entries.length)}%</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <details className="text-xs leading-relaxed text-[color:var(--fg-muted)]">
                <summary className="cursor-pointer">How we count coverage</summary>
                <p className="mt-2">
                  Each model card counts once, even when it lists several releases. Each parent
                  benchmark and its splits count as one eval. An organization that reports
                  results on several leaderboards counts once. Reported results include all
                  splits and setups and exclude predictions.
                </p>
                <p className="mt-2">
                  The{" "}
                  <a className="underline" href="https://huggingface.co/spaces/evaleval/eee-score-prediction">
                    score predictor
                  </a>{" "}
                  uses the same catalog totals and keeps scores and estimates separate for each
                  model release. If totals differ, check when each site last refreshed.
                </p>
              </details>
              {refreshedLabel && refreshedIso && (
                <div className="hp-refreshed" title={refreshedTitle}>
                  <span>Data refreshed</span>
                  <time dateTime={refreshedIso} className="tabular-nums text-[color:var(--fg-muted)]">
                    {refreshedLabel}
                  </time>
                </div>
              )}
            </div>
          }
        />

        {/* BAND 2 — INTERESTING PLOTS FIRST (60% AreaShare + 40% Spotlight) */}
        <section className="hp-feature-band" aria-label="Evaluation trends and benchmark spotlight">
          <article className="hp-card">
            <div className="hp-card-head">
              <h2 className="hp-card-title">What newer models get tested on</h2>
              <Link href="/evals?group=category" className="hp-section-link">
                Browse by area
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
            <p className="hp-card-desc">
              Share of reported results across capability areas by model release period, paired with
              overall corpus domain shares.
            </p>
            <div className="hp-card-body">
              {periods.length >= 3 ? (
                <AreaShareChart
                  periods={periods}
                  areaTotals={areaCorpusSummary}
                  totalBenchmarks={entries.length}
                />
              ) : (
                <p className="hp-card-note">
                  Release-period history is unavailable in this snapshot.
                </p>
              )}
            </div>
          </article>

          <HomeBenchmarkTabs
            mostReported={mostReported}
            mostIndependent={mostIndependent}
            disagreements={disagreements}
            multiSourceCount={multiSource.length}
            totalBenchmarks={entries.length}
            minChecks={MIN_CHECKS}
          />
        </section>

        {/* BAND 3 — 5-CARD R · S · P · C · X TRUST STRIP ------------------- */}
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

        {/* BAND 4 — COMPACT ECOSYSTEM BAND (Developers + Evaluators) ------- */}
        <section className="hp-section">
          <div className="hp-section-head">
            <h2>Who builds &amp; who evaluates</h2>
            <Link href="/developers" className="hp-section-link">
              All {n(developers.length)} developers
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>

          <div className="hp-split-section">
            {/* Left: Top Developers (logo-forward grid) */}
            <article className="hp-card">
              <div className="hp-card-head">
                <h3 className="hp-card-title">Top developers</h3>
                <span className="hp-card-count">Top {topDevelopers.length} official labs</span>
              </div>
              <p className="hp-card-desc">
                Canonical model developers ranked by distinct models tracked in the corpus.
              </p>
              <div className="hp-card-body">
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
              </div>
              <div className="hp-card-foot">
                <Link href="/developers" className="hp-card-cta">
                  Browse all {n(developers.length)} developers
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </div>
            </article>

            {/* Right: Who runs evaluations (3rd-party vs lab bar + canonical orgs with logos) */}
            <article className="hp-card">
              <div className="hp-card-head">
                <h3 className="hp-card-title">Who runs evaluations</h3>
                <span className="hp-card-count">
                  {n(aggregates?.reporting_org_count ?? orgRollup.totalOrgs)} organizations
                </span>
              </div>
              <p className="hp-card-desc">
                Balance of independent third-party reporting versus first-party lab disclosures, and
                the largest multi-model reporting organizations.
              </p>
              <div className="hp-card-body">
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
                  {topReportingOrgs.map((org) => (
                    <Link
                      key={org.slug}
                      href={org.href}
                      className="hp-list-row"
                      title={
                        org.suitesCount > 1
                          ? `${org.name}: ${n(org.benchmarks)} benchmarks across ${org.suitesCount} evaluation suites`
                          : `${org.name}: ${n(org.benchmarks)} benchmarks`
                      }
                    >
                      <span className="hp-list-left">
                        <OrgMark name={org.name} logoSrc={org.logoSrc} />
                        <span className="hp-list-name">{org.name}</span>
                        {org.suitesCount > 1 && (
                          <span className="hp-suite-tag">· {org.suitesCount} suites</span>
                        )}
                      </span>
                      <span className="hp-list-right">
                        {n(org.benchmarks)}{" "}
                        <span className="hp-list-unit">
                          benchmarks ({pct(org.benchmarks, entries.length)}%)
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
              <div className="hp-card-foot">
                <Link href="/evals?tab=evaluators" className="hp-card-cta">
                  All reporting organizations
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </div>
            </article>
          </div>

          {/* Subtle inline Corpus Currency ribbon */}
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

          {/* Crisp sky-blue brand CTA linking to /insights */}
          <Link href="/insights" className="hp-insights-cta">
            <div>
              <span className="hp-insights-cta-eyebrow">Analytics &amp; Deep Dives</span>
              <span className="hp-insights-cta-title">
                Explore Analytics: Frontier trajectories, headroom &amp; blind-spot matrix
              </span>
            </div>
            <span className="hp-insights-cta-arrow">
              Open Insights
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </span>
          </Link>
        </section>
      </main>
    </div>
  )
}

function OrgMark({ name, logoSrc }: { name: string; logoSrc: string | null }) {
  return (
    <span className="hp-org-mark" aria-hidden>
      {logoSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoSrc} alt="" width={16} height={16} loading="lazy" />
      ) : (
        monogramFor(name)
      )}
    </span>
  )
}
