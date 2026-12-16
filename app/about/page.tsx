import Link from "next/link"
import type { Metadata } from "next"
import { ArrowRight, ArrowUpRight, ExternalLink } from "lucide-react"

import { CiteSection, PAPER_URL } from "@/components/cite-section"
import { ContributeSection } from "@/components/contribute-section"
import { Navigation } from "@/components/navigation"
import { PageHeader } from "@/components/page-header"
import { ReplayIntroButton } from "@/components/replay-intro-button"
import { DOCS, TUTORIALS } from "@/lib/tutorials"

export const metadata: Metadata = {
  title: "About",
  description:
    "What Evaluation Cards is, how the five trust signals work, guides and documentation, and how to contribute or cite the project.",
}

const FEEDBACK_FORM_URL = "https://airtable.com/app1zVQBQ4ao1u2eT/pagEMueYiXMJy2PT1/form"
const ROADMAP_URL = "https://changemap.co/evaleval/evalcards/"
const GH_ISSUES_URL = "https://github.com/evaleval/eval-cards/issues"
const EEE_ISSUES_URL = "https://github.com/evaleval/every_eval_ever/issues"
const EEE_HOME_URL = "https://evalevalai.com/every_eval_ever/"

const SIGNALS: Array<{ glyph: string; anchor: string; name: string; summary: string }> = [
  {
    glyph: "R",
    anchor: "reproducibility",
    name: "Reproducibility",
    summary:
      "Tracks whether applicable setup items (decoding, harness version, output length, reasoning/agent settings) were disclosed.",
  },
  {
    glyph: "S",
    anchor: "saturation",
    name: "Saturation",
    summary:
      "Measures how close the top five models sit to the ceiling and to each other relative to test-set sampling noise.",
  },
  {
    glyph: "P",
    anchor: "provenance",
    name: "Provenance",
    summary:
      "Separates first-party (developer) runs from independent third-party evaluations and verified submitters.",
  },
  {
    glyph: "C",
    anchor: "completeness",
    name: "Completeness",
    summary:
      "Checks how much benchmark-card and run metadata is populated alongside the reported score.",
  },
  {
    glyph: "X",
    anchor: "comparability",
    name: "Comparability",
    summary:
      "Flags when scores for the same model and benchmark diverge across variants, settings, or reporting parties.",
  },
]

const PRINCIPLES: Array<[string, string]> = [
  [
    "No imputation.",
    "Unpublished scores stay empty. Nothing is estimated or cross-filled.",
  ],
  [
    "Every number links to its source.",
    "Each score resolves to its paper, model card, or leaderboard, plus the raw Every Eval Ever JSON record.",
  ],
  [
    "Evaluator identity stays visible.",
    "First-party and third-party runs are kept distinct. Verified submitters carry a blue checkmark.",
  ],
  [
    "Missing fields are shown.",
    "Undisclosed setup details and unrun categories appear beside what was reported.",
  ],
  [
    "Every aggregate drills down.",
    "Corpus charts, merged leaderboards, and model cards trace back to individual observations.",
  ],
  [
    "Open to corrections.",
    "Any wrong or missing number can be flagged with a source and fixed in the next snapshot.",
  ],
]

