"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useParams, useSearchParams } from "next/navigation"

import { InlineField } from "@/components/glance"
import { areaColor } from "@/lib/benchmark-areas"
import type { ModelGlance } from "@/lib/glance"
import { routeIdFromSegments, routeIdToPath } from "@/lib/utils"

/**
 * One benchmark's field of models as an embeddable strip, with one model
 * ringed: the same strip a model page shows on each benchmark row.
 *
 * URL shape:
 *   /embed/eval/strip/<benchmarkId>?model=<modelRouteId>
 *
 * The model route id arrives in slash form ("openai/gpt-6.2-astra").
 */
export default function EmbedEvalStrip() {
  const params = useParams()
  const searchParams = useSearchParams()
  const benchmarkId = decodeURIComponent(routeIdFromSegments(params.id))
  const modelRouteId = routeIdFromSegments(searchParams.get("model") ?? "")
  const [glance, setGlance] = useState<ModelGlance | null | undefined>(undefined)
  const [modelName, setModelName] = useState<string | null>(null)

  useEffect(() => {
    if (!modelRouteId) {
      setGlance(null)
      return
    }
    const controller = new AbortController()
    fetch(`/api/model-glance?id=${encodeURIComponent(modelRouteId)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((g: ModelGlance | null) => setGlance(g))
      .catch(() => setGlance(null))
    fetch(`/api/model-summary?id=${encodeURIComponent(modelRouteId)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((m: { model_info?: { name?: string; developer?: string } } | null) => setModelName(m?.model_info?.name ?? null))
      .catch(() => {})
    return () => controller.abort()
  }, [modelRouteId])

  const info = glance?.benchmarks.find((b) => b.id === benchmarkId) ?? null
  if (glance === undefined) {
    return <div className="kicker">Loading…</div>
  }
  if (!info) {
    return (
      <div className="font-mono" style={{ fontSize: 12, color: "var(--fg-muted)" }}>
        {modelRouteId ? "No comparable score for this model on this benchmark." : "Add ?model=<model id> to the embed URL."}
      </div>
    )
  }
  return (
    <div className="strip-embed">
      <div className="strip-embed-head">
        <Link href={info.href} target="_blank" className="name">
          <span className="area-dot" style={{ background: areaColor(info.area) }} />
          {info.name}
        </Link>
        <span className="who">
          <Link href={`/models/${routeIdToPath(modelRouteId)}`} target="_blank">
            {modelName ?? routeIdToPath(modelRouteId)}
          </Link>
          <b>{(info.score * 100).toFixed(1)}%</b>
          <span>
            #{info.rank} of {info.total}
          </span>
        </span>
      </div>
      <InlineField benchmark={info} modelKey={glance?.modelKey || modelRouteId} />
      <div className="strip-embed-foot">
        <span>0%</span>
        <span>{info.metric ?? "Score"} · every dot a model · hover to identify</span>
        <span>100%</span>
      </div>
    </div>
  )
}
