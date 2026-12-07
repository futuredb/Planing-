import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

export type BoardTransfer = { week: string; move: (id: string) => void }

type Destination<Lane extends string> = { lane: Lane; beforeId?: string | null; slot: HTMLElement }

const holdMs = 360
const touchSlop = 8
const pageDwellMs = 440

function destinationAt<Lane extends string>(
  board: HTMLElement, source: HTMLElement, hit: Element | null, y: number, shortcuts?: HTMLElement | null,
): Destination<Lane> | null {
  const shortcut = hit?.closest<HTMLElement>('[data-drop-lane]')
    ?? hit?.closest('.matrix-stage-row')?.querySelector<HTMLElement>('[data-drop-lane]')
  if (shortcut && shortcuts?.contains(shortcut)) {
    const lane = shortcut.dataset.dropLane as Lane
    if (source.closest<HTMLElement>('.board-column')?.dataset.lane === lane) return null
    return { lane, slot: shortcut }
  }
  const column = hit?.closest<HTMLElement>('.board-column')
  if (!column || !board.contains(column)) return null
  const lane = column.dataset.lane as Lane
  const slots = Array.from(column.querySelectorAll<HTMLElement>('.sprint-card-slot'))
  const sourceIndex = slots.indexOf(source)
  if (source.contains(hit)) return null

  // The open space is itself a target. Crossing into it must not close it.
  const gap = hit?.closest<HTMLElement>('[data-insert]')
  const openGap = gap && !gap.querySelector('.task-card')?.contains(hit)
  const slot = openGap ? gap : slots.find(candidate => {
    if (candidate === source) return false
    const rect = candidate.firstElementChild!.getBoundingClientRect()
    return y < rect.top + rect.height / 2
  }) ?? column.querySelector<HTMLElement>('.sprint-drop-tail')!
  const beforeId = slot.dataset.cardId ?? null
  if (sourceIndex >= 0 && beforeId === (slots[sourceIndex + 1]?.dataset.cardId ?? null)) return null
  return { lane, beforeId, slot }
}

function liftCard(card: HTMLElement, width: number) {
  const layer = document.createElement('div')
  layer.className = 'kanban sprint-drag-preview'
  layer.inert = true
  layer.setAttribute('aria-hidden', 'true')
  layer.style.width = `${width}px`
  const copy = card.cloneNode(true) as HTMLElement
  copy.removeAttribute('id')
  copy.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'))
  copy.querySelectorAll('.action-menu, .reaction-popover').forEach(node => node.remove())
  layer.append(copy)
  document.body.append(layer)
  return layer
}

function prepareCompactPreview(preview: HTMLElement, offsetX: number, offsetY: number, mobileTouch: boolean) {
  const card = preview.firstElementChild!
  const avatar = card.querySelector<HTMLElement | SVGElement>('.task-title-line .assignee-trigger > .face')
  const number = card.querySelector<HTMLElement>('.task-card-bottom > .task-people > .task-number')
  if (!avatar || !number) return

  const bounds = card.getBoundingClientRect()
  const face = avatar.getBoundingClientRect()
  const label = number.getBoundingClientRect()
  const height = 36
  const padding = 8
  const labelStart = padding + face.width + 7
  const surface = document.createElement('div')
  surface.className = 'card-drag-surface'
  surface.style.setProperty('--drag-card-width', `${bounds.width}px`)
  surface.style.setProperty('--drag-card-height', `${bounds.height}px`)
  surface.style.setProperty('--drag-chip-width', `${Math.ceil(labelStart + label.width + padding)}px`)
  surface.style.setProperty('--drag-chip-height', `${height}px`)
  surface.style.setProperty('--drag-grab-x', `${offsetX}px`)
  surface.style.setProperty('--drag-grab-y', `${offsetY}px`)
  surface.toggleAttribute('data-touch', mobileTouch)

  // Keep the avatar and number from the lifted card as the surface changes shape.
  avatar.style.setProperty('--drag-chip-offset', `${bounds.left + padding - face.left}px ${bounds.top + (height - face.height) / 2 - face.top}px`)
  number.style.setProperty('--drag-chip-offset', `${bounds.left + labelStart - label.left}px ${bounds.top + (height - label.height) / 2 - label.top}px`)
  preview.append(surface)
  surface.append(card)
  return surface
}

