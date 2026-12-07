import { endStickerDrag } from './stickers'

const holdMs = 320
const scrollSlop = 8

export function startReactionTouchDrag(
  touch: Touch,
  source: HTMLButtonElement,
  onLift: () => void,
  onDrop: (itemId: string) => void,
  onFinish: () => void,
) {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const preview = source.querySelector('img')!.cloneNode() as HTMLImageElement
  preview.className = 'reaction-touch-preview'
  preview.loading = 'eager'
  let target: HTMLElement | null = null
  let moved = false
  let x = touch.clientX
  let y = touch.clientY

  function position() {
    preview.style.transform = `translate3d(${x}px, ${y}px, 0)`
    moved ||= Math.hypot(x - touch.clientX, y - touch.clientY) > scrollSlop
    const next = (moved && document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-reaction-target]')) || null
    if (next === target) return
    target?.classList.remove('item-drop-over')
    next?.classList.add('item-drop-over')
    target = next
  }

  const timer = window.setTimeout(() => {
    if (!source.isConnected) return finish()
    onLift()
    source.setAttribute('data-touch-dragging', '')
    document.documentElement.classList.add('item-drag-active')
    document.body.append(preview)
    position()
  }, holdMs)

  function finish() {
    controller.abort()
    window.clearTimeout(timer)
    if (preview.isConnected) {
      source.removeAttribute('data-touch-dragging')
      preview.remove()
      endStickerDrag()
    }
    onFinish()
  }

  function currentTouch(event: TouchEvent) {
    return Array.from(event.changedTouches).find(point => point.identifier === touch.identifier)
  }

  window.addEventListener('touchmove', event => {
    const point = currentTouch(event)
    if (!point) return
    x = point.clientX
    y = point.clientY
    if (!preview.isConnected) {
      if (Math.hypot(x - touch.clientX, y - touch.clientY) > scrollSlop) finish()
      return
    }
    if (event.cancelable) event.preventDefault()
    position()
  }, { ...options, passive: false })

  window.addEventListener('touchend', event => {
    const point = currentTouch(event)
    if (!point) return
    if (!preview.isConnected) return finish()
    if (event.cancelable) event.preventDefault()
    x = point.clientX
    y = point.clientY
    position()
    const itemId = target?.dataset.reactionTarget
    finish()
    if (itemId) onDrop(itemId)
  }, { ...options, passive: false })

  window.addEventListener('touchstart', event => { if (event.touches.length > 1) finish() }, options)
  window.addEventListener('touchcancel', finish, options)
  window.addEventListener('blur', finish, options)
  document.addEventListener('visibilitychange', () => { if (document.hidden) finish() }, options)
  window.addEventListener('keydown', event => { if (event.key === 'Escape') finish() }, options)
  source.addEventListener('contextmenu', event => event.preventDefault(), options)
  source.addEventListener('dragstart', event => event.preventDefault(), options)
  return finish
}
