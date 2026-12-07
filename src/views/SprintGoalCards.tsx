import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import type { GoalDetails, Sprint } from '../types'
import { Icon } from '../ui/Icon'
import { useDisclosure } from '../ui/useDisclosure'
import { defaultGoalDetails, goalFlags, maxResults, readGoalTexts } from '../sprint-goals'
import { IconSticker } from '../ui/IconSticker'
import { CardDragOutline } from './KanbanBoard'
import { WeekGoalDialog } from './WeekGoalDialog'
import './sprint-goal-cards.css'

function goalHue(week: number, index: number) {
  // Rotate by the golden angle each week and space the three slots evenly along the available arc.
  const turns = week * (137.507764 / 360) + index / maxResults
  const phase = turns - Math.floor(turns)
  return (225 + phase * 222) % 360
}

export function SprintGoalCards({ weekStart, sprint, mobileSprintName, onChange, onToggleComplete }: {
  weekStart: string
  sprint?: Sprint
  mobileSprintName?: ReactNode
  onChange: (index: number, text: string, details?: GoalDetails) => void
  onToggleComplete: (index: number) => void
}) {
  const results = readGoalTexts(sprint)
  const flags = goalFlags(sprint, results)
  const week = Math.floor(Date.parse(weekStart) / (7 * 86_400_000))
  const mobile = Boolean(mobileSprintName)
  const [expanded, setExpanded] = useState(false)
  const [instant, setInstant] = useState(false)
  const section = useRef<HTMLElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; start: number; span: number; active: boolean; reduced: boolean } | null>(null)
  const dragged = useRef(false)
  const [dialog, setDialog] = useState<{ mode: 'create' | 'edit' | 'delete'; index: number; title: string; details: GoalDetails } | null>(null)

  useLayoutEffect(() => {
    if (mobile || !section.current) return
    drag.current = null
    section.current.removeAttribute('data-dragging')
    section.current.style.removeProperty('--week-goal-reveal')
  }, [mobile])

  function changeExpanded(open: boolean) {
    if (!open && list.current?.contains(document.activeElement)) toggle.current?.focus({ preventScroll: true })
    if (open) section.current?.parentElement?.scrollTo({ top: 0, behavior: 'instant' })
    setExpanded(open)
  }

  function startPull(event: PointerEvent<HTMLButtonElement>) {
    const root = section.current
    if (!event.isPrimary || event.button !== 0 || drag.current || !root || !list.current || !summary.current) return
    const span = list.current.offsetHeight - summary.current.offsetHeight
    if (span <= 0) return
    dragged.current = false
    drag.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, active: false, span,
      start: Number(getComputedStyle(root).getPropertyValue('--week-goal-reveal')),
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function movePull(event: PointerEvent<HTMLButtonElement>) {
    const pull = drag.current
    const root = section.current
    if (!pull || !root || pull.id !== event.pointerId) return
    const distance = event.clientY - pull.y
    if (!pull.active) {
      const horizontal = Math.abs(event.clientX - pull.x)
      if (Math.max(horizontal, Math.abs(distance)) < 8) return
      dragged.current = true
      if (horizontal >= Math.abs(distance)) {
        drag.current = null
        return
      }
      pull.active = true
      root.setAttribute('data-dragging', '')
      setInstant(false)
    }
    if (pull.reduced) return
    const progress = Math.max(0, Math.min(1, pull.start + distance / pull.span))
    root.style.setProperty('--week-goal-reveal', String(progress))
  }

  function finishPull(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const pull = drag.current
    if (!pull || pull.id !== event.pointerId) return
    drag.current = null
    if (!pull.active) return
    if (!cancelled) changeExpanded(pull.start + (event.clientY - pull.y) / pull.span >= .5)
    section.current?.removeAttribute('data-dragging')
    section.current?.style.removeProperty('--week-goal-reveal')
  }

  function saveDialog(title: string, details: GoalDetails) {
    if (!dialog) return
    const index = dialog.mode === 'create' ? results.length : dialog.index
    if (index >= maxResults) return 'В этой неделе уже три цели.'
    if (dialog.mode !== 'create') {
      const current = sprint?.goalResultDetails?.[index] ?? defaultGoalDetails
      if (results[index] !== dialog.title || current.icon !== dialog.details.icon) {
        return 'Цель изменилась. Скопируйте нужный текст и откройте её заново.'
      }
    }
    if (dialog.mode !== 'edit' || title !== dialog.title || details.icon !== dialog.details.icon) {
      onChange(index, title, details)
    }
  }

  return (
    <section ref={section} className="week-goal" aria-label="Цели недели"
      style={{ '--goal-rows': results.length + Number(results.length < maxResults) } as CSSProperties}
      data-expanded={mobile && expanded || undefined} data-instant={instant || undefined}>
      {mobile && <>
        <div className="week-goal-summary" ref={summary}>
          {Array.from({ length: maxResults - results.length }, (_, slot) => (
            <span key={slot} className="week-goal-preview-slot" aria-hidden="true"
              style={{ '--goal-index': results.length + slot } as CSSProperties} />
          ))}
          <div className="week-goal-summary-label">
            <h2 className="week-goals-heading">Цели недели</h2>
            {mobileSprintName}
          </div>
          <span className="week-goal-progress" id="week-goal-progress">{flags.filter(Boolean).length} из {maxResults}</span>
        </div>
        <button ref={toggle} type="button" className="week-goal-toggle" aria-label="Цели недели" aria-describedby="week-goal-progress"
          aria-expanded={expanded} aria-controls="week-goal-list" onPointerDown={startPull} onPointerMove={movePull}
          onPointerUp={finishPull} onPointerCancel={event => finishPull(event, true)}
          onLostPointerCapture={event => finishPull(event, true)} onClick={event => {
            if (event.detail > 0 && dragged.current) return
            setInstant(event.detail === 0)
            changeExpanded(!expanded)
          }} />
      </>}
      <ul ref={list} className="week-goal-list" id="week-goal-list" role="list" inert={mobile && !expanded}
        aria-hidden={mobile && !expanded || undefined}>
        {results.map((result, index) => {
          const details = sprint?.goalResultDetails?.[index] ?? defaultGoalDetails
          return <li className="week-goal-result" key={index} data-complete={Boolean(flags[index])}
            style={{ '--goal-hue': goalHue(week, index), '--goal-index': index } as CSSProperties}>
            <span className="week-goal-light" aria-hidden="true">
              <span className="week-goal-beam" />
              <span className="week-goal-bloom" />
              <span className="week-goal-core" />
            </span>
            <div className="week-goal-card">
              <IconSticker icon={details.icon} complete={Boolean(flags[index])}
                label={`Выполнение результата: ${result}`} onToggle={() => onToggleComplete(index)} />
              <span className="week-goal-copy" title={result}>{result}</span>
              <GoalMenu title={result} onAction={mode => setDialog({ mode, index, title: result, details })} />
            </div>
          </li>
        })}
        {results.length < maxResults && (
          <li className="week-goal-slot" role="none" style={{ '--goal-index': results.length } as CSSProperties}>
            <button type="button" className="week-goal-empty" aria-label="Добавить результат" title="Добавить результат" aria-haspopup="dialog"
              onClick={event => {
                if (mobile) event.currentTarget.focus({ preventScroll: true })
                setDialog({ mode: 'create', index: results.length, title: '', details: defaultGoalDetails })
              }}>
              <CardDragOutline />
              <Icon name="plus" size={20} />
            </button>
          </li>
        )}
      </ul>
      {dialog && <WeekGoalDialog mode={dialog.mode} title={dialog.title} details={dialog.details} mobile={mobile}
        onSave={saveDialog} onClose={() => setDialog(null)} />}
    </section>
  )
}


function GoalMenu({ title, onAction }: { title: string; onAction: (mode: 'edit' | 'delete') => void }) {
  const { open, setOpen, root } = useDisclosure()
  function choose(action: 'edit' | 'delete') {
    root.current?.querySelector('button')?.focus({ preventScroll: true })
    setOpen(false)
    onAction(action)
  }
  return <div ref={root} className="menu-wrap week-goal-menu">
    <button className="icon-button subtle" type="button" aria-label={`Действия с целью: ${title}`}
      aria-expanded={open} onClick={() => setOpen(previous => !previous)}>
      <Icon name="more" size={18} />
    </button>
    {open && <div className="action-menu" role="group" aria-label="Действия с целью">
      <button type="button" onClick={() => choose('edit')}><Icon name="edit" size={16} />Редактировать</button>
      <button type="button" className="danger-text" onClick={() => choose('delete')}><Icon name="trash" size={16} />Удалить</button>
    </div>}
  </div>
}
