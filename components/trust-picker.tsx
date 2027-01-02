"use client"

import type { ReactNode } from "react"
import * as Tabs from "@radix-ui/react-tabs"

export interface TrustItem {
  id: string
  name: string
  mark: ReactNode
  /** The one figure shown in the list. */
  stat: ReactNode
  detail: ReactNode
}

/** A list of measures; the selected one's detail shows beside it. Every detail
 *  is in the page from the start, so switching needs no request. */
export function TrustPicker({ items, initial }: { items: TrustItem[]; initial: string }) {
  return (
    <Tabs.Root
      orientation="vertical"
      defaultValue={initial}
      className="hp-card tp"
    >
      <Tabs.List className="tp-list" aria-label="Ways to judge a score">
        {items.map((item) => (
          <Tabs.Trigger key={item.id} value={item.id} className="tp-item">
            {item.mark}
            <span>{item.name}</span>
            <strong>{item.stat}</strong>
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {items.map((item) => (
        <Tabs.Content key={item.id} value={item.id} forceMount className="tp-detail">
          {item.detail}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  )
}
