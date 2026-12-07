import { useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import type { Criterion } from '../types'
import { CriterionSlider } from './DrawerScore'
import './compact-priority-picker.css'

export function CompactPriorityPicker({ button, children, criteria, scores, onScore, onOpenChange, menuRef }: {
  button: Pick<ComponentProps<'button'>, 'id' | 'className' | 'aria-label' | 'title'>
  children: ReactNode
  criteria: Criterion[]
  scores: Record<string, number>
  onScore: (id: string, value: number) => void
  onOpenChange?: (open: boolean) => void
  menuRef?: RefObject<HTMLDivElement | null>
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const localMenu = useRef<HTMLDivElement>(null)
  const menu = menuRef ?? localMenu
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (!open || !trigger.current || !menu.current) return
    const panel = menu.current
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) panel.hidePopover()
    })
    observer.observe(trigger.current)
    return () => observer.disconnect()
  }, [open, menu])

  return <>
    <button {...button} ref={trigger} type="button" popoverTarget={id} aria-controls={id} aria-expanded={open}>
      {children}
    </button>
    <div id={id} ref={menu} popover="auto" role="group" aria-label="Критерии приоритета"
      className="select-popover compact-priority-picker" onBeforeToggle={event => {
        const opening = event.newState === 'open'
        setOpen(opening)
        onOpenChange?.(opening)
      }} onToggle={event => {
        if (event.newState === 'open') event.currentTarget.querySelector('input')?.focus({ preventScroll: true })
      }} onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        const opener = trigger.current
        event.currentTarget.hidePopover()
        // Closing can reorder the cards or remount the trigger in another column.
        requestAnimationFrame(() => (opener?.isConnected ? opener : document.getElementById(button.id ?? ''))?.focus({ preventScroll: true }))
      }}>
      {open && <>
        {criteria.map(c => <CriterionSlider key={c.id} criterion={c} value={scores[c.id] ?? 0}
          onChange={value => onScore(c.id, value)} />)}
        {!criteria.length && <span className="compact-score-empty">Критерии пока не заданы.</span>}
      </>}
    </div>
  </>
}
