import Link from "next/link"
import { ArrowUpRight } from "lucide-react"

import type { CollectionIndexEntry } from "@/lib/collections"

const KIND_LABELS: Record<string, string> = {
  regulatory_study: "Regulatory study",
  paper_study: "Paper",
}

const ROLE_LABELS: Record<CollectionIndexEntry["organizations"][number]["role"], string> = {
  commissioner: "Commissioned by",
  evaluator: "Evaluated by",
  funder: "Funded by",
  author: "Authors",
  publisher: "Published by",
}

function plural(count: number, noun: string): string {
  return `${count.toLocaleString("en-US")} ${noun}${count === 1 ? "" : "s"}`
}

/** Curated collections as a stacked list: each links to its overview page.
 *  A list, not a table, so nothing scrolls sideways on a narrow screen. */
export function CollectionList({ rows }: { rows: CollectionIndexEntry[] }) {
  return (
    <ul className="flex flex-col gap-3" data-collection-list>
      {rows.map((row) => {
        const kind = row.kind ? KIND_LABELS[row.kind] : undefined
        const byRole = new Map<string, string[]>()
        for (const org of row.organizations) {
          const names = byRole.get(org.role) ?? []
          names.push(org.display_name)
          byRole.set(org.role, names)
        }
        return (
          <li
            key={row.collection_id}
            className="rounded-[6px] border border-[color:var(--border-soft)] bg-[color:var(--bg-elevated,var(--background))] px-4 py-3.5 sm:px-5"
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <Link
                href={`/collections/${encodeURIComponent(row.collection_id)}`}
                className="min-w-0 break-words text-[15px] font-semibold text-[color:var(--fg)] hover:underline"
              >
                {row.display_name}
              </Link>
              {kind && (
                <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-[color:var(--fg-subtle)]">
                  {kind}
                </span>
              )}
            </div>
            {row.summary && (
              <p className="mt-1.5 max-w-[78ch] text-[13px] leading-relaxed text-[color:var(--fg-muted)]">
                {row.summary}
              </p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[color:var(--fg-muted)]">
              <span className="font-mono tabular-nums">
                {plural(row.evaluations_count, "evaluation")} · {plural(row.models_count, "model")}
              </span>
              {[...byRole.entries()].map(([role, names]) => (
                <span key={role} className="min-w-0 break-words">
                  {ROLE_LABELS[role as keyof typeof ROLE_LABELS]} {names.join(", ")}
                </span>
              ))}
              {row.url && (
                <a
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 hover:underline"
                >
                  {row.resource_label?.trim() || "source"}
                  <ArrowUpRight className="h-3 w-3" aria-hidden />
                </a>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
