"use client"

import { useEffect } from "react"

/**
 * Inside an iframe, a link to a full site page opens in a new tab
 * instead of navigating the iframe. Runs in the capture phase on the
 * document, ahead of next/link's client-side navigation. Links to other
 * embeds, in-page anchors and modified clicks keep their default.
 */
export function EmbedLinksOpenOutside() {
  useEffect(() => {
    if (window.self === window.top) return
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element | null)?.closest?.("a[href]")
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute("download")) return
      const target = anchor.getAttribute("target")
      if (target && target !== "_self") return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname.startsWith("/embed/")) return
      if (url.pathname === window.location.pathname && url.hash) return
      event.preventDefault()
      event.stopPropagation()
      window.open(url.href, "_blank", "noopener,noreferrer")
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [])
  return null
}
