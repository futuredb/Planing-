import type { GoalDetails, Sprint } from './types'

export const maxResults = 3
export const defaultGoalDetails: GoalDetails = { icon: 'briefcase' }

export function readGoalTexts(sprint?: Sprint): string[] {
  if (!sprint) return []
  if (sprint.additionalGoalResults) return [sprint.goal, ...sprint.additionalGoalResults].filter(text => text.trim())
  if (!sprint.goal.trim()) return []
  // Earlier boards sometimes used a space-delimited backslash between results.
  // Leave paragraphs, paths and ambiguous longer lists intact.
  const parts = sprint.goal.split(/[ \t]+\\+[ \t]+/u)
  return parts.length <= maxResults && parts.every(text => text.trim()) ? parts : [sprint.goal]
}

export function goalFlags(sprint: Sprint | undefined, texts = readGoalTexts(sprint)): boolean[] {
  return texts.map((_, index) => sprint?.goalResultDone?.[index] ?? Boolean(sprint?.goalClosed))
}

export function withGoalFlags(sprint: Sprint, flags: boolean[]): Sprint {
  const complete = flags.length > 0 && flags.every(Boolean)
  return { ...sprint, goalClosed: complete, goalResultDone: !complete && flags.some(Boolean) ? flags : undefined }
}

export function changeGoalText(sprint: Sprint, index: number, text: string, detail?: GoalDetails): Sprint {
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

export function toggleGoal(sprint: Sprint, index: number): Sprint {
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
