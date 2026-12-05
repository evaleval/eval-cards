import type { Metadata } from "next"

import { EvaluatorIndexProvider } from "@/components/org-metadata-provider"
import { getEvaluatorNameIndex } from "@/lib/data-backend"
import { getEvalMetadataById } from "@/lib/view-data"
import { routeIdFromSegments, routeIdToPath } from "@/lib/utils"

/**
 * Server-side metadata for the eval/benchmark detail page. Mirrors
 * app/models/[...id]/layout.tsx — the page itself is a client
 * component, so this sibling owns the OpenGraph payload so unfurls
 * surface the specific benchmark's name + per-benchmark thumbnail
 * (rendered by /api/og/evals/<id>).
 *
 * Uses the lightweight `getEvalMetadataById` query (reads only identity +
 * count from `merged_evals_view` / `evals_view`) so SSR never scans
 * `eval_results_view` or loads eval matrices just for `<title>`/OG tags.
 */
export async function generateMetadata(props: {
  params: Promise<{ id: string | string[] }>
}): Promise<Metadata> {
  const { id } = await props.params
  const routeId = routeIdFromSegments(id)
  let evalName = "Benchmark"
  let category: string | null = null
  let modelsCount: number | null = null

  try {
    const meta = await getEvalMetadataById(routeId)
    if (meta) {
      evalName = meta.name ?? evalName
      category = meta.category ?? null
      modelsCount = meta.modelsCount ?? null
    }
  } catch {
    // Fall through to generic copy.
  }

  const idSlug = routeIdToPath(routeId)
  const title = category ? `${evalName} — ${category}` : evalName
  const description = modelsCount
    ? `${evalName} — ${modelsCount.toLocaleString("en-US")} models evaluated, with reproducibility, saturation, provenance, completeness, and comparability signals computed over every result.`
    : `${evalName} — reported model–benchmark results on Evaluation Cards.`
  const imageUrl = `/api/og/evals/${idSlug}`

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
      images: [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: `${evalName} — Evaluation Cards`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [imageUrl],
    },
  }
}

/**
 * The benchmark page names the orgs that reported each result and links
 * them to their evaluator pages, so this segment (and only this one)
 * carries the index those links are checked against. Cached per process,
 * so it is one small query rather than one per request.
 */
export default async function EvalDetailLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const evaluatorNames = await getEvaluatorNameIndex().catch(() => [] as string[])
  return <EvaluatorIndexProvider names={evaluatorNames}>{children}</EvaluatorIndexProvider>
}
