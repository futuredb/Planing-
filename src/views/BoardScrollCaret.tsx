import { useEffect, useRef, type RefObject } from 'react'

const scrollAxes = {
  horizontal: ['scrollLeft', 'scrollWidth', 'clientWidth'],
  vertical: ['scrollTop', 'scrollHeight', 'clientHeight'],
} as const

export function BoardScrollCaret({ viewportRef, viewportId, label, orientation = 'horizontal', columnCount }: {
  viewportRef: RefObject<HTMLDivElement | null>
  viewportId: string
  label: string
  orientation?: keyof typeof scrollAxes
  columnCount?: number
}) {
  const caretRef = useRef<HTMLInputElement>(null)
  const [offset, scrollSize, viewportSize] = scrollAxes[orientation]

  useEffect(() => {
    const viewport = viewportRef.current
    const caret = caretRef.current
    if (!viewport || !caret) return

    let hideTimer: number | undefined
    const hideCaret = () => caret.removeAttribute('data-scrolling')
    const sync = () => {
      const position = viewport[offset]
      const travel = viewport[scrollSize] - viewport[viewportSize]
      caret.hidden = travel <= 0
      if (caret.hidden) hideCaret()
      caret.value = String(travel > 0 ? 100 * position / travel : 0)
      return position
    }

    let lastPosition = sync()
    const onScroll = () => {
      const position = sync()
      if (position === lastPosition) return
      lastPosition = position
      if (caret.hidden) return

      caret.setAttribute('data-scrolling', '')
      window.clearTimeout(hideTimer)
      hideTimer = window.setTimeout(hideCaret, 140)
    }

    const observer = new ResizeObserver(sync)
    observer.observe(viewport)
    if (orientation === 'vertical') {
      for (const child of viewport.children) observer.observe(child)
    }
    viewport.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      viewport.removeEventListener('scroll', onScroll)
      window.clearTimeout(hideTimer)
      hideCaret()
    }
  }, [viewportRef, offset, scrollSize, viewportSize, orientation, columnCount])

  return <input ref={caretRef} className={`board-scroll-caret board-scroll-caret--${orientation}`} type="range"
    min="0" max="100" step="any" defaultValue="0" hidden
    aria-label={label} aria-controls={viewportId} aria-orientation={orientation}
    onKeyDown={event => {
      if (orientation !== 'vertical' || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
      const viewport = viewportRef.current
      if (!viewport) return
      event.preventDefault()
      // Vertical slider arrow direction differs across browsers.
      const step = Math.max(1, (viewport.scrollHeight - viewport.clientHeight) / 100)
      viewport.scrollTop += event.key === 'ArrowDown' ? step : -step
    }}
    onInput={event => {
      const viewport = viewportRef.current
      if (viewport) viewport[offset] = event.currentTarget.valueAsNumber / 100 * (viewport[scrollSize] - viewport[viewportSize])
    }} />
}
