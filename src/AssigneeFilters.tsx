import { useId } from 'react'
import { UnknownFace, unknownAssigneeName } from './UnknownAssignee'
import { Avatar } from './Avatar'
import { MemberRoleName } from './RoleChip'
import { endMemberDrag, startMemberDrag } from './member'
import { roleById } from './roles'
import { useStore } from './store-context'
import type { Member } from './types'
import type { useAssigneeFilters } from './useAssigneeFilters'
import { Icon } from './ui/Icon'
import { useDisclosure } from './ui/useDisclosure'
import './assignee-filters.css'

export function AssigneeChip({ member, pressed, onClick, showCheck }: {
  member: Member
  pressed?: boolean
  onClick?: () => void
  showCheck?: boolean
}) {
  const { state, rolesCatalog } = useStore()
  const role = roleById(state.roles[member.id], rolesCatalog)
  const dragLabel = `Перетащить ${member.name} на карточку`
  return (
    <button type="button" className="assignee-chip" draggable
      aria-label={onClick ? `Фильтр по исполнителю: ${member.name}` : dragLabel}
      aria-description={role?.name} aria-pressed={pressed}
      title={onClick ? [member.name, role?.name].filter(Boolean).join(' · ') : dragLabel}
      onDragStart={event => startMemberDrag(event, member.id)}
      onDragEnd={endMemberDrag} onClick={onClick}>
      <Avatar member={member} size="card" />
      <MemberRoleName name={member.name} role={role} outline={!onClick} />
      {showCheck && pressed && <Icon name="check" size={16} className="assignee-filter-check" />}
    </button>
  )
}

type Filters = ReturnType<typeof useAssigneeFilters>

export function AssigneeFilters({ filters, inPanel = false }: { filters: Filters; inPanel?: boolean }) {
  const { state } = useStore()
  const { selected, toggle, reset } = filters
  return (
    <div className="assignee-filters" role="group" aria-label="Фильтр по исполнителям">
      <span className="sr-only" role="status">
        {selected.size > 0 && `Выбрано фильтров: ${selected.size}`}
      </span>
      <button type="button" className="assignee-chip assignee-filter-all" aria-label="Показать все задачи"
        aria-pressed={!selected.size} onClick={reset}>
        Все
        {inPanel && !selected.size && <Icon name="check" size={16} className="assignee-filter-check" />}
      </button>
      {state.members.map(member => <AssigneeChip key={member.id} member={member}
        pressed={selected.has(member.id)} onClick={() => toggle(member.id)} showCheck={inPanel} />)}
      <button type="button" className="assignee-chip" draggable title="Задачи без исполнителя"
        onDragStart={event => startMemberDrag(event, null)} onDragEnd={endMemberDrag}
        aria-pressed={selected.has(null)} onClick={() => toggle(null)}>
        <UnknownFace />
        <MemberRoleName name={unknownAssigneeName} role={null} />
        {inPanel && selected.has(null) && <Icon name="check" size={16} className="assignee-filter-check" />}
      </button>
    </div>
  )
}

export function AssigneeFilterDock({ filters }: { filters: Filters }) {
  const { state } = useStore()
  const { open, setOpen, root } = useDisclosure()
  const panelId = useId()
  const selected: (Member | null)[] = state.members.filter(member => filters.selected.has(member.id))
  if (filters.selected.has(null)) selected.push(null)
  const selectedNames = selected.map(member => member?.name ?? 'без исполнителя')
  const remaining = selected.length - 2
  return (
    <div className="assignee-dock" ref={root}>
      <button type="button" className="tool-trigger mobile-dock-trigger assignee-dock-trigger" aria-label="Исполнители"
        aria-description={selectedNames.join(', ') || 'Все задачи'}
        aria-controls={open ? panelId : undefined} aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {selected.length ? <span className="assignee-dock-faces" aria-hidden="true">
          {selected.slice(0, 2).map(member => member
            ? <Avatar key={member.id} member={member} size="card" />
            : <UnknownFace key="unassigned" />)}
          {remaining > 0 && <span className="assignee-dock-count">+{remaining}</span>}
        </span> : <Icon name="team" size={23} />}
      </button>
      {open && <div className="tool-panel assignee-filter-panel" id={panelId}>
        <h2>Исполнители</h2>
        <AssigneeFilters filters={filters} inPanel />
      </div>}
    </div>
  )
}
