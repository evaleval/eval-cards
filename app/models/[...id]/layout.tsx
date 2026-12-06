import type { Metadata } from "next"

import { getModelMetadataById } from "@/lib/view-data"
import { routeIdFromSegments, routeIdToPath } from "@/lib/utils"

/**
 * Server-side metadata for the model detail page. The page itself is a
 * client component so it can't export `generateMetadata` directly; this
 * sibling layout owns the OpenGraph payload so social/chat unfurls
 * carry the model's name + a per-model thumbnail (rendered by
 * /api/og/models/<id>) instead of the site-wide card.
 *
 * Uses the lightweight `getModelMetadataById` query (reads only name +
 * developer from `models_view`) so SSR never runs the full 54-column
 * `eval_results_view` join just to populate `<title>`/OG tags.
 */
export async function generateMetadata(props: {
  params: Promise<{ id: string | string[] }>
}): Promise<Metadata> {
  const { id } = await props.params
  const routeId = routeIdFromSegments(id)
  let modelName = "Model"
  let developer: string | null = null

  try {
    const meta = await getModelMetadataById(routeId)
    if (meta) {
      modelName = meta.name ?? modelName
      developer = meta.developer ?? null
    }
  } catch {
    // Fall through to generic copy.
  }

  const idSlug = routeIdToPath(routeId)
  const title = developer ? `${modelName} — ${developer}` : modelName
  const description = developer
    ? `${modelName} (${developer}) — reported benchmark results across capability areas with reproducibility, saturation, provenance, completeness, and comparability signals.`
    : `${modelName} — every reported model–benchmark result on Evaluation Cards.`
  const imageUrl = `/api/og/models/${idSlug}`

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
          alt: `${modelName} — Evaluation Cards`,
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

export default function ModelDetailLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children
}
