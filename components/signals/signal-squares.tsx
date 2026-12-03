"use client"

import { SignalTooltip } from "@/components/signals/signal-tooltip"
import type { SignalReading } from "@/lib/benchmark-index"

const LEVEL_WORD: Record<SignalReading["level"], string> = {
  full: "strong",
  partial: "partial",
  none: "weak",
  flag: "flagged",
  na: "not assessable",
}

/**
 * R · S · P · C · X as a row of squares, one per interpretive signal:
 * filled = strong, half = partial, empty = weak, red hatch = flagged,
 * grey hatch = cannot be assessed. The fill is a glance; the tooltip
 * carries the number behind it.
 */
export function SignalSquares({ readings }: { readings: SignalReading[] }) {
  return (
    <span className="sigsq-row" role="list" aria-label="Interpretive signals">
      {readings.map((reading) => (
        <SignalTooltip
          key={reading.glyph}
          content={
            <span>
              <strong className="block font-semibold">{reading.name}</strong>
              {reading.detail}
            </span>
          }
        >
          <span
            role="listitem"
            tabIndex={0}
            className={`sigsq sigsq-${reading.level}`}
            aria-label={`${reading.name}: ${LEVEL_WORD[reading.level]}. ${reading.detail}`}
          />
        </SignalTooltip>
      ))}
    </span>
  )
}

/** Column header that lines a letter up over each square. */
export function SignalSquaresHeader({ glyphs }: { glyphs: string[] }) {
  return (
    <span className="sigsq-row" aria-hidden>
      {glyphs.map((glyph) => (
        <span key={glyph} className="sigsq-letter">
          {glyph}
        </span>
      ))}
    </span>
  )
}
