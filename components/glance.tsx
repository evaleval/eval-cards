"use client"

// "At a glance" bands for a benchmark page and a model page: what the
// record says, before the reader reaches the metadata below. Each fetches
// its own small payload and renders nothing until it arrives, so a page
// with no comparable scores simply has no band.

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { LabLogo } from "@/components/lab-logo"
import { AREAS, areaColor, areaLabel, type AreaId } from "@/lib/benchmark-areas"
import { categoryLabel } from "@/lib/benchmark-tags"
import type { BenchmarkField, BenchmarkGlance, ModelGlance } from "@/lib/glance"
import { routeIdToPath } from "@/lib/utils"

const pct = (v: number) => `${(v * 100).toFixed(1)}%`
const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`

function monthLabel(value: string | null): string | null {
  if (!value) return null
  const d = new Date(`${value.slice(0, 7)}-01T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })
}

function useGlance<T>(url: string | null): T | null {
  const [data, setData] = useState<T | null>(null)
  useEffect(() => {
    setData(null)
    if (!url) return
    const controller = new AbortController()
    fetch(url, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => setData(payload as T | null))
      .catch(() => {})
    return () => controller.abort()
  }, [url])
  return data
}

// ---------------------------------------------------------------------------
// Benchmark
// ---------------------------------------------------------------------------

export function BenchmarkGlanceBand({ benchmarkId }: { benchmarkId: string | null | undefined }) {
  const g = useGlance<BenchmarkGlance>(
    benchmarkId ? `/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}` : null,
  )
  // One fetch feeds both charts: every model's score and date.
  const field = useGlance<BenchmarkField>(
    benchmarkId ? `/api/benchmark-field?id=${encodeURIComponent(benchmarkId)}` : null,
  )
  if (!benchmarkId) return null
  // A placeholder holds the band's place while it loads, so a slow first
  // request reads as loading rather than as a page with no summary.
  if (!g) return <section className="glance glance-pending" aria-busy="true" aria-label="At a glance" />
  const leader = g.top[0]
  const runnerUp = g.top[1]
  const color = areaColor(g.area)

  return (
    <section className="glance" aria-label="At a glance">
      <div className="glance-head">
        <div>
          <div className="kicker mb-2">At a glance</div>
          {leader ? (
            <h2 className="glance-finding">
              <strong>{leader.model}</strong> leads with <strong>{pct(leader.score)}</strong>
              {runnerUp && <span>, ahead of {runnerUp.model} ({pct(runnerUp.score)})</span>}.
            </h2>
          ) : (
            <h2 className="glance-finding">
              <strong>{g.modelsCount.toLocaleString()}</strong> models reported, from{" "}
              <strong>{g.sourcesCount}</strong> {g.sourcesCount === 1 ? "source" : "sources"}.
            </h2>
          )}
        </div>
        <div className="glance-chips">
          <span className="glance-chip">
            <span className="area-dot" style={{ background: color }} />
            {categoryLabel(g.category)}
          </span>
          <span className={`glance-chip ${g.activity}`}>
            {g.activity === "active" ? "In use" : g.activity === "dormant" ? "Dormant" : "Not dated"}
          </span>
          {g.saturationIndex != null && (
            <span className={`glance-chip${g.saturated ? " warn" : ""}`} title="Saturation index over the top five models; higher means they are harder to tell apart.">
              {g.saturated ? "Saturated" : "Saturation"} {Math.round(g.saturationIndex * 100)}%
            </span>
          )}
        </div>
      </div>

      {g.related.length > 1 && (
        <div className="glance-related">
          <span className="kicker">{g.relatedLabel ?? "Related"}</span>
          {g.related.slice(0, 14).map((r) =>
            r.current ? (
              <span key={r.id} className="bench-version on" aria-current="page">
                {r.label}
              </span>
            ) : (
              <Link key={r.id} href={r.href} className="bench-version" title={`${r.models.toLocaleString()} models`}>
                {r.label}
              </Link>
            ),
          )}
          {g.related.length > 14 && <span className="glance-more">+{g.related.length - 14} more</span>}
        </div>
      )}

      <div className="glance-tiles">
        <Tile value={g.modelsCount.toLocaleString()} label="Models" />
        <Tile value={String(g.sourcesCount)} label={g.sourcesCount === 1 ? "Source" : "Sources"} />
        <Tile value={monthLabel(g.newestModelDate) ?? "—"} label="Newest model" detail={g.newestModelName ?? undefined} />
        <Tile
          value={g.recordHolders > 0 ? String(g.recordHolders) : "—"}
          label="Record-holders"
          detail={g.frontier[0] ? `since ${monthLabel(g.frontier[0].month)}` : undefined}
        />
      </div>

      <div className="glance-cols">
        <div>
          <h3 className="glance-h3">
            Best score over time
            <a
              className="glance-embed"
              href={`/embed/eval/frontier/${g.embedId}`}
              target="_blank"
              rel="noreferrer"
              title="Open the embeddable frontier chart"
            >
              embed ↗
            </a>
          </h3>
          <FrontierChart field={field} color={color} />
        </div>
        <div>
          <h3 className="glance-h3">
            How models score
            <a
              className="glance-embed"
              href={`/embed/eval/distribution/${g.embedId}`}
              target="_blank"
              rel="noreferrer"
              title="Open the embeddable distribution chart"
            >
              embed ↗
            </a>
          </h3>
          <DistributionChart field={field} color={color} />
        </div>
      </div>

      {g.claims && (
        <p className="glance-claims">
          <strong>Lab vs third party:</strong>{" "}
          {g.claims.differ > 0 && (
            <>
              lab higher in {g.claims.labHigher} of {g.claims.differ} that differ (median{" "}
              {pts(g.claims.medianGap)} pts)
            </>
          )}
          {g.claims.differ > 0 && g.claims.same > 0 && " · "}
          {g.claims.same > 0 && <>{g.claims.same} republished</>}
          {" · "}
          <Link href="/insights" className="underline underline-offset-2">
            all benchmarks →
          </Link>
        </p>
      )}
    </section>
  )
}

