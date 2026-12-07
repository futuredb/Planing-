import { ArrowDownUp } from 'lucide-react'
import { createPortal } from 'react-dom'
import { matrixColumnId, newMatrixStage, orderedMatrixStages, unplacedStage, type MatrixStage } from '../matrix-stages'
import { matrixCardLane, matrixPriorityRows } from '../matrix-order'
import { orderedCards } from '../sprint-order'
import { MatrixStageIcon, MatrixStageSettings } from './MatrixStageSettings'
import { BacklogFilterMenu, BacklogFilterOption } from './BacklogFilters'
import { backlogReviewProgress, backlogReviewQueueHint, type BacklogReviewController } from '../useBacklogReview'
import { TrendwatchReview } from './TrendwatchReview'
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import { TaskComposer } from './QuickTaskDialog'
import { CompactPriorityPicker } from './CompactPriorityPicker'
import { ScoreValue } from '../ui/ScoreValue'
import { useTaskCreationMode } from '../task-creation-mode'
import { goToRoute, type BoardRoute } from '../board-route'
import { InboxFileCount } from './Inbox'
import { TaskNumber } from '../TaskNumber'
import { searchTasks } from '../task-search'
import { BoardSearchField } from '../TaskSearch'
import { mondayOf } from '../dates'
import { AgentBadge } from '../AgentBadge'
import { TaskCard, TaskSurface, TaskTitleButton } from '../TaskCard'
import { AssignedFace } from '../AssignedFace'
import { AssigneeFilterDock, AssigneeFilters } from '../AssigneeFilters'
import { useAssigneeFilters } from '../useAssigneeFilters'
import { cardDropBind } from '../card-drop'
import { ReactionBar } from '../StickerBar'
import { useStore } from '../store-context'
import type { NewTaskInput } from '../store'
import type { Criterion, Item } from '../types'
import { Icon } from '../ui/Icon'
import { Select } from '../ui/Select'
import { useDisclosure } from '../ui/useDisclosure'
import { Notification } from '../ui/Notifications'
import { useNotify } from '../ui/notification-context'
import { MatrixOverview, MatrixStageActions, type MatrixColumn } from './MatrixOverview'
import { KanbanBoard, CardDragOutline } from './KanbanBoard'
import emptyWalletCat from '../assets/backlog/empty-wallet-cat.svg'
import './backlog.css'
import './backlog-list.css'
import './matrix-cards.css'


type BacklogTab = 'list' | 'matrix'

type MatrixLane = MatrixStage['id']
type StageDialog = { trigger: HTMLElement | null } & (
  { action: 'create'; draft: MatrixStage } | { action: 'edit' | 'delete'; id: MatrixLane }
)

function showMatrixColumn(lane: MatrixLane) {
  const header = document.getElementById(matrixColumnId(lane))?.querySelector('header')
  header?.querySelector('h2')?.focus({ preventScroll: true })
  header?.scrollIntoView({ block: 'nearest', inline: 'start',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
}

const sortFields = { title: 'Задача', stage: 'Колонка', assignee: 'Исполнитель', priority: 'Приоритет' }
type SortField = keyof typeof sortFields
type ListSort = { field: SortField; descending: boolean }
const listCollator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })

const priorityFilters = [
  { value: 'scored', label: 'Есть оценка' },
  { value: 'unscored', label: 'Без оценки' },
  { value: 'review', label: 'Нужен пересмотр' },
] as const
type PriorityFilter = typeof priorityFilters[number]['value']

function toggleFilter<T>(selection: ReadonlySet<T>, value: T) {
  const next = new Set(selection)
  if (!next.delete(value)) next.add(value)
  return next
}

function BacklogCardActions({ id, onAddToSprint, matrix }: {
  id: string
  onAddToSprint: (id: string) => void
  matrix?: { lane: MatrixLane; stages: MatrixStage[]; move: (destination: MatrixLane) => void }
}) {
  const { open, setOpen, root } = useDisclosure()
  const destinations = matrix ? matrix.stages.filter(target => target.id !== matrix.lane) : []
  return <div className="menu-wrap" ref={root}>
    <button type="button" className="icon-button subtle" aria-label="Действия с задачей" aria-expanded={open}
      onClick={() => setOpen(!open)}><Icon name="more" /></button>
    {open && <div className="action-menu card-menu">
      <button type="button" onClick={() => { setOpen(false); onAddToSprint(id) }}><Icon name="sprint" />В спринт</button>
      {destinations.length > 0 && <hr />}
      {matrix && destinations.map(target =>
        <button key={target.id} type="button" onClick={() => {
          setOpen(false)
          matrix.move(target.id)
          requestAnimationFrame(() => document.getElementById(`matrix-card-${id}`)?.querySelector<HTMLButtonElement>('.menu-wrap > button')?.focus())
        }}>
          <MatrixStageIcon stage={target} /> <span>В «{target.title}»</span>
        </button>)}
    </div>}
  </div>
}

