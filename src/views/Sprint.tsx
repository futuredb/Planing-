import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Modal } from '../ui/Modal'
import { Notification } from '../ui/Notifications'
import catInFlames from '../assets/sprint/cat-in-flames.svg?raw'
import droolingCats from '../assets/sprint/drooling-cats.svg?raw'
import thinkingCat from '../assets/sprint/thinking-cat.svg?raw'
import { AgentBadge } from '../AgentBadge'
import { TaskNumber } from '../TaskNumber'
import { AssigneeFilterDock, AssigneeFilters } from '../AssigneeFilters'
import { useAssigneeFilters } from '../useAssigneeFilters'
import { TaskCard } from '../TaskCard'
import { cardDropBind } from '../card-drop'
import { ReactionBar } from '../StickerBar'
import { useStore } from '../store-context'
import { orderedCards } from '../sprint-order'
import type { Item, SprintLane } from '../types'
import { Icon } from '../ui/Icon'
import { SprintLaneIcon } from '../ui/SprintLaneIcon'
import { SprintGoalCards } from './SprintGoalCards'
import { KanbanBoard, CardDragOutline } from './KanbanBoard'
import { useDisclosure } from '../ui/useDisclosure'
import './sprint.css'

// Bundled SVGs inherit the selected board theme when rendered inline.
const columns: { lane: SprintLane; title: string; empty: string; emptyArt: string }[] = [
  { lane: 'todo', title: 'Спринт', empty: 'Задачи на эту неделю появятся здесь.', emptyArt: thinkingCat },
  { lane: 'doing', title: 'В работе', empty: 'Перетащите сюда то, что уже начали.', emptyArt: catInFlames },
  { lane: 'done', title: 'Готово', empty: 'Завершённые задачи ждут здесь.', emptyArt: droolingCats },
]

export function Sprint({ mobileSprintName, assigneeDock, visible, mobile, onOpen }: {
  mobileSprintName?: ReactNode
  assigneeDock?: HTMLDivElement | null
  visible: boolean
  mobile: boolean
  onOpen: (id: string) => void
}) {
  const { state, syncStatus, weekId, liveWeek, setGoalResult, toggleGoalClosed, placeCard, moveItem, closeSprint } = useStore()
  const closeDialog = useRef<HTMLDialogElement>(null)
  const [dismissedClosedWeek, setDismissedClosedWeek] = useState<string | null>(null)
  const filters = useAssigneeFilters()
  const sprint = state.sprints.find((candidate) => candidate.id === weekId)
  const returnToBacklog = liveWeek && sprint && !sprint.closed
    ? (id: string) => moveItem(id, 'backlog', null)
    : undefined
  const inSprint = state.items.filter((item) => item.sprintId === weekId && item.lane !== 'archive')
  const filtersActive = filters.selected.size > 0
  const visibleInSprint = inSprint.filter(filters.matches)
  const closeButton = !sprint?.closed && <button type="button"
    className={mobile ? 'icon-button sprint-close-icon' : 'secondary-button sprint-close-button'}
    aria-label={mobile ? 'Закрыть спринт' : undefined} title={mobile ? 'Закрыть спринт' : undefined}
    aria-haspopup="dialog" onClick={() => closeDialog.current?.showModal()}>
    <Icon name="archive" size={mobile ? 20 : 16} />{!mobile && 'Закрыть спринт'}
  </button>

  return (
    <>
      <SprintGoalCards
        key={weekId}
        weekStart={weekId}
        sprint={sprint}
        mobileSprintName={mobileSprintName}
        onChange={setGoalResult}
        onToggleComplete={toggleGoalClosed}
      />
      {assigneeDock && createPortal(<AssigneeFilterDock filters={filters} />, assigneeDock)}
      <section className="app-main view-enter">
        {assigneeDock === undefined && <>
          <div className="summary-actions">
            <div className="sprint-tools">
              <AssigneeFilters filters={filters} />
              {!mobile && closeButton}
            </div>
          </div>
          <hr className="sprint-tools-divider" />
        </>}
        {visible && sprint?.closed && syncStatus === 'saved' && dismissedClosedWeek !== weekId &&
          <Notification tone="success" message="Этот спринт закрыт. Незавершённые задачи перенесены на следующую неделю."
            onDismiss={() => setDismissedClosedWeek(weekId)} />}

        <KanbanBoard
          label="Колонки спринта"
          laneAction={mobile && (sprint?.closed ? (
            <span className="sprint-close-icon" role="img" aria-label="Спринт закрыт" title="Спринт закрыт">
              <Icon name="lock" size={20} />
            </span>
          ) : closeButton)}
          disabled={!sprint || sprint.closed}
          transfer={!mobile && returnToBacklog ? { week: weekId, move: returnToBacklog } : undefined}
          placeCard={placeCard}
          columns={columns.map(column => ({
            lane: column.lane,
            title: column.title,
            icon: <SprintLaneIcon lane={column.lane} />,
            items: orderedCards(visibleInSprint.filter(item => item.lane === column.lane), sprint?.cardOrder?.[column.lane]),
            empty: <>
              {!filtersActive && <span className="column-empty-art" aria-hidden="true" dangerouslySetInnerHTML={{ __html: column.emptyArt }} />}
              <span className="column-empty-copy">{filtersActive ? 'У выбранных исполнителей здесь нет задач.' : column.empty}</span>
            </>,
          }))}
          renderCard={(item, index, { lane, items }) => <SprintCard item={item} lane={lane} onOpen={onOpen} onReturnToBacklog={returnToBacklog}
            moveUpBefore={sprint?.closed ? undefined : items[index - 1]?.id}
            moveDownBefore={!sprint?.closed && index + 1 < items.length ? items[index + 2]?.id ?? null : undefined} />}
        />

        <Modal ref={closeDialog} role="alertdialog" aria-labelledby="close-sprint-title"
          onBackdrop={() => closeDialog.current?.close()}>
          <header className="modal-header"><h2 id="close-sprint-title">Закрыть этот спринт?</h2></header>
          <div className="modal-body">
            <p className="modal-copy">Готовые задачи уйдут в архив, остальные — в спринт следующей недели.</p>
          </div>
          <footer className="modal-footer">
            <button type="button" className="secondary-button" onClick={() => closeDialog.current?.close()}>Отмена</button>
            <button type="button" className="danger-button" onClick={() => {
              closeSprint()
              closeDialog.current?.close()
            }}>Закрыть спринт</button>
          </footer>
        </Modal>
      </section>
    </>
  )
}

