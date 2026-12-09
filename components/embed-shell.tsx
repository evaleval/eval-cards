"use client"

import type React from "react"
import { useSearchParams } from "next/navigation"

import { EmbedLinksOpenOutside } from "@/components/embed-links-open-outside"

export type EmbedTheme = "light" | "dark" | null

export function parseEmbedThemeParam(raw: string | null): EmbedTheme {
  const v = raw?.trim().toLowerCase()
  return v === "light" || v === "dark" ? v : null
}

export function embedThemeVars(theme: EmbedTheme): React.CSSProperties | undefined {
  if (theme === "light") {
    return {
      ["--bg" as string]: "#ffffff",
      ["--bg-surface" as string]: "#ffffff",
      ["--bg-warm" as string]: "#faf9f6",
      ["--bg-subtle" as string]: "#f5f4f1",
      ["--bg-ice" as string]: "#eaf4fa",
      ["--fg" as string]: "#1a1916",
      ["--fg-muted" as string]: "#5c5a55",
      ["--fg-subtle" as string]: "#9c9a95",
      ["--ink-active" as string]: "#111419",
      ["--border" as string]: "#d8d5ce",
      ["--border-soft" as string]: "#e8e6e1",
      ["--border-strong" as string]: "#c9c5ba",
      ["--accent" as string]: "#5bacd1",
      ["--accent-hover" as string]: "#216ba3",
      ["--accent-fg" as string]: "#ffffff",
      ["--background" as string]: "#ffffff",
      ["--foreground" as string]: "#1a1916",
      ["--card" as string]: "#ffffff",
      ["--card-foreground" as string]: "#1a1916",
      ["--popover" as string]: "#ffffff",
      ["--popover-foreground" as string]: "#1a1916",
      ["--primary" as string]: "#1a1916",
      ["--primary-foreground" as string]: "#ffffff",
      ["--secondary" as string]: "#faf9f6",
      ["--secondary-foreground" as string]: "#1a1916",
      ["--muted" as string]: "#f5f4f1",
      ["--muted-foreground" as string]: "#5c5a55",
      ["--accent-bg" as string]: "#faf9f6",
      ["--accent-foreground" as string]: "#1a1916",
      colorScheme: "light",
    }
  }
  if (theme === "dark") {
    return {
      ["--bg" as string]: "#111110",
      ["--bg-surface" as string]: "#252420",
      ["--bg-warm" as string]: "#141412",
      ["--bg-subtle" as string]: "#1a1916",
      ["--bg-ice" as string]: "#16232d",
      ["--fg" as string]: "#f0ede8",
      ["--fg-muted" as string]: "#a09d97",
      ["--fg-subtle" as string]: "#5c5a55",
      ["--ink-active" as string]: "#272d3a",
      ["--border" as string]: "#3a3833",
      ["--border-soft" as string]: "#2e2c28",
      ["--border-strong" as string]: "#484540",
      ["--accent" as string]: "#7dc3e0",
      ["--accent-hover" as string]: "#99d5f3",
      ["--accent-fg" as string]: "#111419",
      ["--background" as string]: "#111110",
      ["--foreground" as string]: "#f0ede8",
      ["--card" as string]: "#252420",
      ["--card-foreground" as string]: "#f0ede8",
      ["--popover" as string]: "#252420",
      ["--popover-foreground" as string]: "#f0ede8",
      ["--primary" as string]: "#f0ede8",
      ["--primary-foreground" as string]: "#111110",
      ["--secondary" as string]: "#141412",
      ["--secondary-foreground" as string]: "#f0ede8",
      ["--muted" as string]: "#1a1916",
      ["--muted-foreground" as string]: "#a09d97",
      ["--accent-bg" as string]: "#141412",
      ["--accent-foreground" as string]: "#f0ede8",
      colorScheme: "dark",
    }
  }
  return undefined
}

export function EmbedShell({ children }: { children: React.ReactNode }) {
  const searchParams = useSearchParams()
  const theme = parseEmbedThemeParam(searchParams.get("theme"))

  return (
    <div
      className={theme === "dark" ? "embed-shell dark" : "embed-shell"}
      data-embed-theme={theme ?? "auto"}
      style={{
        minHeight: "100dvh",
        background: "var(--bg)",
        color: "var(--fg)",
        padding: "16px",
        ...embedThemeVars(theme),
      }}
    >
      <a
        href="https://eval.cards/"
        target="_blank"
        rel="noopener noreferrer"
        className="font-mono"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          marginBottom: 12,
          color: "var(--fg)",
          textDecoration: "none",
          fontSize: 12,
          lineHeight: 1,
        }}
        title="Open Eval Cards"
        aria-label="Open Eval Cards"
      >
        {theme === "light" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="/branding/evalcards-logo-light.png"
            alt="Eval Cards"
            width={864}
            height={355}
            style={{ height: 22, width: "auto" }}
          />
        ) : theme === "dark" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src="/branding/evalcards-logo-dark.png"
            alt="Eval Cards"
            width={864}
            height={355}
            style={{ height: 22, width: "auto" }}
          />
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/branding/evalcards-logo-light.png"
              alt="Eval Cards"
              width={864}
              height={355}
              className="block dark:hidden"
              style={{ height: 22, width: "auto" }}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/branding/evalcards-logo-dark.png"
              alt="Eval Cards"
              width={864}
              height={355}
              className="hidden dark:block"
              style={{ height: 22, width: "auto" }}
            />
          </>
        )}
        <span
          className="uppercase"
          style={{
            fontSize: 9,
            letterSpacing: "0.16em",
            color: "var(--fg-subtle)",
          }}
        >
          · EvalEval
        </span>
      </a>
      <EmbedLinksOpenOutside />
      {children}
    </div>
  )
}
