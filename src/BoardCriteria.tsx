import { useId, useRef, useState } from 'react'
import { uid } from './dates'
import { useStore } from './store-context'
import type { Criterion } from './types'
import { Icon } from './ui/Icon'
import { Modal } from './ui/Modal'
import { Notification } from './ui/Notifications'

export function BoardCriteria({ mobile }: { mobile: boolean }) {
  const { state } = useStore()
  const [newId, setNewId] = useState<string | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const heading = useId()
  const rows: { id: string; criterion?: Criterion }[] = state.criteria.map(criterion => ({ id: criterion.id, criterion }))
  if (newId) rows.push({ id: newId })

  return <section className="settings-section" aria-labelledby={heading}>
    <div className="settings-criteria-heading">
      <h4 id={heading}>Критерии оценки</h4>
      <button type="button" className="secondary-button compact-button" ref={addButton} aria-label="Добавить критерий"
        disabled={newId !== null} onClick={() => setNewId(uid())}>
        <Icon name="plus" size={16} />{mobile ? 'Добавить' : 'Добавить критерий'}
      </button>
    </div>
    {rows.length > 0 ? <div className="settings-criteria-list settings-stacked-list">
      {rows.map(({ id, criterion }) => (
        <CriterionSetting key={id} id={id} criterion={criterion} onDraftClose={() => setNewId(null)}
          focusAdd={() => requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }))} />
      ))}
    </div> : <p>Критерии пока не заданы.</p>}
  </section>
}

function CriterionSetting({ id, criterion, onDraftClose, focusAdd }: {
  id: string
  criterion?: Criterion
  onDraftClose: () => void
  focusAdd: () => void
}) {
  const { addCriterion, updateCriterion, removeCriterion } = useStore()
  const nameField = useRef<HTMLInputElement>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const deleteDialogId = useId()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [draft, setDraft] = useState<{ name?: string; maximum?: string }>({})
  const [invalidField, setInvalidField] = useState('')
  const savedName = criterion?.name ?? ''
  const savedMax = criterion?.max ?? 3
  const name = draft.name ?? savedName
  const maximum = draft.maximum ?? String(savedMax)
  const max = Number(maximum)
  const nameChanged = name.trim() !== savedName.trim()
  const maxChanged = max !== savedMax
  const dirty = criterion ? nameChanged || maxChanged : nameChanged
  const preserveLegacyMax = !maxChanged && (max < 0.5 || max > 100 || !Number.isInteger(max * 2))

  function removeRow(restoreFocus: boolean) {
    const row = nameField.current?.form
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling
    if (criterion) removeCriterion(id)
    else onDraftClose()
    if (restoreFocus) {
      const nextField = neighbor?.querySelector<HTMLInputElement>('input[name="name"]')
      if (nextField) nextField.focus({ preventScroll: true })
      else focusAdd()
    }
  }

  return <form className="settings-criterion" aria-label={criterion ? `Критерий «${savedName}»` : 'Новый критерий'}
    onInvalid={event => {
      event.preventDefault()
      const field = event.currentTarget.querySelector<HTMLInputElement>('input:invalid')
      if (!field || field !== event.target) return
      setInvalidField(field.name)
      field.focus()
    }}
    onSubmit={event => {
      event.preventDefault()
      if (!dirty) return
      const step = max <= 3 ? 0.5 : 1
      if (criterion) {
        updateCriterion(id, {
          ...(nameChanged && { name: name.trim() }),
          ...(maxChanged && { max, step }),
        })
      } else {
        addCriterion({ id, name: name.trim(), max, step })
        onDraftClose()
      }
      if (event.currentTarget.querySelector('button[type="submit"]:focus-visible')) {
        nameField.current?.focus({ preventScroll: true })
      }
      setInvalidField('')
      setDraft({})
    }}>
    <input className="modal-input settings-criterion-name" name="name" aria-label="Название"
      ref={nameField} autoFocus={!criterion} required pattern={'.*\\S.*'} placeholder="Название"
      value={name} aria-invalid={invalidField === 'name' || undefined} onChange={event => {
        if (invalidField === 'name') setInvalidField('')
        const value = event.currentTarget.value
        setDraft(current => ({ ...current, name: value === savedName ? undefined : value }))
      }} />
    <label className="settings-criterion-max">
      <span aria-hidden="true">до</span>
      <input className="modal-input" name="maximum" aria-label="Максимум баллов" type="number" required
        min={preserveLegacyMax ? undefined : 0.5} max={preserveLegacyMax ? undefined : 100}
        step={preserveLegacyMax ? 'any' : 0.5} value={maximum}
        aria-invalid={invalidField === 'maximum' || undefined} onChange={event => {
          if (invalidField === 'maximum') setInvalidField('')
          const value = event.currentTarget.value
          setDraft(current => ({ ...current, maximum: value === String(savedMax) ? undefined : value }))
        }} />
    </label>
    {invalidField && <Notification tone="error"
      message={invalidField === 'name' ? 'Укажите название критерия.' : 'Укажите максимум от 0,5 до 100 с шагом 0,5.'}
      onDismiss={() => setInvalidField('')} />}
    <div className="settings-criterion-actions">
      <button type="submit" className="primary-button compact-button settings-criterion-save"
        aria-label="Сохранить критерий" disabled={!dirty}>Сохранить</button>
      <button type="button" className="icon-button danger-icon"
        aria-label={criterion ? `Удалить критерий «${savedName}»` : 'Отменить добавление критерия'}
        title={criterion ? 'Удалить критерий' : 'Отменить добавление'} onClick={event => {
          if (criterion) {
            event.currentTarget.focus({ preventScroll: true })
            setConfirmDelete(true)
          } else {
            removeRow(event.currentTarget.matches(':focus-visible'))
          }
        }}><Icon name="trash" size={16} /></button>
    </div>
    {confirmDelete && criterion && (
      <Modal ref={deleteDialog} openOnMount className="criterion-delete-dialog"
        role="alertdialog" aria-labelledby={`${deleteDialogId}-title`}
        aria-describedby={`${deleteDialogId}-description`}
        onClose={event => {
          event.stopPropagation()
          setConfirmDelete(false)
        }} onBackdrop={() => deleteDialog.current?.close()}>
        <header className="modal-header"><h2 id={`${deleteDialogId}-title`}>Удалить критерий?</h2></header>
        <div className="modal-body">
          <p className="modal-copy" id={`${deleteDialogId}-description`}>
            Критерий «{savedName}» больше не будет учитываться в оценках задач.
          </p>
        </div>
        <footer className="modal-footer">
          <button type="button" className="secondary-button" autoFocus onClick={() => deleteDialog.current?.close()}>
            Отмена
          </button>
          <button type="button" className="danger-button" onClick={event => {
            const restoreFocus = event.currentTarget.matches(':focus-visible')
            deleteDialog.current?.close()
            removeRow(restoreFocus)
          }}>Удалить</button>
        </footer>
      </Modal>
    )}
  </form>
}
