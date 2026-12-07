import { useEffect, useMemo, useRef, useState } from 'react'
import { ArchiveRestore } from 'lucide-react'
import { AgentBadge } from '../AgentBadge'
import { TaskNumber } from '../TaskNumber'
import { cardDropBind } from '../card-drop'
import { ReactionBar } from '../StickerBar'
import { TaskCard } from '../TaskCard'
import { isoDate } from '../dates'
import { useStore } from '../store-context'
import type { Item } from '../types'
import type { TaskSection } from '../board-route'
import { Notification } from '../ui/Notifications'
import './archive.css'

const archiveDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })

function groupByArchiveDay(items: Item[]) {
  const days = new Map<number, Item[]>()
  const archived = items.filter(item => item.lane === 'archive')
    .sort((a, b) => (b.archivedAt ?? b.createdAt) - (a.archivedAt ?? a.createdAt))
  for (const item of archived) {
    const date = new Date(item.archivedAt ?? item.createdAt)
    const day = date.setHours(0, 0, 0, 0)
    const group = days.get(day)
    if (group) group.push(item)
    else days.set(day, [item])
  }
  return [...days]
}

export function Archive({ onOpen }: { onOpen: (id: string, section?: TaskSection) => void }) {
  const { state, moveItem, syncStatus } = useStore()
  const days = useMemo(() => groupByArchiveDay(state.items), [state.items])
  const today = new Date().setHours(0, 0, 0, 0)
  const [restoredId, setRestoredId] = useState<string | null>(null)
  const archive = useRef<HTMLElement>(null)
  const restored = restoredId ? state.items.find(item => item.id === restoredId && item.lane === 'backlog') : undefined
  const parent = restored?.parentId ? state.items.find(item => item.id === restored.parentId) : undefined

  useEffect(() => {
    // The restore button leaves the list together with its task.
    if (restoredId) archive.current?.focus({ preventScroll: true })
  }, [restoredId])

  function restore(item: Item) {
    moveItem(item.id, 'backlog', null)
    setRestoredId(item.id)
  }

  return (
    <section ref={archive} className="archive-page" aria-labelledby="archive-title" tabIndex={-1}>
      {restored && syncStatus === 'saved' && <Notification tone="success"
        message={`${parent ? 'Подзадача восстановлена' : 'В списке задач'} · ${restored.title || 'Без названия'}`}
        action={{ label: parent ? 'Открыть родительскую задачу' : 'Открыть задачу', run: () => {
          setRestoredId(null)
          if (parent) onOpen(parent.id, 'links')
          else onOpen(restored.id)
        } }} onDismiss={() => { setRestoredId(null); archive.current?.focus({ preventScroll: true }) }} />}
      {days.length ? days.map(([day, items]) => (
        <section className="archive-day" key={day}>
          <h2>{Number.isFinite(day) ? (
            <time dateTime={isoDate(new Date(day))}>{day === today && 'Сегодня, '}{archiveDate.format(day)}</time>
          ) : 'Без даты'}</h2>
          <ul className="archive-list">
            {items.map(item => (
              <ArchivedTask key={item.id} item={item} onOpen={onOpen} onRestore={restore} />
            ))}
          </ul>
        </section>
      )) : (
        <div className="archive-empty">
          <h2>В архиве нет задач</h2>
          <p>Задачу можно архивировать из карточки. При закрытии спринта сюда попадают все готовые задачи.</p>
        </div>
      )}
    </section>
  )
}

function ArchivedTask({ item, onOpen, onRestore }: {
  item: Item
  onOpen: (id: string) => void
  onRestore: (item: Item) => void
}) {
  const { assignItem, toggleReaction } = useStore()
  const title = item.title || 'Без названия'
  return (
    <TaskCard as="li" item={item} onOpen={onOpen} className="item-drop-zone"
      {...cardDropBind(item.id,
        (memberId, from) => assignItem(item.id, memberId, from),
        sticker => toggleReaction(item.id, sticker, 'add'),
      )}
      action={
        <button type="button" className="icon-button archive-restore" title="Вернуть в задачи"
          aria-label={`Вернуть в задачи: ${title}`} onClick={() => onRestore(item)}>
          <ArchiveRestore size={16} aria-hidden="true" />
        </button>
      }
      footer={<>
        <div className="task-people">
          <TaskNumber number={item.number} />
          {item.parentId && <span className="archive-subtask">Подзадача</span>}
          <AgentBadge item={item} compact />
        </div>
        <ReactionBar item={item} compact escapeClipping collapseOverflow />
      </>}
    />
  )
}