function SprintCard({
  item,
  lane,
  moveUpBefore,
  moveDownBefore,
  onOpen,
  onReturnToBacklog,
}: {
  item: Item
  lane: SprintLane
  moveUpBefore?: string
  moveDownBefore?: string | null
  onOpen: (id: string) => void
  onReturnToBacklog?: (id: string) => void
}) {
  const { assignItem, moveItem, placeCard, weekId, carryOver, toggleReaction } = useStore()
  const { open: menuOpen, setOpen: setMenuOpen, root: menuRoot } = useDisclosure()
  const cardDrop = cardDropBind(
    item.id,
    (memberId, from) => assignItem(item.id, memberId, from),
    (sticker) => toggleReaction(item.id, sticker, 'add'),
  )

  function reorder(beforeId: string | null) {
    placeCard(item.id, lane, beforeId)
    setMenuOpen(false)
    menuRoot.current?.querySelector('button')?.focus({ preventScroll: true })
  }

  return (
    <TaskCard
      item={item}
      onOpen={onOpen}
      className={`item-drop-zone${menuOpen ? ' menu-open' : ''}`}
      {...cardDrop}
      outline={<CardDragOutline />}
      action={
        <div className="menu-wrap" ref={menuRoot}>
          <button
            type="button"
            className="icon-button subtle"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Действия с задачей"
            aria-expanded={menuOpen}
          >
            <Icon name="more" />
          </button>
          {menuOpen ? (
            <div className="action-menu card-menu">
              {onReturnToBacklog && (
                <button type="button" onClick={() => {
                  setMenuOpen(false)
                  onReturnToBacklog(item.id)
                }}>
                  <Icon name="backlog" size={16} /> В бэклог
                </button>
              )}
              {moveUpBefore !== undefined && (
                <button type="button" onClick={() => reorder(moveUpBefore)}>
                  <Icon name="arrow-up" size={16} /> Выше в колонке
                </button>
              )}
              {moveDownBefore !== undefined && (
                <button type="button" onClick={() => reorder(moveDownBefore)}>
                  <Icon name="arrow-down" size={16} /> Ниже в колонке
                </button>
              )}
              {columns
                .filter((column) => column.lane !== lane)
                .map((column) => (
                  <button
                    type="button"
                    key={column.lane}
                    onClick={() => {
                      moveItem(item.id, column.lane, weekId)
                      setMenuOpen(false)
                    }}
                  >
                    <Icon name={column.lane} size={16} />
                    В «{column.title}»
                  </button>
                ))}
              {lane !== 'done' ? (
                <button
                  type="button"
                  onClick={() => {
                    carryOver(item.id)
                    setMenuOpen(false)
                  }}
                >
                  <Icon name="calendar" size={16} />
                  На следующую неделю
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      }
      footer={<>
        <div className="task-people">
          <TaskNumber number={item.number} />
          <AgentBadge item={item} compact />
        </div>
        <ReactionBar item={item} compact escapeClipping collapseOverflow />
      </>}
    />
  )
}
