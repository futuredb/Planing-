import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { Icon } from '../ui/Icon'
import { attachGoalSurface } from './goal-surface'
import { Modal } from '../ui/Modal'
import { GrowingTextarea } from '../ui/GrowingTextarea'

type SprintGoalProps = {
  weekStart: string
  value: string
  complete: boolean
  onChange: (value: string) => void
  onToggleComplete: () => void
}

export function SprintGoal({ weekStart, value, complete, onChange, onToggleComplete }: SprintGoalProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const surface = useRef<ReturnType<typeof attachGoalSurface>>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const editor = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(value)
  const original = useRef(value)
  const editButton = useRef<HTMLButtonElement>(null)
  const paragraph = useRef<HTMLDivElement>(null)
  const suffix = useRef<HTMLSpanElement>(null)
  const short = !value.includes('\n') && value.trim().length <= 32

  useLayoutEffect(() => {
    const copy = paragraph.current
    const label = suffix.current
    if (!copy || !label) return
    if (short || value.includes('\n')) {
      copy.style.removeProperty('--goal-line-width')
      return
    }

    function balance() {
      if (!copy || !label) return
      const context = document.createElement('canvas').getContext('2d')
      if (!context) return
      const style = getComputedStyle(copy)
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      context.letterSpacing = style.letterSpacing
      const labelWidth = label.getBoundingClientRect().width + context.measureText(' ').width
      const total = context.measureText(value).width + labelWidth
      // Choose a real space after halfway, nearest a 54:46 split. Only the measure
      // changes: the display wrap is independent of the stored line breaks.
      let firstLine = total
      let width = 0
      for (const [, spaces, word] of value.matchAll(/(\s*)(\S+)/gu)) {
        width += context.measureText(spaces + word).width
        if (/^(и|а|в|во|к|с|со|на|по|о|об|из|от|у|за|до|без|для|под|над)$/iu.test(word)) continue
        if (width >= total / 2 && Math.abs(width - total * .54) < Math.abs(firstLine - total * .54)) {
          firstLine = width
        }
        if (width >= total * .54) break
      }
      copy.style.setProperty('--goal-line-width', `${(firstLine + 1) / parseFloat(style.fontSize)}em`)
    }
    balance()
    document.fonts.addEventListener('loadingdone', balance)
    return () => document.fonts.removeEventListener('loadingdone', balance)
  }, [value, short])

  const week = Math.floor(Date.parse(weekStart) / (7 * 86_400_000))
  const seed = Math.imul(week, 0x9e3779b1) >>> 0
  // The golden angle gives neighboring weeks distinct palettes, including across New Year.
  const nominalHue = ((week * 137.507764 + 279) % 360 + 360) % 360
  const rimOffset = 14 + seed % 22
  // Reserve green for completion, including the highlight nine degrees beyond the rim.
  const lastWarmHue = 112 - rimOffset - 9
  const firstCoolHue = 183
  const allowedArc = 360 - firstCoolHue + lastWarmHue
  const hue = nominalHue >= lastWarmHue && nominalHue < firstCoolHue
    ? (firstCoolHue + (nominalHue - lastWarmHue) / (firstCoolHue - lastWarmHue) * allowedArc) % 360
    : nominalHue
  const rimHue = hue + rimOffset
  const centerX = 40 + ((seed >>> 8) % 21)
  const centerY = 44 + ((seed >>> 16) % 13)
  const colors = {
    '--goal-hue': hue.toFixed(2),
    '--goal-rim-hue': rimHue.toFixed(2),
    '--goal-center-x': `${centerX}%`,
    '--goal-center-y': `${centerY}%`,
  } as CSSProperties

  useLayoutEffect(() => {
    if (!canvas.current) return
    const renderer = attachGoalSurface(canvas.current, [hue, rimHue, centerX / 100, centerY / 100])
    surface.current = renderer
    return () => {
      renderer?.dispose()
      surface.current = null
    }
  }, [hue, rimHue, centerX, centerY])

  useLayoutEffect(() => {
    surface.current?.setCompleted(complete)
  }, [complete, hue, rimHue, centerX, centerY])

  function openEditor() {
    const input = editor.current
    const panel = dialog.current
    if (!input || !panel) return
    original.current = value
    setDraft(value)
    panel.showModal()
    input.focus()
  }

  function toggleComplete(event: MouseEvent<HTMLButtonElement>) {
    surface.current?.arm(event.currentTarget, event.detail > 0 ? [event.clientX, event.clientY] : undefined)
    onToggleComplete()
  }

  return (
    <>
      <div className="goal-field" style={colors} data-complete={complete}>
        <canvas ref={canvas} className="goal-surface" aria-hidden="true" />
        <div className={short ? 'goal-copy short' : 'goal-copy'} ref={paragraph}>
          <span id="sprint-goal" className="goal-value">{value || 'Пока не задана'}</span>{short ? null : ' '}
          <span ref={suffix} className="goal-suffix">Цель недели</span>
        </div>
        <div className="goal-actions">
          <button
            type="button"
            className="goal-switch"
            role="switch"
            aria-label="Цель выполнена"
            aria-checked={complete}
            title={complete ? 'Снять отметку о выполнении' : 'Отметить цель выполненной'}
            onClick={toggleComplete}
          >
            <span className="goal-switch-track" aria-hidden="true" />
          </button>
          <button
            ref={editButton}
            type="button"
            className="icon-button goal-edit"
            aria-label="Редактировать цель недели"
            aria-haspopup="dialog"
            title="Редактировать цель недели"
            onClick={openEditor}
          >
            <Icon name="edit" size={20} />
          </button>
        </div>
      </div>
      <Modal
        ref={dialog}
        aria-labelledby="sprint-goal-dialog-title"
        onClose={() => editButton.current?.focus()}
      >
        <form className="modal-form" onSubmit={event => {
          event.preventDefault()
          if (draft !== original.current && draft !== value) onChange(draft)
          dialog.current?.close()
        }}>
          <header className="modal-header"><h2 id="sprint-goal-dialog-title">Цель недели</h2></header>
          <div className="modal-body"><GrowingTextarea ref={editor} aria-labelledby="sprint-goal-dialog-title" placeholder="Добавить цель…"
            value={draft} onChange={event => setDraft(event.target.value)} /></div>
          <footer className="modal-footer">
            <button type="button" className="secondary-button" onClick={() => dialog.current?.close()}>Отмена</button>
            <button type="submit" className="primary-button">Сохранить</button>
          </footer>
        </form>
      </Modal>
    </>
  )
}