const scoreFormat = new Intl.NumberFormat('ru-RU')

function shownScore(value: number | null | undefined) {
  return value == null ? '—' : scoreFormat.format(value)
}

function parseScore(raw: string, criterion: Criterion): number | null {
  const text = raw.trim().replace(',', '.')
  if (!text) return null
  const number = Number(text)
  if (!Number.isFinite(number)) return null
  const max = criterion.max || 5
  const step = criterion.step || 0.5
  return Math.round(Math.min(max, Math.max(0, number)) / step) * step
}

function ScoreCell({
  value,
  criterion,
  onChange,
}: {
  value: number | null | undefined
  criterion: Criterion
  onChange: (next: number | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  function start() {
    setDraft(String(value ?? 0))
    setEditing(true)
  }

  function commit() {
    const next = parseScore(draft, criterion)
    setEditing(false)
    onChange(next)
  }

  if (!editing) {
    return (
      <button type="button" className="score-hit" onClick={start} aria-label={`${criterion.name}: ${shownScore(value ?? 0)}`}>
        {shownScore(value ?? 0)}
      </button>
    )
  }

  return (
    <input
      ref={inputRef}
      className="score-input"
      inputMode="decimal"
      value={draft}
      aria-label={criterion.name}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit()
        }
        if (event.key === 'Escape') {
          event.preventDefault()
          setEditing(false)
        }
      }}
    />
  )
}

