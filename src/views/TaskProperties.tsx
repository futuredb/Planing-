import type { ReactNode } from 'react'
import { observeScrollEdges } from '../ui/observeScrollEdges'
import { UnknownFace, unknownAssigneeName } from '../UnknownAssignee'
import { Avatar } from '../Avatar'
import { AuthorMeta } from '../AuthorMeta'
import { orderedMatrixStages } from '../matrix-stages'
import { isMatrixLane, matrixCardLane } from '../matrix-order'
import { isSprintLane } from '../sprint-order'
import { itemScore } from '../storage'
import { TaskNumber } from '../TaskNumber'
import { useStore } from '../store-context'
import type { Item, Lane } from '../types'
import { Icon } from '../ui/Icon'
import { Select } from '../ui/Select'
import { DrawerRelations } from './DrawerRelations'
import { DrawerScoreDetails, DrawerScoreField } from './DrawerScore'
import { MatrixStageIcon } from './MatrixStageSettings'

const statusOptions = [
  { value: 'inbox', label: 'Входящие', icon: 'inbox' },
  { value: 'backlog', label: 'Задачи', icon: 'backlog' },
  { value: 'todo', label: 'Спринт', icon: 'todo' },
  { value: 'doing', label: 'В работе', icon: 'doing' },
  { value: 'done', label: 'Готово', icon: 'done' },
  { value: 'archive', label: 'Архив', icon: 'archive' },
] as const

export function TaskStatusSelect({ value, onChange, sprintClosed, className }: {
  value: Lane
  onChange: (lane: Lane) => void
  sprintClosed?: boolean
  className?: string
}) {
  return <Select value={value} ariaLabel="Статус" className={className} onValueChange={value => onChange(value as Lane)}
    options={statusOptions.map(({ value, label, icon }) => ({
      value, label, visual: <Icon name={icon} size={16} />, disabled: sprintClosed && isSprintLane(value),
    }))} />
}

type SavedProperties = {
  item: Item
  scoreSection: boolean
  alwaysShowCriteria?: boolean
  onOpen: (id: string) => void
  onDelete: () => void
}

type DraftProperties = {
  draft: Pick<Item, 'assigneeId' | 'authorId' | 'lane' | 'scores' | 'relatedIds'> & { column: string }
  onAssigneeChange: (id: string | null) => void
  onStatusChange: (lane: Lane) => void
  onColumnChange: (column: string) => void
  onScore: (id: string, value: number) => void
  onLink: (id: string) => void
  onUnlink: (id: string) => void
  footer: ReactNode
  mobileDraft?: boolean
}

export function TaskProperties(props: SavedProperties | DraftProperties) {
  const { state, assignItem, moveItem, placeMatrixCard, updateItem, setScore, linkExistingTask, unlinkTask, decompose, linkTasks, weekId } = useStore()
  const saved = 'item' in props ? props : undefined
  const draft = 'draft' in props ? props : undefined
  const item = saved?.item
  const mobileDraft = draft?.mobileDraft
  const values = 'draft' in props ? props.draft : props.item
  const created = item ? new Date(item.createdAt) : null
  const sprintClosed = Boolean(draft && state.sprints.some(sprint => sprint.id === weekId && sprint.closed))
  const columns = orderedMatrixStages(state)
  const column = draft?.draft.column ?? (item && matrixCardLane(item, state.criteria))

  function setColumn(id: string) {
    const selected = columns.find(stage => stage.id === id)
    if (!selected || selected.id === column) return
    if (draft) return draft.onColumnChange(selected.id)
    if (item) placeMatrixCard(item.id, selected.id)
  }

  const scoreDetails = <DrawerScoreDetails key={saved?.scoreSection ? 'score' : 'properties'} item={item ?? values}
    criteria={state.criteria} alwaysShowCriteria={saved?.alwaysShowCriteria}
    onScore={draft?.onScore ?? ((id, value) => { if (item) setScore(item.id, id, value) })} />

  return (
    <aside className="task-properties" aria-label="Свойства задачи">
      <div className="task-properties-scroll" ref={observeScrollEdges}>
        <div className="task-properties-content">
          {!mobileDraft && <h2 id="task-properties-heading" tabIndex={-1}>Свойства</h2>}
          <div className="task-property-fields">
            <div className="detail-field">
              <span className="field-label">Исполнитель</span>
              <Select value={values.assigneeId ?? ''} ariaLabel="Исполнитель"
                onValueChange={value => {
                  if (draft) draft.onAssigneeChange(value || null)
                  else if (item) assignItem(item.id, value || null)
                }}
                options={[
                  { value: '', label: unknownAssigneeName, visual: <UnknownFace /> },
                  ...state.members.map(member => ({ value: member.id, label: member.name, visual: <Avatar member={member} size="card" /> })),
                ]} />
            </div>
            <div className="detail-field">
              <span className="field-label">Статус</span>
              <TaskStatusSelect value={values.lane} sprintClosed={sprintClosed} onChange={lane => {
                if (draft) draft.onStatusChange(lane)
                else if (item) moveItem(item.id, lane, isSprintLane(lane) ? weekId : null)
              }} />
            </div>
            {isMatrixLane(values.lane) && <div className="detail-field">
              <span className="field-label">Колонка</span>
              <Select value={columns.find(stage => stage.id === column)?.id ?? 'unassigned'} onValueChange={setColumn}
                ariaLabel="Колонка" options={columns.map(stage => ({ value: stage.id, label: stage.title, visual: <MatrixStageIcon stage={stage} /> }))} />
            </div>}
            {!mobileDraft && <>
              <DrawerScoreField score={itemScore(values, state.criteria)} priorityScore={item?.priorityScore}
                onPriorityChange={priorityScore => { if (item) updateItem(item.id, { priorityScore }) }} />
              <div className="detail-field">
                <span className="field-label">Номер</span>
                <div className="task-property-value">{item ? <TaskNumber number={item.number} /> : <span aria-label="Номер присваивается при создании">—</span>}</div>
              </div>
              <div className="detail-field">
                <span className="field-label">Автор</span>
                <div className="task-property-value"><AuthorMeta item={values} members={state.members} actors={state.actors} detailed /></div>
              </div>
              <div className="detail-field">
                <span className="field-label">Создана</span>
                <div className="task-property-value">
                  {created && Number.isFinite(created.getTime())
                    ? <time dateTime={created.toISOString()} title={created.toLocaleString('ru-RU')}>{created.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                    : '—'}
                </div>
              </div>
            </>}
          </div>
          {saved?.alwaysShowCriteria && scoreDetails}
          <DrawerRelations itemId={item?.id} links={values.relatedIds} onOpen={saved?.onOpen}
            onLink={draft?.onLink ?? (id => { if (item) linkExistingTask(item.id, id) })}
            onUnlink={draft?.onUnlink ?? (id => { if (item) unlinkTask(item.id, id) })}
            onCreate={item ? (titles, asParts) => (asParts ? decompose : linkTasks)(item.id, titles) : undefined} />
          {!mobileDraft && !saved?.alwaysShowCriteria && scoreDetails}
        </div>
      </div>
      <div className="task-properties-footer">
        {saved ? <button type="button" className="danger-button task-delete" onClick={saved.onDelete}>
          <Icon name="trash" />Удалить задачу
        </button> : draft?.footer}
      </div>
    </aside>
  )
}
