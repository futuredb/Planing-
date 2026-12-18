import { getOverflowAncestors } from '@floating-ui/dom'
import type { Editor } from '@tiptap/core'
import { GripVertical } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'

type Row = { index: number; top: number; bottom: number; center: number; empty: boolean; element: HTMLElement }
type Props = {
  editor: Editor
  writing: RefObject<HTMLDivElement | null>
  markdown: string | null
  disabled: boolean
  onMove: (from: number, to: number) => void
}

function makeSortLayer(root: HTMLElement, rows: Row[], markdown: boolean) {
  const layer = document.createElement('div')
  layer.className = 'description-prose description-sort-layer'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  layer.toggleAttribute('data-markdown', markdown)
  const copyRow = (element: HTMLElement, top: number, height: number) => {
    const wrapper = document.createElement('div')
    wrapper.className = 'description-sort-row'
    wrapper.style.top = `${top}px`
    wrapper.style.height = `${height}px`
    const copy = element.cloneNode(true) as HTMLElement
    copy.removeAttribute('id')
    copy.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'))
    wrapper.append(copy)
    layer.append(wrapper)
    return wrapper
  }
  const title = markdown ? root.querySelector<HTMLElement>('.description-source-mirror [data-description-title]') : null
  if (title) {
    const bounds = title.getBoundingClientRect()
    copyRow(title, bounds.top - root.getBoundingClientRect().top, bounds.height)
  }
  const copies = rows.map(row => copyRow(row.element, row.top, row.bottom - row.top))
  return { layer, copies }
}

