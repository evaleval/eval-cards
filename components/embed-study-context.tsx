"use client"

// Study context strip for the /embed/eval/* pages. An embedded plot
// travels without the benchmark page around it, so the attribution and
// protocol facts that live in the page chrome are restated here, once
// per iframe. Renders only when the active summary carries a curated
// collection attachment; ordinary evals render nothing.

import type { BenchmarkEvalSummary } from "@/lib/eval-processing"
import { resolveCollectionCautionBanner } from "@/lib/collections"

export function EmbedStudyContext({
  summary,
}: {
  summary: BenchmarkEvalSummary
}) {
  const collection = summary.collection
  if (!collection?.curated) return null

  // The strip renders inside third-party pages; only link out to a real
  // web URL from the sidecar, never any other scheme.
  const resourceUrl =
    collection.url && /^https?:\/\//.test(collection.url) ? collection.url : null
  const resourceLabel = collection.resource_label?.trim() || "paper"
  const cautionCopy = resolveCollectionCautionBanner(collection, "embed")

  return (
    <div
      className="mb-3"
      style={{
        padding: "8px 12px",
        borderLeft: "2px solid var(--fg-muted)",
        background: "var(--bg-warm)",
        color: "var(--fg)",
        fontSize: 12,
        lineHeight: 1.5,
      }}
    >
      <div>
        From <span style={{ fontWeight: 600 }}>{collection.display_name}</span>
        {resourceUrl && (
          <>
            {" · "}
            <a
              href={resourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-[color:var(--accent)]"
              style={{ color: "var(--fg-muted)" }}
            >
              {resourceLabel} ↗
            </a>
          </>
        )}
      </div>
      {cautionCopy && (
        <div style={{ color: "var(--fg-muted)" }}>{cautionCopy}</div>
      )}
    </div>
  )
}
