import { useId, useLayoutEffect, useState, type FormEventHandler, type KeyboardEvent, type KeyboardEventHandler, type ReactNode, type RefObject } from 'react'
import { Modal, NavDrawerHeader } from '../ui/Modal'
import './mobile-task-composer.css'

const sections = [
  { id: 'details', label: 'Задача' },
  { id: 'properties', label: 'Свойства' },
  { id: 'scores', label: 'Оценки' },
] as const
type Section = typeof sections[number]['id']

export function MobileTaskComposer({ dialog, details, properties, scores, feedback, canCreate,
  onSubmit, onFormKey, onClose }: {
  dialog: RefObject<HTMLDialogElement | null>
  details: ReactNode
  properties: ReactNode
  scores: ReactNode
  feedback: ReactNode
  canCreate: boolean
  onSubmit: FormEventHandler<HTMLFormElement>
  onFormKey: KeyboardEventHandler<HTMLFormElement>
  onClose: () => void
}) {
  const [section, setSection] = useState<Section>('details')
  const id = useId()

  useLayoutEffect(() => {
    const shell = dialog.current
    return () => shell?.close()
  }, [dialog])

  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const index = sections.findIndex(entry => entry.id === section)
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = (index + sections.length - 1) % sections.length; break
      case 'ArrowRight': next = (index + 1) % sections.length; break
      case 'Home': next = 0; break
      case 'End': next = sections.length - 1; break
      default: return
    }
    event.preventDefault()
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
    setSection(sections[next].id)
  }

  const panels = { details, properties, scores }

  return <Modal ref={dialog} openOnMount fitVisualViewport className="mobile-nav-drawer mobile-task-composer"
    aria-labelledby="quick-task-heading" onClose={() => { if (!dialog.current?.open) onClose() }}>
    <NavDrawerHeader heading={<h2 id="quick-task-heading">Новая задача</h2>}
      closeLabel="Закрыть создание задачи" onClose={() => dialog.current?.close()} />
    <form className="modal-form task-page" onSubmit={onSubmit} onKeyDown={onFormKey}>
      <div className="mobile-compose-tabs" role="tablist" aria-label="Разделы новой задачи" onKeyDown={onTabKey}>
        {sections.map(({ id: key, label }) => <button key={key} type="button" role="tab"
          id={`${id}-${key}-tab`} aria-controls={`${id}-${key}`}
          aria-selected={section === key} tabIndex={section === key ? 0 : -1}
          onClick={event => {
            event.currentTarget.focus({ preventScroll: true })
            setSection(key)
          }}>{label}</button>)}
      </div>
      {sections.map(({ id: key }) => <div key={key} className="mobile-compose-panel" hidden={section !== key}
        role="tabpanel" id={`${id}-${key}`} aria-labelledby={`${id}-${key}-tab`} tabIndex={0}>
        {panels[key]}
      </div>)}
      <footer className="mobile-compose-footer">
        <button type="submit" className="primary-button" disabled={!canCreate}>Создать</button>
      </footer>
      {feedback}
    </form>
  </Modal>
}
