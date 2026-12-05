"use client"

import { useId } from "react"

import {
  PARAM_RANGE_MARKERS,
  PARAM_RANGE_MAX_INDEX,
  PARAM_RANGE_VALUES,
  formatParamRangeLabel,
} from "@/lib/param-range"

export type ParamRangeVariant = "default" | "inline" | "promo"

interface ParamRangePickerProps {
  /** Index into PARAM_RANGE_VALUES for the lower handle (0 = "< 1B"). */
  minStep: number
  /** Index into PARAM_RANGE_VALUES for the upper handle (max = "> 1T"). */
  maxStep: number
  onMinChange: (next: number) => void
  onMaxChange: (next: number) => void
  /**
   * `default` — Variant A: bracketed range with a labelled rail and a boxed
   * mono readout, suitable for use as the headline call-out at the top of a
   * leaderboard.
   *
   * `inline` — Variant B: a single-line picker with no boxed readout, sized
   * to drop into a hairline toolbar alongside Sort and Filter pickers.
   *
   * `promo` — Variant C: warm-background framed slider with a left accent
   * rule. Use when the slider actively reframes a chart/matrix below it.
   */
  variant?: ParamRangeVariant
  /** Headline shown to the left of the slider (default & promo variants). */
  headline?: string
  /** Sub-text shown under the headline (default & promo variants). */
  subline?: string
  /** Callback to reset both handles to the open range. When provided, a
   *  Reset affordance is rendered next to the readout while the slider
   *  is constrained. */
  onReset?: () => void
  /** When defined, renders a small "Show models without known size" pill
   *  next to the readout. The toggle is independent of the slider — when
   *  off, models with no detected size are filtered out regardless of
   *  where the handles are. */
  showUnknownSize?: boolean
  onShowUnknownSizeChange?: (next: boolean) => void
  className?: string
}

/**
 * Themed dual-handle parameter-range picker: a rail whose chosen span is
 * filled in the accent colour, ringed round handles (the same mark the
 * charts use for a selected point), stop labels under the rail that can be
 * clicked to jump a handle there, and a chip that states the range in words.
 *
 * The two `<input type="range">` elements provide native dragging + arrow-key
 * a11y. The visual rail/fill/ticks/thumbs are absolutely-positioned overlays;
 * the inputs themselves are kept transparent except for their thumbs (see
 * `.param-range-input` in globals.css).
 */
