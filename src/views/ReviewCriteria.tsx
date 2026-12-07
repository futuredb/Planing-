import { useId } from 'react'
import type { Criterion } from '../types'
import type { ReviewCriterionScore } from '../trendwatch'
import { DisclosureSummary } from '../ui/DisclosureSummary'
import { Icon } from '../ui/Icon'

export function ReviewCriteria({ criteria, scores }: { criteria: Criterion[]; scores: ReviewCriterionScore[] }) {
  const group = useId()
  const scoresById = new Map(scores.map(entry => [entry.criterionId, entry]))
  const known = criteria.filter(c => scoresById.get(c.id)?.value != null).length

  return <details className="research-criteria">
    <DisclosureSummary>Критерии{known < criteria.length && <small className="criterion-coverage">Оценено {known} из {criteria.length}</small>}</DisclosureSummary>
    <ul className="criterion-list">
      {criteria.map(criterion => {
        const entry = scoresById.get(criterion.id)
        const value = entry?.value
        const hasReason = Boolean(entry?.reason || entry?.assumed || entry?.basis?.length)
        const grade = <>
          <span className="criterion-name">{criterion.name}</span>
          <span className="criterion-track" aria-hidden="true" data-inverted={criterion.invert}>
            {value != null && <span style={{ width: `${100 * Math.min(1, Math.max(0, value / (criterion.max || 5)))}%` }} />}
          </span>
          <span className="criterion-grade">{value == null
            ? <><span aria-hidden="true">—</span><span className="sr-only">Не оценено</span></>
            : <>{value.toLocaleString('ru-RU')} <small>/ {criterion.max.toLocaleString('ru-RU')}</small></>}
          </span>
        </>
        return <li key={criterion.id}>
          {hasReason && entry ? <details name={group}>
            <summary className="review-criterion-row">{grade}<Icon name="right" size={14} className="disclosure-chevron" /></summary>
            <div className="criterion-reason">
              {entry.assumed && <strong>Предположение. </strong>}{entry.reason}
              {entry.basis?.map((basis, i) => <small className="research-basis" key={i}>
                {basis.kind === 'web' ? 'Из источника' : basis.kind === 'task' ? 'Из задачи' : basis.kind === 'board' ? 'Из доски' : 'Из материала'} · «{basis.quote}»
              </small>)}
            </div>
          </details> : <div className="review-criterion-row">{grade}</div>}
        </li>
      })}
    </ul>
  </details>
}
