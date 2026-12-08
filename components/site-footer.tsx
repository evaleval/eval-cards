"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowUpRight, RotateCcw } from "lucide-react"

import { useQuickStart } from "@/components/quick-start"
import { formatSnapshotTimestamp } from "@/lib/format-snapshot-date"

interface FooterLinkItem {
  label: string
  href: string
  external?: boolean
}

interface FooterColumn {
  title: string
  links: FooterLinkItem[]
}

const EVALEVAL_HOME_URL = "https://evalevalai.com/"
const EEE_HOME_URL = "https://evalevalai.com/every_eval_ever/"
const EEE_DATASTORE_URL = "https://huggingface.co/datasets/evaleval/EEE_datastore"
const CARD_BACKEND_URL = "https://huggingface.co/datasets/evaleval/card_backend"
const PAPER_URL = "https://arxiv.org/abs/2606.09809"
const EVAL_CARDS_REPO_URL = "https://github.com/evaleval/eval-cards"
const EEE_REPO_URL = "https://github.com/evaleval/every_eval_ever"
const ROADMAP_URL = "https://changemap.co/evaleval/evalcards/"

const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Explore",
    links: [
      { label: "Overview", href: "/" },
      { label: "Models", href: "/models" },
      { label: "Benchmarks", href: "/evals" },
      { label: "Insights", href: "/insights" },
      { label: "About & Help", href: "/about" },
    ],
  },
  {
    title: "Open Data & Docs",
    links: [
      { label: "Every Eval Ever", href: EEE_HOME_URL, external: true },
      { label: "EEE Datastore", href: EEE_DATASTORE_URL, external: true },
      { label: "Signal methodology", href: "/help/how-signals-are-computed" },
      { label: "Help & guides", href: "/about#guides" },
      { label: "Research paper", href: PAPER_URL, external: true },
    ],
  },
  {
    title: "Community",
    links: [
      { label: "Feedback & roadmap", href: "/about#feedback" },
      { label: "How to contribute", href: "/about#how-to-contribute" },
      { label: "How to cite", href: "/about#how-to-cite" },
      { label: "Eval Cards GitHub", href: EVAL_CARDS_REPO_URL, external: true },
      { label: "EEE GitHub", href: EEE_REPO_URL, external: true },
    ],
  },
]

export function SiteFooter({ dataRefreshedAt }: { dataRefreshedAt?: string | null }) {
  const pathname = usePathname()
  const { open } = useQuickStart()
  const refreshedLabel = formatSnapshotTimestamp(dataRefreshedAt)

  // Embed routes (/embed/*) render their own minimal chrome for third-party iframes.
  if (pathname?.startsWith("/embed")) {
    return null
  }

  return (
    <footer className="ee-footer">
      <div className="ee-footer-inner">
        <div className="ee-footer-main">
          {/* Brand column */}
          <div className="ee-footer-brand">
            <Link href="/" className="ee-footer-lockup" aria-label="Eval Cards home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/branding/evalcards-logo-light.png"
                alt="Eval Cards"
                width={864}
                height={355}
                className="ee-footer-logo block dark:hidden"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/branding/evalcards-logo-dark.png"
                alt="Eval Cards"
                width={864}
                height={355}
                className="ee-footer-logo hidden dark:block"
              />
              <span className="ee-footer-badge">Beta</span>
            </Link>

            <p className="ee-footer-desc">
              Evaluation Cards is a public reporting layer for AI model and benchmark evaluations —
              pairing reported scores with run provenance, methodology, and the setup items each source disclosed or left undisclosed.
            </p>

            <a
              href={EVALEVAL_HOME_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ee-footer-coalition"
            >
              <span className="ee-footer-coalition-dot" aria-hidden />
              <span className="ee-footer-coalition-name">EvalEval Coalition</span>
              <span className="ee-footer-coalition-host">evalevalai.com</span>
              <ArrowUpRight className="ee-footer-ext-icon" aria-hidden />
            </a>
          </div>

          {/* Structured link columns */}
          <nav aria-label="Footer navigation" className="ee-footer-columns">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.title} className="ee-footer-col">
                <h2 className="ee-footer-col-title">{col.title}</h2>
                <ul className="ee-footer-list">
                  {col.links.map((item) => (
                    <li key={`${col.title}-${item.label}`}>
                      {item.external ? (
                        <a
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ee-footer-link"
                        >
                          <span>{item.label}</span>
                          <ArrowUpRight className="ee-footer-ext-icon" aria-hidden />
                        </a>
                      ) : (
                        <Link href={item.href} className="ee-footer-link">
                          <span>{item.label}</span>
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        {/* Compact provenance & utility bottom bar */}
        <div className="ee-footer-bottom">
          <p className="ee-footer-provenance">
            <span>Open-source evaluation reporting by the EvalEval Coalition</span>
            <span className="ee-footer-sep" aria-hidden>
              ·
            </span>
            <span>Powered by Every Eval Ever</span>
            {refreshedLabel && dataRefreshedAt && (
              <>
                <span className="ee-footer-sep" aria-hidden>
                  ·
                </span>
                <span>
                  Data refreshed{" "}
                  <time dateTime={dataRefreshedAt} title={dataRefreshedAt}>
                    {refreshedLabel}
                  </time>
                </span>
              </>
            )}
          </p>

          <div className="ee-footer-meta-links">
            <a
              href={ROADMAP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ee-footer-meta-link"
            >
              <span>Public roadmap</span>
              <ArrowUpRight className="ee-footer-ext-icon" aria-hidden />
            </a>
            <a
              href={CARD_BACKEND_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ee-footer-meta-link"
            >
              <span>Snapshot dataset</span>
              <ArrowUpRight className="ee-footer-ext-icon" aria-hidden />
            </a>
            <button
              type="button"
              onClick={open}
              className="ee-footer-meta-link ee-footer-replay-btn"
            >
              <RotateCcw className="h-3 w-3 shrink-0" aria-hidden />
              <span>Replay intro</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}