export function ParamRangePicker({
  minStep,
  maxStep,
  onMinChange,
  onMaxChange,
  variant = "default",
  headline = "Parameter range",
  subline = "Narrow the matrix to comparable model sizes.",
  onReset,
  showUnknownSize,
  onShowUnknownSizeChange,
  className,
}: ParamRangePickerProps) {
  const minId = useId()
  const maxId = useId()

  const isInline = variant === "inline"
  const isPromo = variant === "promo"

  const minPercent = (minStep / PARAM_RANGE_MAX_INDEX) * 100
  const maxPercent = (maxStep / PARAM_RANGE_MAX_INDEX) * 100
  const isConstrained = minStep > 0 || maxStep < PARAM_RANGE_MAX_INDEX

  const inRange = (step: number) => step >= minStep && step <= maxStep

  // A labelled stop moves whichever handle is nearer to it.
  const jumpTo = (step: number) => {
    const toMin = Math.abs(step - minStep)
    const toMax = Math.abs(step - maxStep)
    if (toMin < toMax || (toMin === toMax && step < minStep)) onMinChange(Math.min(step, maxStep))
    else onMaxChange(Math.max(step, minStep))
  }

  const track = (
    <div className="pr-track-wrap">
      <div className="pr-rail" />
      <div
        className="pr-fill"
        style={{
          left: `${minPercent}%`,
          width: `${Math.max(maxPercent - minPercent, 0)}%`,
        }}
      />

      <div className="pr-microticks" aria-hidden>
        {PARAM_RANGE_VALUES.map((_, stepIndex) => (
          <span
            key={`pr-micro-${stepIndex}`}
            className={inRange(stepIndex) ? "on" : undefined}
            style={{ left: `${(stepIndex / PARAM_RANGE_MAX_INDEX) * 100}%` }}
          />
        ))}
      </div>

      {/* Native inputs provide a11y + drag; only their thumbs are visible
          (see .param-range-input). When both handles meet at the top of
          the scale the lower one is raised, so it can be dragged back. */}
      <input
        id={minId}
        type="range"
        min={0}
        max={PARAM_RANGE_MAX_INDEX}
        step={1}
        value={minStep}
        onChange={(event) => {
          const next = Number(event.target.value)
          onMinChange(Math.min(next, maxStep))
        }}
        className="param-range-input"
        style={{ zIndex: minStep === maxStep && minStep > PARAM_RANGE_MAX_INDEX / 2 ? 3 : 2 }}
        aria-label={`Minimum ${headline.toLowerCase()}`}
      />
      <input
        id={maxId}
        type="range"
        min={0}
        max={PARAM_RANGE_MAX_INDEX}
        step={1}
        value={maxStep}
        onChange={(event) => {
          const next = Number(event.target.value)
          onMaxChange(Math.max(next, minStep))
        }}
        className="param-range-input"
        style={{ zIndex: 2 }}
        aria-label={`Maximum ${headline.toLowerCase()}`}
      />

      <div className="pr-ticks">
        {PARAM_RANGE_MARKERS.map((marker, idx) => {
          const edge = idx === 0 ? " first" : idx === PARAM_RANGE_MARKERS.length - 1 ? " last" : ""
          return (
            <button
              key={marker.label}
              type="button"
              tabIndex={-1}
              className={`pr-tick${inRange(marker.step) ? " on" : ""}${edge}`}
              style={{ left: `${(marker.step / PARAM_RANGE_MAX_INDEX) * 100}%` }}
              onClick={() => jumpTo(marker.step)}
              title={`Move the nearer handle to ${marker.label}`}
            >
              {marker.label}
            </button>
          )
        })}
      </div>
    </div>
  )

  const unknownToggle =
    onShowUnknownSizeChange != null ? (
      <button
        type="button"
        onClick={() => onShowUnknownSizeChange(!showUnknownSize)}
        className={`pr-unknown-toggle${showUnknownSize ? " on" : ""}`}
        aria-pressed={Boolean(showUnknownSize)}
        title="Include models without a reported parameter count"
      >
        <span className="pr-unknown-toggle-box" aria-hidden>
          {showUnknownSize ? "✓" : ""}
        </span>
        Unknown size
      </button>
    ) : null

  const readout = (
    <div className="pr-readout-cell">
      <span className={`pr-readout${isConstrained ? " on" : ""}`} aria-live="polite">
        {formatParamRangeLabel(minStep, maxStep)}
        {onReset && isConstrained && (
          <button type="button" onClick={onReset} className="pr-reset" aria-label="Reset parameter range">
            ×
          </button>
        )}
      </span>
      {unknownToggle}
    </div>
  )

  if (isInline) {
    return (
      <div className={`pr-slider inline${className ? ` ${className}` : ""}`}>
        <span className="pr-label inline-label">
          <strong>{headline}</strong>
        </span>
        {track}
        {readout}
      </div>
    )
  }

  if (isPromo) {
    return (
      <div className={`pr-promo${className ? ` ${className}` : ""}`}>
        <span className="pr-label inline-label" title={subline}>
          <strong>{headline}</strong>
        </span>
        {track}
        {readout}
      </div>
    )
  }

  // Default (Variant A)
  return (
    <div className={`pr-slider${className ? ` ${className}` : ""}`}>
      <div className="pr-label">
        <strong>{headline}</strong>
        {subline}
      </div>
      {track}
      {readout}
    </div>
  )
}
