import { useState } from 'react'
import type { Item } from './types'

export function useAssigneeFilters() {
  const [selected, setSelected] = useState<Set<string | null>>(() => new Set())

  function toggle(id: string | null) {
    setSelected(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return {
    selected,
    toggle,
    reset: () => setSelected(new Set()),
    matches: (item: Pick<Item, 'assigneeId'>) => !selected.size || selected.has(item.assigneeId ?? null),
  }
}
