import { useRef, useState } from 'react'
import { uid, weekLabel } from '../dates'
import { ROLE_ICONS, roleById, type RoleIconName } from '../roles'
import { useStore } from '../store-context'
import type { Member } from '../types'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { Notification } from '../ui/Notifications'
import { Select } from '../ui/Select'

export function RoleEditor({ member, onClose }: { member: Member; onClose: () => void }) {
  const { state, weekId, rolesCatalog, saveWeekRole } = useStore()
  const assignedElsewhere = new Set(Object.entries(state.roles)
    .filter(([id]) => id !== member.id).map(([, roleId]) => roleId))
  const initial = roleById(state.roles[member.id], rolesCatalog)
    ?? rolesCatalog.find(role => !assignedElsewhere.has(role.id))
  const [selectedId, setSelectedId] = useState(initial?.id ?? '')
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<RoleIconName>(initial?.icon ?? 'tag')
  const dialog = useRef<HTMLDialogElement>(null)
  const selected = roleById(selectedId, rolesCatalog)
  const duplicate = !selected && rolesCatalog.find(role =>
    role.name.toLocaleLowerCase('ru') === name.trim().toLocaleLowerCase('ru'))
  const unavailable = assignedElsewhere.has(selectedId)
  const canSave = selected ? !unavailable : name.trim().length > 0 && !duplicate

  return (
    <Modal ref={dialog} openOnMount
      aria-labelledby="edit-role-title" aria-describedby="edit-role-context" onClose={onClose}>
      <form className="modal-form" onSubmit={event => {
        event.preventDefault()
        if (!canSave) return
        saveWeekRole(member.id, { id: selected?.id ?? uid(), name: selected?.name ?? name.trim(), icon })
        dialog.current?.close()
      }}>
        <header className="modal-header">
          <div>
            <h2 id="edit-role-title">Роль на неделю</h2>
            <p className="modal-caption" id="edit-role-context">{member.name} · {weekLabel(weekId)}</p>
          </div>
        </header>
        <div className="modal-body modal-fields">
          <div className="modal-field">
            <label htmlFor="member-week-role">Роль</label>
            <Select id="member-week-role" ariaLabel="Роль" value={selectedId} aria-invalid={unavailable}
              onValueChange={value => {
                setSelectedId(value)
                setIcon(roleById(value, rolesCatalog)?.icon ?? 'tag')
              }} options={[
                ...rolesCatalog.map(role => ({ value: role.id, label: role.name, icon: role.icon, disabled: assignedElsewhere.has(role.id) })),
                { value: '', label: 'Своя роль…', icon: 'plus' },
              ]} />
          </div>
          {!selected && (
            <div className="modal-field">
              <label htmlFor="member-role-name">Название роли</label>
              <input className="modal-input" id="member-role-name" name="role-name" autoComplete="off" required maxLength={80} value={name} onChange={event => setName(event.target.value)}
                placeholder="Например, Редактор…" aria-invalid={Boolean(duplicate)} />
            </div>
          )}
          <fieldset>
            <legend>Иконка роли</legend>
            <div className="modal-icon-grid">
              {(Object.entries(ROLE_ICONS) as [RoleIconName, string][]).map(([value, label]) => (
                <label key={value} title={label}>
                  <input type="radio" name="role-icon" value={value} checked={value === icon}
                    aria-label={label} onChange={() => setIcon(value)} />
                  <Icon name={value} size={20} />
                </label>
              ))}
            </div>
            <p className="modal-caption">{ROLE_ICONS[icon]}</p>
          </fieldset>
        </div>
        {unavailable && <Notification tone="error" message="Эту роль уже назначили другому участнику. Выберите другую." />}
        {duplicate && <Notification tone="error" message={assignedElsewhere.has(duplicate.id)
          ? 'Эта роль уже назначена. Введите другое название.'
          : 'Такая роль уже есть. Выберите её из списка или введите другое название.'} />}
        <footer className="modal-footer">
          <button type="button" className="secondary-button" onClick={() => dialog.current?.close()}>Отмена</button>
          <button type="submit" className="primary-button" disabled={!canSave}>Сохранить</button>
        </footer>
      </form>
    </Modal>
  )
}
