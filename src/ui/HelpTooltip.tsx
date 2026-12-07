import { Info, type LucideIcon } from 'lucide-react'
import { useId, useRef } from 'react'
import './help-tooltip.css'

export function HelpTooltip({ label, children, descriptionId, icon: Glyph = Info }: {
  label: string
  children: string
  descriptionId?: string
  icon?: LucideIcon
}) {
  const generatedId = useId()
  const id = descriptionId ?? generatedId
  const trigger = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLSpanElement>(null)

  function show() {
    if (trigger.current) tip.current?.showPopover({ source: trigger.current })
  }

  return (
    <span className="help-tooltip"
      onPointerEnter={event => { if (event.pointerType === 'mouse') show() }}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse' && !trigger.current?.matches(':focus-visible')) tip.current?.hidePopover()
      }}>
      <button ref={trigger} type="button" className="help-tooltip-button"
        aria-label={label} aria-describedby={id} popoverTarget={id}
        onFocus={event => { if (event.currentTarget.matches(':focus-visible')) show() }}
        onBlur={() => tip.current?.hidePopover()}>
        <Glyph size={15} aria-hidden="true" />
      </button>
      <span id={id} ref={tip} popover="auto" role="tooltip" className="help-tooltip-tip">{children}</span>
    </span>
  )
}
