import { useState, type RefObject } from 'react'
import { Icon } from './Icon'
import { Notification } from './Notifications'
import { useNotify } from './notification-context'

export function CopyTextButton({ label, text, source, className = 'secondary-button compact-button' }: {
  label: string
  text: string
  source: RefObject<HTMLPreElement | null>
  className?: string
}) {
  const notify = useNotify()
  const [manual, setManual] = useState(false)

  async function copy() {
    const field = source.current
    setManual(false)
    try {
      await navigator.clipboard.writeText(text)
      notify('Скопировано.', 'success')
    } catch {
      if (!field?.isConnected) return
      field.focus({ preventScroll: true })
      window.getSelection()?.selectAllChildren(field)
      setManual(true)
    }
  }

  return <>
    <button type="button" className={className} aria-label={label} title={label} onClick={copy}>
      <Icon name="copy" size={16} />
      <span>Копировать</span>
    </button>
    {manual && <Notification message="Скопируйте выделенный текст вручную." onDismiss={() => setManual(false)} />}
  </>
}
