import { useEffect, useRef } from 'react'
import type { BlockAction } from './task-description-blocks'

export function DescriptionBlockList({ items, selected, choose }: {
  items: BlockAction[]
  selected?: number
  choose: (item: BlockAction) => void
}) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => active.current?.scrollIntoView({ block: 'nearest' }), [selected])

  return (
    <div className="description-block-list" role="group" aria-label="Блоки описания">
      {items.length ? items.map((item, index) => (
        <button key={item.label} type="button" ref={index === selected ? active : undefined}
          data-highlighted={index === selected || undefined}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>
          <item.icon size={16} aria-hidden="true" />
          {item.label}
        </button>
      )) : <p role="status">Блоки не найдены</p>}
    </div>
  )
}
