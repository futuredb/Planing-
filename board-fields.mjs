// Shared by the board and the MCP server, including boards saved before custom columns.
export const incomingStage = { id: 'inbox', title: 'Входящие', icon: 'inbox', color: 'blue' }
const defaultUnassignedStage = { id: 'unassigned', title: 'Не разобрано', icon: 'inbox', color: 'neutral' }
export const defaultMatrixStages = [
  incomingStage,
  defaultUnassignedStage,
  { id: 'take-next', title: 'Берём следующим', icon: 'todo', color: 'blue' },
  { id: 'need-finish', title: 'Нужно закончить', icon: 'done', color: 'green' },
  { id: 'research-next', title: 'Что исследовать дальше', icon: 'search', color: 'purple' },
  { id: 'automate', title: 'Что стоит автоматизировать', icon: 'settings', color: 'amber' },
  { id: 'need-clarify', title: 'Нужно прояснить', icon: 'context', color: 'rose' },
]

export function unplacedStage(stages) {
  return stages.find(stage => stage.id === 'unassigned') ?? defaultUnassignedStage
}

// Older boards and pending drafts could be saved after deleting the return column.
export function withUnassignedStage(stages, fallback = defaultUnassignedStage) {
  return stages.some(stage => stage.id === 'unassigned') ? stages : [...stages, fallback]
}

export function orderedMatrixStages(board) {
  const stages = board.matrixStages ?? defaultMatrixStages
  const byId = new Map(stages.map(stage => [stage.id, stage]))
  const ordered = []
  for (const id of board.matrixStageOrder ?? []) {
    const stage = byId.get(id)
    if (stage) {
      ordered.push(stage)
      byId.delete(id)
    }
  }
  return [...ordered, ...byId.values()]
}

export function boardColumns(state) {
  const stages = withUnassignedStage(state.matrixStages ?? defaultMatrixStages)
  const migrateInbox = !state.inboxColumnMigrated && !stages.some(stage => stage.id === 'inbox')
  const order = state.matrixStageOrder ?? []
  return {
    matrixStages: migrateInbox ? [incomingStage, ...stages] : stages,
    matrixStageOrder: migrateInbox && order.length ? ['inbox', ...order.filter(id => id !== 'inbox')] : order,
    matrixCardOrder: state.matrixCardOrder ?? {},
    inboxColumnMigrated: true,
  }
}

export const maxResults = 3
export const defaultGoalDetails = { icon: 'briefcase' }

export function readGoalTexts(sprint) {
  if (!sprint) return []
  if (sprint.additionalGoalResults) return [sprint.goal, ...sprint.additionalGoalResults].filter(text => text.trim())
  if (!sprint.goal.trim()) return []
  // Earlier boards sometimes used a space-delimited backslash between results.
  // Leave paragraphs, paths and ambiguous longer lists intact.
  const parts = sprint.goal.split(/[ \t]+\\+[ \t]+/u)
  return parts.length <= maxResults && parts.every(text => text.trim()) ? parts : [sprint.goal]
}

export function goalFlags(sprint, texts = readGoalTexts(sprint)) {
  return texts.map((_, index) => sprint?.goalResultDone?.[index] ?? Boolean(sprint?.goalClosed))
}

export function withGoalFlags(sprint, flags) {
  const complete = flags.length > 0 && flags.every(Boolean)
  return { ...sprint, goalClosed: complete, goalResultDone: !complete && flags.some(Boolean) ? flags : undefined }
}

export function changeGoalText(sprint, index, text, detail) {
  const texts = readGoalTexts(sprint)
  if (index < 0 || index > texts.length || index >= maxResults) return sprint
  const flags = goalFlags(sprint, texts)
  const details = texts.map((_, i) => sprint.goalResultDetails?.[i] ?? null)
  if (text.trim()) {
    texts[index] = text
    flags[index] ??= false
    if (detail) details[index] = detail.icon !== defaultGoalDetails.icon ? detail : null
    else details[index] ??= null
  } else {
    texts.splice(index, 1)
    flags.splice(index, 1)
    details.splice(index, 1)
  }
  const [goal = '', ...additionalGoalResults] = texts
  const goalResultDetails = details.some(Boolean) ? details : undefined
  return withGoalFlags({ ...sprint, goal, additionalGoalResults, goalResultDetails }, flags)
}

export function toggleGoal(sprint, index) {
  const texts = readGoalTexts(sprint)
  const flags = goalFlags(sprint, texts)
  if (index < 0 || index >= flags.length) return sprint
  flags[index] = !flags[index]
  // Once a legacy list has individual marks, store the corresponding texts explicitly.
  if (!sprint.additionalGoalResults && texts.length > 1 && flags.some(Boolean) && !flags.every(Boolean)) {
    const [goal, ...additionalGoalResults] = texts
    return withGoalFlags({ ...sprint, goal, additionalGoalResults }, flags)
  }
  return withGoalFlags(sprint, flags)
}

export const DEFAULT_CRITERIA = [
  { id: 'c-reach', name: 'Охват', weight: 1, invert: false, hint: '', max: 3, step: 0.5 },
  { id: 'c-output', name: 'Выхлоп', weight: 1, invert: false, hint: '', max: 3, step: 0.5 },
  { id: 'c-focus', name: 'Фокус', weight: 1, invert: false, hint: '', max: 3, step: 0.5 },
  { id: 'c-agenda', name: 'Повестка', weight: 1, invert: false, hint: '', max: 3, step: 0.5 },
  { id: 'c-belief', name: 'Вера', weight: 1, invert: false, hint: '', max: 10, step: 1 },
  { id: 'c-strain', name: 'Напряг', weight: 1, invert: true, hint: 'Чем больше напряг — тем ниже итоговый балл', max: 10, step: 1 },
]

const LEGACY_SETS = [
  ['Ценность', 'Срочность', 'Усилие', 'Ясность'],
  ['Охват', 'На выходе', 'Стратегическая важность', 'Актуальность', 'Вера', 'Сложность (story points)'],
]

export function isLegacyCriteria(criteria) {
  if (!criteria) return true
  const names = criteria.map((c) => c.name)
  return LEGACY_SETS.some(
    (set) => set.length === names.length && set.every((name, i) => names[i] === name),
  )
}
