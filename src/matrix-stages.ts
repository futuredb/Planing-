import { uid } from './dates'
import type { MatrixBucket } from './types'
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

export { defaultMatrixStages, incomingStage, orderedMatrixStages, unplacedStage, withUnassignedStage } from '../board-fields.mjs'
