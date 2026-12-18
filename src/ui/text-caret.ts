import './text-caret.css'

function installTextPointers() {
  const root = document.documentElement
  for (const scheme of ['light', 'dark']) {
    const probe = document.createElement('span')
    probe.style.color = 'var(--accent)'
    probe.style.colorScheme = scheme
    document.body.append(probe)
    const ink = getComputedStyle(probe).color
    probe.remove()
    const edge = scheme === 'light' ? 'white' : '#151822'
    const path = 'M5 3.5h6M8 3.5v13M5 16.5h6'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="20" fill="none" stroke-linecap="round"><path d="${path}" stroke="${edge}" stroke-width="4"/><path d="${path}" stroke="${ink}" stroke-width="2.3"/></svg>`
    root.style.setProperty(`--text-pointer-${scheme}`, `url("data:image/svg+xml,${encodeURIComponent(svg)}") 8 10, text`)
  }
}

type Field = HTMLTextAreaElement | HTMLInputElement

// A fixed, clipped mirror measures the active native field without inserting anything into its text.
export function installTextCaret() {
  installTextPointers()
  const desktop = matchMedia('(hover: hover) and (pointer: fine) and (forced-colors: none)')
  const mirror = document.createElement('div')
  mirror.className = 'text-caret-measure'
  mirror.setAttribute('aria-hidden', 'true')
  const text = document.createTextNode('')
  const range = document.createRange()
  mirror.append(text)
  let field: Field | null = null
  let composing = false
  let frame = 0
  let lastOffset = -1
  const observer = new ResizeObserver(queue)

  function clear() {
    field?.removeAttribute('data-text-caret')
    lastOffset = -1
  }

  function draw() {
    frame = 0
    if (!field || !desktop.matches || composing || document.activeElement !== field || !document.hasFocus()
      || field.selectionStart === null || field.selectionStart !== field.selectionEnd) {
      clear()
      return
    }

    const offset = field.selectionStart
    const style = getComputedStyle(field)
    if (style.direction !== 'ltr' || style.writingMode !== 'horizontal-tb'
      || /[\u0590-\u08ff\u202a-\u202e\u2066-\u2069]/u.test(field.value)) {
      clear()
      return
    }
    const singleLine = field instanceof HTMLInputElement
    const left = parseFloat(style.paddingLeft)
    const top = parseFloat(style.paddingTop)
    const width = field.clientWidth - left - parseFloat(style.paddingRight)
    Object.assign(mirror.style, {
      width: `${width}px`, font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
      wordSpacing: style.wordSpacing, tabSize: style.tabSize, textAlign: style.textAlign, textIndent: style.textIndent,
      textTransform: style.textTransform, wordBreak: style.wordBreak, whiteSpace: singleLine ? 'pre' : 'pre-wrap',
    })

    const value = field.value + '\u200b'
    if (text.data !== value) text.data = value
    range.setStart(text, offset)
    range.setEnd(text, offset === field.value.length ? offset + 1 : offset)
    const rect = range.getBoundingClientRect()
    const bounds = mirror.getBoundingClientRect()
    const box = field.getBoundingClientRect()
    let x = field.clientLeft + left + rect.left - bounds.left - field.scrollLeft
    let y = field.clientTop + top - field.scrollTop + (singleLine
      ? (field.clientHeight - top - parseFloat(style.paddingBottom) - rect.height) / 2
      : rect.top - bounds.top)
    let height = rect.height

    // Native hit-testing catches bidi, soft-wrap affinity and OS-specific search decorations.
    const hit = document.caretPositionFromPoint?.(box.left + x, box.top + y + height / 2)
    if (hit && (hit.offsetNode !== field || hit.offset !== offset)) {
      clear()
      return
    }
    const native = hit?.getClientRect?.()
    if (native?.height) {
      x = native.left - box.left
      y = native.top - box.top
      height = native.height
    }
    if (!height || x < -1 || x > box.width + 1 || y < -1 || y + height > box.height + 1) {
      clear()
      return
    }
    field.style.setProperty('--caret-x', `${Math.max(0, Math.min(x, box.width - 2))}px`)
    field.style.setProperty('--caret-y', `${Math.max(0, y)}px`)
    field.style.setProperty('--caret-height', `${height}px`)
    field.setAttribute('data-text-caret', '')
    if (lastOffset !== offset) {
      const blink = field.getAnimations().find(animation => animation instanceof CSSAnimation && animation.animationName === 'text-caret-blink')
      if (blink) blink.currentTime = 0
    }
    lastOffset = offset
  }

  function queue() {
    if (field && !frame) frame = requestAnimationFrame(draw)
  }
  function stop() {
    clear()
    cancelAnimationFrame(frame)
    frame = 0
    field = null
    composing = false
    mirror.remove()
    observer.disconnect()
  }
  function focus() {
    stop()
    const element = document.activeElement
    if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement && ['text', 'search', 'tel', 'url'].includes(element.type))
      || element.readOnly || element.disabled || !desktop.matches || getComputedStyle(element).backgroundImage !== 'none') return
    field = element
    document.body.append(mirror)
    observer.observe(element)
    queue()
  }
  function composition(event: CompositionEvent) {
    if (event.target !== field) return
    composing = event.type === 'compositionstart'
    if (composing) clear()
    else queue()
  }

  const events = new AbortController()
  const options = { capture: true, signal: events.signal }
  document.addEventListener('focusin', focus, options)
  document.addEventListener('focusout', stop, options)
  document.addEventListener('selectionchange', queue, options)
  document.addEventListener('input', queue, options)
  document.addEventListener('scroll', queue, options)
  document.addEventListener('compositionstart', composition, options)
  document.addEventListener('compositionend', composition, options)
  document.fonts.addEventListener('loadingdone', queue, options)
  window.addEventListener('focus', queue, options)
  window.addEventListener('blur', clear, options)
  desktop.addEventListener('change', focus, options)
  focus()
  return () => {
    events.abort()
    stop()
  }
}
