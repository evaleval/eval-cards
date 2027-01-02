import Link from "next/link"

import { ClaimsChart, type ClaimRow } from "@/components/claims-chart"
import {
  LifecycleChartPanel,
  type LifecycleLeader,
  type LifecycleLeaderRun,
  type LifecycleRow,
} from "@/components/lifecycle-chart"
import { InsightsNewVizSection } from "@/components/insights-new-viz-section"
import { LabLogo } from "@/components/lab-logo"
import { Navigation } from "@/components/navigation"
import { PageHeader } from "@/components/page-header"
import { SignalSquares } from "@/components/signals/signal-squares"
import { areaColor, areaOf } from "@/lib/benchmark-areas"
import { isSaturated, signalReadings, type BenchmarkIndexEntry } from "@/lib/benchmark-index"
import { getBenchmarkIndex, getBenchmarkSliceLinks, getInsights } from "@/lib/data-backend"
import { groupLifecycleBenchmarks } from "@/lib/lifecycle-groups"

export const metadata = {
  title: "Insights | Evaluation Cards",
  description: "What the evaluation record shows: who checks labs' numbers, which leaderboards are still moving, and how benchmarks rise and fade.",
}

const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`
const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const n = (v: number) => v.toLocaleString("en-US")

/** A third-party number within this of the lab's own is taken to be the
 *  lab's number republished, not a separate run. */
const SAME = 0.0005

export default async function InsightsPage() {
  const [index, insights, sliceLinks] = await Promise.all([
    getBenchmarkIndex(),
    getInsights(),
    getBenchmarkSliceLinks(),
  ])
  const byId = new Map(index.entries.map((e) => [e.id, e]))
  const asOf = index.asOf ? new Date(index.asOf.replace(" ", "T")) : new Date()

  // When each benchmark was first and last used, by model release month.
  const useById = new Map<string, { first: string; last: string }>()
  for (const cell of insights.lifecycle) {
    const cur = useById.get(cell.benchmark_id)
    if (!cur) useById.set(cell.benchmark_id, { first: cell.month, last: cell.month })
    else {
      if (cell.month < cur.first) cur.first = cell.month
      if (cell.month > cur.last) cur.last = cell.month
    }
  }
  const yearAgo = `${asOf.getUTCFullYear() - 1}-${String(asOf.getUTCMonth() + 1).padStart(2, "0")}`
  const firstUse = (id: string) => useById.get(id)?.first ?? null
  const usedSince = (id: string, month: string) => (useById.get(id)?.last ?? "") >= month

  // ---- 1. Who checks the labs' numbers? --------------------------------
  const pairs = insights.claims.filter((c) => byId.has(c.benchmark_id))
  const same = pairs.filter((c) => Math.abs(c.lab - c.others) < SAME)
  const differ = pairs.filter((c) => Math.abs(c.lab - c.others) >= SAME)
  const labHigher = differ.filter((c) => c.lab > c.others)
  const medianGap = median(differ.map((c) => c.lab - c.others))
  // Benchmarks with enough differing pairs to show a spread; every pair
  // (identical ones included) goes to the chart, which decides what to draw.
  const claimRows: ClaimRow[] = [...groupBy(pairs, (c) => c.benchmark_id).entries()]
    .filter(([, list]) => list.filter((c) => Math.abs(c.lab - c.others) >= SAME).length >= 6)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 20)
    .map(([id, list]) => {
      const entry = byId.get(id)!
      return {
        id,
        name: entry.name,
        href: entry.href,
        area: areaOf(entry.category),
        firstUsed: firstUse(id),
        usedLastYear: usedSince(id, yearAgo),
        pairs: list.map((c) => ({ model: c.model, lab: c.lab, others: c.others, sources: c.sources })),
      }
    })

  // ---- 2. Leaderboards to watch ----------------------------------------
  const topByBenchmark = groupBy(insights.topModels, (t) => t.benchmark_id)
  const watch = index.entries
    .filter(
      (e) =>
        e.activity === "active" &&
        !isSaturated(e) &&
        e.sources.length >= 2 &&
        (topByBenchmark.get(e.id)?.[0]?.score ?? 1) < 0.85 &&
        monthsBefore(e.newestModelDate, asOf) <= 3,
    )
    .sort((a, b) => b.modelsCount - a.modelsCount)
    .slice(0, 6)

  // ---- 3. Lifecycles -----------------------------------------------------
  // From the first month any model with a reading was released, so every
  // curve starts at its benchmark's first use.
  const firstLifecycleMonth = insights.lifecycle.reduce(
    (min, l) => (l.month < min ? l.month : min),
    insights.lifecycle[0]?.month ?? "2023-01",
  )
  const months = monthRange(firstLifecycleMonth, asOf)
  const lifeById = groupBy(insights.lifecycle, (l) => l.benchmark_id)
  // Every benchmark with enough models to have a history (and a 0–100%
  // score, which the lifecycle readings require). The chart orders them by
  // first use and, until the reader asks, shows only those used in the
  // last year; a search box narrows the rest.
  //
  // Deduplicate leaders via a shared catalog + run-length encoded `[start, end,
  // catalogIdx]` tuples instead of repeating `{model, developer}` 48× per row,
  // shrinking the prerendered `/insights` HTML payload by ~80% with identical
  // client rendering.
  const leaderCatalog: LifecycleLeader[] = []
  const leaderIndexByKey = new Map<string, number>()
  const internLeader = (entry: LifecycleLeader): number => {
    const key = `${entry.model}\0${entry.developer ?? ""}`
    const existing = leaderIndexByKey.get(key)
    if (existing !== undefined) return existing
    const idx = leaderCatalog.length
    leaderCatalog.push(entry)
    leaderIndexByKey.set(key, idx)
    return idx
  }

  const recentCutoff = (() => {
    const cutoff = new Date(asOf.getTime())
    if (Number.isNaN(cutoff.getTime())) return ""
    cutoff.setUTCMonth(cutoff.getUTCMonth() - 3)
    return cutoff.toISOString().slice(0, 10)
  })()

  const preWindowMonths = monthRange("2018-01", asOf).filter((m) => m < months[0])
  const lifeRowsUngrouped: LifecycleRow[] = index.entries
    .filter((e) => lifeById.has(e.id) && e.modelsCount >= 20)
    .sort((a, b) => b.modelsCount - a.modelsCount)
    .map((entry, rank) => {
      const cells = new Map(lifeById.get(entry.id)!.map((l) => [l.month, l]))
      // Best-so-far carries in from before the chart's first month.
      let running: number | null = null
      let leader: LifecycleLeader | null = null
      const take = (cell: (typeof insights.lifecycle)[number]) => {
        // A new record needs a strictly better score: a tie keeps the
        // earlier model in the lead.
        if (running == null || cell.best > running) {
          running = cell.best
          if (cell.best_model) leader = { model: cell.best_model, developer: cell.best_developer }
        }
      }
      for (const month of preWindowMonths) {
        const cell = cells.get(month)
        if (cell) take(cell)
      }
      let passed85: number | null = running != null && running >= 0.85 ? -1 : null
      let passed95: number | null = running != null && running >= 0.95 ? -1 : null
      const best: Array<number | null> = []
      const leaderRuns: LifecycleLeaderRun[] = []
      months.forEach((month, i) => {
        const cell = cells.get(month)
        if (cell) take(cell)
        best.push(running != null ? Math.round(running * 10_000) / 10_000 : null)
        if (leader) {
          const leaderIdx = internLeader(leader)
          const last = leaderRuns[leaderRuns.length - 1]
          if (last && last[2] === leaderIdx && last[1] === i - 1) {
            last[1] = i
          } else {
            leaderRuns.push([i, i, leaderIdx])
          }
        }
        if (passed85 == null && running != null && running >= 0.85) passed85 = i
        if (passed95 == null && running != null && running >= 0.95) passed95 = i
      })
      const models = months.map((m) => cells.get(m)?.models ?? 0)
      const recent = models.slice(-6).reduce((t, v) => t + v, 0)
      const lastYear = models.slice(-12).reduce((t, v) => t + v, 0)
      const status = recent >= 2 ? "In use" : lastYear > 0 ? "Fading" : "Dropped"
      const saturated = isSaturated(entry)
      const latestBest =
        typeof entry.topScore === "number" && Number.isFinite(entry.topScore)
          ? entry.topScore
          : running
      const isNearCeiling = saturated || (latestBest != null && latestBest >= 0.85)
      const isDormant = entry.activity === "dormant" || status === "Dropped"
      const isStillMoving =
        entry.activity === "active" &&
        !isNearCeiling &&
        (entry.newestModelDate ?? "") >= recentCutoff
      const headroomState = isNearCeiling
        ? "saturated"
        : isStillMoving
          ? "moving"
          : isDormant
            ? "dormant"
            : "moving"
      return {
        id: entry.id,
        rank,
        name: entry.name,
        href: entry.href,
        area: areaOf(entry.category),
        totalModels: entry.modelsCount,
        models,
        best,
        leaderRuns,
        passed85,
        passed95,
        firstMonth: Math.max(0, models.findIndex((v) => v > 0)),
        status,
        saturationIndex: entry.signals.saturation?.index ?? null,
        saturated: entry.signals.saturation?.is_saturated ?? null,
        latestBest,
        newestModelDate: entry.newestModelDate,
        activity: entry.activity,
        headroomState,
      }
    })

  // Merge subtasks, older versions and other listings of one benchmark into
  // one row, as a model page does. Display only: every benchmark keeps its
  // own curve, and a merged one is shown under its row on request.
  const sliceById = new Map(sliceLinks.map((l) => [l.benchmarkId, l]))
  const lifeGroups = groupLifecycleBenchmarks(
    lifeRowsUngrouped.map((row) => {
      const entry = byId.get(row.id)!
      const slice = sliceById.get(row.id)
      return {
        id: row.id,
        name: entry.name,
        category: entry.category,
        isSlice: slice != null,
        parentBenchmarkId: slice?.parentBenchmarkId ?? null,
        parentName: slice?.parentName ?? byId.get(slice?.parentBenchmarkId ?? "")?.name ?? null,
        sources: entry.sources.map((s) => ({ key: s.slug, name: s.name })),
        best: row.latestBest ?? null,
        recentModels: row.models.slice(-12).reduce((t, v) => t + v, 0),
      }
    }),
  )
  const groupByLead = new Map(lifeGroups.map((g) => [g.leadId, g]))
  const leadOfMember = new Map(lifeGroups.flatMap((g) => g.members.map((m) => [m.id, g.leadId] as const)))
  const lifeRows: LifecycleRow[] = lifeRowsUngrouped.map((row) => {
    const group = groupByLead.get(row.id)
    if (group && group.members.length > 0) {
      return { ...row, name: group.label, groupMembers: group.members }
    }
    const lead = leadOfMember.get(row.id)
    return lead ? { ...row, memberOf: lead } : row
  })

  // ---- 4. Open vs closed -------------------------------------------------
  const gapRows = insights.openClosed
    .filter((r) => byId.has(r.benchmark_id) && byId.get(r.benchmark_id)!.activity === "active")
    .sort((a, b) => b.open_n + b.closed_n - (a.open_n + a.closed_n))
    .slice(0, 14)
    .sort((a, b) => b.closed_best - b.open_best - (a.closed_best - a.open_best))
  const openAhead = gapRows.filter((r) => r.open_best >= r.closed_best).length

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="ee-page-shell">
        <PageHeader
          title="What the evaluation record shows"
          description="Seven readings of the whole corpus — from lab vs. third-party verification and benchmark lifecycles to coverage blind spots, cost-adjusted frontiers, and which setup items go undisclosed. Scores are compared only where every source states them on the same 0–1 scale, and each chart says what it leaves out."
          metaItems={[
            { value: index.entries.length, label: "benchmarks" },
            { value: pairs.length, label: "lab–3rd-party pairs" },
            { value: watch.length, label: "active watchlists", className: "hidden sm:inline-flex" },
          ]}
        />

        {/* 1 ------------------------------------------------------------- */}
        <section className="ins-section">
          <div className="section-head">
            <h2>Who checks the labs&apos; numbers?</h2>
            <Link href="/evals?multi=1" className="micro-meta-link">Multi-source benchmarks →</Link>
          </div>
          <div className="ins-stats">
            <Stat value={n(pairs.length)} label="model–benchmark pairs" detail="with both the lab's own score and a third party's" />
            <Stat value={`${Math.round((same.length / Math.max(1, pairs.length)) * 100)}%`} label="match the lab exactly" detail="the third party's number is the lab's, republished rather than re-run" />
            <Stat value={`${Math.round((labHigher.length / Math.max(1, differ.length)) * 100)}%`} label="lab scores higher" detail={`of the ${n(differ.length)} pairs where the numbers differ`} />
            <Stat value={`${pts(medianGap)} pts`} label="median gap" detail="lab minus third party, where they differ" />
          </div>
          <p className="ins-note">
            Each dot is one model: its lab&apos;s score minus the mean third-party score for the same
            benchmark. Right of zero, the lab reported more. Hover a dot for both numbers, and
            click it to follow that model across every benchmark. Gaps beyond the chosen range
            are pinned to the edge as hollow dots; most of those are a metric mix-up rather than a
            disagreement.
          </p>
          <ClaimsChart rows={claimRows} />
        </section>

        {/* 2 ------------------------------------------------------------- */}
        <section className="ins-section">
          <div className="section-head">
            <h2>Leaderboards to watch</h2>
            <Link href="/evals?hideSaturated=1&hideDormant=1" className="micro-meta-link">All active benchmarks →</Link>
          </div>
          <p className="ins-note">
            The most widely reported benchmarks that models from the last three months were run
            on, that two or more sources report, and where no model has passed 85%.
          </p>
          <div className="ins-watch">
            {watch.map((entry) => (
              <WatchCard key={entry.id} entry={entry} top={topByBenchmark.get(entry.id) ?? []} />
            ))}
          </div>
        </section>

        {/* 3 ------------------------------------------------------------- */}
        <section className="ins-section">
          <div className="section-head">
            <h2>Who led each benchmark, and when</h2>
            <Link href="/evals?sort=models" className="micro-meta-link">Most-reported benchmarks →</Link>
          </div>
          <p className="ins-note">
            The 15 benchmarks with the most models released in the last year, near-ceiling ones
            first, then those still moving, then dormant ones. Subtasks, older versions and other
            listings of a benchmark are merged into one row, as on a model page; each keeps its own
            curve. Filter by headroom, add any other benchmark with 20 or more models, or expand the
            chart for more filters. Each curve is the best score any model had reached by that
            month, and the strip beneath names the model holding it: a new name starts where a model
            beat the standing record.
          </p>
          <LifecycleChartPanel months={months} rows={lifeRows} leaderCatalog={leaderCatalog} />
          <p className="ins-note mt-2">
            In &ldquo;models reported&rdquo; each curve is scaled to that benchmark&apos;s own busiest month.
            In use: models from the last six months reported. Fading: the last year but not the last
            six months. Dropped: none in a year. Dated by model release, so a benchmark run late on
            old models shows activity in the past.
          </p>
        </section>

        {/* 4 ------------------------------------------------------------- */}
        <section className="ins-section">
          <div className="section-head">
            <h2>How far behind are open models?</h2>
            <Link href="/models" className="micro-meta-link">Filter models by weights →</Link>
          </div>
          <p className="ins-note">
            On {gapRows.length} widely reported, active benchmarks: the median of the top three
            open-weights models against the median of the top three closed ones. Open models lead
            on {openAhead} of them.
          </p>
          <div className="ins-dumbbells">
            <div className="ins-dumbbell-legend">
              <span><span className="ins-db-dot closed" /> Closed weights</span>
              <span><span className="ins-db-dot open" /> Open weights</span>
            </div>
            {gapRows.map((r) => {
              const entry = byId.get(r.benchmark_id)!
              const lo = Math.min(r.open_best, r.closed_best)
              const hi = Math.max(r.open_best, r.closed_best)
              return (
                <div key={r.benchmark_id} className="ins-db-row">
                  <Link href={entry.href} className="ins-row-label">
                    <span className="area-dot" style={{ background: areaColor(areaOf(entry.category)) }} />
                    {entry.name}
                  </Link>
                  <div className="ins-db-track">
                    <span className="ins-db-bar" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
                    <span className="ins-db-dot closed" style={{ left: `${r.closed_best * 100}%` }} title={`Closed: ${pct(r.closed_best)} (best: ${r.closed_model})`} />
                    <span className="ins-db-dot open" style={{ left: `${r.open_best * 100}%` }} title={`Open: ${pct(r.open_best)} (best: ${r.open_model})`} />
                  </div>
                  <span className="ins-row-meta">
                    {r.open_best > r.closed_best ? "open" : "closed"} +
                    {Math.abs((r.closed_best - r.open_best) * 100).toFixed(1)} pts
                  </span>
                </div>
              )
            })}
            <div className="ins-db-axis"><span /><div><span>0%</span><span>50%</span><span>100%</span></div><span /></div>
          </div>
        </section>
        {/* 5–7: Coverage Blind-Spot Matrix, Cost-Adjusted Frontier, Reproducibility Gap */}
        <InsightsNewVizSection />
      </main>
    </div>
  )
}