const CHANNELS: Array<{ label: string; detail: string; href: string }> = [
  {
    label: "Public roadmap",
    detail: "Propose and upvote features",
    href: ROADMAP_URL,
  },
  {
    label: "Feedback form",
    detail: "Report bugs or data corrections",
    href: FEEDBACK_FORM_URL,
  },
  {
    label: "Eval Cards on GitHub",
    detail: "Web interface and display issues",
    href: GH_ISSUES_URL,
  },
  {
    label: "Every Eval Ever on GitHub",
    detail: "Underlying datastore and schema",
    href: EEE_ISSUES_URL,
  },
]

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="ee-page-shell">
        <PageHeader
          title="About Evaluation Cards"
          description={
            <>
              <strong>Evaluation Cards</strong> (<code>eval.cards</code>) collects reported AI
              benchmark results across papers, model cards, and leaderboards, paired with the setup
              and provenance details needed to check them. Built by the{" "}
              <a
                href="https://evalevalai.com/"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-[color:var(--fg)] underline underline-offset-2 hover:text-[color:var(--accent)]"
              >
                EvalEval Coalition
              </a>
              .
            </>
          }
          actions={
            <>
              <ReplayIntroButton />
              <a href={PAPER_URL} target="_blank" rel="noreferrer" className="btn-ec outline">
                Read the paper
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
              </a>
            </>
          }
        />

        <section id="coverage" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>How we count coverage</h2>
          </div>
          <p className="max-w-[66ch] text-[14.5px] leading-[1.65] text-[color:var(--fg-muted)]">
            We count each model card once, even when it lists several releases. A benchmark and
            its splits count as one eval. Each reporting organization counts once across all
            its leaderboards. The result count includes scores from every split and setup.
          </p>
        </section>

        {/* FIVE TRUST SIGNALS --------------------------------------------- */}
        <section id="signals" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>Five trust signals</h2>
            <Link href="/help/how-signals-are-computed" className="micro-meta-link">
              Formulas &amp; methodology →
            </Link>
          </div>
          <p className="mb-5 max-w-[66ch] text-[14.5px] leading-[1.65] text-[color:var(--fg-muted)]">
            Benchmark scores are hard to interpret without knowing how a run was configured, who ran
            it, and whether the benchmark still separates models. Every benchmark and model page
            summarizes those checks as <span className="font-mono text-[13px] text-[color:var(--fg)]">R · S · P · C · X</span>.
          </p>

          <dl className="m-0 divide-y divide-[color:var(--border-soft)] border-y border-[color:var(--border-soft)]">
            {SIGNALS.map((sig) => (
              <div
                key={sig.glyph}
                id={`signal-${sig.anchor}`}
                className="grid scroll-mt-24 gap-1.5 py-3.5 sm:grid-cols-[190px_minmax(0,1fr)] sm:items-baseline sm:gap-6"
              >
                <dt className="flex items-center gap-2.5 text-[14px] font-semibold text-[color:var(--fg)]">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] border border-[color:var(--border)] bg-[color:var(--bg-warm)] font-mono text-[11px] font-semibold text-[color:var(--accent)]">
                    {sig.glyph}
                  </span>
                  {sig.name}
                </dt>
                <dd className="m-0 text-[14px] leading-[1.6] text-[color:var(--fg-muted)]">
                  {sig.summary}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* GUIDES & DOCUMENTATION ----------------------------------------- */}
        <section id="guides" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>Guides &amp; documentation</h2>
            <Link href="/help/quickstart" className="micro-meta-link">
              Start with Quickstart →
            </Link>
          </div>

          <div className="grid gap-10 md:grid-cols-2">
            {/* Guides */}
            <div>
              <h3 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
                Guides
              </h3>
              <ul className="m-0 list-none divide-y divide-[color:var(--border-soft)] border-y border-[color:var(--border-soft)] p-0">
                {TUTORIALS.map((guide) => (
                  <li key={guide.slug}>
                    <Link
                      href={`/help/${guide.slug}`}
                      className="group flex items-start justify-between gap-4 py-3.5 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold text-[color:var(--fg)] group-hover:text-[color:var(--accent)]">
                          {guide.title}
                        </div>
                        <p className="m-0 mt-1 text-[13.5px] leading-[1.55] text-[color:var(--fg-muted)]">
                          {guide.blurb}
                        </p>
                      </div>
                      <ArrowRight
                        className="mt-1 h-4 w-4 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[color:var(--accent)]"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* Technical docs */}
            <div>
              <h3 className="mb-3 font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[color:var(--fg-subtle)]">
                Technical docs
              </h3>
              <ul className="m-0 list-none divide-y divide-[color:var(--border-soft)] border-y border-[color:var(--border-soft)] p-0">
                {DOCS.map((doc) => (
                  <li key={doc.slug}>
                    {doc.externalHref ? (
                      <a
                        href={doc.externalHref}
                        target="_blank"
                        rel="noreferrer"
                        className="group flex items-start justify-between gap-4 py-3.5 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[color:var(--fg)] group-hover:text-[color:var(--accent)]">
                            {doc.title}
                          </div>
                          <p className="m-0 mt-1 text-[13.5px] leading-[1.55] text-[color:var(--fg-muted)]">
                            {doc.blurb}
                          </p>
                        </div>
                        <ExternalLink
                          className="mt-1 h-4 w-4 shrink-0 text-[color:var(--fg-subtle)] transition-colors group-hover:text-[color:var(--accent)]"
                          aria-hidden
                        />
                      </a>
                    ) : (
                      <Link
                        href={`/help/${doc.slug}`}
                        className="group flex items-start justify-between gap-4 py-3.5 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-[14.5px] font-semibold text-[color:var(--fg)] group-hover:text-[color:var(--accent)]">
                            {doc.title}
                          </div>
                          <p className="m-0 mt-1 text-[13.5px] leading-[1.55] text-[color:var(--fg-muted)]">
                            {doc.blurb}
                          </p>
                        </div>
                        <ArrowRight
                          className="mt-1 h-4 w-4 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[color:var(--accent)]"
                          aria-hidden
                        />
                      </Link>
                    )}
                  </li>
                ))}
                <li>
                  <a
                    href={EEE_HOME_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-start justify-between gap-4 py-3.5 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-[14.5px] font-semibold text-[color:var(--fg)] group-hover:text-[color:var(--accent)]">
                        Add results to Every Eval Ever
                      </div>
                      <p className="m-0 mt-1 text-[13.5px] leading-[1.55] text-[color:var(--fg-muted)]">
                        Contributor docs for the datastore that feeds Evaluation Cards.
                      </p>
                    </div>
                    <ArrowUpRight
                      className="mt-1 h-4 w-4 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[color:var(--accent)]"
                      aria-hidden
                    />
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* PRINCIPLES ----------------------------------------------------- */}
        <section id="principles" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>Principles</h2>
          </div>
          <ol className="m-0 grid list-none gap-x-10 gap-y-6 border-t border-[color:var(--border-soft)] p-0 pt-5 sm:grid-cols-2">
            {PRINCIPLES.map(([heading, body], i) => (
              <li key={heading} className="flex items-baseline gap-3.5">
                <span className="font-mono text-[11.5px] font-semibold text-[color:var(--accent)]">
                  0{i + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="m-0 text-[14.5px] font-semibold text-[color:var(--fg)]">
                    {heading}
                  </h3>
                  <p className="m-0 mt-1 text-[13.5px] leading-[1.6] text-[color:var(--fg-muted)]">
                    {body}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* HOW TO CONTRIBUTE --------------------------------------------- */}
        <section id="how-to-contribute" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>How to contribute</h2>
          </div>
          <ContributeSection />
        </section>

        {/* FEEDBACK & LINKS ---------------------------------------------- */}
        <section id="feedback" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>Feedback &amp; issue trackers</h2>
          </div>
          <div className="grid divide-y divide-[color:var(--border-soft)] border-y border-[color:var(--border-soft)] sm:grid-cols-2 sm:divide-y-0">
            {CHANNELS.map((ch, idx) => (
              <a
                key={ch.label}
                href={ch.href}
                target="_blank"
                rel="noreferrer"
                className={`group flex items-center justify-between gap-4 py-4 transition-colors sm:px-1 ${
                  idx >= 2 ? "sm:border-t sm:border-[color:var(--border-soft)]" : ""
                } ${idx % 2 === 1 ? "sm:pl-6" : "sm:pr-6"}`}
              >
                <div className="min-w-0">
                  <div className="text-[14.5px] font-semibold text-[color:var(--fg)] group-hover:text-[color:var(--accent)]">
                    {ch.label}
                  </div>
                  <div className="mt-0.5 text-[13px] text-[color:var(--fg-muted)]">
                    {ch.detail}
                  </div>
                </div>
                <ArrowUpRight
                  className="h-4 w-4 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[color:var(--accent)]"
                  aria-hidden
                />
              </a>
            ))}
          </div>
        </section>

        {/* HOW TO CITE ---------------------------------------------------- */}
        <section id="how-to-cite" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>How to cite</h2>
            <a href={PAPER_URL} target="_blank" rel="noreferrer" className="micro-meta-link">
              arXiv:2606.09809 →
            </a>
          </div>
          <CiteSection />
        </section>
      </main>
    </div>
  )
}
