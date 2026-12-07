import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { Item } from '../types'
import { Icon } from '../ui/Icon'
import { observeScrollEdges } from '../ui/observeScrollEdges'
import { BoardScrollCaret } from './BoardScrollCaret'
import { useBoardCardDrag, type BoardTransfer } from './useBoardCardDrag'
import './kanban.css'

export type BoardColumn<Lane extends string> = {
  lane: Lane
  title: string
  icon: ReactNode
  items: Item[]
  headerAction?: ReactNode
  empty: ReactNode
  className?: string
  id?: string
}

export function CardDragOutline() {
  return <svg className="sprint-card-outline" width="100%" height="100%" aria-hidden="true" focusable="false">
    <rect x="1" y="1" fill="none" stroke="currentColor" strokeWidth="1.75" strokeDasharray="8 7" strokeLinecap="round" />
  </svg>
}

function KanbanColumnBody({ title, labeled, scrollable, children }: {
  title: string
  labeled: boolean
  scrollable: boolean
  children: ReactNode
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const viewportId = useId()
  useEffect(() => {
    if (scrollable) return observeScrollEdges(viewportRef.current)
  }, [scrollable])

  return <>
    <div className="column-body" ref={viewportRef} id={scrollable ? viewportId : undefined}
      tabIndex={scrollable ? 0 : undefined} role={labeled ? 'group' : undefined}
      aria-label={labeled ? `Карточки колонки «${title}»` : undefined}>
      {children}
    </div>
    {scrollable && <BoardScrollCaret viewportRef={viewportRef} viewportId={viewportId}
      label={`Вертикальная прокрутка колонки «${title}»`} orientation="vertical" />}
  </>
}

export function KanbanBoard<Lane extends string>({ columns, label, overview, className = '', disabled = false, placeCard,
  renderCard, transfer, selection, laneAction }: {
  columns: BoardColumn<Lane>[]
  label: string
  overview?: ReactNode
  laneAction?: ReactNode
  className?: string
  transfer?: BoardTransfer
  disabled?: boolean
  selection?: { lane: Lane; select: (lane: Lane) => void }
  placeCard: (id: string, lane: Lane, before?: string | null) => void
  renderCard: (item: Item, index: number, column: BoardColumn<Lane>) => ReactNode
}) {
  const boardRef = useRef<HTMLDivElement>(null)
  const dropLayerRef = useRef<HTMLDivElement>(null)
  const boardId = useId()
  const [visibleLane, setVisibleLane] = useState(columns[0]?.lane)
  const activeLaneIndex = columns.findIndex(column => column.lane === visibleLane)
  const selectedLane = selection?.lane
  const selectedIndex = columns.findIndex(column => column.lane === selectedLane)
  const previousSelection = useRef({ lane: selectedLane, index: selectedIndex })
  const draggedCardId = useBoardCardDrag(boardRef, dropLayerRef, disabled, placeCard, transfer,
    Boolean(selection), turnPage)
  const ignoredCardId = overview ? draggedCardId : null
  const scrollableMatrix = Boolean(overview) && !selection
  // Touch events keep their original target while the user visits other columns.
  const renderedColumns = selection ? columns.filter(column => column.lane === selection.lane ||
    (draggedCardId !== null && column.items.some(item => item.id === draggedCardId))) : columns

  useLayoutEffect(() => {
    const previous = previousSelection.current
    previousSelection.current = { lane: selectedLane, index: selectedIndex }
    if (selectedLane === undefined || previous.lane === undefined || previous.lane === selectedLane ||
      matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const direction = Math.sign(selectedIndex - previous.index)
    const animation = boardRef.current?.querySelector('.board-column:not([hidden])')?.animate([
      { transform: `translateX(${direction * 8}px)`, opacity: .7 },
      { transform: 'translateX(0)', opacity: 1 },
    ], { duration: 180, easing: 'cubic-bezier(.23, 1, .32, 1)' })
    return () => animation?.cancel()
  }, [selectedLane, selectedIndex])

  function scrollLane(index: number) {
    const board = boardRef.current!
    const column = board.children[index] as HTMLElement
    board.scrollTo({ left: column.offsetLeft - (board.firstElementChild as HTMLElement).offsetLeft,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }

  function turnPage(direction: number) {
    const index = columns.findIndex(column => column.lane === (selection?.lane ?? visibleLane))
    const next = columns[index + direction]
    if (index < 0 || !next) return
    if (!selection) {
      scrollLane(index + direction)
      return
    }

    flushSync(() => selection.select(next.lane))
  }

  function syncTabs() {
    const board = boardRef.current!
    const first = board.firstElementChild as HTMLElement
    const index = Array.from(board.children).findIndex(element => {
      const col = element as HTMLElement
      return Math.abs(col.offsetLeft - first.offsetLeft - board.scrollLeft) < col.clientWidth / 2
    })
    if (index < 0) return
    const lane = columns[index].lane
    if (lane !== visibleLane) {
      const viewport = board.closest<HTMLElement>('.sprint-page')
      const goals = viewport?.querySelector<HTMLElement>('.week-goal')
      if (viewport && goals && getComputedStyle(goals).position === 'sticky') {
        const tuckedOffset = goals.offsetHeight + parseFloat(getComputedStyle(goals).marginBlockStart)
        if (viewport.scrollTop > tuckedOffset) viewport.scrollTop = tuckedOffset
      }
      setVisibleLane(lane)
    }
  }

  const lanes = (
    <div className="board" id={boardId} tabIndex={scrollableMatrix ? 0 : undefined} ref={boardRef}
      onScroll={overview ? undefined : syncTabs} role="group" aria-label={label}>
      {renderedColumns.map(column => <section key={column.lane} id={column.id} data-lane={column.lane}
        data-lane-selected={visibleLane === column.lane || undefined}
        hidden={selection !== undefined && column.lane !== selection.lane} className={`board-column ${column.className ?? ''}`}>
        <header className="column-head">
          {overview && column.icon}
          <h2 tabIndex={overview ? -1 : undefined}>{!overview && column.icon}{column.title}</h2><span>{column.items.length}</span>
          {column.headerAction}
        </header>
        <KanbanColumnBody title={column.title} labeled={Boolean(overview)} scrollable={scrollableMatrix}>
          <div className="column-list">
            {column.items.map((item, index) => <div key={item.id} className="sprint-card-slot" data-card-id={item.id}>
              {renderCard(item, index, column)}
            </div>)}
          </div>
          <div className="sprint-drop-tail" aria-hidden="true" />
          {!column.items.some(item => item.id !== ignoredCardId) && <div className="column-empty">{column.empty}</div>}
        </KanbanColumnBody>
      </section>)}
    </div>
  )

  return <div className={`kanban ${overview ? '' : 'kanban-columns'} ${className}`} style={{ '--board-columns': columns.length } as CSSProperties}>
    {scrollableMatrix && <BoardScrollCaret viewportRef={boardRef} viewportId={boardId}
      label="Горизонтальная прокрутка колонок" columnCount={columns.length} />}
    {overview ?? <div className="lane-tab-bar">
      <div className="lane-tabs segmented-control" data-lane-shortcuts
        style={{ '--segment-index': activeLaneIndex } as CSSProperties} role="group" aria-label={label}>
        {columns.map((column, index) => <button type="button" key={column.lane} aria-pressed={visibleLane === column.lane}
          aria-controls={boardId} data-drop-lane={column.lane} onClick={() => scrollLane(index)}>
          {column.icon}<span className="lane-tab-label">{column.title} <span className="lane-tab-count">{column.items.length}</span></span>
        </button>)}
      </div>
      {laneAction}
    </div>}
    {lanes}
    {transfer && createPortal(
      <div className="sprint-drop-layer" ref={dropLayerRef} aria-hidden="true" hidden>
        <div className="sprint-drop-backdrop" />
        <div className="sprint-drop-zone">
          <Icon name="backlog" size={16} />В бэклог
        </div>
      </div>, document.body,
    )}
  </div>
}
