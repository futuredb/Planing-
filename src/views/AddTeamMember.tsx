import { Notification } from '../ui/Notifications'
import { useRef, useState, type FormEvent } from 'react'
import { readTeamPhoto } from '../storage'
import { useStore } from '../store-context'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'

const customRole = 'new'
const rolePrefix = 'role:'
const maxPhotoSize = 12 * 1024 * 1024

export function AddTeamMember({ onAdd, onClose }: { onAdd: (id: string) => void; onClose: () => void }) {
  const { addMember, rolesCatalog, state } = useStore()
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef(false)
  const [selected, setSelected] = useState('')
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const offered = new Set(Object.values(state.roles))
  const availableRoles = rolesCatalog.map(role => ({
    value: rolePrefix + role.id, label: role.name, icon: role.icon, disabled: offered.has(role.id),
  }))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') ?? '').trim()
    const photo = form.get('photo')
    const roleName = String(form.get('roleName') ?? '').trim()
    const hint = String(form.get('duty') ?? '').trim()
    const existing = availableRoles.find(option => option.value === selected)

    if (!name) return setError('Укажите имя участника.')
    if (selected === customRole && !roleName) return setError('Укажите название роли.')
    if (selected === customRole && rolesCatalog.some(role => role.name.toLocaleLowerCase('ru') === roleName.toLocaleLowerCase('ru'))) {
      return setError('Такая роль уже есть. Выберите её из списка или введите другое название.')
    }
    if (existing?.disabled) return setError('Эту роль уже назначили другому участнику. Выберите другую.')
    if (!(photo instanceof File) || !photo.type.startsWith('image/') || photo.size > maxPhotoSize) {
      return setError('Выберите изображение до 12 МБ.')
    }

    pending.current = true
    setReading(true)
    setError('')
    try {
      const avatar = await readTeamPhoto(photo)
      if (!dialog.current?.open) return
      const role = selected === customRole
        ? { name: roleName, icon: 'tag' as const, ...(hint ? { hint } : {}) }
        : existing?.value.slice(rolePrefix.length)
      onAdd(addMember({ name, avatar, role }))
      dialog.current.close()
    } catch {
      if (dialog.current?.open) setError('Не удалось открыть изображение. Выберите другое фото.')
    } finally {
      pending.current = false
      setReading(false)
    }
  }

  return (
    <Modal ref={dialog} openOnMount aria-labelledby="team-add-title" onClose={onClose}>
      <form className="modal-form" noValidate onSubmit={submit}>
        <header className="modal-header"><h2 id="team-add-title">Новая карточка</h2></header>
        <div className="modal-body modal-fields">
          <div className="modal-field">
            <label htmlFor="team-add-name">Имя</label>
            <input id="team-add-name" className="modal-input" name="name" required maxLength={80} />
          </div>
          <div className="modal-field">
            <label htmlFor="team-add-role">Роль</label>
            <Select id="team-add-role" ariaLabel="Роль" value={selected} onValueChange={setSelected} disabled={reading}
              options={[{ value: '', label: 'Без роли' }, ...availableRoles, { value: customRole, label: 'Своя роль…', icon: 'plus' }]} />
          </div>
          {selected === customRole && <>
            <div className="modal-field">
              <label htmlFor="team-add-role-name">Название роли</label>
              <input id="team-add-role-name" className="modal-input" name="roleName" required maxLength={80} />
            </div>
            <div className="modal-field">
              <label htmlFor="team-add-duty">Обязанности</label>
              <textarea id="team-add-duty" className="modal-input team-add-duty" name="duty" rows={2} />
            </div>
          </>}
          <div className="modal-field">
            <label htmlFor="team-add-photo">Фото</label>
            <input id="team-add-photo" className="team-add-photo" name="photo" type="file" accept="image/*" required />
          </div>
        </div>
        {error && <Notification tone="error" message={error} onDismiss={() => setError('')} />}
        <footer className="modal-footer">
          <button type="button" className="secondary-button" onClick={() => dialog.current?.close()}>Отмена</button>
          <button type="submit" className="primary-button" disabled={reading}>{reading ? 'Открываем фото…' : 'Добавить'}</button>
        </footer>
      </form>
    </Modal>
  )
}