export function DescriptionBlockHandles({ editor, writing, markdown, disabled, onMove }: Props) {
  const [rows, setRows] = useState<Row[]>([])
  const rowPositions = useRef(rows)
  const cancelDrag = useRef<(() => void) | null>(null)
  const cancelSettle = useRef<(() => void) | null>(null)
  const handles = useRef<HTMLDivElement>(null)
  const hovered = useRef<HTMLButtonElement | null>(null)
  const grip = (index: number) => handles.current?.querySelector<HTMLButtonElement>(`[data-block-index="${index}"]`)

  function highlight(index?: number) {
    const next = index === undefined ? undefined : grip(index)
    if (hovered.current === next) return
    hovered.current?.removeAttribute('data-hovered')
    next?.setAttribute('data-hovered', '')
    hovered.current = next ?? null
  }

  // On a cold lazy mount the parent ref is attached after child layout effects.
  useEffect(() => {
    const root = writing.current
    if (!root || editor.isDestroyed) return
    const inMarkdown = markdown !== null
    let doc = editor.state.doc

    function measure() {
      if (!root || editor.isDestroyed || root.hasAttribute('data-description-sorting')) return
      const top = root.getBoundingClientRect().top
      const next: Row[] = []
      const addRow = (element: HTMLElement, index: number, empty: boolean) => {
        const bounds = element.getBoundingClientRect()
        if (!bounds.height) return
        next.push({
          index, top: bounds.top - top, bottom: bounds.bottom - top, empty, element,
          center: bounds.top - top + Math.min(12, bounds.height / 2),
        })
      }

      if (inMarkdown) {
        root.querySelectorAll<HTMLElement>('.description-source-mirror .description-source-block:not([data-description-title])')
          .forEach((element, index) => addRow(element, index, false))
      } else {
        editor.state.doc.forEach((node, offset, index) => {
          const element = editor.view.nodeDOM(offset)
          if (element instanceof HTMLElement) addRow(element, index, node.type.name === 'paragraph' && !node.content.size)
        })
      }
      const previous = rowPositions.current
      if (next.length === previous.length && next.every((row, i) => row.index === previous[i].index
        && row.top === previous[i].top && row.bottom === previous[i].bottom && row.center === previous[i].center
        && row.empty === previous[i].empty && row.element === previous[i].element)) return
      rowPositions.current = next
      setRows(next)
    }

    function onTransaction() {
      if (editor.state.doc === doc) return
      doc = editor.state.doc
      cancelDrag.current?.()
      cancelSettle.current?.()
      measure()
    }

    function onHover(event: globalThis.PointerEvent) {
      if (!root || cancelDrag.current || !(event.target instanceof Element)) return
      const handle = event.target.closest<HTMLElement>('.description-block-grip')
      const y = event.clientY - root.getBoundingClientRect().top
      const rows = rowPositions.current
      const row = rows.find(row => y >= row.top && y <= row.bottom)
        ?? rows.find(row => !row.empty && y >= row.top - 4 && y <= row.bottom + 4)
      highlight(handle ? Number(handle.dataset.blockIndex) : row?.index)
    }

    function onLeave(event: globalThis.PointerEvent) {
      if (event.pointerType !== 'touch' && !cancelDrag.current) highlight()
    }

    const resize = new ResizeObserver(measure)
    resize.observe(root)
    root.addEventListener('pointerover', onHover)
    root.addEventListener('pointermove', onHover)
    root.addEventListener('pointerleave', onLeave)
    editor.on('mount', measure)
    if (!inMarkdown) editor.on('transaction', onTransaction)
    measure()
    return () => {
      resize.disconnect()
      root.removeEventListener('pointerover', onHover)
      root.removeEventListener('pointermove', onHover)
      root.removeEventListener('pointerleave', onLeave)
      editor.off('mount', measure)
      editor.off('transaction', onTransaction)
      cancelDrag.current?.()
      cancelSettle.current?.()
    }
  }, [editor, writing, markdown])

  function startDrag(event: PointerEvent<HTMLButtonElement>, from: number) {
    const root = writing.current
    if (!root || disabled || event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    cancelDrag.current?.()
    cancelSettle.current?.()
    const rows = rowPositions.current
    const start = rows.findIndex(row => row.index === from)
    const source = rows[start]
    if (!source) return

    const button: HTMLButtonElement = event.currentTarget
    const buttons = rows.map(row => grip(row.index))
    const pointerId = event.pointerId
    const startY = event.clientY
    const startTop = root.getBoundingClientRect().top
    const scroller = getOverflowAncestors(root).find(element =>
      element instanceof HTMLElement && element.scrollHeight > element.clientHeight)
    const events = new AbortController()
    const options = { signal: events.signal }
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
    let x = event.clientX
    let y = startY
    let preview: ReturnType<typeof makeSortLayer> | null = null
    let frame = 0
    let previousFrame = 0
    let target = start

    const shift = (offset: number) => `0 ${offset}px`

    function paint() {
      if (!root || !preview) return
      const rect = root.getBoundingClientRect()
      const localY = y - rect.top
      const movement = y - startY + startTop - rect.top
      const edge = (movement >= 0 ? source.bottom : source.top) + movement
      const next = rows.findIndex(row => edge < (row.top + row.bottom) / 2)
      const before = next === -1 ? rows.length : next
      const inside = x >= rect.left - 16 && x <= rect.right + 16 && localY >= -12 && localY <= rect.height + 12
      const destination = inside ? (before > start ? before - 1 : before) : start
      const min = rows[0].top - source.top
      const max = rows[rows.length - 1].bottom - source.bottom
      const distance = Math.min(max + 12, Math.max(min - 12, movement))

      preview.copies[start].style.translate = shift(distance)
      button.style.transform = `translateY(${distance}px)`
      if (destination === target) return
      target = destination
      preview.copies.forEach((copy, index) => {
        if (index === start) return
        const offset = index >= target && index < start ? source.bottom - rows[start - 1].bottom
          : index > start && index <= target ? source.top - rows[start + 1].top : 0
        copy.style.translate = shift(offset)
        const handle = buttons[index]
        if (handle) handle.style.transform = `translateY(${offset}px)`
      })
    }

    function scroll(time: number) {
      if (scroller instanceof HTMLElement) {
        const bounds = scroller.getBoundingClientRect()
        const edge = 32
        const speed = Math.max(0, 1 - Math.abs(y - bounds.bottom) / edge)
          - Math.max(0, 1 - Math.abs(y - bounds.top) / edge)
        if (x >= bounds.left && x <= bounds.right && speed) {
          scroller.scrollTop += speed * Math.min(32, time - (previousFrame || time)) * .7
        }
      }
      previousFrame = time
      paint()
      frame = requestAnimationFrame(scroll)
    }

    function finish(keepPreview = false) {
      events.abort()
      cancelAnimationFrame(frame)
      root?.removeAttribute('data-description-sorting')
      if (!keepPreview) preview?.layer.remove()
      button.removeAttribute('data-pressed')
      button.removeAttribute('data-dragging')
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId)
      buttons.forEach(handle => handle?.style.removeProperty('transform'))
      cancelDrag.current = null
    }

    function land(destination: number) {
      if (!root || !preview) return
      const { layer, copies } = preview
      const visualTops = reduceMotion ? [] : copies.map(copy => copy.getBoundingClientRect().top)
      finish(!reduceMotion)
      const to = rows[destination].index
      if (start !== destination) flushSync(() => onMove(from, to))
      highlight(to)
      if (reduceMotion || rowPositions.current.length !== rows.length) {
        layer.remove()
        return
      }

      copies[start].removeAttribute('data-description-lifted')
      const rootTop = root.getBoundingClientRect().top
      const animations: Animation[] = []
      rowPositions.current.forEach((row, index) => {
        const old = index === destination ? start
          : index >= start && index < destination ? index + 1
            : index > destination && index <= start ? index - 1 : index
        const from = visualTops[old] - rootTop - rows[old].top
        const to = row.top - rows[old].top
        copies[old].style.translate = shift(to)
        if (Math.abs(from - to) < 1) return
        animations.push(copies[old].animate([{ translate: shift(from) }, { translate: shift(to) }], {
          duration: 160, easing: 'cubic-bezier(.2,.8,.2,1)',
        }))
      })
      if (!animations.length) {
        layer.remove()
        return
      }
      root.setAttribute('data-description-settling', '')
      const clear = () => {
        if (cancelSettle.current !== clear) return
        layer.remove()
        root.removeAttribute('data-description-settling')
        cancelSettle.current = null
        animations.forEach(animation => animation.cancel())
      }
      cancelSettle.current = clear
      void Promise.allSettled(animations.map(animation => animation.finished)).then(clear)
    }

    cancelDrag.current = () => finish()
    button.focus({ preventScroll: true })
    button.setAttribute('data-pressed', '')
    button.setPointerCapture(pointerId)
    button.addEventListener('pointermove', next => {
      if (next.pointerId !== pointerId) return
      x = next.clientX
      y = next.clientY
      if (!preview && Math.abs(y - startY) >= 4) {
        preview = makeSortLayer(root, rows, markdown !== null)
        preview.copies[start].setAttribute('data-description-lifted', '')
        root.append(preview.layer)
        root.setAttribute('data-description-sorting', '')
        button.setAttribute('data-dragging', '')
        frame = requestAnimationFrame(scroll)
      }
      paint()
    }, options)
    button.addEventListener('pointerup', next => {
      if (next.pointerId !== pointerId) return
      x = next.clientX
      y = next.clientY
      if (preview) {
        paint()
        land(target)
      } else {
        finish()
      }
    }, options)
    button.addEventListener('lostpointercapture', () => finish(), options)
    window.addEventListener('blur', () => finish(), options)
    window.addEventListener('keydown', next => {
      if (next.key !== 'Escape') return
      next.preventDefault()
      next.stopPropagation()
      if (preview) land(start)
      else finish()
    }, { ...options, capture: true })
  }

  const movableRows = rows.filter(row => !row.empty)
  if (movableRows.length < 2) return null
  return (
    <div className="description-block-handles" ref={handles}>
      {movableRows.map(({ index, center }, row) => (
        <button key={index} data-block-index={index} type="button" className="description-block-grip"
          style={{ top: center }} disabled={disabled}
          aria-label={`Переместить блок ${row + 1}`} aria-keyshortcuts="ArrowUp ArrowDown"
          title="Перетащите блок или используйте ↑ и ↓" onPointerDown={event => startDrag(event, index)}
          onKeyDown={event => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
            event.preventDefault()
            const next = movableRows[row + (event.key === 'ArrowUp' ? -1 : 1)]
            if (next) {
              onMove(index, next.index)
              grip(next.index)?.focus()
            }
          }}>
          <GripVertical size={17} aria-hidden="true" />
        </button>
      ))}
    </div>
  )
}
