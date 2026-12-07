import { CircleQuestionMark } from 'lucide-react'
import { useId, useState, type CSSProperties } from 'react'
import { DisclosureSummary } from '../ui/DisclosureSummary'
import { HelpTooltip } from '../ui/HelpTooltip'
import { Icon } from '../ui/Icon'
import type { Criterion, Item } from '../types'

export function DrawerScoreField({ score, priorityScore, onPriorityChange }: {
  score: number | null
  priorityScore?: number
  onPriorityChange?: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="detail-field">
      <label className="field-label" htmlFor="drawer-priority-score">Оценка</label>
      {priorityScore !== undefined ? (
        <div className="drawer-score-field">
          <input
            id="drawer-priority-score" type="number" inputMode="decimal" min={0} max={10} step="any"
            aria-label="Оценка приоритета"
            value={draft ?? priorityScore}
            onChange={event => {
              const { value, valueAsNumber, validity } = event.currentTarget
              setDraft(value)
              if (value !== '' && validity.valid && Number.isFinite(valueAsNumber)) onPriorityChange?.(valueAsNumber)
            }}
            onBlur={() => setDraft(null)}
          />
          <span aria-hidden="true">/ 10</span>
        </div>
      ) : (
        <output id="drawer-priority-score" className="drawer-score-field">
          {score == null
            ? <><span aria-hidden="true">—</span><span className="sr-only">Не оценено</span></>
            : score.toLocaleString('ru-RU')}
          <span aria-hidden={score == null || undefined}>/ 10</span>
        </output>
      )}
    </div>
  )
}

export function DrawerScoreDetails({ item, criteria, alwaysShowCriteria = false, onScore }: {
  item: Pick<Item, 'trendwatchDecision' | 'priorityScore' | 'scores'> & { id?: string }
  criteria: Criterion[]
  alwaysShowCriteria?: boolean
  onScore: (id: string, value: number) => void
}) {
  const [expanded, setExpanded] = useState(true)
  return (
    <>
      {item.id && item.trendwatchDecision && (
        <details className="drawer-research-decision">
          <DisclosureSummary>Решение по рекомендации трендвотча</DisclosureSummary>
          <p className="research-muted">Подтвердил(а): {item.trendwatchDecision.confirmedByName} · {new Date(item.trendwatchDecision.confirmedAt).toLocaleString('ru-RU')}</p>
          <p className="research-muted">Оценки на момент подтверждения: {item.trendwatchDecision.score !== undefined ? `${item.trendwatchDecision.score}/10` : criteria.map(c => `${c.name}: ${item.trendwatchDecision?.scores[c.id] ?? '—'}`).join(' · ')}. Текущие оценки могут быть изменены вручную.</p>
          {item.trendwatchDecision.comment ? <p>{item.trendwatchDecision.comment}</p> : null}
          <a className="text-button" href={`/api/items/${encodeURIComponent(item.id)}/trendwatch/report?jobId=${encodeURIComponent(item.trendwatchDecision.jobId)}`} target="_blank" rel="noopener noreferrer">Отчёт исследования</a>
        </details>
      )}
      {(alwaysShowCriteria || item.priorityScore === undefined) && (
        <section className="drawer-score" id="drawer-score" tabIndex={-1} aria-labelledby="drawer-criteria-title">
          <div className="drawer-score-heading">
            <h2 id="drawer-criteria-title">
              {alwaysShowCriteria ? 'Критерии оценки' : <button type="button" className="criteria-toggle" aria-expanded={expanded}
                aria-controls="drawer-criteria-list" onClick={() => setExpanded(open => !open)}>
                <Icon name={expanded ? 'down' : 'right'} size={14} />
                Критерии оценки
              </button>}
            </h2>
            {criteria.length > 0 && (
              <HelpTooltip label="Как рассчитывается оценка" icon={CircleQuestionMark}>
                Позитивные критерии усредняются, а напряг снижает итоговый балл.
              </HelpTooltip>
            )}
          </div>
          <div className="drawer-criteria" id="drawer-criteria-list" hidden={!alwaysShowCriteria && !expanded}>
            {criteria.length === 0 && <p className="drawer-score-hint">Критерии пока не заданы.</p>}
            {criteria.map(criterion => <CriterionSlider key={criterion.id} criterion={criterion}
              value={item.scores[criterion.id] ?? 0} onChange={value => onScore(criterion.id, value)} />)}
          </div>
        </section>
      )}
    </>
  )
}

export function CriterionSlider({ criterion, value, onChange }: {
  criterion: Criterion
  value: number
  onChange: (value: number) => void
}) {
  const inputId = useId()
  const intervals = criterion.max / criterion.step
  const stepRatio = criterion.step / criterion.max
  const lastTick = Math.min(1, Math.floor(intervals + Number.EPSILON * intervals) * stepRatio)
  // Existing scores may fall between ticks after a criterion's scale changes.
  const selectedTick = Math.max(0, Math.round(value / criterion.step))
  const position = Math.min(lastTick, selectedTick * stepRatio)
  const ticks = <>
    <line x1="0" x2="100%" y1="50%" y2="50%" pathLength="1" strokeDasharray={`0 ${stepRatio}`} />
    <circle cx={`${lastTick * 100}%`} cy="50%" />
  </>
  return (
    <div className="score-control">
      <label htmlFor={inputId}>{criterion.name}</label>
      <div className="score-slider" data-inverted={criterion.invert || undefined} style={{ '--tick-ratio': stepRatio, '--score-position': position } as CSSProperties}>
        <svg className="score-ticks" aria-hidden="true" focusable="false">
          {ticks}
          <g className="score-ticks-filled">{ticks}</g>
        </svg>
        <input
          id={inputId}
          type="range"
          min={0}
          max={criterion.max}
          step={criterion.step}
          value={value}
          aria-valuetext={`${value.toLocaleString('ru-RU')} из ${criterion.max.toLocaleString('ru-RU')}`}
          onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        />
      </div>
      <span className="score-reading">
        <output htmlFor={inputId}>{value.toLocaleString('ru-RU')}</output>
        <span aria-hidden="true"> / {criterion.max.toLocaleString('ru-RU')}</span>
      </span>
    </div>
  )
}
