import { useLayoutEffect } from 'react'
import { matrixColumnId, type MatrixStage } from '../matrix-stages'
import { useStore } from '../store-context'
import { Icon } from '../ui/Icon'
import { useMatrixStageDrag } from './useMatrixStageDrag'
import { CardDragOutline, type BoardColumn } from './KanbanBoard'
import { MatrixStageIcon } from './MatrixStageSettings'

type StageId = MatrixStage['id']
type StageAction = (id: StageId, action: 'edit' | 'delete', trigger: HTMLElement | null) => void

export type MatrixColumn = BoardColumn<StageId> & { stage: MatrixStage; total: number }

export function MatrixStageActions({ columns, column, onAction }: {
  columns: MatrixColumn[]
  column: MatrixColumn
  onAction: StageAction
}) {
  const { moveMatrixStage } = useStore()
  const index = columns.indexOf(column)
  const triggerId = `matrix-actions-${column.lane}`
  const menuId = `matrix-stage-menu-${column.lane}`
  function closeMenu() { document.getElementById(menuId)?.hidePopover() }
  function openDialog(action: 'edit' | 'delete') {
    closeMenu()
    onAction(column.lane, action, document.getElementById(triggerId))
  }
  function move(before: StageId | null) {
    closeMenu()
    moveMatrixStage(column.lane, before)
    requestAnimationFrame(() => document.getElementById(triggerId)?.focus())
  }
  return <>
    <button type="button" className="icon-button matrix-stage-more" id={triggerId}
      aria-label={`Действия с колонкой «${column.title}»`} popoverTarget={menuId}><Icon name="more" size={16} /></button>
    <div className="action-menu matrix-stage-menu" popover="auto" id={menuId} role="group" aria-label="Действия с колонкой">
      <button type="button" onClick={() => openDialog('edit')}><Icon name="edit" />Редактировать</button>
      <button type="button" disabled={!index} onClick={() => move(columns[index - 1].lane)}><Icon name="arrow-up" />Переместить выше</button>
      <button type="button" disabled={index === columns.length - 1} onClick={() => move(columns[index + 2]?.lane ?? null)}><Icon name="arrow-down" />Переместить ниже</button>
      {column.lane !== 'unassigned' && <>
        <hr />
        <button type="button" className="danger-text" onClick={() => openDialog('delete')}><Icon name="trash" />Удалить</button>
      </>}
    </div>
  </>
}

export function MatrixOverview({ columns, onAction, onCreate, onSelect, selectedLane }: {
  columns: MatrixColumn[]
  onAction: StageAction
  onCreate: (trigger: HTMLButtonElement) => void
  onSelect: (lane: StageId) => void
  selectedLane?: StageId
}) {
  const { moveMatrixStage } = useStore()
  const compact = selectedLane !== undefined
  const list = useMatrixStageDrag(moveMatrixStage, compact)
  const selectedIndex = columns.findIndex(column => column.lane === selectedLane)

  useLayoutEffect(() => {
    const row = list.current
    const title = row?.querySelector<HTMLElement>('[aria-pressed="true"] .matrix-shortcut-title')
    if (!row || !title) return

    const reveal = () => {
      const style = getComputedStyle(row)
      const size = parseFloat(style.getPropertyValue('--matrix-segment-size'))
      const inset = parseFloat(style.paddingInlineStart)
      const width = title.getBoundingClientRect().width
      row.style.setProperty('--matrix-selected-index', String(selectedIndex))
      row.style.setProperty('--matrix-label-width', `${width}px`)

      // Use the settled segment position while the two labels change width.
      const start = selectedIndex * size
      const end = start + size + width + 2 * inset
      const left = Math.max(end - row.clientWidth, Math.min(row.scrollLeft, start))
      if (Math.abs(left - row.scrollLeft) > 1) {
        const smooth = row.hasAttribute('data-segments-ready') && !matchMedia('(prefers-reduced-motion: reduce)').matches
        row.scrollTo({ left, behavior: smooth ? 'smooth' : 'instant' })
      }
    }

    reveal()
    // Paint the initial selection before enabling transitions.
    const frame = requestAnimationFrame(() => row.setAttribute('data-segments-ready', ''))
    const resize = new ResizeObserver(reveal)
    resize.observe(title)
    resize.observe(row)
    // The scroll range can grow while a long label opens near the end.
    row.addEventListener('transitionend', reveal)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      row.removeEventListener('transitionend', reveal)
    }
  }, [list, selectedLane, selectedIndex])

  return <aside className={`matrix-overview${compact ? ' matrix-overview-tabs' : ''}`} aria-label="Сводка по колонкам">
    <h2><span>Сводка по колонкам</span></h2>
    <ul ref={list} className="matrix-overview-list" data-lane-shortcuts>
      {columns.map(column => {
        const count = column.items.length === column.total ? column.total : `${column.items.length} из ${column.total}`
        const selected = selectedLane === column.lane
        return <li key={column.lane} data-stage={column.lane} data-compact={compact || undefined} className="matrix-stage-row">
          <CardDragOutline />
          {!compact && column.icon}
          <button type="button" className="matrix-shortcut" data-drop-lane={column.lane}
            title={`Показать «${column.title}». Чтобы изменить порядок, зажмите и перетащите.`}
            aria-pressed={compact ? selected : undefined} aria-label={compact ? column.title : undefined}
            aria-description={compact ? `Задач: ${count}` : undefined}
            aria-controls={!compact || selected ? matrixColumnId(column.lane) : undefined}
            onClick={() => onSelect(column.lane)}>
            {compact ? <>
              <span className="matrix-tab-icon" aria-hidden="true">
                <MatrixStageIcon stage={column.stage} size={18} />
                <span className="matrix-shortcut-count">{column.items.length}</span>
              </span>
              <span className="matrix-tab-label" aria-hidden="true">
                <span className="matrix-shortcut-title">{column.title}</span>
              </span>
            </> : <>
              <span className="matrix-shortcut-count">{count}</span><span className="matrix-shortcut-title">{column.title}</span>
            </>}
          </button>
          {!compact && <MatrixStageActions columns={columns} column={column} onAction={onAction} />}
        </li>
      })}
    </ul>
    <button type="button" className="matrix-add-column" id="matrix-add-column"
      aria-label="Добавить колонку" title="Добавить колонку" onClick={event => onCreate(event.currentTarget)}>
      <Icon name="plus" size={compact ? 20 : 16} />{!compact && 'Добавить колонку'}
    </button>
  </aside>
}
