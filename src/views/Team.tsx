import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { roleById, type WeekRole } from '../roles'
import type { Member } from '../types'
import { useStore } from '../store-context'
import { Icon } from '../ui/Icon'
import { Modal } from '../ui/Modal'
import { weekLabel } from '../dates'
import { TeamPortrait } from './TeamPortrait'
import { RosterText } from './RosterText'
import { RoleEditor } from './RoleEditor'
import { AddTeamMember } from './AddTeamMember'
import './team.css'

export function Team({ addDock }: { addDock?: HTMLDivElement | null }) {
  const { state, rolesCatalog, weekId, rollWeekRoles } = useStore()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [addedId, setAddedId] = useState<string | null>(null)
  const editing = state.members.find(member => member.id === editingId)
  const addedCard = useRef<HTMLLIElement>(null)
  const shuffleDialog = useRef<HTMLDialogElement>(null)

  useLayoutEffect(() => {
    if (adding || !addedId) return
    const card = addedCard.current
    card?.scrollIntoView({ block: 'nearest' })
    card?.querySelector('button')?.focus({ preventScroll: true })
  }, [addedId, adding])

  const addInDock = addDock !== undefined
  const addButton = (
    <button type="button" className={addInDock ? 'tool-trigger mobile-dock-trigger' : 'secondary-button team-add-button'}
      aria-label="Добавить карточку"
      aria-haspopup="dialog" onClick={() => { setAddedId(null); setAdding(true) }}>
      <Icon name="plus" size={addInDock ? 23 : 16} />{!addInDock && 'Добавить'}
    </button>
  )

  return (
    <section className="page team-page team-portraits" aria-labelledby="team-title">
      {addDock && createPortal(addButton, addDock)}
      <div className="team-page-actions">
        {!addInDock && addButton}
        <button type="button" className="secondary-button team-shuffle-button" aria-haspopup="dialog"
          onClick={() => shuffleDialog.current?.showModal()}>
          <Icon name="dice" size={16} />Перемешать роли…
        </button>
      </div>
      <ul className="team-list roster" aria-label="Участники и роли на выбранную неделю">
        {state.members.map(member => <RosterPerson key={member.id} member={member}
          cardRef={member.id === addedId ? addedCard : undefined}
          role={roleById(state.roles[member.id], rolesCatalog)} onEditRole={() => setEditingId(member.id)} />)}
      </ul>
      {adding && <AddTeamMember onAdd={setAddedId} onClose={() => setAdding(false)} />}
      {editing && <RoleEditor key={weekId + editing.id} member={editing} onClose={() => setEditingId(null)} />}
      <Modal ref={shuffleDialog} role="alertdialog" aria-labelledby="shuffle-roles-title"
        onBackdrop={() => shuffleDialog.current?.close()}>
        <header className="modal-header"><h2 id="shuffle-roles-title">Перемешать роли?</h2></header>
        <div className="modal-body"><p className="modal-copy">Роли распределяются по вторникам. Перемешивание заменит назначения на {weekLabel(weekId)}.</p></div>
        <footer className="modal-footer">
          <button type="button" className="secondary-button" onClick={() => shuffleDialog.current?.close()}>
            {addInDock ? 'Отмена' : 'Оставить как есть'}
          </button>
          <button type="button" className="primary-button" onClick={() => { rollWeekRoles(); shuffleDialog.current?.close() }}>
            Перемешать
          </button>
        </footer>
      </Modal>
    </section>
  )
}

function RosterPerson({ member, role, onEditRole, cardRef }: {
  member: Member; role: WeekRole | null; onEditRole: () => void; cardRef?: Ref<HTMLLIElement>
}) {
  const { patchMember } = useStore()
  const name = member.name.trim() || 'Без имени'
  return (
    <li className="roster-person" ref={cardRef} aria-label={`Карточка участника: ${name}`}>
      <TeamPortrait member={member} onSave={avatar => patchMember(member.id, { avatar })}>
        <RosterText value={member.name} owner={name} onSave={value => patchMember(member.id, { name: value })} />
      </TeamPortrait>
      <button type="button" className="roster-role" onClick={onEditRole}
        data-role-glyph={role?.icon} title={role?.name}
        aria-haspopup="dialog" aria-label={`Настроить роль: ${name}`} aria-description={role?.name ?? 'Роль не назначена'}>
        <Icon name={role?.icon ?? 'plus'} size={14} />
        <span>{role?.name ?? 'Без роли'}</span>
      </button>
    </li>
  )
}