function edgeSpeed(position: number, start: number, end: number) {
  const band = 40
  if (position < start + band) return -Math.min(1, (start + band - position) / band)
  if (position > end - band) return Math.min(1, (position - end + band) / band)
  return 0
}

export function useBoardCardDrag<Lane extends string>(
  boardRef: RefObject<HTMLDivElement | null>,
  dropLayerRef: RefObject<HTMLDivElement | null>,
  disabled: boolean,
  placeCard: (id: string, lane: Lane, beforeId?: string | null) => void,
  transfer?: BoardTransfer,
  singleColumn = false,
  turnPage?: (direction: number) => void,
) {
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null)
  const sprintWeek = transfer?.week
  const transferCard = useEffectEvent((id: string) => transfer?.move(id))
  const commitDrop = useEffectEvent(placeCard)
  const turn = useEffectEvent((direction: number) => turnPage?.(direction))
  useEffect(() => {
    const board = boardRef.current
    if (!board || disabled) return
    const shell = board.closest('.app-shell')
    const header = shell?.querySelector('.context-bar')
    const matrix = board.closest('.backlog-matrix')
    const dropLayer = dropLayerRef.current
    const dropZone = dropLayer?.querySelector<HTMLElement>('.sprint-drop-zone')
    let cancelGesture: (() => void) | undefined
    let suppressClick = false
    const settling = new Set<Animation>()
    let landingPreview: HTMLElement | null = null

    function stopSettling() {
      for (const animation of settling) animation.cancel()
      settling.clear()
      landingPreview?.remove()
      landingPreview = null
    }

    function settleDrop(board: HTMLElement, id: string, preview: HTMLElement, morphing: boolean, commit: () => void) {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stopSettling()
        commit()
        return
      }

      // Capture what was actually visible, including a partially opened gap or a previous landing.
      const positions = new Map<string, DOMRect>()
      for (const slot of board.querySelectorAll<HTMLElement>('.sprint-card-slot')) {
        positions.set(slot.dataset.cardId!, slot.firstElementChild!.getBoundingClientRect())
      }
      positions.set(id, preview.getBoundingClientRect())
      stopSettling()
      // A quick drop can happen before the preview has expanded again.
      if (morphing) landingPreview = preview
      flushSync(commit)

      // Moving across columns remounts the card. Match by task ID and use the new slot as its endpoint.
      const endpoints = Array.from(board.querySelectorAll<HTMLElement>('.sprint-card-slot'), slot => ({
        id: slot.dataset.cardId!,
        card: slot.firstElementChild!,
        rect: slot.getBoundingClientRect(),
      }))
      const timing = { duration: 220, easing: 'cubic-bezier(.2, .75, .25, 1)' }
      const destination = morphing ? endpoints.find(endpoint => endpoint.id === id) : undefined
      if (destination) {
        const { left, top } = destination.rect
        const animation = preview.animate({ transform: [preview.style.transform, `translate3d(${left}px, ${top}px, 0)`] },
          { ...timing, fill: 'forwards' })
        const reveal = destination.card.animate({ opacity: [0, 0] }, timing)
        settling.add(animation)
        settling.add(reveal)
        animation.onfinish = () => {
          settling.delete(animation)
          settling.delete(reveal)
          preview.remove()
          if (landingPreview === preview) landingPreview = null
        }
      } else if (morphing) {
        stopSettling()
      }
      for (const endpoint of endpoints) {
        const before = positions.get(endpoint.id)
        if (!before || endpoint === destination) continue
        const dx = before.left - endpoint.rect.left
        const dy = before.top - endpoint.rect.top
        const landing = endpoint.id === id
        if (!landing && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue

        const from: Keyframe = { translate: `${dx}px ${dy}px` }
        const to: Keyframe = { translate: '0px 0px' }
        if (landing) {
          from.zIndex = to.zIndex = '2'
          from.boxShadow = 'var(--shadow-popover)'
          to.boxShadow = 'var(--shadow-card)'
        }
        const animation = endpoint.card.animate([from, to], timing)
        settling.add(animation)
        animation.onfinish = () => settling.delete(animation)
      }
    }

    function resetClick() { suppressClick = false }
    function onClick(event: MouseEvent) {
      if (suppressClick && event.detail) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
      suppressClick = false
    }

    function start(target: EventTarget | null, startX: number, startY: number, pointerId: number | null, touchId?: number) {
      if (!board || cancelGesture || !(target instanceof Element)) return
      const card = target.closest<HTMLElement>('.task-card')
      if (!card || card.contains(target.closest('button:not(.task-title), a, input, select, textarea, [tabindex]:not(.task-title), [draggable="true"], [role="menu"], [popover]'))) return
      const source = card.closest<HTMLElement>('.sprint-card-slot')
      if (!source?.dataset.cardId || card.querySelector('.action-menu, .reaction-popover')) return
      const id = source.dataset.cardId
      const origin = card.getBoundingClientRect()
      const offsetX = startX - origin.left
      const offsetY = startY - origin.top
      const touch = touchId !== undefined
      const mobileTouch = touch && matchMedia('(max-width: 767px)').matches
      const dock = shell?.querySelector('.mobile-dock')
      const shortcuts = board.closest('.kanban')?.querySelector<HTMLElement>('[data-lane-shortcuts]')
      const listeners = new AbortController()
      const options = { signal: listeners.signal }
      const readTouch = (event: TouchEvent) => Array.from(event.changedTouches).find(point => point.identifier === touchId)
      let x = startX
      let y = startY
      let preview: HTMLElement | null = null
      let surface: HTMLElement | undefined
      let ring: HTMLElement | null = null
      let destination: Destination<Lane> | null = null
      let frame = 0
      let lastTime = 0
      let overTransferZone = false
      let overShortcuts = false
      let moved = !touch
      let pageDirection = 0
      let pageEnteredAt = 0
      const sprintPage = board.closest<HTMLElement>('.sprint-page')
      const workspace = sprintPage ?? board.closest<HTMLElement>('.backlog-workspace')
      const scrollViewport = workspace && getComputedStyle(workspace).overflowY === 'auto' ? workspace : null
      const scrollColumns = (matrix && !singleColumn) || (sprintPage && !scrollViewport)

      function visibleTop() { return Math.max(0, header?.getBoundingClientRect().bottom ?? 0) }
      function visibleBottom() { return dock?.getBoundingClientRect().top || window.innerHeight }

      function updateTransferZone() {
        if (!board || !dropLayer || !dropZone) return
        const bounds = board.getBoundingClientRect()
        const left = Math.max(0, bounds.left)
        const right = Math.max(0, document.documentElement.clientWidth - bounds.right)
        const top = Math.max(bounds.top, visibleTop())
        const bottom = Math.min(bounds.bottom, visibleBottom())
        const revealY = bottom - Math.min(320, bottom * .45)
        const dy = y - startY
        const threshold = Math.max(18, Math.min(76, (bottom - startY) * .32))
        const reveal = y >= revealY && dy >= threshold && dy >= Math.abs(x - startX) * .55
        dropLayer.hidden = bottom <= top || (dropLayer.hidden ? !reveal : y < revealY - 42)
        if (dropLayer.hidden) return
        Object.assign(dropZone.style, {
          left: `${left}px`, right: `${right}px`,
          bottom: `${innerHeight - bottom}px`, maxHeight: `${(bottom - top) * .48}px`,
        })
      }

      function updateTarget() {
        if (!board || !source || !preview) return
        updateTransferZone()
        const hit = moved ? document.elementFromPoint(x, y) : null
        overShortcuts = Boolean(shortcuts?.contains(hit))
        surface?.toggleAttribute('data-compact', overShortcuts)
        overTransferZone = Boolean(dropZone?.contains(hit))
        dropLayer?.toggleAttribute('data-active', overTransferZone)
        const next = overTransferZone ? null : destinationAt<Lane>(board, source, hit, y, shortcuts)
        if (next?.slot === destination?.slot) return
        destination?.slot.removeAttribute('data-insert')
        next?.slot.setAttribute('data-insert', '')
        destination = next
      }
      function finish() {
        listeners.abort()
        cancelAnimationFrame(frame)
        ring?.remove()
        cancelGesture = undefined
        if (pointerId !== null && card?.hasPointerCapture(pointerId)) card.releasePointerCapture(pointerId)
        if (!preview) return
        suppressClick = true
        if (preview !== landingPreview) preview.remove()
        preview = null
        if (dropLayer) {
          dropLayer.hidden = true
          dropLayer.removeAttribute('data-active')
          dropZone?.removeAttribute('style')
        }
        destination?.slot.removeAttribute('data-insert')
        source?.removeAttribute('data-drag-source')
        setDraggedCardId(null)
        board?.removeAttribute('data-card-drag')
        board?.style.removeProperty('--drag-card-height')
        document.documentElement.classList.remove('sprint-card-dragging')
      }
      function autoScroll(time: number) {
        if (!board || !source?.isConnected) { finish(); return }
        const bounds = board.getBoundingClientRect()
        const top = scrollViewport && matrix
          ? Math.max(visibleTop(), shortcuts?.getBoundingClientRect().bottom ?? 0)
          : visibleTop()
        const bottom = visibleBottom()
        const inBoard = y >= Math.max(top, bounds.top) && y <= Math.min(bottom, bounds.bottom)
        if (mobileTouch) {
          const direction = moved && inBoard && !overTransferZone && !overShortcuts
            ? Number(x >= bounds.right - 32 && x > startX + touchSlop) - Number(x <= bounds.left + 32 && x < startX - touchSlop)
            : 0
          if (direction !== pageDirection) {
            pageDirection = direction
            pageEnteredAt = time
          }
          if (direction && time - pageEnteredAt >= pageDwellMs) {
            turn(direction)
            updateTarget()
            pageEnteredAt = time
          }
        }
        if (overTransferZone) {
          lastTime = time
          frame = requestAnimationFrame(autoScroll)
          return
        }
        const distance = Math.min(time - (lastTime || time), 32) * .75
        lastTime = time
        if (x >= bounds.left && x <= bounds.right) {
          if (scrollColumns && inBoard) {
            const column = document.elementFromPoint(x, y)?.closest('.board-column')
            const pane = column?.querySelector<HTMLElement>('.column-body')
            if (pane && board.contains(pane) && pane.scrollHeight > pane.clientHeight) {
              const rect = pane.getBoundingClientRect()
              const dy = edgeSpeed(y, Math.max(top, rect.top), Math.min(bottom, rect.bottom))
              if (dy) pane.scrollBy({ top: dy * distance, behavior: 'instant' })
            }
          } else if (!pageDirection && moved && !overShortcuts) {
            const dy = edgeSpeed(y, scrollViewport ? Math.max(top, bounds.top) : top, bottom)
            if (dy) (scrollViewport ?? window).scrollBy({ top: dy * distance, behavior: 'instant' })
          }
          if (!mobileTouch && inBoard && board.scrollWidth > board.clientWidth) {
            const dx = edgeSpeed(x, bounds.left, bounds.right)
            if (dx) board.scrollBy({ left: dx * distance, behavior: 'instant' })
          }
        }
        if (shortcuts) {
          const list = shortcuts.getBoundingClientRect()
          if (x >= list.left && x <= list.right && y >= list.top && y <= list.bottom) {
            if (singleColumn && shortcuts.scrollWidth > shortcuts.clientWidth) {
              const dx = edgeSpeed(x, list.left, list.right)
              if (dx) shortcuts.scrollBy({ left: dx * distance, behavior: 'instant' })
            } else if (shortcuts.scrollHeight > shortcuts.clientHeight) {
              const dy = edgeSpeed(y, list.top, list.bottom)
              if (dy) shortcuts.scrollBy({ top: dy * distance, behavior: 'instant' })
            }
          }
        }
        frame = requestAnimationFrame(autoScroll)
      }
      function activate() {
        if (!card || !source?.isConnected || !board) { finish(); return }
        if (landingPreview) stopSettling()
        ring?.remove()
        preview = liftCard(card, origin.width)
        if (shortcuts?.getClientRects().length) surface = prepareCompactPreview(preview, offsetX, offsetY, mobileTouch)
        if (shortcuts || dropLayer) window.addEventListener('resize', updateTarget, options)
        if (dropLayer) {
          const resize = new ResizeObserver(updateTarget)
          resize.observe(board)
          listeners.signal.addEventListener('abort', () => resize.disconnect(), { once: true })
        }
        for (const animation of card.getAnimations()) {
          if (settling.delete(animation)) animation.cancel()
        }
        if (pointerId !== null) card.setPointerCapture(pointerId)
        source.setAttribute('data-drag-source', '')
        setDraggedCardId(id)
        board.setAttribute('data-card-drag', '')
        board.style.setProperty('--drag-card-height', `${origin.height}px`)
        document.documentElement.classList.add('sprint-card-dragging')
        paint()
        frame = requestAnimationFrame(autoScroll)
      }
      function paint() {
        if (!preview) return
        preview.style.transform = `translate3d(${x - offsetX}px, ${y - offsetY}px, 0)`
        surface?.style.setProperty('--drag-pointer-x', `${x}px`)
        updateTarget()
      }
      function move(point: { clientX: number; clientY: number }, event: Event) {
        x = point.clientX
        y = point.clientY
        const distance = Math.hypot(x - startX, y - startY)
        if (!preview && touch) {
          if (distance > touchSlop) finish()
          return
        }
        if (!preview && distance < 6) return
        moved ||= distance > 4
        if (event.cancelable) event.preventDefault()
        if (preview) paint()
        else activate()
      }
      function release(point: { clientX: number; clientY: number }) {
        x = point.clientX
        y = point.clientY
        paint()
        if (overTransferZone && source?.isConnected) {
          finish()
          transferCard(id)
          return
        }
        const drop = destination
        if (drop && preview && board) {
          const commit = () => {
            finish()
            commitDrop(id, drop.lane, drop.beforeId)
          }
          if (drop.slot.hasAttribute('data-drop-lane')) commit()
          else settleDrop(board, id, preview, Boolean(surface?.getAnimations().length), commit)
        } else {
          finish()
        }
      }
      cancelGesture = finish
      card.addEventListener('selectstart', e => e.preventDefault(), options)
      if (touch) {
        ring = document.createElement('span')
        ring.className = 'card-hold-ring'
        ring.setAttribute('aria-hidden', 'true')
        ring.style.left = `${startX}px`
        ring.style.top = `${startY}px`
        document.body.append(ring)
        const pressedAt = performance.now()
        function fillRing(now: number) {
          if (!source?.isConnected) { finish(); return }
          const progress = (now - pressedAt) / holdMs
          if (progress >= 1) activate()
          else {
            ring?.style.setProperty('--hold-progress', `${Math.max(0, progress) * 100}%`)
            frame = requestAnimationFrame(fillRing)
          }
        }
        frame = requestAnimationFrame(fillRing)
        card.addEventListener('contextmenu', e => e.preventDefault(), options)
        window.addEventListener('touchmove', e => {
          const point = readTouch(e)
          if (point) move(point, e)
        }, { ...options, passive: false })
        window.addEventListener('touchend', e => {
          const point = readTouch(e)
          if (!point) return
          if (preview && e.cancelable) e.preventDefault()
          release(point)
        }, { ...options, passive: false })
        window.addEventListener('touchstart', e => { if (e.touches.length > 1) finish() }, options)
        window.addEventListener('touchcancel', finish, options)
      } else {
        // A fresh mouse press clears the old selection before the drag threshold is reached.
        window.getSelection()?.removeAllRanges()
        window.addEventListener('pointermove', e => { if (e.pointerId === pointerId) move(e, e) }, options)
        window.addEventListener('pointerup', e => { if (e.pointerId === pointerId) release(e) }, options)
        window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) finish() }, options)
        card.addEventListener('lostpointercapture', e => { if (e.pointerId === pointerId) finish() }, options)
      }
      window.addEventListener('keydown', e => { if (e.key === 'Escape') finish() }, options)
      window.addEventListener('blur', finish, options)
      document.addEventListener('visibilitychange', () => { if (document.hidden) finish() }, options)
      window.addEventListener('scroll', () => {
        if (touch && !preview) finish()
        else updateTarget()
      }, { ...options, capture: true })
    }
    function startPointer(event: PointerEvent) {
      if (event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return
      start(event.target, event.clientX, event.clientY, event.pointerId)
    }
    function startTouch(event: TouchEvent) {
      if (event.touches.length !== 1) return
      const point = event.changedTouches[0]
      start(event.target, point.clientX, point.clientY, null, point.identifier)
    }
    board.addEventListener('pointerdown', startPointer)
    board.addEventListener('touchstart', startTouch, { passive: true })
    window.addEventListener('pointerdown', resetClick, true)
    window.addEventListener('click', onClick, true)
    return () => {
      cancelGesture?.()
      stopSettling()
      board.removeEventListener('pointerdown', startPointer)
      board.removeEventListener('touchstart', startTouch)
      window.removeEventListener('pointerdown', resetClick, true)
      window.removeEventListener('click', onClick, true)
    }
  }, [boardRef, dropLayerRef, disabled, sprintWeek, singleColumn])
  return draggedCardId
}
