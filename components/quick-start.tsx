"use client"

import { createContext, useContext, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Boxes,
  FlaskConical,
  Layers,
  MessageSquare,
  ShieldQuestion,
} from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

interface QuickStartContextValue {
  /** Open the welcome tour (used by the footer + Help page "replay" links). */
  open: () => void
}

const QuickStartContext = createContext<QuickStartContextValue | null>(null)

interface Slide {
  icon: React.ComponentType<{ className?: string }>
  kicker: string
  title: string
  body: string
  /** Optional in-slide call-to-action link (e.g. the Beta feedback slide). */
  link?: { href: string; label: string }
}

const SLIDES: Slide[] = [
  {
    icon: BookOpen,
    kicker: "Welcome",
    title: "What this is",
    body: "Evaluation Cards collects how AI models have been tested across benchmarks. A single score rarely tells you much on its own, so we pair each leaderboard with its sources, run setup, benchmark metadata, and five interpretive signals.",
  },
  {
    icon: BarChart3,
    kicker: "Signals · R · S · P · C · X",
    title: "Five signals we check",
    body: "Every benchmark carries five color-coded signals — Reproducibility (R), Saturation (S), Provenance (P), Completeness (C), and Comparability (X) — showing whether a run can be reproduced, whether top models still separate, who reported it, how well it's documented, and whether sources agree.",
  },
  {
    icon: Layers,
    kicker: "Reader modes",
    title: "Research & Policy views",
    body: "Switch between Research and Policy modes in the reader banner on detail pages. Research surfaces full run configurations, protocol axes, and missing items; Policy highlights concise summaries and trustworthiness cues over the exact same data.",
  },
  {
    icon: Boxes,
    kicker: "Models",
    title: "The Models directory",
    body: "Browse every indexed model with its capability coverage across all seven evaluation areas, independent verification mix, and reproducibility disclosure. Filter by weights or parameter size, and pin up to four models to compare side by side.",
  },
  {
    icon: FlaskConical,
    kicker: "Benchmarks",
    title: "The Benchmarks directory",
    body: "Every benchmark sits on one row with its reporting sources combined onto a single leaderboard. Filter by capability area, source, or interaction style, and inspect multi-metric or multi-source breakdowns on any benchmark page.",
  },
  {
    icon: ShieldQuestion,
    kicker: "How we handle gaps",
    title: "We don't fill in the blanks",
    body: "If a setup parameter, weights verdict, or safety evaluation was not reported, we show the gap directly rather than guessing or estimating.",
  },
  {
    icon: MessageSquare,
    kicker: "Beta",
    title: "Tell us what you think",
    body: "Evaluation Cards is actively evolving. Found a bug, spotted a data issue, or want a new view? Reach the feedback form from any page via Feedback in the top bar.",
    link: { href: "/feedback", label: "Send feedback" },
  },
]

/**
 * Provides manual access to the Quick Start guide via `useQuickStart().open()`
 * (footer and Help page triggers). Deliberately does NOT auto-open a blocking
 * modal on first visit so visitors land directly on the data.
 */
export function QuickStartProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)

  const value = useMemo<QuickStartContextValue>(() => ({ open: () => setOpen(true) }), [])

  return (
    <QuickStartContext.Provider value={value}>
      {children}
      <QuickStartDialog open={open} onOpenChange={setOpen} />
    </QuickStartContext.Provider>
  )
}

export function useQuickStart(): QuickStartContextValue {
  const context = useContext(QuickStartContext)
  if (!context) {
    throw new Error("useQuickStart must be used within a QuickStartProvider")
  }
  return context
}

function QuickStartDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
}) {
  const [step, setStep] = useState(0)

  // Reset to the first slide whenever the dialog is (re)opened.
  useEffect(() => {
    if (open) setStep(0)
  }, [open])

  const slide = SLIDES[step]
  const Icon = slide.icon
  const isLast = step === SLIDES.length - 1

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-[480px]">
        <div className="p-7">
          <div className="mb-5 flex h-11 w-11 items-center justify-center border border-[color:var(--border-soft)] bg-[color:var(--bg-ice)]">
            <Icon className="h-5 w-5 text-[color:var(--accent)]" />
          </div>
          <div className="kicker mb-2">{slide.kicker}</div>
          <DialogTitle className="text-[22px] font-semibold tracking-[-0.01em] text-[color:var(--fg)]">
            {slide.title}
          </DialogTitle>
          <DialogDescription className="mt-2.5 text-[15px] leading-[1.65] text-[color:var(--fg-muted)]">
            {slide.body}
          </DialogDescription>

          {slide.link && (
            <div className="mt-5">
              <Link
                href={slide.link.href}
                className="btn-ec"
                onClick={() => onOpenChange(false)}
              >
                {slide.link.label}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          )}

          {isLast && (
            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link href="/models" className="btn-ec" onClick={() => onOpenChange(false)}>
                Explore models
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
              <Link href="/evals" className="btn-ec outline" onClick={() => onOpenChange(false)}>
                Explore benchmarks
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </div>
          )}
        </div>

        {/* Footer: progress dots + navigation */}
        <div className="flex items-center justify-between border-t border-[color:var(--border-soft)] px-7 py-4">
          <div className="flex items-center gap-1.5" aria-hidden>
            {SLIDES.map((_, i) => (
              <span
                key={i}
                className={cn(
                  "h-1.5 w-1.5 rounded-full transition-colors",
                  i === step ? "bg-[color:var(--accent)]" : "bg-[color:var(--border-strong)]",
                )}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 ? (
              <button
                type="button"
                className="btn-ec ghost"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                Back
              </button>
            ) : (
              <button type="button" className="btn-ec ghost" onClick={() => onOpenChange(false)}>
                Close
              </button>
            )}

            {isLast ? (
              <Link href="/about#guides" className="btn-ec" onClick={() => onOpenChange(false)}>
                Open the full guide
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            ) : (
              <button
                type="button"
                className="btn-ec"
                onClick={() => setStep((s) => Math.min(SLIDES.length - 1, s + 1))}
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
