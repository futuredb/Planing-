import { useId, useRef, useState } from 'react'
import { Avatar } from './Avatar'
import { UnknownFace, unknownAssigneeName } from './UnknownAssignee'
import { endDetach } from './detach'
import { endMemberDrag, startMemberDrag } from './member'
import { useStore } from './store-context'
import type { Item } from './types'
import { Icon } from './ui/Icon'

export function AssignedFace({ item, showName }: { item: Item; showName?: boolean }) {
  const { assignItem } = useStore()
  return <AssigneePicker value={item.assigneeId} cardId={item.id} showName={showName} onChange={id => assignItem(item.id, id)} />
}

export function AssigneePicker({ value, cardId, showName = false, onChange }: {
  value: string | null
  cardId?: string
  showName?: boolean
  onChange: (id: string | null) => void
}) {
  const { state, assignItem, peelSticker } = useStore()
  const member = state.members.find(person => person.id === value)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const name = member?.name ?? unknownAssigneeName
  const triggerClass = cardId
    ? `owner-chip assignee-trigger${showName ? ' assignee-trigger-with-name' : ''}`
    : 'quick-task-chip quick-task-assignee'

  function select(id: string | null) {
    popover.current?.hidePopover()
    trigger.current?.focus({ preventScroll: true })
    if (value !== id) onChange(id)
  }

  return <>
    <button type="button" ref={trigger} className={triggerClass} draggable={Boolean(cardId)}
      popoverTarget={menuId} aria-controls={menuId} aria-expanded={open}
      title={`Сменить исполнителя · ${name}`} aria-label={cardId ? `Сменить исполнителя: ${name}` : 'Исполнитель'}
      onDragStart={event => {
        if (!cardId) return
        event.stopPropagation()
        popover.current?.hidePopover()
        startMemberDrag(event, member?.id ?? null, member ? cardId : undefined)
      }}
      onDragEnd={() => {
        if (!cardId) return
        endMemberDrag()
        if (member) endDetach({ peelSticker, unassign: id => assignItem(id, null) })
      }}>
      {member ? <Avatar member={member} size="card" /> : <UnknownFace />}
      {cardId && showName && <span>{name}</span>}
      {!cardId && <><span className="quick-task-assignee-name">{member?.name ?? 'Исполнитель'}</span><Icon name="down" size={13} /></>}
    </button>
    <div popover="auto" id={menuId} ref={popover} role="group" aria-label="Выбор исполнителя"
      className="assignee-menu" onToggle={event => setOpen(event.newState === 'open')}>
      {open && [null, ...state.members].map(person => {
        const selected = (person?.id ?? null) === (member?.id ?? null)
        return <button type="button" key={person?.id ?? ''} aria-pressed={selected}
          onClick={() => select(person?.id ?? null)}>
          {person ? <span aria-hidden="true"><Avatar member={person} size="card" /></span> : <UnknownFace />}
          <span>{person?.name ?? unknownAssigneeName}</span>
          {selected && <Icon name="check" size={15} />}
        </button>
      })}
    </div>
  </>
}
