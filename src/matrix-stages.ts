import { uid } from './dates'
import type { AppState, MatrixBucket } from './types'
import type { IconName } from './ui/Icon'

export const stageIcons = {
  inbox: 'Лоток', todo: 'Список задач', done: 'Галочка', search: 'Лупа', settings: 'Шестерёнка',
  context: 'Текст', doing: 'Молоток', calendar: 'Календарь', team: 'Команда', fork: 'Ветвление',
  flag: 'Флаг', target: 'Мишень', lightbulb: 'Лампочка', flask: 'Колба', tag: 'Метка',
} satisfies Partial<Record<IconName, string>>

export const stageColors = {
  neutral: { label: 'Серый', css: 'var(--palette-neutral)' },
  blue: { label: 'Синий', css: 'var(--palette-blue)' },
  green: { label: 'Зелёный', css: 'var(--palette-green)' },
  purple: { label: 'Фиолетовый', css: 'var(--palette-purple)' },
  amber: { label: 'Янтарный', css: 'var(--palette-amber)' },
  rose: { label: 'Розовый', css: 'var(--palette-rose)' },
}

export type MatrixStage = {
  id: MatrixBucket | 'unassigned' | 'inbox'
  title: string
  icon: keyof typeof stageIcons
  color: keyof typeof stageColors
}

export function matrixColumnId(lane: MatrixStage['id']) {
  return `matrix-column-${lane}`
}

export function newMatrixStage(title: string): MatrixStage {
  return { id: `stage-${uid()}`, title, icon: 'flag', color: 'neutral' }
}

export const incomingStage: MatrixStage = { id: 'inbox', title: 'Входящие', icon: 'inbox', color: 'blue' }
const defaultUnassignedStage: MatrixStage = { id: 'unassigned', title: 'Не разобрано', icon: 'inbox', color: 'neutral' }
export const defaultMatrixStages: MatrixStage[] = [
  incomingStage,
  defaultUnassignedStage,
  { id: 'take-next', title: 'Берём следующим', icon: 'todo', color: 'blue' },
  { id: 'need-finish', title: 'Нужно закончить', icon: 'done', color: 'green' },
  { id: 'research-next', title: 'Что исследовать дальше', icon: 'search', color: 'purple' },
  { id: 'automate', title: 'Что стоит автоматизировать', icon: 'settings', color: 'amber' },
  { id: 'need-clarify', title: 'Нужно прояснить', icon: 'context', color: 'rose' },
]

export function unplacedStage(stages: MatrixStage[]) {
  return stages.find(stage => stage.id === 'unassigned') ?? defaultUnassignedStage
}

// Older boards and pending drafts could be saved after deleting the return column.
export function withUnassignedStage(stages: MatrixStage[], fallback = defaultUnassignedStage) {
  return stages.some(stage => stage.id === 'unassigned') ? stages : [...stages, fallback]
}

export function orderedMatrixStages(board: Pick<AppState, 'matrixStages' | 'matrixStageOrder'>) {
  const stages = board.matrixStages ?? defaultMatrixStages
  const byId = new Map(stages.map(stage => [stage.id, stage]))
  const ordered: MatrixStage[] = []
  for (const id of board.matrixStageOrder ?? []) {
    const stage = byId.get(id)
    if (stage) {
      ordered.push(stage)
      byId.delete(id)
    }
  }
  return [...ordered, ...byId.values()]
}
