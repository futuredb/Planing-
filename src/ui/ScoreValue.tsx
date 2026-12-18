import { useLayoutEffect, useRef } from 'react'

export function ScoreValue({ text, className = '' }: { text: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null)
  const current = useRef<HTMLSpanElement>(null)
  const outgoing = useRef<HTMLSpanElement>(null)
  const previous = useRef(text)

  useLayoutEffect(() => {
    const last = previous.current
    previous.current = text
    if (last === text) return

    const frame = box.current!
    const next = current.current!
    const old = outgoing.current!
    old.dataset.value = last
    const widthAnimation = frame.getAnimations()[0]
    // While scrubbing a slider, start from the width already on screen.
    const from = (widthAnimation ? frame : old).getBoundingClientRect().width
    const to = next.getBoundingClientRect().width
    const oldStyle = getComputedStyle(next)
    const oldOpacity = Number(oldStyle.opacity)
    const oldTransform = oldStyle.transform
    for (const animation of frame.getAnimations({ subtree: true })) animation.cancel()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const timing = { duration: 150, easing: 'cubic-bezier(.22,.68,.25,1)' }
    if (Math.abs(to - from) > .1) {
      frame.animate([{ width: `${from}px` }, { width: `${to}px` }], timing)
    }
    const before = Number(last.replace(',', '.'))
    const after = Number(text.replace(',', '.'))
    const shift = Number.isFinite(before) && Number.isFinite(after) ? Math.sign(after - before) * 3 : 0
    old.animate([{ opacity: oldOpacity, transform: oldTransform }, { opacity: 0, transform: `translateY(${-shift}px)` }], { ...timing, duration: 100 })
    next.animate([{ opacity: Math.max(.25, 1 - oldOpacity), transform: `translateY(${shift}px)` }, { opacity: 1, transform: 'none' }], timing)
  }, [text])

  return <span className={`score-value ${className}`.trimEnd()} ref={box} aria-hidden="true">
    <span ref={outgoing} className="score-outgoing" />
    <span ref={current} className="score-current">{text}</span>
  </span>
}
