import Link from "next/link"
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { ArrowLeft } from "lucide-react"

import { Navigation } from "@/components/navigation"
import { CollectionOverview } from "@/components/collection-overview"
import { getCollectionOverviewData } from "@/lib/data-backend"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const decoded = decodeURIComponent(id)
  const data = await getCollectionOverviewData(decoded).catch(() => null)
  if (!data) {
    return { title: "Study Not Found | EvalCards" }
  }
  return {
    title: `${data.display_name} | Study Overview | EvalCards`,
    description:
      data.caution_banner ??
      `Curated evaluation study overview for ${data.display_name}.`,
  }
}

export default async function CollectionOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const decoded = decodeURIComponent(id)
  const data = await getCollectionOverviewData(decoded)
  if (!data) {
    notFound()
  }

  return (
    <div className="min-h-screen bg-background">
      <Navigation />
      <main className="ec-page">
        <Link
          href="/evals"
          className="ec-crumb mb-6 inline-flex items-center gap-1.5"
        >
          <ArrowLeft className="h-3 w-3" />
          Evals
        </Link>
        <CollectionOverview data={data} />
      </main>
    </div>
  )
}
