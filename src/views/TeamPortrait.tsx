import { Notification } from '../ui/Notifications'
import { useRef, useState, type ReactNode } from 'react'
import { DEFAULT_AVATARS } from '../member'
import { readTeamPhoto } from '../storage'
import type { Member } from '../types'
import { Icon } from '../ui/Icon'

export function TeamPortrait({ member, children, onSave }: {
  member: Member
  children: ReactNode
  onSave: (avatar: string) => void
}) {
  const [photo, setPhoto] = useState<{ base: string; src: string } | null>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [broken, setBroken] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const photoButton = useRef<HTMLButtonElement>(null)
  const name = member.name.trim() || 'Без имени'
  const src = photo?.src || member.avatar || DEFAULT_AVATARS[member.id]
  const conflict = photo && photo.base !== member.avatar && photo.src !== member.avatar

  async function choose(file?: File) {
    if (!file) return
    setPhoto(null)
    setError('')
    if (!file.type.startsWith('image/')) {
      setError('Выберите файл изображения.')
      return
    }
    setReading(true)
    try {
      setPhoto({ base: member.avatar, src: await readTeamPhoto(file) })
    } catch {
      setError('Не удалось открыть изображение. Выберите другое фото.')
    } finally { setReading(false) }
  }

  function finish(save: boolean) {
    if (save && photo) onSave(photo.src)
    setPhoto(null)
    photoButton.current?.focus({ preventScroll: true })
  }

  return (
    <div className="roster-portrait" onKeyDown={e => {
      if (e.key === 'Escape' && photo) { e.preventDefault(); finish(false) }
    }}>
      <button ref={photoButton} type="button" className="roster-photo" aria-label={`Изменить фото: ${name}`}
        disabled={reading} title="Изменить фото" onClick={() => picker.current?.click()}>
        {src && src !== broken
          ? <img src={src} alt="" onError={() => setBroken(src)} />
          : <span className="roster-initial" aria-hidden="true">{Array.from(name)[0]}</span>}
        <span className="roster-edit"><Icon name="image" size={16} /></span>
      </button>
      <input hidden ref={picker} type="file" accept="image/*" aria-label={`Файл фото: ${name}`} onChange={event => {
        void choose(event.target.files?.[0])
        event.target.value = ''
      }} />
      <div className="roster-caption">{children}</div>
      {error && <Notification tone="error" message={error} onDismiss={() => setError('')} />}
      {reading && <Notification tone="info" message="Открываем фото…" />}
      {conflict && <Notification message="Фото участника уже изменилось." />}
      {photo && <div className="roster-photo-actions">
        <div className="roster-edit-actions">
          <button className="primary-icon-button" type="button" title="Сохранить фото" aria-label={conflict ? 'Сохранить своё фото' : 'Сохранить фото'} onClick={() => finish(true)}><Icon name="check" size={16} /></button>
          <button type="button" title="Отменить" aria-label="Отменить выбор фото" onClick={() => finish(false)}><Icon name="close" size={16} /></button>
        </div>
      </div>}
    </div>
  )
}
