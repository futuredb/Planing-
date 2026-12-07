import { useId, useState, type ReactNode } from 'react'
import { Icon } from '../ui/Icon'

export function BacklogFilterMenu({ label, selection, children }: {
  label: string
  selection: string[]
  children: ReactNode
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const selected = selection.length > 0
  const description = selected ? selection.join(', ') : undefined
  return <>
    <button type="button" className="backlog-filter-control backlog-filter-trigger" data-filtered={selected || undefined}
      aria-label={`Фильтр · ${label}`} aria-description={description} aria-expanded={open} aria-controls={id} popoverTarget={id}>
      {label}{selected && <>
        <span className="backlog-filter-value" title={description}>{selection.length === 1 ? selection[0] : selection.length}</span>
        <span className="backlog-filter-count" aria-hidden="true">{selection.length}</span>
      </>}
      <Icon name="down" size={13} />
    </button>
    <div id={id} popover="auto" role="group" aria-label={`Фильтр · ${label}`} className="select-popover backlog-filter-menu"
      onToggle={event => setOpen(event.newState === 'open')}>
      {children}
    </div>
  </>
}

export function BacklogFilterOption({ checked, onChange, children }: {
  checked: boolean
  onChange: () => void
  children: ReactNode
}) {
  return <label className="backlog-filter-option">
    <input type="checkbox" checked={checked} onChange={onChange} />
    {children}
  </label>
}
