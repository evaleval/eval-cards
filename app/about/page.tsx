import Link from "next/link"
import type { Metadata } from "next"
import { ArrowRight, ExternalLink, FileText } from "lucide-react"

import { CiteSection, PAPER_URL } from "@/components/cite-section"
import { ContributeSection } from "@/components/contribute-section"
import { Navigation } from "@/components/navigation"
import { PageHeader } from "@/components/page-header"
import { ReplayIntroButton } from "@/components/replay-intro-button"
import { DOCS, TUTORIALS } from "@/lib/tutorials"

export const metadata: Metadata = {
  title: "About & help",
  description:
    "What Evaluation Cards is, the principles behind it, how to read it, and how to contribute and cite it.",
}

const quickstart = TUTORIALS.find((t) => t.slug === "quickstart")!
const stakeholderGuides = TUTORIALS.filter((t) => t.slug !== "quickstart")

const FEEDBACK_FORM_URL = "https://airtable.com/app1zVQBQ4ao1u2eT/pagEMueYiXMJy2PT1/form"
const ROADMAP_URL = "https://changemap.co/evaleval/evalcards/"
const GH_ISSUES_URL = "https://github.com/evaleval/eval-cards/issues"
const EEE_ISSUES_URL = "https://github.com/evaleval/every_eval_ever/issues"