function Stat({ value, label, detail }: { value: string; label: string; detail: string }) {
  return (
    <div>
      <div className="corpus-stat-n">{value}</div>
      <div className="corpus-stat-l">{label}</div>
      <div className="corpus-stat-sub">{detail}</div>
    </div>
  )
}

function WatchCard({
  entry,
  top,
}: {
  entry: BenchmarkIndexEntry
  top: Array<{ model: string; developer: string | null; score: number; source: string }>
}) {
  const best = top[0]?.score ?? 1
  return (
    <Link href={entry.href} className="ins-watch-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="ins-watch-name">
            <span className="area-dot mr-2 align-middle" style={{ background: areaColor(areaOf(entry.category)) }} />
            {entry.name}
          </div>
          <div className="ins-watch-meta">
            {n(entry.modelsCount)} models · {entry.sources.length} sources
          </div>
        </div>
        <span className="hidden shrink-0 sm:block">
          <SignalSquares readings={signalReadings(entry)} />
        </span>
      </div>
      {entry.description && <p className="ins-watch-desc">{entry.description}</p>}
      <ol className="ins-watch-top">
        {top.map((t, i) => (
          <li key={i}>
            <span className="ins-watch-model">
              <LabLogo developer={t.developer} size={16} className="mr-1.5" />
              {t.model}
            </span>
            <span className="ins-watch-score">{pct(t.score)}</span>
            <span className="ins-watch-bar"><span style={{ width: `${(t.score / Math.max(best, 0.01)) * 100}%` }} /></span>
          </li>
        ))}
      </ol>
    </Link>
  )
}

// ---- helpers ---------------------------------------------------------------

function groupBy<T>(list: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const item of list) {
    const k = key(item)
    const bucket = out.get(k)
    if (bucket) bucket.push(item)
    else out.set(k, [item])
  }
  return out
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function monthRange(start: string, end: Date): string[] {
  const out: string[] = []
  let [y, m] = start.split("-").map(Number)
  const endKey = `${end.getUTCFullYear()}-${String(end.getUTCMonth() + 1).padStart(2, "0")}`
  for (;;) {
    const key = `${y}-${String(m).padStart(2, "0")}`
    out.push(key)
    if (key >= endKey) break
    m += 1
    if (m > 12) {
      m = 1
      y += 1
    }
  }
  return out
}

function monthsBefore(date: string | null, asOf: Date): number {
  if (!date) return Infinity
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`)
  return (asOf.getTime() - d.getTime()) / (1000 * 60 * 60 * 24 * 30.44)
}
