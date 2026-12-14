"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Maximize2, XIcon } from "lucide-react"

// A panel that opens full screen for a closer look. The open panel and its
// filters live in the query string (`?panel=<id>&…`), so an expanded view can
// be linked to, and Back closes it. The page itself stays static: the query
// string is read in the browser, never on the server.

const PANEL_KEY = "panel"

interface PanelUrl {
  get(key: string): string | null
  set(key: string, value: string | null): void
}

const PanelUrlContext = createContext<PanelUrl | null>(null)

function currentParams(): URLSearchParams {
  return new URLSearchParams(typeof window === "undefined" ? "" : window.location.search)
}

function replaceParams(params: URLSearchParams) {
  const query = params.toString()
  const url = `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
  window.history.replaceState(window.history.state, "", url)
}

/**
 * A setting of the expanded view, kept in the query string while the panel
 * is open. `fallback` is left out of the URL. Outside an expanded panel it
 * is plain component state.
 */
export function usePanelParam<T extends string>(
  key: string,
  fallback: T,
  allowed?: readonly T[],
): [T, (value: T) => void] {
  const url = useContext(PanelUrlContext)
  const [value, setValue] = useState<T>(() => {
    const raw = url?.get(key)
    if (raw == null) return fallback
    if (allowed && !allowed.includes(raw as T)) return fallback
    return raw as T
  })
  const update = useCallback(
    (next: T) => {
      setValue(next)
      url?.set(key, next === fallback ? null : next)
    },
    [url, key, fallback],
  )
  return [value, update]
}

export function ExpandablePanel({
  id,
  title,
  description,
  expanded,
  children,
}: {
  /** Names the panel in the query string. */
  id: string
  title: string
  description?: ReactNode
  /** What the full-screen view shows; mounted only while it is open. */
  expanded: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  // True when opening pushed a history entry, so closing can go Back.
  const pushed = useRef(false)
  const keys = useRef(new Set<string>())

  useEffect(() => {
    const sync = () => {
      const isOpen = currentParams().get(PANEL_KEY) === id
      if (!isOpen) pushed.current = false
      setOpen(isOpen)
    }
    sync()
    window.addEventListener("popstate", sync)
    return () => window.removeEventListener("popstate", sync)
  }, [id])

  const expand = () => {
    const params = currentParams()
    params.set(PANEL_KEY, id)
    window.history.pushState(window.history.state, "", `${window.location.pathname}?${params}${window.location.hash}`)
    pushed.current = true
    setOpen(true)
  }

  const close = () => {
    if (pushed.current) {
      pushed.current = false
      window.history.back()
    } else {
      // Opened from a link: drop the panel's own parameters in place.
      const params = currentParams()
      params.delete(PANEL_KEY)
      for (const key of keys.current) params.delete(key)
      replaceParams(params)
    }
    setOpen(false)
  }

  const url = useMemo<PanelUrl>(
    () => ({
      get(key) {
        keys.current.add(key)
        return currentParams().get(key)
      },
      set(key, value) {
        keys.current.add(key)
        const params = currentParams()
        if (params.get(PANEL_KEY) !== id) return
        if (value == null) params.delete(key)
        else params.set(key, value)
        replaceParams(params)
      },
    }),
    [id],
  )

  return (
    <div className="ec-expandable">
      <div className="ec-expand-row">
        <button type="button" className="ec-pill ec-expand-btn" onClick={expand} aria-haspopup="dialog">
          <Maximize2 className="size-3.5" aria-hidden />
          Expand
        </button>
      </div>
      {children}
      <DialogPrimitive.Root open={open} onOpenChange={(next) => (next ? expand() : close())}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <DialogPrimitive.Content className="ec-panel-full">
            <div className="ec-panel-full-head">
              <div className="min-w-0">
                <DialogPrimitive.Title className="ec-panel-full-title">{title}</DialogPrimitive.Title>
                {description ? (
                  <DialogPrimitive.Description className="ins-note">{description}</DialogPrimitive.Description>
                ) : (
                  <DialogPrimitive.Description className="sr-only">{title}, expanded</DialogPrimitive.Description>
                )}
              </div>
              <DialogPrimitive.Close className="ec-pill ec-expand-btn" aria-label="Close the expanded view">
                <XIcon className="size-3.5" aria-hidden />
                Close
              </DialogPrimitive.Close>
            </div>
            <div className="ec-panel-full-body">
              <PanelUrlContext.Provider value={url}>{open ? expanded : null}</PanelUrlContext.Provider>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  )
}
