import { useRef, useState } from 'react'

export function RosterText({ value, owner, onSave }: {
  value: string
  owner: string
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null)
  const cancelled = useRef(false)
  const composing = useRef(false)
  const text = draft?.text ?? value
  const placeholder = 'Без имени'

  return (
    <div className="roster-text roster-name">
      <span className="roster-text-measure" aria-hidden="true">{text || placeholder}{'\u200b'}</span>
      <textarea rows={1} aria-label={`Изменить имя: ${owner}`} title="Изменить имя"
        aria-multiline={false} enterKeyHint="done" spellCheck={false}
        placeholder={placeholder} value={text}
        onFocus={() => { cancelled.current = false }}
        onChange={event => {
          const next = event.target.value
          setDraft(previous => {
            const base = previous?.base ?? value
            return next === base ? null : { base, text: next }
          })
        }}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onKeyDown={event => {
          if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            cancelled.current = true
            event.currentTarget.blur()
          } else if (event.key === 'Enter') {
            event.preventDefault()
            event.currentTarget.blur()
          }
        }}
        onBlur={event => {
          if (draft && !cancelled.current) {
            const next = event.currentTarget.value.replace(/[\r\n]+/g, ' ').trim()
            if (next && next !== draft.base.trim() && next !== value) onSave(next)
          }
          composing.current = false
          setDraft(null)
        }}
      />
    </div>
  )
}
