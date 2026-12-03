import { useState, type CSSProperties } from 'react'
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

export function SprintGoalCards({ weekStart, sprint, onChange, onToggleComplete }: {
  weekStart: string
  sprint?: Sprint
  onChange: (index: number, text: string, details?: GoalDetails) => void
  onToggleComplete: (index: number) => void
}) {
  const results = readGoalTexts(sprint)
  const flags = goalFlags(sprint, results)
  const glow = new URLSearchParams(window.location.search).get('goalGlow')
  const outerGlow = glow === 'outer'
  const week = Math.floor(Date.parse(weekStart) / (7 * 86_400_000))
  const [dialog, setDialog] = useState<{ mode: 'create' | 'edit' | 'delete'; index: number; title: string; details: GoalDetails } | null>(null)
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
    <section className="week-goal" aria-labelledby="week-goal-title">
      <ul className="week-goal-list" role="list">
        {results.map((result, index) => {
          const details = sprint?.goalResultDetails?.[index] ?? defaultGoalDetails
          const light = outerGlow || glow === 'inner' ? (
            <span className="week-goal-light" aria-hidden="true">
              <span className="week-goal-beam" />
              <span className="week-goal-bloom" />
              <span className="week-goal-core" />
            </span>
          ) : <span className="week-goal-beam" aria-hidden="true" />
          return <li className="week-goal-result" key={index} data-complete={Boolean(flags[index])}
            style={{ '--goal-hue': goalHue(week, index) } as CSSProperties}>
            {outerGlow && light}
            <div className="week-goal-card">
              {!outerGlow && light}
              <IconSticker icon={details.icon} complete={Boolean(flags[index])}
                label={`Выполнение результата: ${result}`} onToggle={() => onToggleComplete(index)} />
              <span className="week-goal-copy" title={result}>{result}</span>
              <GoalMenu title={result} onAction={mode => setDialog({ mode, index, title: result, details })} />
            </div>
          </li>
        })}
        {results.length < maxResults && (
          <li className="week-goal-slot" role="none">
            <button type="button" className="week-goal-empty" aria-label="Добавить результат" title="Добавить результат" aria-haspopup="dialog"
              onClick={() => setDialog({ mode: 'create', index: results.length, title: '', details: defaultGoalDetails })}>
              <CardDragOutline />
              <Icon name="plus" size={20} />
            </button>
          </li>
        )}
      </ul>
      {dialog && <WeekGoalDialog mode={dialog.mode} title={dialog.title} details={dialog.details}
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