function Tile({ value, label, detail }: { value: string; label: string; detail?: string }) {
  return (
    <div className="glance-tile">
      <div className="v">{value}</div>
      <div className="l">{label}</div>
      {detail && <div className="d" title={detail}>{detail}</div>}
    </div>
  )
}

/** Step chart of the best score so far, hoverable, with each new record
 *  marked; filled with a gradient in the benchmark's area colour. */
const dayLabel = (value: string, kind: "release" | "run" | null) =>
  `${kind === "run" ? "first run" : "released"} ${monthLabel(value) ?? value}`

/**
 * Every dated model as a dot (when it came out, what it scored), with the
 * best-score-so-far line stepped over them. The dots that set a record are
 * solid; hovering picks the nearest model, clicking opens its page.
 */
function FrontierChart({ field, color }: { field: BenchmarkField | null; color: string }) {
  const router = useRouter()
  const [hover, setHover] = useState<number | null>(null)
  const points = useMemo(() => {
    const dated = (field?.points ?? [])
      .filter((p) => p.date)
      .map((p) => ({ ...p, t: Date.parse(`${p.date}T00:00:00Z`) }))
      .filter((p) => Number.isFinite(p.t))
      .sort((a, b) => a.t - b.t || b.score - a.score)
    if (dated.length === 0) return []
    const first = dated[0].t
    const span = Math.max(1, dated[dated.length - 1].t - first)
    let best = -1
    return dated.map((p) => {
      const record = p.score > best
      if (record) best = p.score
      return { ...p, record, x: ((p.t - first) / span) * 100, y: 100 - p.score * 100 }
    })
  }, [field])
  if (!field) return <p className="glance-note">Loading…</p>
  const undated = field.points.length - points.length
  if (points.length < 2 || points[0].t === points[points.length - 1].t) {
    return (
      <p className="glance-note">
        {points.length < 2
          ? `Only ${points.length} of ${field.points.length} models here ${points.length === 1 ? "has" : "have"} a release or run date, so there is no timeline to draw.`
          : "Every dated model here shares one date, so there is no timeline to draw."}
      </p>
    )
  }

  const records = points.filter((p) => p.record)
  let line = `M ${records[0].x} ${records[0].y}`
  for (let i = 1; i < records.length; i++) line += ` H ${records[i].x} V ${records[i].y}`
  line += " H 100"
  const area = `${line} V 100 H ${records[0].x} Z`
  const latest = records[records.length - 1]
  const active = hover != null ? points[hover] : latest
  const gid = `gf-${color.replace(/[^a-z0-9]/gi, "")}`

  return (
    <div className="glance-frontier">
      <div
        className="plot"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const px = e.clientX - rect.left
          const py = e.clientY - rect.top
          let nearest = 0
          let nearestD = Infinity
          points.forEach((p, i) => {
            const d = ((p.x / 100) * rect.width - px) ** 2 + ((p.y / 100) * rect.height - py) ** 2
            if (d < nearestD) {
              nearest = i
              nearestD = d
            }
          })
          setHover(nearest)
        }}
        onClick={() => hover != null && router.push(`/models/${routeIdToPath(points[hover].key)}`)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.45" />
              <stop offset="100%" stopColor={color} stopOpacity="0.03" />
            </linearGradient>
          </defs>
          {[25, 50, 75].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} className="grid" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2="100" y1="15" y2="15" className="threshold" vectorEffect="non-scaling-stroke" />
          <path d={area} fill={`url(#${gid})`} />
          <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        {points.map((p, i) => (
          <span
            key={p.key}
            className={`dot${p.record ? " rec" : ""}${p.dateKind === "run" ? " run" : ""}${hover === i ? " on" : ""}`}
            style={{ left: `${p.x}%`, top: `${p.y}%`, ["--c" as string]: color }}
          />
        ))}
        <span className="cursor" style={{ left: `${active.x}%` }} />
        <span className="pt" style={{ left: `${active.x}%`, top: `${active.y}%`, background: color }} />
        <span className="y y100">100%</span>
        <span className="y y85">85%</span>
        <span className="y y0">0%</span>
      </div>
      <div className="axis">
        <span>{monthLabel(points[0].date)}</span>
        <span>{monthLabel(points[points.length - 1].date)}</span>
      </div>
      <p className="glance-note" aria-live="polite">
        {hover != null ? (
          <>
            <strong>{active.model}</strong>: {pct(active.score)} · {dayLabel(active.date!, active.dateKind)}
            {active.record ? " · best score at the time" : ` · #${active.rank} of ${field.total}`}
          </>
        ) : (
          <>
            {points.length.toLocaleString()} models; solid dots set a record. Best: <strong>{latest.model}</strong>,{" "}
            {pct(latest.score)}
            {undated > 0 && <> · {undated} undated not shown</>}
            {field.sampled && <> · a sample of {field.total.toLocaleString()}</>}
          </>
        )}
      </p>
    </div>
  )
}

