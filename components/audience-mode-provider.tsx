"use client"

import { createContext, useContext, useMemo } from "react"

type AudienceMode = "research" | "policy"

interface AudienceModeContextValue {
  mode: AudienceMode
  setMode: (mode: AudienceMode) => void
}

const AudienceModeContext = createContext<AudienceModeContextValue | null>(null)

/**
 * The app has ONE reading view. It used to offer a Summary / Researcher
 * switch; that was retired in favour of a single page that leads with an
 * at-a-glance summary and keeps the full detail beneath it.
 *
 * The provider and hook remain because many components still read `mode`
 * to choose between two renderings. Pinning it here makes every one of
 * them render the detailed branch, with no stored preference or `?mode=`
 * parameter able to bring the other back. The unused branches can be
 * deleted component by component.
 */
export function AudienceModeProvider({ children }: { children: React.ReactNode; initialMode?: AudienceMode }) {
  const value = useMemo<AudienceModeContextValue>(() => ({ mode: "research", setMode: () => {} }), [])
  return <AudienceModeContext.Provider value={value}>{children}</AudienceModeContext.Provider>
}

export function useAudienceMode() {
  const context = useContext(AudienceModeContext)

  if (!context) {
    throw new Error("useAudienceMode must be used within an AudienceModeProvider")
  }

  return context
}
