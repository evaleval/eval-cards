"use client"

import { type CSSProperties, useEffect, useMemo, useState } from "react"
import Link from "next/link"

import { EmbedButton } from "@/components/embed-button"
import { fetchGlanceCached } from "@/components/glance"
import { LabLogo } from "@/components/lab-logo"
import { areaColor, type AreaId } from "@/lib/benchmark-areas"
import type { BenchmarkField } from "@/lib/glance"
import { normalizeDeveloperName } from "@/lib/known-developers"
import { parseModelVariant, stripDeveloperPrefix } from "@/lib/model-variant-parser"
import { routeIdToPath } from "@/lib/utils"
import type { FieldPoint } from "@/lib/view-data"

export interface ModelComparisonCardItem {
  key: string
  /** Benchmark id used to fetch `/api/benchmark-field?id=...&keep=...` (null when unindexed). */
  benchmarkId?: string | null
  benchmarkName: string
  href: string
  area: AreaId
  category: string
  /** Comparable 0–1 score when available, otherwise raw numeric score. */
  score: number | null
  /** Preformatted score string for single-bar fallback or tooltips. */
  displayScore: string
  /** True when the card's primary scores are 0–1 proportions displayed as 0–100 numbers. */
  isProportionScore?: boolean
  /** Optional peer rank for this model. */
  rank?: { position: number; total: number } | null
  /** Number of rolled-up subtasks when representing a collapsed parent suite. */
  subtaskCount?: number
  /** Optional explicit `/embed/eval/histogram/...` path for this card's embed button. */
  embedPath?: string | null
  /** Preloaded field data (used for SSR/unit tests or when already cached). */
  initialField?: BenchmarkField | null
}

export interface ModelComparisonBarGridProps {
  items: ModelComparisonCardItem[]
  focalModelKey: string
  focalModelName: string
  focalDeveloper?: string | null
}

export interface ComparisonBarEntry {
  key: string
  modelName: string
  shortName: string
  developer: string | null
  score: number
  isFocal: boolean
  rank?: number | null
}

const BAR_TRACK_PX = 108

function normalizeModelKey(raw: string | null | undefined): string {
  if (!raw) return ""
  let s = raw.trim()
  try {
    s = decodeURIComponent(s)
  } catch {
    // Keep raw key if percent-encoding is malformed.
  }
  return s.toLowerCase()
}

function compactShortModelName(rawName: string, developer?: string | null): string {
  const stripped = stripDeveloperPrefix(rawName, developer)
  // Drop redundant trailing parenthetical qualifiers like "(high)" only when very long,
  // preserving concise model identity for 2-line centered bar headers.
  return stripped || rawName
}

/**
 * Select up to `maxPeers` top peer models from a benchmark's `FieldPoint[]`:
 * - Excludes the focal model (by route key or stripped name).
 * - Deduplicates variants of the same base model via `parseModelVariant`.
 * - First pass selects the highest-scoring model per distinct developer so the
 *   card showcases diverse flagship peers (Claude, Gemini, GPT, DeepSeek, etc.).
 * - Second pass fills any remaining slots with the next top distinct base models.
 */
export function selectTopPeersForBarCard(
  points: readonly FieldPoint[],
  focalModelKey: string,
  focalModelName: string,
  focalDeveloper?: string | null,
  maxPeers = 4,
): FieldPoint[] {
  if (!points.length || maxPeers <= 0) return []

  const focalKeyNorm = normalizeModelKey(focalModelKey)
  const focalNameNorm = stripDeveloperPrefix(focalModelName, focalDeveloper).toLowerCase()
  const focalBaseKey = parseModelVariant(focalModelName, focalDeveloper).baseModelKey

  const candidates = points
    .filter((p) => Number.isFinite(p.score))
    .filter((p) => {
      const pKeyNorm = normalizeModelKey(p.key)
      if (focalKeyNorm && pKeyNorm === focalKeyNorm) return false
      const pNameNorm = stripDeveloperPrefix(p.model, p.developer).toLowerCase()
      if (focalNameNorm && pNameNorm === focalNameNorm) return false
      return true
    })
    .sort((a, b) => b.score - a.score || a.rank - b.rank)

  const picked: FieldPoint[] = []
  const usedBaseKeys = new Set<string>(focalBaseKey ? [focalBaseKey] : [])
  const usedDevelopers = new Set<string>()
  const pickedKeys = new Set<string>()

  // Pass 1: top distinct model per distinct normalized developer
  for (const p of candidates) {
    if (picked.length >= maxPeers) break
    const devNorm = (normalizeDeveloperName(p.developer) || p.developer?.trim() || "").toLowerCase()
    const baseKey = parseModelVariant(p.model, p.developer).baseModelKey || p.model.toLowerCase()
    if (usedBaseKeys.has(baseKey)) continue
    if (devNorm && usedDevelopers.has(devNorm)) continue

    picked.push(p)
    pickedKeys.add(p.key)
    usedBaseKeys.add(baseKey)
    if (devNorm) usedDevelopers.add(devNorm)
  }

  // Pass 2: fill remaining slots with highest-scoring remaining distinct base models
  if (picked.length < maxPeers) {
    for (const p of candidates) {
      if (picked.length >= maxPeers) break
      if (pickedKeys.has(p.key)) continue
      const baseKey = parseModelVariant(p.model, p.developer).baseModelKey || p.model.toLowerCase()
      if (usedBaseKeys.has(baseKey)) continue

      picked.push(p)
      pickedKeys.add(p.key)
      usedBaseKeys.add(baseKey)
    }
  }

  return picked.sort((a, b) => b.score - a.score)
}

