import { monogramFor } from "@/lib/evaluator-logo"
import { isOfficialDeveloper } from "@/lib/known-developers"
import { labLogoSrc } from "@/lib/lab-logos"

/**
 * A developer's mark at text size: the lab's logo when one is on disk, a
 * monogram tile for other known labs, and nothing for everyone else (a
 * tile beside every individual uploader would be noise). Decorative: the
 * developer's name is always printed next to it.
 */
export function LabLogo({
  developer,
  size = 18,
  className,
}: {
  developer: string | null | undefined
  size?: number
  className?: string
}) {
  if (!developer) return null
  const src = labLogoSrc(developer)
  if (!src && !isOfficialDeveloper(developer)) return null
  return (
    <span
      className={`lab-logo${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size, fontSize: Math.max(7, size * 0.42) }}
      aria-hidden
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={Math.round(size * 0.68)} height={Math.round(size * 0.68)} loading="lazy" />
      ) : (
        monogramFor(developer)
      )}
    </span>
  )
}
