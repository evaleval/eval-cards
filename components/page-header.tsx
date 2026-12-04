import type React from "react"
import { cn } from "@/lib/utils"

export interface PageHeaderMetaItem {
  label: string
  value: string | number
  /** Optional subtle muted suffix rendered after the label (e.g. "· 420 rows"). */
  suffix?: string
  /** Optional cerulean highlight (e.g. active compare selection count). */
  accent?: boolean
  /** Optional responsive visibility class (e.g. "hidden sm:inline-flex"). */
  className?: string
}

export interface PageHeaderProps {
  /** Page headline rendered in Inter (`--font-sans`) display typography. */
  title: React.ReactNode
  /** Concise editorial deck/subtitle below the heading. */
  description?: React.ReactNode
  /** Short kicker rendered in Geist Mono (`--font-mono`) above the heading. */
  eyebrow?: React.ReactNode
  /** Show the signature EvalEval cerulean dot before the eyebrow (default: true). */
  eyebrowDot?: boolean
  /** Optional brand visual/mascot rendered neatly beside the eyebrow and title. */
  leading?: React.ReactNode
  /** Right-side tabular KPI pills. */
  metaItems?: PageHeaderMetaItem[]
  /** Optional inline action buttons rendered below the description. */
  actions?: React.ReactNode
  /** Optional custom right-side visual/panel (e.g. Overview KPI + waffle snapshot). */
  aside?: React.ReactNode
  /**
   * Density & layout variant:
   * - "default": standard top-level editorial header (Insights, About, Feedback)
   * - "compact": tighter bottom margin for directory pages with toolbars (Models, Benchmarks)
   * - "hero": two-column balanced editorial hero for Overview (/)
   */
  variant?: "default" | "compact" | "hero"
  /**
   * When rendered outside `.ee-page-shell` (e.g. /survey), wraps the header
   * inside its own max-w-[96rem] aligned band.
   */
  standalone?: boolean
  /** Legacy prop preserved for backward compatibility. */
  size?: "default" | "wide"
  /** Optional right-side controls rendered above metaItems (e.g. view switcher). */
  children?: React.ReactNode
  className?: string
}

export function PageHeader({
  title,
  description,
  eyebrow,
  eyebrowDot = true,
  leading,
  metaItems = [],
  actions,
  aside,
  variant = "default",
  standalone = false,
  children,
  className,
}: PageHeaderProps) {
  const hasAside = Boolean(aside || children || metaItems.length > 0)

  const titleBlock = (
    <>
      {eyebrow && (
        <div className="ee-page-eyebrow">
          {eyebrowDot && <span className="ee-page-eyebrow-dot" aria-hidden />}
          <span>{eyebrow}</span>
        </div>
      )}
      <h1 className="ee-page-h1">{title}</h1>
    </>
  )

  const headerNode = (
    <header
      className={cn(
        "ee-page-head",
        variant === "compact" && "ee-page-head--compact",
        variant === "hero" && "ee-page-head--hero",
        !hasAside && variant !== "hero" && "is-single-col",
        className,
      )}
    >
      <div className="ee-page-head-main">
        {leading ? (
          <div className="ee-page-head-lockup">
            <div className="ee-page-head-leading">{leading}</div>
            <div className="ee-page-head-titles">{titleBlock}</div>
          </div>
        ) : (
          titleBlock
        )}
        {description && <p className="ee-page-lede">{description}</p>}
        {actions && <div className="ee-page-actions">{actions}</div>}
      </div>

      {hasAside && (
        <div className="ee-page-head-aside">
          {aside}
          {children && <div className="ee-page-aside-controls">{children}</div>}
          {metaItems.length > 0 && (
            <div className="ee-page-kpis">
              {metaItems.map((item) => (
                <span
                  key={`${item.label}-${item.value}`}
                  className={cn("ee-stat-pill", item.accent && "is-accent", item.className)}
                >
                  <strong>
                    {typeof item.value === "number"
                      ? item.value.toLocaleString("en-US")
                      : item.value}
                  </strong>
                  <span>{item.label}</span>
                  {item.suffix && <span className="ee-stat-pill-suffix">{item.suffix}</span>}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </header>
  )

  if (!standalone) return headerNode

  return (
    <div className="ee-page-head-standalone">
      <div className="ee-page-head-standalone-inner">{headerNode}</div>
    </div>
  )
}
