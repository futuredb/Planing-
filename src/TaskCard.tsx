import { useRef, type HTMLAttributes, type ReactNode } from 'react'
import { AssignedFace } from './AssignedFace'
import type { Item } from './types'
import './task-card.css'

type TaskCardProps = HTMLAttributes<HTMLElement> & {
  item: Item
  onOpen: (id: string) => void
  as?: 'article' | 'li'
  titleClassName?: string
  action?: ReactNode
  footer?: ReactNode
  actionStrip?: ReactNode
  outline?: ReactNode
}

function measureTitle(text: HTMLSpanElement | null) {
  if (!text) return
  const viewport = text.parentElement!
  const observer = new ResizeObserver(() => {
    const overflow = Math.max(0, text.scrollWidth - viewport.clientWidth)
    text.style.setProperty('--title-end', `${-overflow}px`)
    text.style.setProperty('--title-duration', `${overflow / 55}s`)
  })
  observer.observe(viewport)
  observer.observe(text)
  return () => observer.disconnect()
}

export function TaskCard({
  item, onOpen, as: Root = 'article', className = '', titleClassName = '',
  action, footer, actionStrip, outline, children, ...props
}: TaskCardProps) {
  const description = item.body?.trim()
  const title = item.title || 'Без названия'
  const body = (
    <>
      {outline}
      <div className="task-card-top">
        <div className="task-title-line">
          <AssignedFace item={item} />
          <TaskTitleButton title={title} className={titleClassName} onClick={() => onOpen(item.id)} />
        </div>
        {action}
      </div>
      {description && <p className="task-preview">{description}</p>}
      {children}
      {footer && <div className="task-card-bottom">{footer}</div>}
    </>
  )
  return (
    <TaskSurface as={Root} openTask={() => onOpen(item.id)} className={`task-card ${className}`.trimEnd()} {...props}>
      {actionStrip ? <div className="task-card-body">{body}</div> : body}
      {actionStrip}
    </TaskSurface>
  )
}

const controls = 'button, a[href], input, select, textarea, label, summary, dialog, [popover], [tabindex], [draggable="true"], [contenteditable="true"], [role="menu"], [role="button"], [role="link"]'

function isCardBackground(target: EventTarget, surface: HTMLElement) {
  if (!(target instanceof Element) || !surface.contains(target)) return false
  const control = target.closest(controls)
  return !control || control === surface || !surface.contains(control)
}

export function TaskSurface({ as: Root, openTask, onClick, onPointerDownCapture, ...props }: HTMLAttributes<HTMLElement> & {
  as: 'article' | 'li' | 'tr'
  openTask: () => void
}) {
  const press = useRef<{ x: number; y: number; background: boolean } | null>(null)

  return <Root {...props}
    onPointerDownCapture={event => {
      onPointerDownCapture?.(event)
      if (event.isPrimary) press.current = {
        x: event.clientX, y: event.clientY, background: isCardBackground(event.target, event.currentTarget),
      }
    }}
    onClick={event => {
      onClick?.(event)
      const start = press.current
      press.current = null
      const surface = event.currentTarget
      if (event.defaultPrevented || event.button !== 0 || !isCardBackground(event.target, surface)) return
      if (event.detail && start && (!start.background || Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 6)) return
      const selection = window.getSelection()
      if (selection && !selection.isCollapsed && selection.rangeCount && selection.getRangeAt(0).intersectsNode(surface)) return
      // The title is the single keyboard opener and the place to return after closing.
      surface.querySelector<HTMLButtonElement>('.task-title')?.focus({ preventScroll: true })
      openTask()
    }}
  />
}

export function TaskTitleButton({ title, className = '', onClick }: { title: string; className?: string; onClick: () => void }) {
  return (
    <button type="button" className={`task-title ${className}`.trimEnd()} title={title} onClick={onClick}>
      <span className="task-title-text" ref={measureTitle}>{title}</span>
    </button>
  )
}