function formatBarScore(
  score: number,
  isProportion: boolean,
  fallbackDisplay?: string,
): string {
  if (!Number.isFinite(score)) return fallbackDisplay ?? "—"
  if (isProportion) {
    return (score * 100).toFixed(1)
  }
  if (fallbackDisplay) return fallbackDisplay
  if (Math.abs(score) >= 100) return score.toFixed(0)
  if (Math.abs(score) >= 10) return score.toFixed(1)
  return score.toFixed(2)
}

function ComparisonBarCard({
  item,
  focalModelKey,
  focalModelName,
  focalDeveloper,
}: {
  item: ModelComparisonCardItem
  focalModelKey: string
  focalModelName: string
  focalDeveloper?: string | null
}) {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [visible, setVisible] = useState(Boolean(item.initialField))
  const [fetchedField, setFetchedField] = useState<BenchmarkField | null>(item.initialField ?? null)

  const fieldUrl =
    !item.initialField && item.benchmarkId
      ? `/api/benchmark-field?id=${encodeURIComponent(item.benchmarkId)}&keep=${encodeURIComponent(focalModelKey)}`
      : null

  useEffect(() => {
    if (!node || visible || !fieldUrl) return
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
  }, [node, visible, fieldUrl])

  useEffect(() => {
    if (!visible || !fieldUrl) return
    let active = true
    fetchGlanceCached<BenchmarkField>(fieldUrl).then((payload) => {
      if (active) setFetchedField(payload)
    })
    return () => {
      active = false
    }
  }, [visible, fieldUrl])

  const field = item.initialField ?? fetchedField
  const areaHex = areaColor(item.area)
  const canonicalFocalDev = normalizeDeveloperName(focalDeveloper) || focalDeveloper || null
  const focalShortName = compactShortModelName(focalModelName, canonicalFocalDev)

  const { bars, isProportion, hasPeers } = useMemo(() => {
    const points = field?.points ?? []
    const focalKeyNorm = normalizeModelKey(focalModelKey)
    const focalFromField = points.find((p) => normalizeModelKey(p.key) === focalKeyNorm) ?? null
    const peers = selectTopPeersForBarCard(points, focalModelKey, focalModelName, canonicalFocalDev, 4)

    const proportionMode =
      Boolean(item.isProportionScore) ||
      (points.length > 0 && points.every((p) => p.score >= 0 && p.score <= 1.0001))

    const focalScore =
      focalFromField != null && Number.isFinite(focalFromField.score)
        ? focalFromField.score
        : item.score != null && Number.isFinite(item.score)
          ? proportionMode && item.score > 1.0001 && item.score <= 100
            ? item.score / 100
            : item.score
          : null

    const list: ComparisonBarEntry[] = []
    if (focalScore != null) {
      list.push({
        key: `focal::${focalModelKey}`,
        modelName: focalModelName,
        shortName: focalShortName,
        developer: canonicalFocalDev,
        score: focalScore,
        isFocal: true,
        rank: focalFromField?.rank ?? item.rank?.position ?? null,
      })
    }

    for (const p of peers) {
      const peerDev = normalizeDeveloperName(p.developer) || p.developer || null
      list.push({
        key: `peer::${p.key}`,
        modelName: p.model,
        shortName: compactShortModelName(p.model, peerDev),
        developer: peerDev,
        score: p.score,
        isFocal: false,
        rank: p.rank,
      })
    }

    return {
      bars: list,
      isProportion: proportionMode,
      hasPeers: peers.length > 0,
    }
  }, [
    field,
    focalModelKey,
    focalModelName,
    focalShortName,
    canonicalFocalDev,
    item.score,
    item.rank,
    item.isProportionScore,
  ])

  const maxScore = useMemo(() => {
    const scores = bars.map((b) => b.score).filter((s) => Number.isFinite(s) && s >= 0)
    if (scores.length === 0) return 1
    const hi = Math.max(...scores, 0.01)
    if (isProportion) {
      return Math.min(1, Math.max(hi * 1.12, 0.12))
    }
    return hi * 1.14
  }, [bars, isProportion])

  const effectiveRank =
    item.rank ??
    (bars[0]?.isFocal && bars[0].rank && field?.total
      ? { position: bars[0].rank, total: field.total }
      : null)

  const resolvedEmbedPath =
    item.embedPath !== undefined
      ? item.embedPath
      : item.benchmarkId
        ? `/embed/eval/histogram/${routeIdToPath(item.benchmarkId)}?model=${encodeURIComponent(routeIdToPath(focalModelKey))}`
        : null

  return (
    <article
      ref={setNode}
      className="mbar-card"
      data-comparison-card={item.key}
      style={{ ["--card-area" as string]: areaHex } as CSSProperties}
    >
      <header className="mbar-header">
        <div className="mbar-header-main">
          <Link href={item.href} prefetch={false} className="mbar-title" title={item.benchmarkName}>
            <span className="mbar-area-dot" style={{ background: areaHex }} aria-hidden />
            <span className="mbar-title-text">{item.benchmarkName}</span>
          </Link>

          {(effectiveRank || (item.subtaskCount != null && item.subtaskCount > 0)) && (
            <div className="mbar-meta">
              {effectiveRank && (
                <span className={`mbar-rank${effectiveRank.position === 1 ? " top" : ""}`}>
                  #{effectiveRank.position}/{effectiveRank.total}
                </span>
              )}
              {item.subtaskCount != null && item.subtaskCount > 0 && (
                <span className="mbar-subtasks">+{item.subtaskCount} subtasks</span>
              )}
            </div>
          )}
        </div>

        {resolvedEmbedPath && (
          <div className="mbar-embed-wrap">
            <EmbedButton
              embedPath={resolvedEmbedPath}
              label={`${item.benchmarkName} histogram`}
              defaultHeight={320}
              size="sm"
              triggerVariant="ghost"
            />
          </div>
        )}
      </header>

      <div className="mbar-body">
        <div
          className={`mbar-stage${!hasPeers ? " is-single" : ""}`}
          role="img"
          aria-label={`${item.benchmarkName}: ${focalShortName} scored ${item.displayScore}${
            hasPeers ? ` compared against ${bars.length - 1} top peer models` : ""
          }`}
        >
          {bars.length > 0 ? (
            bars.map((bar) => {
              const ratio = maxScore > 0 ? Math.max(0, Math.min(1, bar.score / maxScore)) : 0
              const barPx = bar.score > 0 ? Math.max(10, Math.round(ratio * BAR_TRACK_PX)) : 4
              const scoreLabel = formatBarScore(
                bar.score,
                isProportion,
                bar.isFocal ? item.displayScore : undefined,
              )
              const insideFocalLabel = bar.isFocal && barPx >= 28

              return (
                <div
                  key={bar.key}
                  className={`mbar-col${bar.isFocal ? " is-focal" : " is-peer"}`}
                  title={`${bar.modelName}${bar.developer ? ` (${bar.developer})` : ""} · ${
                    isProportion ? `${(bar.score * 100).toFixed(1)}%` : scoreLabel
                  }${bar.rank ? ` · #${bar.rank}` : ""}`}
                >
                  <div className="mbar-head">
                    <div className="mbar-logo-slot">
                      {bar.developer ? <LabLogo developer={bar.developer} size={15} /> : null}
                    </div>
                    <span className="mbar-model">{bar.shortName}</span>
                  </div>

                  <div className="mbar-track" style={{ height: BAR_TRACK_PX }}>
                    {!insideFocalLabel && (
                      <span className={`mbar-val${bar.isFocal ? " is-focal" : ""}`}>
                        {scoreLabel}
                      </span>
                    )}
                    <div
                      className={`mbar-fill ${bar.isFocal ? "focal" : "peer"}`}
                      style={{ height: barPx }}
                    >
                      {insideFocalLabel && (
                        <span className="mbar-val-inside">{scoreLabel}</span>
                      )}
                    </div>
                  </div>
                </div>
              )
            })
          ) : (
            <div className="mbar-empty">
              <span className="mbar-empty-score">{item.displayScore}</span>
              <span className="mbar-empty-note">No peer ranking yet</span>
            </div>
          )}
        </div>

        {!hasPeers && bars.length > 0 && (
          <div className="mbar-single-note">No comparable peer spread</div>
        )}
      </div>
    </article>
  )
}

/**
 * 4-column Small-Multiples Vertical Comparison Bar Grid for a model's Reported metrics.
 * Each card anchors the focal model on the left in its benchmark's `--area-*` category
 * color gradient alongside up to 4 top diverse peer models in cool neutral slate.
 */
export function ModelComparisonBarGrid({
  items,
  focalModelKey,
  focalModelName,
  focalDeveloper,
}: ModelComparisonBarGridProps) {
  if (items.length === 0) return null

  return (
    <div
      className="mbar-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
      data-comparison-bar-grid="true"
    >
      {items.map((item) => (
        <ComparisonBarCard
          key={item.key}
          item={item}
          focalModelKey={focalModelKey}
          focalModelName={focalModelName}
          focalDeveloper={focalDeveloper}
        />
      ))}
    </div>
  )
}
