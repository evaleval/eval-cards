import type React from "react"

import { OG_PALETTE, loadBrandLockupDataUri, orgMonogramStyle } from "@/app/api/og/_shared"

/**
 * Calm, spacious Vals.ai-inspired editorial canvas (`1200x630`):
 * - Quiet top brand header (`Eval Cards` left, `eval.cards` / meta right) so the
 *   bottom 72px+ stays completely clear of X/Twitter's bottom-left overlay pill.
 * - Optically centered hero focal block with thumbnail-legible Geist typography.
 */
export function OgMinimalFrame(props: {
  footerRight?: string | null
  children: React.ReactNode
}) {
  const lockup = loadBrandLockupDataUri()
  const rightText = props.footerRight ?? "eval.cards"

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        background: OG_PALETTE.bg,
        color: OG_PALETTE.ink,
        fontFamily: "Geist, sans-serif",
        padding: "42px 64px 72px 64px",
      }}
    >
      {/* Top brand bar — clear of X's bottom-left overlay strip across desktop & mobile */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: "16px",
        }}
      >
        {lockup ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={lockup}
            width={142}
            height={58}
            alt="Eval Cards"
            style={{ objectFit: "contain" }}
          />
        ) : (
          <div style={{ fontSize: "30px", fontWeight: 700, letterSpacing: "-0.02em" }}>
            Eval Cards
          </div>
        )}

        <div
          style={{
            fontFamily: "Geist Mono, monospace",
            fontSize: "22px",
            fontWeight: 400,
            color: OG_PALETTE.muted,
            letterSpacing: "0.005em",
          }}
        >
          {rightText}
        </div>
      </div>

      {/* Main focal zone — vertically centered in the X-safe upper/middle canvas */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
        }}
      >
        {props.children}
      </div>
    </div>
  )
}

export function OgOrgMark(props: {
  name: string
  logoDataUri: string | null
  size?: number
}) {
  const size = props.size ?? 48
  const isHero = size >= 120
  const inner = Math.round(size * (isHero ? 0.62 : 0.66))
  const radius = Math.round(size * (isHero ? 0.2 : 0.22))
  if (props.logoDataUri) {
    return (
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: `${radius}px`,
          background: OG_PALETTE.surface,
          border: `1px solid ${OG_PALETTE.border}`,
          ...(isHero ? { boxShadow: "0 14px 36px rgba(20, 22, 27, 0.06)" } : {}),
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={props.logoDataUri}
          width={inner}
          height={inner}
          alt=""
          style={{ objectFit: "contain" }}
        />
      </div>
    )
  }

  const mono = orgMonogramStyle(props.name)
  return (
    <div
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: `${radius}px`,
        background: mono.bg,
        border: `1px solid ${mono.border}`,
        ...(isHero ? { boxShadow: "0 14px 36px rgba(20, 22, 27, 0.06)" } : {}),
        color: mono.ink,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "Geist Mono, monospace",
        fontSize: `${Math.round(size * 0.36)}px`,
        fontWeight: 600,
        flexShrink: 0,
      }}
    >
      {mono.letters}
    </div>
  )
}

/**
 * Borderless typographic stat pair — sized for 0.33x social-card previews.
 * Uses explicit flex-end + calibrated label paddingBottom because Satori aligns
 * `baseline` on box bottoms rather than font glyph baselines across mixed sizes.
 */
export function OgMetricPair(props: {
  value: string
  label: string
  accent?: boolean
  compact?: boolean
}) {
  const valSize = props.compact ? 42 : 48
  const lblSize = props.compact ? 24 : 27
  const baselineOffset = props.compact ? 4 : 5
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: "10px" }}>
      <span
        style={{
          fontFamily: "Geist Mono, monospace",
          fontSize: `${valSize}px`,
          lineHeight: 1,
          fontWeight: 600,
          letterSpacing: "-0.03em",
          color: props.accent ? OG_PALETTE.accent : OG_PALETTE.ink,
        }}
      >
        {props.value}
      </span>
      <span
        style={{
          fontSize: `${lblSize}px`,
          lineHeight: 1,
          paddingBottom: `${baselineOffset}px`,
          fontWeight: 400,
          color: OG_PALETTE.muted,
        }}
      >
        {props.label}
      </span>
    </div>
  )
}

/** Cerulean blue verified checkmark badge for submitter-verified evaluators. */
export function OgVerifiedCheck(props: { size?: number }) {
  const size = props.size ?? 44
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      style={{ flexShrink: 0 }}
    >
      <circle cx="12" cy="12" r="11" fill={OG_PALETTE.accent} />
      <path
        d="M7.5 12.3L10.6 15.4L16.8 9.1"
        stroke="#FFFFFF"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
