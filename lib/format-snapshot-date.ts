const UTC_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
})

const UTC_TIME_FMT = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
})

/**
 * Format an ISO-8601 snapshot timestamp deterministically in UTC so SSR and
 * client renders always agree (e.g. "Dec 8, 2026 · 00:41 UTC"). Returns null
 * when the input is missing or unparseable.
 */
export function formatSnapshotTimestamp(iso: string | null | undefined): string | null {
  if (!iso || typeof iso !== "string") return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return `${UTC_DATE_FMT.format(date)} · ${UTC_TIME_FMT.format(date)} UTC`
}
