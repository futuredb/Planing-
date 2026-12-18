import type { Sticker } from './reaction-catalog'

const targetSelector = '[data-reaction-target]'
type Point = Pick<MouseEvent, 'clientX' | 'clientY'>

export function startReactionCarry(
  sticker: Sticker,
  start: Point | null,
  onDrop: (itemId: string) => void,
  onCancel: (restoreFocus: boolean) => void,
) {
  const controller = new AbortController()
  const capture = { signal: controller.signal, capture: true }
  const root = document.documentElement
  const preview = document.createElement('img')
  preview.className = 'reaction-carry-preview'
  preview.src = sticker.src
  preview.alt = ''
  preview.draggable = false
  preview.hidden = true
  preview.toggleAttribute('data-emoji-repaint', Boolean(sticker.needsRepainting))
  document.body.append(preview)
  root.classList.add('reaction-carry-active')

  let point: Point | null = null
  let hovered: HTMLElement | null = null

  function highlight(target: HTMLElement | null) {
    if (target === hovered) return
    hovered?.classList.remove('item-drop-over')
    target?.classList.add('item-drop-over')
    hovered = target
  }

  function position({ clientX, clientY }: Point) {
    preview.style.transform = `translate3d(
      min(${clientX + 8}px, calc(100vw - var(--reaction-preview-size))),
      min(${clientY + 8}px, calc(100vh - var(--reaction-preview-size))), 0)`
  }

  function updateHover() {
    if (!point) return
    position(point)
    highlight(document.elementFromPoint(point.clientX, point.clientY)?.closest<HTMLElement>(targetSelector) ?? null)
  }

  function eventTarget(event: Event) {
    return event.target instanceof Element ? event.target.closest<HTMLElement>(targetSelector) : null
  }

  if (start) {
    preview.hidden = false
    position(start)
  }

  window.addEventListener('pointermove', event => {
    if (!event.isPrimary || event.pointerType === 'touch') return
    point = { clientX: event.clientX, clientY: event.clientY }
    preview.hidden = false
    updateHover()
  }, capture)
  window.addEventListener('pointerout', event => {
    if (event.pointerType === 'touch' || event.relatedTarget) return
    point = null
    preview.hidden = true
    highlight(null)
  }, capture)
  window.addEventListener('scroll', updateHover, capture)
  window.addEventListener('resize', updateHover, capture)

  // While placing a reaction, pressing a card must not start moving the card itself.
  window.addEventListener('pointerdown', event => {
    if (event.button === 0 && eventTarget(event)) event.stopPropagation()
  }, capture)
  window.addEventListener('touchstart', event => {
    if (eventTarget(event)) event.stopPropagation()
  }, { ...capture, passive: true })
  window.addEventListener('dragstart', event => {
    if (eventTarget(event)) event.preventDefault()
  }, capture)

  window.addEventListener('click', event => {
    const itemId = eventTarget(event)?.dataset.reactionTarget
    if (event.button !== 0 || !itemId) return
    if (event.detail === 0 && !(event.target as Element).closest('.task-title')) return
    event.preventDefault()
    event.stopPropagation()
    onDrop(itemId)
  }, capture)
  window.addEventListener('contextmenu', event => {
    event.preventDefault()
    event.stopPropagation()
    onCancel(false)
  }, capture)
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    onCancel(true)
  }, capture)
  window.addEventListener('blur', () => onCancel(false), { signal: controller.signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) onCancel(false)
  }, { signal: controller.signal })

  return () => {
    controller.abort()
    highlight(null)
    preview.remove()
    root.classList.remove('reaction-carry-active')
  }
}
