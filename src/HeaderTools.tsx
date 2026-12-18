import { useEffect, useRef } from 'react'
import { HeaderReactions } from './HeaderReactions'
import { useStore } from './store-context'
import type { Item } from './types'

export function TaskSprintActions({ item }: { item: Item }) {
  const { weekId, moveItem, pullToSprint, carryOver } = useStore()
  return (
    <div className="task-sprint-actions" role="group" aria-label="Перенос задачи">
      {item.lane === 'archive' ? (
        <button type="button" className="task-sprint-current" onClick={() => moveItem(item.id, 'backlog', null)}>
          Вернуть в задачи
        </button>
      ) : (
        <>
          {(item.lane !== 'todo' || item.sprintId !== weekId) && (
            <button type="button" className="task-sprint-current" onClick={() => pullToSprint(item.id)}>
              В этот спринт
            </button>
          )}
          <button type="button" className="task-sprint-next" aria-label="На следующий спринт" title="На следующий спринт" onClick={() => carryOver(item.id)}>
            На следующий
          </button>
        </>
      )}
    </div>
  )
}

export function HeaderTools({ task, mobileLayout }: { task?: Item; mobileLayout?: 'strip' | 'compact' }) {
  const { state } = useStore()
  const tools = useRef<HTMLDivElement>(null)

  function dismiss(restoreFocus: boolean) {
    const open = tools.current?.querySelector<HTMLDetailsElement>('details[open]')
    if (!open) return
    open.open = false
    if (restoreFocus) open.querySelector('summary')?.focus()
  }

  useEffect(() => {
    function closeOutside(event: PointerEvent | FocusEvent) {
      if (document.querySelector('dialog:modal')) return
      if (!tools.current?.contains(event.target as Node)) dismiss(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !document.querySelector('dialog:modal')) dismiss(true)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <div className={mobileLayout ? 'board-tools mobile-reactions' : 'board-tools'} data-layout={mobileLayout} ref={tools}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog:modal')
          || !tools.current?.querySelector('details[open]')) return
        event.preventDefault()
        dismiss(true)
      }}>
      {task ? <TaskSprintActions item={task} />
        : <HeaderReactions memberId={state.currentMemberId} mobile={Boolean(mobileLayout)}
            showFavorites={mobileLayout !== 'compact'} onDragEnd={() => dismiss(false)} />}
    </div>
  )
}