const PRINCIPLES: Array<[string, string]> = [
  [
    "We do not impute.",
    "If a developer did not publish a score, the cell is empty. We do not estimate, infer, or cross-fill.",
  ],
  [
    "Every number cites its source.",
    "Each reported score resolves to a specific document — paper, model card, blog post — with a line reference.",
  ],
  [
    "Evaluator identity matters.",
    "First-party and third-party results are visually distinct and never silently merged. When both have reported on the same (model, benchmark) pair, both rows are kept side by side.",
  ],
  [
    "Gaps are data.",
    "Undisclosed fields appear alongside disclosed ones. Silence about a safety benchmark is itself information.",
  ],
  [
    "Aggregates resolve to evidence.",
    "Every corpus-level claim drills down to the (model, benchmark, metric-path) records that support it. No black-box scores.",
  ],
  [
    "Corrections are welcome.",
    "Each record links a correction path. Evaluation Cards is a living artifact; coverage improves as developers publish.",
  ],
]

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navigation />

      <main className="ee-page-shell">
        <PageHeader
          eyebrow="About & documentation"
          title="A reporting layer for AI evaluations"
          description={
            <>
              <strong>Evaluation Cards</strong> is a structured collection of how AI models are
              evaluated — and, just as importantly, of what is left undocumented. Built by the{" "}
              <a
                href="https://evalevalai.com/"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-[color:var(--fg)] underline underline-offset-2 hover:text-[color:var(--accent)]"
              >
                EvalEval Coalition
              </a>
              , a cross-sector community of 500+ researchers and practitioners.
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
          metaItems={[
            { value: TUTORIALS.length, label: "guides" },
            { value: DOCS.length, label: "technical docs" },
            { value: PRINCIPLES.length, label: "principles", className: "hidden sm:inline-flex" },
          ]}
        />

        {/* LEAD CONTEXT & QUICKSTART ------------------------------------- */}
        <section id="guides" className="ee-section scroll-mt-24">
          <div className="ee-about-lead-grid">
            <div className="ee-card ee-card-accent justify-between gap-4">
              <div>
                <div className="ee-card-kicker">Why this exists</div>
                <h2 className="m-0 mb-2.5 text-[18px] font-bold tracking-[-0.02em] text-[color:var(--fg)]">
                  Every published evaluation is a claim — and every absent field is a claim not made
                </h2>
                <p className="m-0 max-w-[62ch] text-[14.5px] leading-[1.68] text-[color:var(--fg-muted)]">
                  Benchmark scores are routinely reported without the context required to interpret
                  them: prompts, decoding parameters, evaluator identity, reproduction artifacts,
                  and scope of validity. Evaluation Cards composes existing evaluation
                  infrastructure into one audience-agnostic reading surface where disclosed context
                  and missing fields appear side by side.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[color:var(--border-soft)] pt-3.5 text-[12.5px] font-medium text-[color:var(--fg-muted)]">
                <a href="#principles" className="transition-colors hover:text-[color:var(--accent)]">
                  Six principles ↓
                </a>
                <a
                  href="#how-to-contribute"
                  className="transition-colors hover:text-[color:var(--accent)]"
                >
                  How to contribute ↓
                </a>
                <a
                  href="#how-to-cite"
                  className="transition-colors hover:text-[color:var(--accent)]"
                >
                  How to cite ↓
                </a>
                <a
                  href="#feedback"
                  className="transition-colors hover:text-[color:var(--accent)]"
                >
                  Feedback ↓
                </a>
              </div>
            </div>

            <Link href={`/help/${quickstart.slug}`} className="ee-quickstart-card group">
              <div>
                <div
                  className="ee-card-kicker"
                  style={{ color: "var(--accent-sky, #89D0F0)" }}
                >
                  Start here · {quickstart.audience}
                </div>
                <h2 className="m-0 mb-2 text-[22px] font-bold tracking-[-0.02em]">
                  {quickstart.title}
                </h2>
                <p className="m-0 max-w-[46ch] text-[14px] leading-[1.6] opacity-85">
                  {quickstart.blurb}
                </p>
              </div>
              <span className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.1em]">
                Start reading
                <ArrowRight
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </span>
            </Link>
          </div>
        </section>

        {/* TUTORIALS BY STAKEHOLDER --------------------------------------- */}
        <section className="ee-section">
          <div className="section-head">
            <h2>Tutorials by stakeholder</h2>
            <span className="ee-section-tag">{stakeholderGuides.length} guides</span>
          </div>
          <p className="ins-note">
            Each guide reads the same record through a different lens. Pick the one closest to how
            you&apos;ll use Evaluation Cards.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {stakeholderGuides.map((guide) => (
              <Link
                key={guide.slug}
                href={`/help/${guide.slug}`}
                className="ee-card ee-card-interactive group"
              >
                <div className="ee-card-kicker">{guide.audience}</div>
                <h3 className="m-0 mb-2 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[color:var(--fg)]">
                  {guide.title}
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[color:var(--accent)]"
                    aria-hidden
                  />
                </h3>
                <p className="m-0 text-[13.5px] leading-[1.58] text-[color:var(--fg-muted)]">
                  {guide.blurb}
                </p>
              </Link>
            ))}
          </div>
        </section>

        {/* DOCUMENTATION -------------------------------------------------- */}
        <section className="ee-section">
          <div className="section-head">
            <h2>Documentation</h2>
            <a
              href="https://changemap.co/evaleval/evalcards/"
              target="_blank"
              rel="noreferrer"
              className="micro-meta-link"
            >
              Suggest docs on roadmap →
            </a>
          </div>
          <p className="ins-note">
            Deeper, more technical references for contributing to and working with the data behind
            Evaluation Cards.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {DOCS.map((doc) => (
              <Link
                key={doc.slug}
                href={`/help/${doc.slug}`}
                className="ee-card ee-card-interactive group"
              >
                <div className="ee-card-kicker">
                  <FileText className="h-3 w-3" aria-hidden />
                  {doc.audience}
                </div>
                <h3 className="m-0 mb-2 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[color:var(--fg)]">
                  {doc.title}
                  <ArrowRight
                    className="h-3.5 w-3.5 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:translate-x-0.5 group-hover:text-[color:var(--accent)]"
                    aria-hidden
                  />
                </h3>
                <p className="m-0 text-[13.5px] leading-[1.58] text-[color:var(--fg-muted)]">
                  {doc.blurb}
                </p>
              </Link>
            ))}

            {/* External: how to contribute evaluation results to EEE */}
            <a
              href="https://evalevalai.com/every_eval_ever/"
              target="_blank"
              rel="noreferrer"
              className="ee-card ee-card-interactive group"
            >
              <div className="ee-card-kicker">
                <ExternalLink className="h-3 w-3" aria-hidden />
                External · EvalEval
              </div>
              <h3 className="m-0 mb-2 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[color:var(--fg)]">
                Add results to Every Eval Ever
                <ExternalLink
                  className="h-3.5 w-3.5 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[color:var(--accent)]"
                  aria-hidden
                />
              </h3>
              <p className="m-0 text-[13.5px] leading-[1.58] text-[color:var(--fg-muted)]">
                The Every Eval Ever contributor site explains how to add evaluation results to the
                datastore that powers Evaluation Cards.
              </p>
            </a>
          </div>
        </section>

        {/* PRINCIPLES ----------------------------------------------------- */}
        <section id="principles" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>Principles</h2>
            <span className="ee-section-tag">{PRINCIPLES.length} commitments</span>
          </div>
          <ol className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
            {PRINCIPLES.map(([heading, body], i) => (
              <li key={heading} className="ee-card">
                <div className="flex items-start gap-4">
                  <span className="mt-0.5 font-mono text-[12px] font-semibold tracking-[0.08em] text-[color:var(--accent)]">
                    0{i + 1}
                  </span>
                  <div className="min-w-0">
                    <h3 className="m-0 text-[16px] font-semibold tracking-[-0.015em] text-[color:var(--fg)]">
                      {heading}
                    </h3>
                    <p className="m-0 mt-1.5 text-[14px] leading-[1.6] text-[color:var(--fg-muted)]">
                      {body}
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* HOW TO CONTRIBUTE --------------------------------------------- */}
        <section id="how-to-contribute" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>How to contribute</h2>
            <a href="#feedback" className="micro-meta-link">
              Share feedback ↓
            </a>
          </div>
          <ContributeSection />
        </section>

        {/* FEEDBACK & ROADMAP -------------------------------------------- */}
        <section id="feedback" className="ee-section scroll-mt-24">
          <div className="section-head">
            <h2>Feedback &amp; roadmap</h2>
            <span className="ee-section-tag">Help shape Evaluation Cards</span>
          </div>
          <p className="ins-note">
            Evaluation Cards is a living research artifact, and your input directly steers where it
            goes next. Propose features on the public roadmap, send corrections via the feedback
            form, or open an issue directly on GitHub.
          </p>

          <div className="grid gap-5 md:grid-cols-2">
            {/* PUBLIC ROADMAP */}
            <article className="ee-card ee-card-accent justify-between gap-6">
              <div>
                <div className="ee-card-kicker">Public roadmap</div>
                <h3 className="m-0 mb-2 text-[17.5px] font-bold tracking-[-0.02em] text-[color:var(--fg)]">
                  Suggest &amp; upvote features
                </h3>
                <p className="m-0 max-w-[54ch] text-[14px] leading-[1.62] text-[color:var(--fg-muted)]">
                  We keep a public roadmap where you can propose new features, upvote existing
                  suggestions, and see what we&apos;re planning. If there&apos;s something you want
                  to see prioritized, this is the place to make the case.
                </p>
              </div>
              <div>
                <a href={ROADMAP_URL} target="_blank" rel="noreferrer" className="btn-ec">
                  Open the roadmap
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </a>
              </div>
            </article>

            {/* DIRECT FEEDBACK FORM */}
            <article className="ee-card justify-between gap-6">
              <div>
                <div className="ee-card-kicker">Feedback form</div>
                <h3 className="m-0 mb-2 text-[17.5px] font-bold tracking-[-0.02em] text-[color:var(--fg)]">
                  Share feedback directly
                </h3>
                <p className="m-0 max-w-[54ch] text-[14px] leading-[1.62] text-[color:var(--fg-muted)]">
                  For feature requests, edits, bug reports, or data corrections, reach us through
                  our feedback form. It only takes a moment, and every submission is read.
                </p>
              </div>
              <div>
                <a href={FEEDBACK_FORM_URL} target="_blank" rel="noreferrer" className="btn-ec">
                  Open the feedback form
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </a>
              </div>
            </article>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <a
              href={GH_ISSUES_URL}
              target="_blank"
              rel="noreferrer"
              className="ee-card ee-card-interactive group"
            >
              <div className="ee-card-kicker">
                <ExternalLink className="h-3 w-3" aria-hidden />
                GitHub · Web interface &amp; display
              </div>
              <h3 className="m-0 mb-1.5 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[color:var(--fg)]">
                Eval Cards issue tracker
                <ExternalLink
                  className="h-3.5 w-3.5 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[color:var(--accent)]"
                  aria-hidden
                />
              </h3>
              <p className="m-0 text-[13.5px] leading-[1.58] text-[color:var(--fg-muted)]">
                Report UI bugs, broken links, chart glitches, or incorrect score displays.
              </p>
            </a>

            <a
              href={EEE_ISSUES_URL}
              target="_blank"
              rel="noreferrer"
              className="ee-card ee-card-interactive group"
            >
              <div className="ee-card-kicker">
                <ExternalLink className="h-3 w-3" aria-hidden />
                GitHub · Underlying datastore &amp; schema
              </div>
              <h3 className="m-0 mb-1.5 flex items-center gap-2 text-[15.5px] font-semibold tracking-[-0.01em] text-[color:var(--fg)]">
                Every Eval Ever issue tracker
                <ExternalLink
                  className="h-3.5 w-3.5 shrink-0 text-[color:var(--fg-subtle)] transition-transform group-hover:-translate-y-0.5 group-hover:text-[color:var(--accent)]"
                  aria-hidden
                />
              </h3>
              <p className="m-0 text-[13.5px] leading-[1.58] text-[color:var(--fg-muted)]">
                Flag source-record discrepancies, missing benchmarks, or schema proposals.
              </p>
            </a>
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

        {/* CTA ROW -------------------------------------------------------- */}
        <section className="mt-12 flex flex-wrap gap-3 border-t border-[color:var(--border-soft)] pt-8">
          <Link href="/" className="btn-ec">
            Back to overview
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
          <Link href="/models" className="btn-ec outline">
            Browse models
          </Link>
          <Link href="/evals" className="btn-ec outline">
            Browse benchmarks
          </Link>
          <a href={PAPER_URL} target="_blank" rel="noreferrer" className="btn-ec outline">
            Read the paper
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </section>
      </main>
    </div>
  )
}
