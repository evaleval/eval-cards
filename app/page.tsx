import type { CSSProperties, ReactNode } from "react"
import Link from "next/link"
import { ArrowRight, Search } from "lucide-react"

import { LabLogo } from "@/components/lab-logo"
import { Navigation } from "@/components/navigation"
import {
  computeCorpusSaturationRollup,
  CorpusSignalsStrip,
} from "@/components/signals/corpus-signals-strip"
import {
  DORMANT_AFTER_MONTHS,
  isSaturated,
  SATURATED_AT,
  type BenchmarkIndexEntry,
} from "@/lib/benchmark-index"
import { categoryLabel } from "@/lib/benchmark-tags"
import { isOfficialDeveloper } from "@/lib/known-developers"
import { AreaShareChart, type AreaSharePeriod } from "@/components/area-share-chart"
import { areaColor, areaOf, type AreaId } from "@/lib/benchmark-areas"
import {
  getBenchmarkIndex,
  getBenchmarkSpreads,
  getDeveloperList,
  getResultsByReleasePeriod,
} from "@/lib/data-backend"
import { fetchBackendManifest, fetchCorpusAggregates } from "@/lib/hf-data"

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

  // ---- Panels ------------------------------------------------------------
  // These panels rank individual leaderboards, so they read benchmarks,
  // not the index's grouped rows: MMLU-Pro is its own leaderboard even
  // though the index lists it beside MMLU.
  const rows = entries

  const mostModels = [...rows].sort((a, b) => b.modelsCount - a.modelsCount).slice(0, 8)
  const mostCorroborated = [...rows]
    .filter((e) => e.sources.length >= 2)
    .sort((a, b) => b.sources.length - a.sources.length || b.modelsCount - a.modelsCount)
    .slice(0, 8)

  // Disagreement needs enough repeated measurements to mean something.
  const MIN_CHECKS = 20
  const mostContested = [...rows]
    .filter((e) => e.signals.comparability.checks >= MIN_CHECKS)
    .map((e) => ({
      entry: e,
      rate: e.signals.comparability.divergent / e.signals.comparability.checks,
    }))
    .filter((x) => x.rate > 0)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 6)

  // "Still moving": a model released in the last three months has been
  // reported on it, and the top of the leaderboard still separates.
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

  const categoryStats = new Map<string, { total: number; active: number }>()
  for (const entry of entries) {
    const stat = categoryStats.get(entry.category) ?? { total: 0, active: 0 }
    stat.total += 1
    if (entry.activity === "active") stat.active += 1
    categoryStats.set(entry.category, stat)
  }
  const categories = [...categoryStats.entries()]
    .filter(([key]) => key !== "general")
    .map(([key, stat]) => ({ key, ...stat }))
    .sort((a, b) => b.total - a.total)
  const maxCategory = Math.max(1, ...categories.map((c) => c.total))

  // ---- Where evaluation effort goes, by model generation -----------------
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
  // The last four years, and only periods with enough results to read.
  const periods = [...periodMap.values()]
    .filter((p) => p.total >= 200)
    .sort((a, b) => a.period.localeCompare(b.period))
    .slice(-8)

  // Official labs only (the registry's curated set): an individual
  // uploader with hundreds of fine-tunes is not a model developer in the
  // sense a reader means here.
  const topDevelopers = developers
    .filter((d) => isOfficialDeveloper(d.developer))
    .sort((a, b) => b.model_count - a.model_count)
    .slice(0, 6)

  const maxModels = Math.max(1, ...mostModels.map((e) => Math.log10(1 + e.modelsCount)))
  const maxSources = Math.max(1, ...mostCorroborated.map((e) => e.sources.length))

  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="mx-auto w-full max-w-[96rem] px-4 pb-20 pt-6 sm:px-8">
        {/* HERO ----------------------------------------------------------- */}
        <section className="home-hero">
          <div>
            <h1 className="home-hero-h1">
              Every reported AI benchmark result,{" "}
              <span className="accent-em">in one place.</span>
            </h1>
            <p className="home-hero-lede">
              <strong>Evaluation Cards</strong> gathers the scores that labs, leaderboards and
              papers report for AI models, puts every source of a benchmark on{" "}
              <strong>one leaderboard</strong>, and shows how far each number can be trusted.
            </p>

            <form action="/evals" method="get" className="home-search" role="search">
              <Search className="h-4 w-4 shrink-0 text-[color:var(--fg-subtle)]" aria-hidden />
              <input
                type="search"
                name="q"
                placeholder="Find a benchmark: MMLU-Pro, SWE-bench, safety…"
                aria-label="Search benchmarks"
                autoComplete="off"
              />
              <button type="submit" className="btn-ec">
                Search
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <Link href="/evals" className="btn-ec outline">
                All {n(entries.length)} benchmarks
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/models" className="btn-ec outline">
                All {n(manifest?.model_count)} models
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/help" className="btn-ec ghost">
                How to read this
              </Link>
            </div>
          </div>

          <div>
            <div className="corpus-meta">
              <div className="kicker">
                Corpus snapshot
                {generatedAt && (
                  <>
                    {" · "}
                    <span style={{ color: "var(--accent)" }}>{generatedAt}</span>
                  </>
                )}
              </div>
              <div className="corpus-grid">
                <CorpusStat value={n(entries.length)} label="Benchmarks" detail={`${n(multiSource.length)} by 2+ sources`} href="/evals" />
                <CorpusStat value={n(manifest?.model_count)} label="Models" detail={`from ${n(developers.length)} developers`} href="/models" />
                <CorpusStat value={n(sourceCounts.size)} label="Sources" detail="Leaderboards & papers" href="/evals?sort=sources" />
                <CorpusStat value={n(aggregates?.reporting_org_count)} label="Reporting orgs" detail="Who ran evaluations" href="/evals?tab=evaluators" />
                <CorpusStat value={n(active.length)} label="Active benchmarks" detail={`Activity in last ${DORMANT_AFTER_MONTHS} mo`} href="/evals?hideDormant=1" />
                <CorpusStat value={n(aggregates?.provenance?.overall?.total_triples)} label="Reported results" detail="Scored triples" />
              </div>
            </div>
          </div>
        </section>

        {/* WHERE TO LOOK --------------------------------------------------- */}
        <section className="mb-14">
          <div className="section-head">
            <h2>Where the evidence is</h2>
            <Link href="/insights" className="micro-meta-link">
              More in Insights →
            </Link>
          </div>

          <div className="home-panels">
            <Panel
              title="Most-reported benchmarks"
              takeaway="The benchmarks with results for the most models: the widest basis for comparing them."
              href="/evals?sort=models"
              cta="Sort all by models"
              accent="var(--accent)"
            >
              {mostModels.map((entry) => (
                <BarRow
                  key={entry.id}
                  href={entry.href}
                  label={entry.name}
                  value={n(entry.modelsCount)}
                  unit="models"
                  share={Math.log10(1 + entry.modelsCount) / maxModels}
                  area={areaOf(entry.category)}
                />
              ))}
              <p className="home-panel-note">Bars are on a log scale.</p>
            </Panel>

            <Panel
              title="Most independently reported"
              takeaway={`${n(multiSource.length)} benchmarks (${pct(multiSource.length, entries.length)}%) are reported by more than one source. These are where scores can be cross-checked.`}
              href="/evals?multi=1&sort=sources"
              cta="All multi-source benchmarks"
              accent="var(--area-knowledge)"
            >
              {mostCorroborated.map((entry) => (
                <BarRow
                  key={entry.id}
                  href={entry.href}
                  label={entry.name}
                  value={String(entry.sources.length)}
                  unit="sources"
                  share={entry.sources.length / maxSources}
                  area={areaOf(entry.category)}
                />
              ))}
            </Panel>

            <Panel
              title="Where sources disagree"
              takeaway="Share of repeated measurements of the same model that differ beyond the threshold. High values mean setup matters as much as the model."
              href="/insights"
              cta="Who checks the labs' numbers?"
              accent="var(--destructive)"
            >
              {mostContested.length === 0 ? (
                <p className="home-panel-note">No benchmark has enough repeated measurements yet.</p>
              ) : (
                mostContested.map(({ entry, rate }) => (
                  <BarRow
                    key={entry.id}
                    href={entry.href}
                    label={entry.name}
                    value={`${Math.round(rate * 100)}%`}
                    unit={`of ${n(entry.signals.comparability.checks)}`}
                    share={rate}
                    tone="warn"
                  />
                ))
              )}
              <p className="home-panel-note">
                Benchmarks with at least {MIN_CHECKS} repeated measurements.
              </p>
            </Panel>

            <Panel
              title="Still moving"
              takeaway="Widely reported benchmarks with models released in the last three months, excluding saturated ones."
              href="/evals?sort=recent&hideDormant=1"
              cta="Newest activity first"
              accent="var(--area-agents)"
              wide
            >
              {frontier.map((entry) => (
                <ListRow
                  key={entry.id}
                  href={entry.href}
                  label={entry.name}
                  meta={`${n(entry.modelsCount)} models · newest ${monthYear(entry.newestModelDate)}`}
                />
              ))}
            </Panel>

            <Panel
              title="Running out of headroom"
              takeaway={
                withSaturation.length > 0
                  ? `Of ${n(withSaturation.length)} benchmarks where statistical saturation can be computed, ${n(saturated.length)} have a top five hard to tell apart (index ≥ ${SATURATED_AT}).`
                  : "Saturation cannot be computed for any benchmark in this snapshot."
              }
              href="/evals?hideSaturated=1"
              cta="Hide saturated benchmarks"
              accent="var(--sig-saturation)"
              wide
            >
              {saturatedTop.map((entry) => (
                <ListRow
                  key={entry.id}
                  href={entry.href}
                  label={entry.name}
                  meta={`index ${Math.round((entry.signals.saturation?.index ?? 0) * 100)}% · ${n(entry.modelsCount)} models`}
                />
              ))}
              <p className="home-panel-note">
                Needs a recorded test-set size ({pct(withSaturation.length, entries.length)}% of benchmarks).
              </p>
            </Panel>
          </div>

          {/* Inline corpus currency ribbon (replaces half-empty 6th panel) */}
          <div
            className="home-currency-ribbon"
            title={`Dormant: no newly released model and no new evaluation run in ${DORMANT_AFTER_MONTHS} months.`}
          >
            <span className="home-currency-title">Corpus currency</span>
            <div
              className="home-currency-bar"
              role="img"
              aria-label={`${active.length} active, ${dormant.length} dormant, ${undated.length} undated benchmarks`}
            >
              <span style={{ flexGrow: active.length, background: "var(--accent)" }} />
              <span style={{ flexGrow: dormant.length, background: "var(--fg-subtle)" }} />
              <span className="hatch" style={{ flexGrow: undated.length }} />
            </div>
            <div className="home-currency-items">
              <span className="home-currency-item">
                <span className="home-swatch" style={{ background: "var(--accent)" }} aria-hidden />
                Active <strong>{n(active.length)}</strong> ({pct(active.length, entries.length)}%)
              </span>
              <span className="home-currency-item">
                <span className="home-swatch" style={{ background: "var(--fg-subtle)" }} aria-hidden />
                Dormant <strong>{n(dormant.length)}</strong> ({pct(dormant.length, entries.length)}%)
              </span>
              <span className="home-currency-item">
                <span className="home-swatch hatch" aria-hidden />
                Undated <strong>{n(undated.length)}</strong> ({pct(undated.length, entries.length)}%)
              </span>
            </div>
            <Link href="/evals?hideDormant=1" className="micro-meta-link ml-auto">
              Hide dormant →
            </Link>
          </div>
        </section>

        {/* OVER TIME --------------------------------------------------------- */}
        {periods.length >= 3 && (
          <section className="mb-20">
            <div className="section-head">
              <h2>What newer models get tested on</h2>
              <Link href="/evals?group=category" className="micro-meta-link">
                Browse by area →
              </Link>
            </div>
            <p className="mb-5 max-w-[760px] text-[13px] leading-[1.6] text-[color:var(--fg-muted)]">
              Share of reported results in each area, grouped by when the model was released.
              It shows where evaluation effort goes as models change, not which areas are
              harder. Results from models without a release date are left out.
            </p>
            <AreaShareChart periods={periods} />
          </section>
        )}

        {/* BY CATEGORY ----------------------------------------------------- */}
        <section className="mb-20">
          <div className="section-head">
            <h2>Browse by category</h2>
            <Link href="/evals?group=category" className="micro-meta-link">
              All benchmarks, grouped →
            </Link>
          </div>
          <div className="home-cats">
            {categories.map((category) => (
              <Link key={category.key} href={`/evals?cat=${encodeURIComponent(category.key)}`} className="home-cat">
                <span className="home-cat-name inline-flex items-center gap-2">
                  <span className="area-dot" style={{ background: areaColor(areaOf(category.key)) }} aria-hidden />
                  {categoryLabel(category.key)}
                </span>
                <span className="home-cat-n">{n(category.total)}</span>
                <span className="home-cat-bar" aria-hidden>
                  <span
                    style={{
                      width: `${(category.total / maxCategory) * 100}%`,
                      background: `color-mix(in srgb, ${areaColor(areaOf(category.key))} 30%, transparent)`,
                    }}
                  >
                    <span
                      style={{
                        width: `${pct(category.active, category.total)}%`,
                        background: areaColor(areaOf(category.key)),
                      }}
                    />
                  </span>
                </span>
                <span className="home-cat-sub">{pct(category.active, category.total)}% active</span>
              </Link>
            ))}
          </div>
        </section>

        {/* SOURCES + DEVELOPERS -------------------------------------------- */}
        <section className="mb-20 grid gap-x-12 gap-y-12 lg:grid-cols-2">
          <div>
            <div className="section-head">
              <h2>Largest sources</h2>
              <Link href="/evals?tab=evaluators" className="micro-meta-link">
                Reporting organizations →
              </Link>
            </div>
            {topSources.map((source) => (
              <BarRow
                key={source.slug}
                href={`/evals?source=${encodeURIComponent(source.slug)}`}
                label={source.name}
                value={n(source.benchmarks)}
                unit="benchmarks"
                share={source.benchmarks / Math.max(1, topSources[0]?.benchmarks ?? 1)}
              />
            ))}
          </div>
          <div>
            <div className="section-head">
              <h2>Labs with the most models</h2>
              <Link href="/developers" className="micro-meta-link">
                All {n(developers.length)} developers →
              </Link>
            </div>
            {topDevelopers.map((developer) => (
              <BarRow
                key={developer.route_id}
                href={`/developers/${developer.route_id}`}
                label={developer.developer}
                logo={developer.developer}
                value={n(developer.model_count)}
                unit="models"
                share={developer.model_count / Math.max(1, topDevelopers[0]?.model_count ?? 1)}
              />
            ))}
          </div>
        </section>

        {/* INTERPRETIVE SIGNALS -------------------------------------------- */}
        <section className="signals-section">
          <h2 className="signals-h2">How far to trust a score</h2>
          <p className="signals-lede">
            Every benchmark page carries five interpretive signals, shown as{" "}
            <em>R · S · P · C · X</em>: reproducibility, saturation, provenance, completeness
            and comparability. All five roll up across the corpus below.
          </p>

          {aggregates ? (
            <CorpusSignalsStrip aggregates={aggregates} saturation={corpusSaturation} />
          ) : (
            <div className="border border-dashed border-[color:var(--border-soft)] bg-[color:var(--bg-warm)] p-8 text-center">
              <h3 className="text-lg font-semibold tracking-tight">Corpus aggregates unavailable</h3>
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

function CorpusStat({
  label,
  value,
  detail,
  href,
}: {
  label: string
  value: string
  detail: string
  href?: string
}) {
  const body = (
    <>
      <div className="corpus-stat-n">{value}</div>
      <div className="corpus-stat-l">{label}</div>
      <div className="corpus-stat-sub">{detail}</div>
    </>
  )
  return href ? (
    <Link href={href} className="corpus-stat-link">
      {body}
    </Link>
  ) : (
    <div>{body}</div>
  )
}

function Panel({
  title,
  takeaway,
  href,
  cta,
  accent,
  wide,
  children,
}: {
  title: string
  takeaway: string
  href: string
  cta: string
  accent?: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <article
      className={`home-panel${wide ? " home-panel-wide" : ""}`}
      style={accent ? ({ "--panel-accent": accent } as CSSProperties) : undefined}
    >
      <div className="home-panel-head">
        <h3 className="home-panel-title">{title}</h3>
      </div>
      <p className="home-panel-takeaway">{takeaway}</p>
      <div className="home-panel-body">{children}</div>
      <Link href={href} className="home-panel-cta">
        {cta} →
      </Link>
    </article>
  )
}

function BarRow({
  href,
  label,
  value,
  unit,
  share,
  tone,
  area,
  logo,
}: {
  href: string
  label: string
  value: string
  unit: string
  share: number
  tone?: "warn"
  /** Area colour for the bar; neutral when omitted. */
  area?: AreaId
  /** Developer whose mark precedes the label. */
  logo?: string
}) {
  return (
    <Link href={href} className="home-bar">
      <span className="home-bar-label">
        {area && <span className="area-dot mr-2 align-middle" style={{ background: areaColor(area) }} aria-hidden />}
        {logo && <LabLogo developer={logo} className="mr-2" />}
        {label}
      </span>
      <span className="home-bar-value">
        {value} <span>{unit}</span>
      </span>
      <span className="home-bar-track" aria-hidden>
        <span
          style={{
            width: `${Math.max(2, Math.min(100, share * 100))}%`,
            background:
              tone === "warn" ? "var(--destructive)" : area ? areaColor(area) : undefined,
          }}
        />
      </span>
    </Link>
  )
}

function ListRow({ href, label, meta }: { href: string; label: string; meta: string }) {
  return (
    <Link href={href} className="home-bar">
      <span className="home-bar-label">{label}</span>
      <span className="home-bar-value">
        <span>{meta}</span>
      </span>
    </Link>
  )
}