export function Backlog({ onOpen, toolbar, searchField, searchToolbar, assigneeDock, mobile, route, review }: {
  onOpen: (id: string, tab?: 'score') => void
  toolbar: HTMLDivElement | null
  searchField: RefObject<HTMLInputElement | null>
  searchToolbar: HTMLDivElement | null
  assigneeDock?: HTMLDivElement | null
  mobile: boolean
  route: BoardRoute
  review: BacklogReviewController
}) {
  const {
    state,
    syncStatus,
    addTask,
    scoreOf,
    assignItem,
    setScore,
    toggleReaction,
    placeMatrixCard,
    pullToSprint,
  } = useStore()
  const notify = useNotify()
  const pendingCreatedId = useRef<string | null>(null)
  useEffect(() => {
    if (syncStatus !== 'saved' || !pendingCreatedId.current) return
    const created = state.items.find(item => item.id === pendingCreatedId.current)
    pendingCreatedId.current = null
    if (created) notify(`Добавлено: ${created.title}`, 'success')
  }, [state.items, syncStatus, notify])
  const [reviewRequested, setReviewRequested] = useState(false)
  const reviewTrigger = useRef<HTMLButtonElement>(null)
  const reviewMenu = useRef<HTMLDivElement>(null)
  const reviewMenuId = useId()
  const [now,setNow]=useState(Date.now)
  useEffect(()=>{
    const refresh=()=>setNow(Date.now())
    const timer=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[])
  const [stageDialog, setStageDialog] = useState<StageDialog | null>(null)
  const [activeLane, setActiveLane] = useState<MatrixLane>()
  function openStageCreation(trigger: HTMLButtonElement) {
    setStageDialog({ action: 'create', draft: newMatrixStage(''), trigger })
  }
  function openStage(id: MatrixLane, action: 'edit' | 'delete', trigger: HTMLElement | null) {
    setStageDialog({ id, action, trigger })
  }
  function closeStage(createdLane?: MatrixLane) {
    const trigger = stageDialog?.trigger
    setStageDialog(null)
    if (createdLane && mobile) setActiveLane(createdLane)
    requestAnimationFrame(() => {
      if (createdLane && !mobile) showMatrixColumn(createdLane)
      else (trigger?.isConnected ? trigger : document.getElementById('matrix-add-column'))?.focus()
    })
  }
  const stages = orderedMatrixStages(state)
  const selectedStage = stageDialog?.action === 'create' ? stageDialog.draft : stages.find(stage => stage.id === stageDialog?.id)
  const unassignedStage = unplacedStage(stages)
  const unassignedTitle = unassignedStage.title
  const needsReview=(item:Item)=>Boolean(review.data?.reviews?.find(r=>r.itemId===item.id)?.needsDecision)
  const reviewLabel=(item:Item)=>{
    const status=review.data?.reviews?.find(r=>r.itemId===item.id)
    if(!status)return null
    const returned=status.returnedAt!=null&&status.returnedAt>=status.dueAt
    const deadline=status.needsDecision?status.returnAt:status.dueAt
    const days=Math.max(0,Math.min(status.needsDecision?14:30,Math.ceil((deadline-now)/86400000)))
    const date=new Date(deadline).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})
    const description=returned?`Задача перенесена в «${unassignedTitle}»: срок пересмотра и 14 дней ожидания истекли.`:status.needsDecision
      ?`Нужен пересмотр. До переноса в «${unassignedTitle}» без решения лида: ${days} дн. (${date}).`
      :`До пересмотра оценки: ${days} дн. (${date}).`
    return <span className={`priority-review-countdown${status.needsDecision ? ' is-due' : ''}`}
      title={description} aria-label={description} tabIndex={0}>
      <Icon name="warning" size={12} />
      <span>{returned ? 0 : days}&nbsp;дн.</span>
    </span>
  }
  const creationMode = useTaskCreationMode()
  const [creation, setCreation] = useState<{ stage: MatrixLane; fromQuick: boolean } | null>(null)
  if (creation && route.tasks.length) setCreation(null)
  const listTab = useRef<HTMLButtonElement>(null)
  const matrixTab = useRef<HTMLButtonElement>(null)
  const listAdd = useRef<HTMLButtonElement>(null)
  const [tab, setTab] = useState<BacklogTab>('matrix')
  const contentId = useId()
  function onViewKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    let next: BacklogTab
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight': next = tab === 'list' ? 'matrix' : 'list'; break
      case 'Home': next = 'list'; break
      case 'End': next = 'matrix'; break
      default: return
    }
    event.preventDefault()
    setTab(next)
    const target = next === 'list' ? listTab : matrixTab
    target.current?.focus()
  }
  const [compareScores, setCompareScores] = useState(false)
  const detailedScores = !mobile && compareScores
  const [draftScores, setDraftScores] = useState<Record<string, number | null>>({})
  const filters = useAssigneeFilters()
  const [query, setQuery] = useState('')
  const [stageFilter, setStageFilter] = useState<Set<MatrixLane>>(() => new Set())
  const [priorityFilter, setPriorityFilter] = useState<Set<PriorityFilter>>(() => new Set())
  const [sort, setSort] = useState<ListSort>({ field: 'priority', descending: true })
  const sortMenuId = useId()
  const selectedStages = stages.filter(stage => stageFilter.has(stage.id))
  const selectedPriorities = priorityFilters.filter(option => priorityFilter.has(option.value))
  const hasMatrixFilters = Boolean(filters.selected.size || query.trim())
  const hasListFilters = hasMatrixFilters || selectedStages.length > 0 || priorityFilter.size > 0
  const selectedStageIds = new Set(selectedStages.map(stage => stage.id))

  function resetFilters() {
    filters.reset()
    setQuery('')
    setStageFilter(new Set())
    setPriorityFilter(new Set())
    searchField.current?.focus({ preventScroll: true })
  }

  function createTask(input: NewTaskInput) {
    const id = addTask(input)
    if (!id) return null
    const assigneeId = input.assigneeId ?? null
    if (!filters.matches({ assigneeId })) filters.toggle(assigneeId)
    return id
  }

  function startCreation(stage: MatrixLane) {
    const destination = stages.some(column => column.id === stage) ? stage : unassignedStage.id
    const fromQuick = !mobile && creationMode === 'quick'
    setCreation({ stage: destination, fromQuick })
    if (!fromQuick) openCreationPage()
  }

  function openCreationPage() {
    goToRoute({ ...route, newTask: true, tasks: [], section: 'details', search: null }, { taskEntry: true })
  }

  function leaveCreationPage() {
    if (history.state?.taskEntry) history.back()
    else goToRoute({ ...route, newTask: false, search: null }, { replace: true })
  }

  // Keep the active slider under the pointer until the editor closes.
  const [editingPriority, setEditingPriority] = useState<Item | null>(null)
  const placementItem = (item: Item) => editingPriority?.id === item.id ? editingPriority : item
  const rows = matrixPriorityRows(state.items, item => scoreOf(placementItem(item)))
  const searchMatches = query.trim() ? new Set(searchTasks(rows, query.trim()).map(({ item }) => item.id)) : null
  const visibleRows: { item: Item; stage: MatrixStage }[] = []
  const stageOptions = stages.map(stage => ({ value: stage.id, label: stage.title, visual: <MatrixStageIcon stage={stage} /> }))
  const matrixColumns: MatrixColumn[] = stages.map(bucket => ({
    lane: bucket.id,
    stage: bucket,
    id: matrixColumnId(bucket.id),
    title: bucket.title,
    icon: <button type="button" className="matrix-icon-edit" aria-label={`Редактировать колонку «${bucket.title}»`}
      title={`Редактировать «${bucket.title}»`} onClick={event => openStage(bucket.id, 'edit', event.currentTarget)}>
      <MatrixStageIcon stage={bucket} />
    </button>,
    headerAction: <button type="button" className="icon-button matrix-add-task"
      title="Добавить задачу" aria-label={`Добавить задачу в «${bucket.title}»`} onClick={() => startCreation(bucket.id)}><Icon name="plus" size={16} /></button>,
    className: bucket.id === unassignedStage.id ? 'matrix-unassigned' : `matrix-quadrant ${bucket.id}`,
    empty: <>
      {!hasMatrixFilters && <img className="column-empty-art" src={emptyWalletCat} alt="" draggable={false} />}
      <span className="column-empty-copy">{hasMatrixFilters ? 'Нет задач по выбранным фильтрам.'
        : bucket.id === unassignedStage.id ? 'Перетащите задачу сюда' : 'Пока нет задач'}</span>
    </>,
    items: [],
    total: 0,
  }))
  const columnsById = new Map<string, MatrixColumn>(matrixColumns.map(column => [column.lane, column]))
  const activeColumn = columnsById.get(activeLane ?? '') ?? matrixColumns[0]
  const unassigned = columnsById.get(unassignedStage.id)
  for (const item of rows) {
    const column = columnsById.get(matrixCardLane(placementItem(item), state.criteria)) ?? unassigned
    if (column) column.total++
    if (!filters.matches(item) || (searchMatches && !searchMatches.has(item.id))) continue
    if (tab === 'matrix') {
      column?.items.push(item)
      continue
    }
    const stage = column?.stage ?? unassignedStage
    if (selectedStageIds.size && !selectedStageIds.has(stage.id)) continue
    if (priorityFilter.size) {
      const scoreType = scoreOf(placementItem(item)) == null ? 'unscored' : 'scored'
      if (!priorityFilter.has(scoreType) && !(priorityFilter.has('review') && needsReview(item))) continue
    }
    visibleRows.push({ item, stage })
  }
  const matrixCardOrder = new Map(Object.entries(state.matrixCardOrder ?? {}))
  for (const column of matrixColumns) column.items = orderedCards(column.items, matrixCardOrder.get(column.lane))

  if (tab === 'list' && (sort.field !== 'priority' || !sort.descending)) {
    const stageOrder = new Map(stages.map((stage, index) => [stage.id, index]))
    const names = new Map(state.members.map(member => [member.id, member.name]))
    visibleRows.sort((a, b) => {
      const direction = sort.descending ? -1 : 1
      switch (sort.field) {
        case 'title': return direction * listCollator.compare(a.item.title, b.item.title)
        case 'stage': return direction * ((stageOrder.get(a.stage.id) ?? stages.length) - (stageOrder.get(b.stage.id) ?? stages.length))
        case 'assignee': {
          const first = names.get(a.item.assigneeId ?? '')
          const second = names.get(b.item.assigneeId ?? '')
          if (first === undefined || second === undefined) return Number(second !== undefined) - Number(first !== undefined)
          return direction * listCollator.compare(first, second)
        }
        case 'priority': {
          const first = scoreOf(placementItem(a.item))
          const second = scoreOf(placementItem(b.item))
          if (first === null || second === null) return Number(second !== null) - Number(first !== null)
          return direction * (first - second)
        }
      }
    })
  }

  function sortHeading(field: SortField, className = '') {
    const active = sort.field === field
    return <th scope="col" className={`list-sort-heading ${className}`.trim()}
      aria-sort={active ? sort.descending ? 'descending' : 'ascending' : undefined}>
      <button type="button" className="list-sort-button" onClick={() => toggleSort(field)}>
        {sortFields[field]} <Icon size={13} name={active && sort.descending ? 'arrow-down' : 'arrow-up'} />
      </button>
    </th>
  }

  function toggleSort(field: SortField) {
    setSort(current => ({ field, descending: field === current.field ? !current.descending : field === 'priority' }))
  }

  function draftKey(itemId: string, criterionId: string) {
    return `${itemId}:${criterionId}`
  }

  function scoreDraft(item: Item, criterion: Criterion) {
    const key = draftKey(item.id, criterion.id)
    return Object.prototype.hasOwnProperty.call(draftScores, key) ? draftScores[key] : item.scores[criterion.id]
  }

  function setScoreDraft(item: Item, criterion: Criterion, next: number | null) {
    const key = draftKey(item.id, criterion.id)
    const saved = item.scores[criterion.id] ?? 0
    setDraftScores((current) => {
      const copy = { ...current }
      if ((next ?? 0) === saved) {
        delete copy[key]
      } else {
        copy[key] = next
      }
      return copy
    })
  }

  function hasScoreDraft(item: Item) {
    return state.criteria.some((criterion) => Object.prototype.hasOwnProperty.call(draftScores, draftKey(item.id, criterion.id)))
  }

  function saveScoreDrafts(item: Item) {
    const changedCriteria = state.criteria.filter((criterion) => Object.prototype.hasOwnProperty.call(draftScores, draftKey(item.id, criterion.id)))
    changedCriteria.forEach((criterion) => setScore(item.id, criterion.id, draftScores[draftKey(item.id, criterion.id)]))
    if (!changedCriteria.length) return
    setDraftScores((current) => {
      const copy = { ...current }
      changedCriteria.forEach((criterion) => delete copy[draftKey(item.id, criterion.id)])
      return copy
    })
  }

  function priorityScores(item: Item) {
    const score = scoreOf(item)
    const formatted = shownScore(score)
    const job = review.data?.jobs.find(entry => entry.itemId === item.id)
    const hasHistory = job || item.trendwatchDecision || needsReview(item)
    return <span className="backlog-score-pair" role="group" aria-label="Приоритет задачи: оценка ИИ и оценка пользователя">
      <TrendwatchReview item={item} onOpen={onOpen} preview={item.lane !== 'inbox'}
        loadOnOpen={item.lane !== 'inbox' && !review.data?.available && !hasHistory}
        refreshKey={job ? `${job.id}:${job.status}:${job.stale}` : ''} />
      <CompactPriorityPicker button={{
        id: `task-priority-${item.id}`, className: 'backlog-priority',
        title: score == null ? 'Задать приоритет' : `Оценка пользователя · ${formatted}`,
        'aria-label': `Открыть оценку задачи «${item.title}», ${score == null ? 'без оценки' : formatted}`,
      }} criteria={state.criteria} scores={item.scores} onScore={(id, value) => setScore(item.id, id, value)}
        onOpenChange={open => setEditingPriority(current => open ? item : current?.id === item.id ? null : current)}>
        <ScoreValue text={formatted} className="matrix-score" />
      </CompactPriorityPicker>
    </span>
  }

  function assignmentAndReactionDrop(item: Item) {
    return cardDropBind(
      item.id,
      (id, from) => assignItem(item.id, id, from),
      sticker => toggleReaction(item.id, sticker, 'add'),
    )
  }

  function addToSprint(id: string) {
    pullToSprint(id, mobile ? mondayOf() : undefined)
  }

  function matrixCard(item: Item, lane: MatrixLane) {
    return (
      <TaskCard
        key={item.id}
        id={`matrix-card-${item.id}`}
        className={`matrix-card item-drop-zone${needsReview(item) ? ' priority-review-needed' : ''}`}
        item={item}
        onOpen={onOpen}
        titleClassName="backlog-title"
        {...assignmentAndReactionDrop(item)}
        outline={<CardDragOutline />}
        action={<div className="matrix-card-actions">{reviewLabel(item)}
          <BacklogCardActions id={item.id} onAddToSprint={addToSprint} matrix={{ lane, stages, move: destination => {
            placeMatrixCard(item.id, destination)
            if (mobile) setActiveLane(destination)
          } }} />
        </div>}
        footer={<>
          <div className="task-people matrix-card-meta">
            <TaskNumber number={item.number} />
            {item.lane === 'inbox' && <InboxFileCount item={item} />}
            <AgentBadge item={item} compact />
          </div>
          <ReactionBar item={item} collapseOverflow compact escapeClipping />
          {priorityScores(item)}
        </>}
      />
    )
  }

  const batch = review.data?.batch
  const progress = batch && backlogReviewProgress(batch)
  const queueHint = backlogReviewQueueHint(review, syncStatus === 'saved', rows.some(item => item.lane === 'backlog'))
  const reviewControl = <>
    <button type="button" ref={reviewTrigger} className="icon-button backlog-review-trigger" popoverTarget={reviewMenuId}
      aria-label="Массовая переоценка" title="ИИ-переоценка задач" onClick={() => setReviewRequested(true)}>
      <Icon name="agent" size={16} />
    </button>
    <div className="action-menu backlog-review-menu" id={reviewMenuId} ref={reviewMenu} popover="auto"
      role="group" aria-label="Массовая переоценка задач">
      <p id={`${reviewMenuId}-help`}>ИИ предложит новые оценки для всех задач бэклога. Каждую оценку можно подтвердить отдельно.</p>
      <button type="button" disabled={Boolean(queueHint) || review.loadFailed || !review.data?.available} aria-describedby={`${reviewMenuId}-help${queueHint ? ` ${reviewMenuId}-status` : ''}`}
        onClick={() => {
          reviewMenu.current?.hidePopover()
          void review.run()
        }}>
        <Icon name="agent" size={16} /> Переоценить задачи
      </button>
      {queueHint && <p role="status" id={`${reviewMenuId}-status`}>{queueHint}</p>}
    </div>
  </>
  const selection = mobile && activeColumn ? { lane: activeColumn.lane, select: setActiveLane } : undefined
  const boardColumns = selection ? matrixColumns.map(column => column.lane !== selection.lane ? column : {
    ...column,
    headerAction: <div className="matrix-column-actions">
      <MatrixStageActions columns={matrixColumns} column={column} onAction={openStage} />
      {column.headerAction}
    </div>,
  }) : matrixColumns
  const defaultStage = stages.find(stage => stage.id === 'inbox') ?? unassignedStage
  const createInStage = selectedStages.length === 1 ? selectedStages[0] : defaultStage
  const nextView = tab === 'matrix' ? 'list' : 'matrix'
  const mobileViewToggle = <button type="button" className="icon-button backlog-view-toggle"
    aria-label={nextView === 'list' ? 'Список' : 'Матрица'} title={nextView === 'list' ? 'Показать список' : 'Показать матрицу'}
    aria-controls={contentId} onClick={event => {
      event.currentTarget.toggleAttribute('data-instant', event.detail === 0)
      setTab(nextView)
    }}>
    <span className="backlog-view-icons" aria-hidden="true">
      <Icon name="backlog" size={17} className={nextView === 'list' ? 'is-visible' : undefined} />
      <Icon name="matrix" size={16} className={nextView === 'matrix' ? 'is-visible' : undefined} />
    </span>
  </button>
  const viewSwitch = <div className="backlog-view-tabs" data-view={tab} role="group" aria-label="Вид задач" onKeyDown={onViewKeyDown}>
    <button ref={listTab} type="button" aria-label="Список" title="Список" aria-pressed={tab === 'list'} aria-controls={contentId}
      tabIndex={tab === 'list' ? 0 : -1} onClick={() => setTab('list')}><Icon name="backlog" size={17} /></button>
    <button ref={matrixTab} type="button" aria-label="Матрица" title="Матрица" aria-pressed={tab === 'matrix'} aria-controls={contentId}
      tabIndex={tab === 'matrix' ? 0 : -1} onClick={() => setTab('matrix')}><Icon name="matrix" size={16} /></button>
  </div>
  const listControls = tab === 'list' && <div className="backlog-filter-bar" role="group" aria-label="Фильтры задач">
    {hasListFilters && <button type="button" className="backlog-filter-control backlog-reset-filters" aria-label="Сбросить"
      title="Сбросить фильтры" onClick={resetFilters}><Icon name="close" size={15} /><span>Сбросить</span></button>}
    <div className="list-compact-sort">
      <button type="button" className="backlog-filter-control" aria-label="Сортировка задач"
        aria-description={`${sortFields[sort.field]}, ${sort.descending ? 'по убыванию' : 'по возрастанию'}`} popoverTarget={sortMenuId}>
        <ArrowDownUp size={15} aria-hidden="true" />
      </button>
      <div className="action-menu list-sort-menu" id={sortMenuId} popover="auto" role="group" aria-label="Сортировка задач">
        {(Object.keys(sortFields) as SortField[]).map(field => <button key={field} type="button" aria-pressed={sort.field === field}
          onClick={event => {
            event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()
            toggleSort(field)
          }}>
          {sortFields[field]}{sort.field === field && <Icon size={15} name={sort.descending ? 'arrow-down' : 'arrow-up'} />}
        </button>)}
      </div>
    </div>
    {!mobile && <button type="button" className="backlog-filter-control list-details" aria-pressed={detailedScores}
      aria-controls={contentId} onClick={() => setCompareScores(current => !current)}>
      Подробно
    </button>}
    <BacklogFilterMenu label="Колонки" selection={selectedStages.map(stage => stage.title)}>
      {stages.map(stage => <BacklogFilterOption key={stage.id} checked={selectedStageIds.has(stage.id)}
        onChange={() => setStageFilter(toggleFilter(selectedStageIds, stage.id))}>
        <MatrixStageIcon stage={stage} /> <span>{stage.title}</span>
      </BacklogFilterOption>)}
    </BacklogFilterMenu>
    <BacklogFilterMenu label="Оценка" selection={selectedPriorities.map(option => option.label)}>
      {priorityFilters.map(option => <BacklogFilterOption key={option.value} checked={priorityFilter.has(option.value)}
        onChange={() => setPriorityFilter(current => toggleFilter(current, option.value))}>{option.label}</BacklogFilterOption>)}
    </BacklogFilterMenu>
    <span className="sr-only" role="status" aria-label={hasListFilters ? `${visibleRows.length} из ${rows.length} задач` : `${rows.length} задач`}>
      {hasListFilters ? `${visibleRows.length} из ${rows.length}` : rows.length}
    </span>
    <button ref={listAdd} type="button" className="backlog-filter-control list-add-task"
      aria-label="Добавить задачу" title="Добавить задачу" onClick={() => startCreation(createInStage.id)}>
      <Icon name="plus" size={16} /><span>Добавить задачу</span>
    </button>
  </div>

  return (
    <>
    {(!route.newTask || mobile) && <section className="page backlog-page" aria-labelledby="backlog-title">
      {toolbar && createPortal(mobileViewToggle, toolbar)}
      {searchToolbar && route.search === null && createPortal(
        <BoardSearchField value={query} onChange={setQuery} inputRef={searchField} controls={contentId} />, searchToolbar)}
      {assigneeDock && createPortal(<AssigneeFilterDock filters={filters} />, assigneeDock)}
      {(!mobile || tab === 'list') && <div className="backlog-board-tools" data-view={tab}>
        {!mobile && <>{viewSwitch}<AssigneeFilters filters={filters} />{reviewControl}</>}
        {listControls}
      </div>}
      {!mobile && <>
      {batch?.active && <Notification tone={batch.failed ? 'warning' : 'info'} message={`Переоценка ИИ · ${progress}`}
        action={{ label: 'Остановить', run: () => void review.run(true), disabled: review.busy }} />}
      {reviewRequested && batch && !batch.active && !review.loadFailed && <Notification key={batch.id}
        tone={batch.failed || batch.cancelled ? 'warning' : 'success'} message={`Переоценка ИИ · ${progress}`}
        onDismiss={() => setReviewRequested(false)} />}
      {(batch?.active || reviewRequested) && review.loadFailed && <Notification tone="error"
        message={batch?.active ? 'Не удалось обновить прогресс переоценки.' : 'Не удалось проверить доступность ИИ.'}
        action={{ label: 'Повторить проверку', run: review.refresh }} onDismiss={batch?.active ? undefined : () => setReviewRequested(false)} />}
      {reviewRequested && !review.loadFailed && review.data && !review.data.available && <Notification
        message={review.data.configurationMessage || 'На этой доске массовая ИИ-переоценка не подключена.'}
        onDismiss={() => setReviewRequested(false)} />}
      {review.actionError && <Notification tone="error" message={review.actionError} onDismiss={() => {
        review.dismissActionError()
        reviewTrigger.current?.focus({ preventScroll: true })
      }} />}
      </>}

      <div className="backlog-content" data-view={tab} id={contentId}>
      {tab === 'matrix' ? (
        <KanbanBoard label="Этапы матрицы" className={mobile ? 'backlog-matrix backlog-matrix-mobile' : 'backlog-matrix'}
          selection={selection}
          columns={boardColumns} placeCard={placeMatrixCard}
          overview={<MatrixOverview columns={matrixColumns} onAction={openStage} onCreate={openStageCreation}
            onSelect={selection?.select ?? showMatrixColumn} selectedLane={selection?.lane} />}
          renderCard={(item, _index, column) => matrixCard(item, column.lane)} />
      ) : rows.length || detailedScores ? (
          <section className="backlog-list-panel" aria-label="Список задач">
            <div className="backlog-table-wrap">
              <table className="backlog-table" role="table">
                <caption className="sr-only">Задачи</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    {sortHeading('title')}
                    {sortHeading('stage', 'list-stage')}
                    {sortHeading('assignee', 'list-owner')}
                    {sortHeading('priority', 'list-priority')}
                    {detailedScores && state.criteria.map((criterion) => (
                      <th scope="col" key={criterion.id} className="list-criterion" title={criterion.hint || criterion.name}>
                        <span className="list-criterion-heading">{criterion.name}</span>
                      </th>
                    ))}
                    <th scope="col"><span className="sr-only">Действия</span></th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {visibleRows.map(({ item, stage }) => {
                    const unifiedScoreOnly = item.priorityScore !== undefined && !state.criteria.some((criterion) => (item.scores[criterion.id] ?? 0) > 0)
                    return (
                      <TaskSurface key={item.id} id={`list-task-${item.id}`} as="tr" role="row" openTask={() => onOpen(item.id)}
                        className={`item-drop-zone${needsReview(item) ? ' priority-review-needed' : ''}`} {...assignmentAndReactionDrop(item)}>
                        <td className="list-subject" role="cell">
                          <div className="list-subject-line">
                            <div className="list-subject-title">
                              {item.number != null && <TaskNumber number={item.number} />}
                              <TaskTitleButton title={item.title || 'Без названия'} className="backlog-title" onClick={() => onOpen(item.id)} />
                            </div>
                            {item.lane === 'inbox' && <InboxFileCount item={item} />}
                            <AgentBadge item={item} compact />
                            {reviewLabel(item)}
                          </div>
                        </td>
                        <td className="list-stage" role="cell">
                          <Select value={stage.id} options={stageOptions} ariaLabel={`Колонка: ${stage.title}`} showValueTitle
                            onValueChange={lane => {
                              const destination = columnsById.get(lane)?.lane
                              if (!destination || destination === stage.id) return
                              placeMatrixCard(item.id, destination)
                              if (selectedStageIds.size && !selectedStageIds.has(destination)) {
                                requestAnimationFrame(() => searchField.current?.focus({ preventScroll: true }))
                              }
                            }} />
                        </td>
                        <td className="list-owner" role="cell">
                          <div className="list-owner-content"><AssignedFace item={item} showName /></div>
                        </td>
                        <td className="list-priority total-score" role="cell">
                          {priorityScores(item)}
                        </td>
                        {detailedScores && state.criteria.length > 0 && unifiedScoreOnly && (
                          <td className="list-unified-score" role="cell" colSpan={state.criteria.length}>Единая оценка</td>
                        )}
                        {detailedScores && !unifiedScoreOnly && state.criteria.map((criterion) => (
                          <td key={criterion.id} role="cell" className={`score-cell list-criterion${Object.hasOwn(draftScores, draftKey(item.id, criterion.id)) ? ' score-cell-draft' : ''}`}>
                            <span className="list-criterion-label" aria-hidden="true">{criterion.name}</span>
                            {item.priorityScore !== undefined ? <span title="Используется единая оценка приоритета">{shownScore(item.scores[criterion.id] ?? 0)}</span> : <ScoreCell
                              value={scoreDraft(item, criterion)}
                              criterion={criterion}
                              onChange={(next) => setScoreDraft(item, criterion, next)}
                            />}
                          </td>
                        ))}
                        <td className="list-actions" role="cell">
                          <div className="backlog-row-actions">
                            <ReactionBar item={item} collapseOverflow compact escapeClipping addFirst />
                            {!mobile && hasScoreDraft(item) && <button type="button" className="icon-button score-save-button" onClick={() => saveScoreDrafts(item)} aria-label="Сохранить оценки" title="Сохранить оценки">
                              <Icon name="check" size={16} />
                            </button>}
                            {mobile ? <BacklogCardActions id={item.id} onAddToSprint={addToSprint} /> : (
                              <button type="button" className="list-sprint-button" onClick={() => addToSprint(item.id)}>В спринт</button>
                            )}
                          </div>
                        </td>
                      </TaskSurface>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {!visibleRows.length && <p className="backlog-filter-empty">{rows.length ? 'Нет задач по выбранным фильтрам.' : 'Пока нет задач'}</p>}
          </section>
      ) : (
        <div className="backlog-empty">
          <h2>Пока нет задач</h2>
        </div>
      )}
      </div>

      {selectedStage && stageDialog && <MatrixStageSettings key={selectedStage.id} stage={selectedStage} action={stageDialog.action}
        cardCount={columnsById.get(selectedStage.id)?.total ?? 0} destination={unassignedTitle}
        onClose={closeStage} />}
    </section>}
    {(route.newTask || (creation?.fromQuick && !route.tasks.length && !route.search)) &&
      <TaskComposer initialStage={creation?.stage ?? defaultStage.id}
        stages={stages} detailed={route.newTask || mobile} mobile={mobile} onExpand={openCreationPage}
        onBack={() => {
          if (!route.newTask || !creation?.fromQuick) setCreation(null)
          if (route.newTask) leaveCreationPage()
        }}
        onClose={() => setCreation(null)}
        onCreate={(draft, createMore) => {
          const id = createTask(draft)
          if (!id) return false
          if (createMore) pendingCreatedId.current = id
          if (tab === 'matrix' && mobile) setActiveLane(draft.stage)
          if (!createMore && (route.newTask || mobile)) {
            setCreation(null)
            onOpen(id)
          } else if (!createMore) {
            const cardId = tab === 'list' ? `list-task-${id}` : `matrix-card-${id}`
            requestAnimationFrame(() => (document.getElementById(cardId)?.querySelector<HTMLButtonElement>('.task-title') ?? listAdd.current)?.focus())
          }
          return true
        }} />}
    </>
  )
}
