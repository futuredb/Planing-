import { Notification } from '../ui/Notifications'
import { useLayoutEffect, useRef, useState } from 'react'
import { ROLE_ICONS } from '../roles'
import type { GoalDetails, GoalIcon } from '../types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { GrowingTextarea } from '../ui/GrowingTextarea'
import './week-goal-drawer.css'

const icons = { briefcase: 'Портфель', ...ROLE_ICONS }

export function WeekGoalDialog({ mode, title, details, mobile, onSave, onClose }: {
  mode: 'create' | 'edit' | 'delete'
  title: string
  details: GoalDetails
  mobile: boolean
  onSave: (title: string, details: GoalDetails) => string | undefined
  onClose: () => void
}) {
  const deleting = mode === 'delete'
  const mobileDrawer = mobile && mode === 'create'
  const focusName = mode === 'edit' || !window.matchMedia('(max-width: 767px), (pointer: coarse)').matches
  const dialog = useRef<HTMLDialogElement>(null)
  const nameField = useRef<HTMLTextAreaElement>(null)
  const [name, setName] = useState(title)
  const [icon, setIcon] = useState<GoalIcon>(details.icon)
  const [error, setError] = useState('')
  useLayoutEffect(() => {
    if (focusName && !deleting) nameField.current?.focus({ preventScroll: true })
  }, [deleting, focusName])

  return <Modal ref={dialog} openOnMount fitVisualViewport={mobileDrawer}
    className={mobileDrawer ? 'mobile-nav-drawer week-goal-drawer' : undefined}
    role={deleting ? 'alertdialog' : undefined} aria-labelledby="week-goal-dialog-title" onClose={onClose}>
    <form className="modal-form" onKeyDown={event => {
      if (!deleting && !event.nativeEvent.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        event.currentTarget.requestSubmit()
      }
    }} onSubmit={event => {
      event.preventDefault()
      if (!deleting && !name.trim()) return
      const problem = onSave(deleting ? '' : name.trim(), { icon })
      if (problem) setError(problem)
      else dialog.current?.close()
    }}>
      <header className="modal-header"><h2 id="week-goal-dialog-title">{deleting ? 'Удалить цель?' : mode === 'create' ? 'Новая цель недели' : 'Цель недели'}</h2></header>
      <div className="modal-body modal-fields">
        {deleting ? <p className="modal-copy">{title}</p> : <>
          <div className="week-goal-icon-picker">
            <fieldset>
              <legend>Иконка</legend>
              <div className="modal-icon-grid">
                {(Object.entries(icons) as [GoalIcon, string][]).map(([value, label]) => (
                  <label key={value} title={label}>
                    <input type="radio" name="goal-icon" value={value} checked={value === icon}
                      aria-label={label} onChange={() => setIcon(value)} />
                    <Icon name={value} size={20} />
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="modal-field">
            <label htmlFor="week-goal-name">Название</label>
            <GrowingTextarea id="week-goal-name" ref={nameField} required value={name} onChange={event => setName(event.target.value)} />
          </div>
        </>}
      </div>
      {error && <Notification tone="error" message={error} onDismiss={() => setError('')} />}
      <footer className="modal-footer">
        <button type="button" autoFocus={deleting} className="secondary-button" onClick={() => dialog.current?.close()}>Отмена</button>
        <button type="submit" className={deleting ? 'danger-button' : 'primary-button'} disabled={!deleting && !name.trim()}>
          {deleting ? 'Удалить' : mode === 'create' ? 'Создать' : 'Сохранить'}
        </button>
      </footer>
    </form>
  </Modal>
}
