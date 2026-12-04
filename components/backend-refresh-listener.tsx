"use client"

import { useEffect, useRef } from "react"

import type { BackendManifestStatus } from "@/lib/backend-artifacts"

// On static v2 snapshots, the backend manifest only changes on a container
// redeploy. Relax polling from 30s → 15m (and throttle tab-visibility checks
// to the same cooldown) so idle browsing never hammers `/api/backend-manifest`.
const STATIC_POLL_INTERVAL_MS = 15 * 60_000
const ACTIVE_REFRESH_POLL_MS = 30_000
const INITIAL_CHECK_DELAY_MS = 60_000

async function fetchManifestStatus(signal: AbortSignal): Promise<BackendManifestStatus | null> {
  try {
    const response = await fetch("/api/backend-manifest", {
      cache: "no-store",
      signal,
    })

    if (!response.ok) {
      return null
    }

    return (await response.json()) as BackendManifestStatus
  } catch {
    return null
  }
}

export function BackendRefreshListener() {
  const initialSignatureRef = useRef<string | null>(null)
  const lastCheckAtRef = useRef<number>(0)
  const reloadingRef = useRef(false)

  useEffect(() => {
    let disposed = false
    let activeController: AbortController | null = null
    let timerId: number | null = null

    const scheduleNext = (delayMs: number) => {
      if (disposed) return
      if (timerId != null) window.clearTimeout(timerId)
      timerId = window.setTimeout(() => {
        void checkForRefresh()
      }, delayMs)
    }

    const checkForRefresh = async () => {
      if (disposed || reloadingRef.current || document.hidden) {
        return
      }

      lastCheckAtRef.current = Date.now()
      activeController?.abort()
      const controller = new AbortController()
      activeController = controller

      const status = await fetchManifestStatus(controller.signal)
      if (disposed || !status) {
        scheduleNext(STATIC_POLL_INTERVAL_MS)
        return
      }

      const currentSignature = status.currentManifestSignature
      if (!initialSignatureRef.current && currentSignature) {
        initialSignatureRef.current = currentSignature
        scheduleNext(
          status.refreshing || status.updateAvailable
            ? ACTIVE_REFRESH_POLL_MS
            : STATIC_POLL_INTERVAL_MS,
        )
        return
      }

      if (
        initialSignatureRef.current &&
        currentSignature &&
        currentSignature !== initialSignatureRef.current &&
        status.latestManifestSignature === currentSignature &&
        !status.refreshing
      ) {
        reloadingRef.current = true
        window.location.reload()
        return
      }

      scheduleNext(
        status.refreshing || status.updateAvailable
          ? ACTIVE_REFRESH_POLL_MS
          : STATIC_POLL_INTERVAL_MS,
      )
    }

    const handleVisibilityChange = () => {
      if (document.hidden) return
      if (Date.now() - lastCheckAtRef.current < STATIC_POLL_INTERVAL_MS) return
      void checkForRefresh()
    }

    // Defer the baseline check out of the initial page-load critical path.
    scheduleNext(INITIAL_CHECK_DELAY_MS)
    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      disposed = true
      activeController?.abort()
      if (timerId != null) window.clearTimeout(timerId)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [])

  return null
}