/**
 * The spread of scores as a smoothed curve over every model, with one
 * tick per model along the baseline. Hovering picks the nearest model.
 */
function DistributionChart({ field, color }: { field: BenchmarkField | null; color: string }) {
  const router = useRouter()
  const [hover, setHover] = useState<number | null>(null)
  const density = field?.density ?? null
  const shape = useMemo(() => {
    if (!density) return null
    const span = density.hi - density.lo || 1
    const xOf = (score: number) => ((score - density.lo) / span) * 100
    const n = density.ys.length
    const curve = density.ys.map((y, i) => ({ x: (i / (n - 1)) * 100, y: 100 - y * 90 }))
    // Height of the curve above any score, for the hover marker.
    const yAt = (score: number) => {
      const pos = Math.min(n - 1, Math.max(0, ((score - density.lo) / span) * (n - 1)))
      const lo = Math.floor(pos)
      const hi = Math.min(n - 1, lo + 1)
      return 100 - (density.ys[lo] + (density.ys[hi] - density.ys[lo]) * (pos - lo)) * 90
    }
    const line = curve.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ")
    return { xOf, yAt, line, area: `${line} L 100 100 L 0 100 Z` }
  }, [density])
  const points = useMemo(() => [...(field?.points ?? [])].sort((a, b) => a.score - b.score), [field])
  if (!field) return <p className="glance-note">Loading…</p>
  if (!density || !shape) return <p className="glance-note">Too few models with a 0–100% score to chart.</p>

  const active = hover != null ? points[hover] : null
  const gid = `gd-${color.replace(/[^a-z0-9]/gi, "")}`
  return (
    <div className="glance-dist">
      <div
        className="plot"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          const x = ((e.clientX - rect.left) / rect.width) * 100
          let nearest = 0
          points.forEach((p, i) => {
            if (Math.abs(shape.xOf(p.score) - x) < Math.abs(shape.xOf(points[nearest].score) - x)) nearest = i
          })
          setHover(nearest)
        }}
        onClick={() => active && router.push(`/models/${routeIdToPath(active.key)}`)}
      >
        <span
          className="iqr"
          style={{ left: `${shape.xOf(density.q1)}%`, width: `${shape.xOf(density.q3) - shape.xOf(density.q1)}%` }}
        />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.55" />
              <stop offset="100%" stopColor={color} stopOpacity="0.04" />
            </linearGradient>
          </defs>
          <path d={shape.area} fill={`url(#${gid})`} />
          <path d={shape.line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="med" style={{ left: `${shape.xOf(density.median)}%` }}>
          <i>median {pct(density.median)}</i>
        </span>
        {points.map((p, i) => (
          <span
            key={p.key}
            className={`rug${hover === i ? " on" : ""}`}
            style={{ left: `${shape.xOf(p.score)}%`, background: color }}
          />
        ))}
        {active && (
          <>
            <span className="cursor" style={{ left: `${shape.xOf(active.score)}%` }} />
            <span
              className="pt"
              style={{ left: `${shape.xOf(active.score)}%`, top: `${shape.yAt(active.score)}%`, background: color }}
            />
          </>
        )}
      </div>
      <div className="axis">
        <span>{pct(density.lo)}</span>
        <span>{pct(density.hi)}</span>
      </div>
      <p className="glance-note" aria-live="polite">
        {active ? (
          <>
            <strong>{active.model}</strong>: {pct(active.score)} · #{active.rank} of {field.total.toLocaleString()}
          </>
        ) : (
          <>
            {field.total.toLocaleString()} models · middle half {pct(density.q1)}–{pct(density.q3)} · range{" "}
            {pct(density.min)}–{pct(density.max)}
          </>
        )}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------

export function ModelGlanceBand({ routeId, modelName }: { routeId: string | null | undefined; modelName: string }) {
  const g = useGlance<ModelGlance>(routeId ? `/api/model-glance?id=${encodeURIComponent(routeId)}` : null)
  if (!g || g.scored === 0) return null
  const areas = [...AREAS.map((a) => a.id as AreaId), "other" as AreaId]
    .map((id) => g.byArea.find((a) => a.area === id))
    .filter((a): a is ModelGlance["byArea"][number] => Boolean(a))
  const measured = g.measuredBy.labOnly + g.measuredBy.thirdPartyOnly + g.measuredBy.both

  return (
    <section className="glance" aria-label="At a glance">
      <div className="glance-head">
        <div>
          <div className="kicker mb-2">At a glance</div>
          {g.ranked > 0 ? (
            <h2 className="glance-finding">
              <strong>#1 on {g.first}</strong> of {g.ranked} benchmarks.
            </h2>
          ) : (
            <h2 className="glance-finding">
              Scored on <strong>{g.scored}</strong> {g.scored === 1 ? "benchmark" : "benchmarks"}; too few models to rank.
            </h2>
          )}
        </div>
      </div>

      <div className="glance-tiles">
        <Tile value={String(g.scored)} label="Benchmarks" />
        <Tile value={String(g.first)} label="Ranked first" />
        <Tile value={String(g.topThree)} label="Top three" />
        <Tile
          value={g.medianStanding != null ? `Top ${Math.max(1, Math.round(g.medianStanding * 100))}%` : "—"}
          label="Median standing"
        />
      </div>

      {areas.length > 0 && (
        <div>
          <h3 className="glance-h3">Where it ranks</h3>
          <p className="glance-note mb-2">One dot per benchmark. Right edge = first place.</p>
          <div className="glance-areas">
            <div className="glance-area axis">
              <span />
              <div>
                <span>last</span>
                <span>middle</span>
                <span>first</span>
              </div>
              <span />
            </div>
            {areas.map((a) => (
              <div key={a.area} className="glance-area">
                <span className="label">
                  <span className="area-dot" style={{ background: areaColor(a.area) }} />
                  {areaLabel(a.area)}
                </span>
                <div className="track">
                  {a.benchmarks.map((b, i) => (
                    <Link
                      key={b.id}
                      href={b.href}
                      className={`dot${b.rank === 1 ? " first" : ""}`}
                      style={{
                        left: `${(1 - (b.rank - 1) / Math.max(1, b.total - 1)) * 100}%`,
                        top: `${22 + ((i * 41) % 56)}%`,
                        background: areaColor(a.area),
                      }}
                      title={`${b.name}: #${b.rank} of ${b.total} (${pct(b.score)})`}
                      aria-label={`${b.name}: rank ${b.rank} of ${b.total}`}
                    />
                  ))}
                </div>
                <span className="meta">
                  {a.benchmarks.filter((b) => b.rank === 1).length}/{a.benchmarks.length} first
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {g.leads.length > 0 && (
        <div className="glance-related">
          <span className="kicker">Number one on</span>
          {g.leads.slice(0, 12).map((b) => (
            <Link key={b.id} href={b.href} className="bench-version" title={`${pct(b.score)} · first of ${b.total} models`}>
              {b.name}
            </Link>
          ))}
          {g.leads.length > 12 && <span className="glance-more">+{g.leads.length - 12} more</span>}
        </div>
      )}

      {measured > 0 && (
        <p className="glance-claims">
          <strong>Measured by:</strong> lab only {g.measuredBy.labOnly} · third party only{" "}
          {g.measuredBy.thirdPartyOnly} · both {g.measuredBy.both}
          {g.claims && g.claims.differ > 0 && (
            <> · lab higher in {g.claims.labHigher} of {g.claims.differ} that differ</>
          )}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Model charts: one chart per benchmark.
// ---------------------------------------------------------------------------

type ChartBenchmark = ModelGlance["benchmarks"][number]

/**
 * Beeswarm layout for a one-dimensional strip. The x position is the data
 * (the score); the y position carries none. Every dot starts on the centre
 * line and moves outward, alternating above and below, only as far as it
 * must to avoid a dot already placed. So a lone score sits on the line and
 * a crowded score stacks symmetrically, and height reads as "how many
 * models are here", never as a second measurement.
 *
 * Returns each point's vertical offset from the centre line, in pixels.
 */
function beeswarm(scores: readonly number[], width: number, height: number, diameter: number): number[] {
  const offsets = new Array<number>(scores.length).fill(0)
  if (width <= 0) return offsets
  const step = diameter + 1
  const maxLevel = Math.max(0, Math.floor((height / 2 - diameter / 2) / step))
  // Place in score order so neighbours are the only dots that can collide.
  const order = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b])
  const placed: Array<{ x: number; y: number }> = []
  for (const i of order) {
    const x = scores[i] * width
    let chosen = 0
    for (let level = 0; level <= maxLevel * 2; level++) {
      // 0, +1, -1, +2, -2, …
      const y = level === 0 ? 0 : (level % 2 === 1 ? 1 : -1) * Math.ceil(level / 2) * step
      chosen = y
      let clash = false
      for (let j = placed.length - 1; j >= 0; j--) {
        const dx = x - placed[j].x
        if (dx > diameter) break
        const dy = y - placed[j].y
        if (dx * dx + dy * dy < diameter * diameter) {
          clash = true
          break
        }
      }
      if (!clash) break
    }
    // Out of room: the dot overlaps on the outermost row rather than
    // leaving the strip.
    offsets[i] = chosen
    placed.push({ x, y: chosen })
  }
  return offsets
}

const DOT = 8

/**
 * The same field of models as a row-sized strip, for the model page's
 * list: every dot a model, this model ringed, hover for which is which.
 * Dots are not links here (the row itself is a button).
 */
export function InlineField({
  benchmark: b,
  modelKey,
}: {
  benchmark: Pick<ChartBenchmark, "id" | "name" | "area" | "score" | "rank" | "total" | "spread">
  modelKey: string
}) {
  const color = areaColor(b.area)
  const [node, setNode] = useState<HTMLSpanElement | null>(null)
  const [visible, setVisible] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    if (!node || visible) return
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible(true)
      },
      { rootMargin: "300px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [node, visible])
  const field = useGlance<import("@/lib/glance").BenchmarkField>(
    visible ? `/api/benchmark-field?id=${encodeURIComponent(b.id)}&keep=${encodeURIComponent(modelKey)}` : null,
  )
  const points = field?.points ?? []
  const active = hover != null ? points[hover] : null
  const s = b.spread
  // The strip's own size drives the layout, so dots never overlap at any
  // column width.
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => setSize({ w: node.clientWidth, h: node.clientHeight }))
    observer.observe(node)
    setSize({ w: node.clientWidth, h: node.clientHeight })
    return () => observer.disconnect()
  }, [node])
  const offsets = useMemo(
    () => beeswarm(points.map((p) => p.score), size.w, size.h, DOT),
    [points, size.w, size.h],
  )
  return (
    <span
      ref={setNode}
      className="mchart-plot inline"
      role="img"
      aria-label={`${b.name}: ${pct(b.score)}, rank ${b.rank} of ${b.total}`}
      onMouseLeave={() => setHover(null)}
      onMouseMove={(e) => {
        if (points.length === 0) return
        const rect = e.currentTarget.getBoundingClientRect()
        const x = e.clientX - rect.left
        const y = e.clientY - rect.top - rect.height / 2
        let nearest = 0
        let best = Infinity
        points.forEach((p, i) => {
          const d = (p.score * rect.width - x) ** 2 + ((offsets[i] ?? 0) - y) ** 2
          if (d < best) {
            best = d
            nearest = i
          }
        })
        setHover(nearest)
      }}
    >
      {[25, 50, 75].map((x) => (
        <span key={x} className="tick" style={{ left: `${x}%` }} />
      ))}
      {s && (
        <>
          <span className="band" style={{ left: `${s.q1 * 100}%`, width: `${Math.max(0.5, (s.q3 - s.q1) * 100)}%`, background: color }} />
          <span className="med" style={{ left: `${s.median * 100}%` }} />
        </>
      )}
      {points.map((p, i) =>
        p.key === modelKey ? null : (
          <span
            key={`${p.key}-${i}`}
            className={`pt${hover === i ? " on" : ""}`}
            style={{ left: `${p.score * 100}%`, top: `calc(50% + ${offsets[i] ?? 0}px)`, background: color }}
          />
        ),
      )}
      <span className="me" style={{ left: `${b.score * 100}%`, background: color }} />
      {active && (
        <span
          className="mchart-tip"
          style={{
            left: `${active.score * 100}%`,
            transform: `translate(${active.score > 0.7 ? "-100%" : active.score < 0.3 ? "0" : "-50%"}, -100%)`,
          }}
        >
          <strong>
            <LabLogo developer={active.developer} size={15} className="mr-1.5" />
            {active.model}
          </strong>
          <span>
            {pct(active.score)} · #{active.rank} of {field?.total ?? b.total}
            {active.developer ? ` · ${active.developer}` : ""}
            {active.key === modelKey ? " · this model" : ""}
          </span>
        </span>
      )}
    </span>
  )
}

const nameCache = new Map<string, Promise<string | null>>()

/**
 * The benchmark index's display name for a benchmark: tidied from slugs
 * with spellings learned across the corpus ("healthbench-professional" ->
 * "HealthBench Professional"). Null until it arrives, or when the index
 * does not list the benchmark, so callers fall back to the raw name.
 */
export function useBenchmarkDisplayName(benchmarkId: string | null | undefined): string | null {
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    setName(null)
    if (!benchmarkId) return
    let pending = nameCache.get(benchmarkId)
    if (!pending) {
      pending = fetch(`/api/benchmark-glance?id=${encodeURIComponent(benchmarkId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((g: { name?: string } | null) => g?.name ?? null)
        .catch(() => null)
      nameCache.set(benchmarkId, pending)
    }
    let live = true
    pending.then((n) => {
      if (live) setName(n)
    })
    return () => {
      live = false
    }
  }, [benchmarkId])
  return name
}
