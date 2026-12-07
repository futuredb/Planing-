import { useEffect, useEffectEvent, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { MatrixStage } from '../matrix-stages'

type StageId = MatrixStage['id']
type MoveStage = (id: StageId, before: StageId | null) => void

function liftRow(row: HTMLElement, rect: DOMRect) {
  const preview = document.createElement('div')
  preview.className = 'matrix-stage-row matrix-stage-preview'
  if (row.hasAttribute('data-compact')) preview.setAttribute('data-compact', '')
  preview.inert = true
  preview.setAttribute('aria-hidden', 'true')
  for (const button of row.querySelectorAll(':scope > button')) {
    const copy = button.cloneNode(true) as HTMLButtonElement
    for (const attr of ['id', 'data-drop-lane', 'aria-controls', 'popovertarget', 'title']) copy.removeAttribute(attr)
    preview.append(copy)
  }
  preview.style.width = `${rect.width}px`
  preview.style.height = `${rect.height}px`
  const host = row.closest('.app-shell') ?? document.body
  host.append(preview)
  return preview
}

export function useMatrixStageDrag(moveStage: MoveStage, horizontal: boolean) {
  const listRef = useRef<HTMLUListElement>(null)
  const commit = useEffectEvent(moveStage)
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    let cancel: (() => void) | undefined
    let dragging = false
    let suppressClick = false

    function start(event: PointerEvent) {
      suppressClick = false
      if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return
      const button = event.target.closest<HTMLButtonElement>('.matrix-shortcut, .matrix-icon-edit')
      const row = button?.closest('li')
      if (!button || !row || !list) return
      const container = list
      const source = row
      cancel?.()
      const origin = source.getBoundingClientRect()
      const grabX = event.clientX - origin.left
      const grabY = event.clientY - origin.top
      const size = horizontal ? origin.width : origin.height
      const offset = (row: HTMLElement) => horizontal ? row.offsetLeft : row.offsetTop
      const extent = (row: HTMLElement) => horizontal ? row.offsetWidth : row.offsetHeight
      const translate = (distance: number) => horizontal ? `${distance}px 0` : `0 ${distance}px`
      const listeners = new AbortController()
      const options = { signal: listeners.signal }
      let x = event.clientX, y = event.clientY
      let inside = false, frame = 0
      let targetIndex = -1
      let before: StageId | null = null
      let preview: HTMLElement | null = null
      let lastFrame = 0

      function paint() {
        if (!preview) return
        const rect = container.getBoundingClientRect()
        inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
        const left = horizontal ? x - grabX : rect.left + Math.max(-8, Math.min(8, (x - event.clientX) * .15))
        const top = horizontal ? origin.top : y - grabY
        preview.style.transform = `translate3d(${left}px, ${top}px, 0)`
        const rows = Array.from(container.children) as HTMLLIElement[]
        const from = rows.indexOf(source)
        if (from < 0) { finish(); return }
        const others = rows.filter(other => other !== source)
        const localPosition = horizontal ? x - rect.left + container.scrollLeft : y - rect.top + container.scrollTop
        const next = inside ? others.find(other => localPosition < offset(other) + extent(other) / 2) : undefined
        const to = inside ? (next ? others.indexOf(next) : others.length) : from
        before = (next?.dataset.stage as StageId) ?? null
        if (to === targetIndex) return
        targetIndex = to
        const style = getComputedStyle(container)
        const gap = parseFloat(horizontal ? style.columnGap : style.rowGap) || 0
        const step = size + gap
        rows.forEach((other, index) => {
          const shift = index >= to && index < from ? step : index > from && index <= to ? -step : 0
          other.style.translate = shift ? translate(shift) : ''
        })
        const slot = rows[to]
        const slotOffset = to > from ? offset(slot) + extent(slot) - size : offset(slot)
        source.style.setProperty('--stage-slot-offset', translate(slotOffset - offset(source)))
      }
      function scroll(time: number) {
        if (!preview || !source.isConnected) { finish(); return }
        const rect = container.getBoundingClientRect()
        const distance = Math.min(32, time - (lastFrame || time)) * .4
        lastFrame = time
        const scrollable = horizontal ? container.scrollWidth > container.clientWidth : container.scrollHeight > container.clientHeight
        if (inside && scrollable) {
          const edge = 24
          const fromStart = horizontal ? x - rect.left : y - rect.top
          const fromEnd = horizontal ? rect.right - x : rect.bottom - y
          const speed = Math.max(0, 1 - fromEnd / edge) - Math.max(0, 1 - fromStart / edge)
          if (horizontal) container.scrollLeft += speed * distance
          else container.scrollTop += speed * distance
        }
        paint()
        if (preview) frame = requestAnimationFrame(scroll)
      }
      function activate() {
        if (preview || !source.isConnected) return
        dragging = true
        preview = liftRow(source, origin)
        container.setAttribute('data-sorting', '')
        source.setAttribute('data-reordering', '')
        button!.setPointerCapture(event.pointerId)
        paint()
        frame = requestAnimationFrame(scroll)
      }
      const touch = event.pointerType === 'touch'
      const timer = touch ? window.setTimeout(activate, 300) : undefined
      function finish() {
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        listeners.abort()
        suppressClick = dragging
        dragging = false
        preview?.remove()
        preview = null
        source.removeAttribute('data-reordering')
        container.removeAttribute('data-sorting')
        source.style.removeProperty('--stage-slot-offset')
        for (const other of container.children) (other as HTMLElement).style.removeProperty('translate')
        if (button!.hasPointerCapture(event.pointerId)) button!.releasePointerCapture(event.pointerId)
        cancel = undefined
      }
      cancel = finish
      window.addEventListener('pointermove', e => {
        if (e.pointerId !== event.pointerId) return
        x = e.clientX; y = e.clientY
        if (!preview && Math.hypot(x - event.clientX, y - event.clientY) >= 5) {
          if (touch) { finish(); return }
          activate()
        }
        paint()
      }, options)
      window.addEventListener('pointerup', e => {
        if (e.pointerId !== event.pointerId) return
        x = e.clientX; y = e.clientY
        paint()
        const landing = preview?.getBoundingClientRect()
        const drop = landing && inside && source.isConnected
        finish()
        if (!drop) return
        flushSync(() => commit(source.dataset.stage as StageId, before))
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const final = source.getBoundingClientRect()
        source.animate([{ transform: `translate(${landing.left - final.left}px, ${landing.top - final.top}px)`, boxShadow: 'var(--shadow-popover)' },
          { transform: 'translate(0, 0)', boxShadow: 'none' }], { duration: 160, easing: 'cubic-bezier(.2,.8,.2,1)' })
      }, options)
      window.addEventListener('pointercancel', e => { if (e.pointerId === event.pointerId) finish() }, options)
      window.addEventListener('keydown', e => { if (e.key === 'Escape') finish() }, options)
      window.addEventListener('blur', finish, options)
    }
    function stopPan(event: TouchEvent) { if (dragging && event.cancelable) event.preventDefault() }
    function stopClick(event: MouseEvent) {
      if (suppressClick && event.detail) { event.preventDefault(); event.stopImmediatePropagation() }
      suppressClick = false
    }
    function stopCallout(event: MouseEvent) { if (dragging) event.preventDefault() }
    list.addEventListener('pointerdown', start)
    list.addEventListener('touchmove', stopPan, { passive: false })
    list.addEventListener('click', stopClick, true)
    list.addEventListener('contextmenu', stopCallout)
    return () => {
      cancel?.()
      list.removeEventListener('pointerdown', start)
      list.removeEventListener('touchmove', stopPan)
      list.removeEventListener('click', stopClick, true)
      list.removeEventListener('contextmenu', stopCallout)
    }
  }, [horizontal])
  return listRef
}
