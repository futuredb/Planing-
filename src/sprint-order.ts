import type { AppState, Item, Lane, SprintLane } from './types'

export function isSprintLane(lane: Lane): lane is SprintLane {
  return lane === 'todo' || lane === 'doing' || lane === 'done'
}

export function orderedCards(items: Item[], order?: string[]) {
  if (!order?.length) return items
  const positions = new Map(order.map((id, index) => [id, index]))
  return [...items].sort((a, b) =>
    (positions.get(a.id) ?? order.length) - (positions.get(b.id) ?? order.length))
}

export function placeSprintCard(state: AppState, weekId: string, id: string, lane: SprintLane, beforeId: string | null) {
  const sprint = state.sprints.find(entry => entry.id === weekId)
  const item = state.items.find(entry => entry.id === id)
  if (!sprint || sprint.closed || !item || item.sprintId !== weekId || beforeId === id ||
      !isSprintLane(item.lane)) return state
  const laneItems = state.items.filter(entry => entry.sprintId === weekId && entry.lane === lane)
  const current = orderedCards(laneItems, sprint.cardOrder?.[lane]).map(entry => entry.id)
  const ids = current.filter(key => key !== id)
  const index = beforeId === null ? ids.length : ids.indexOf(beforeId)
  if (index < 0 || (item.lane === lane && current.indexOf(id) === index)) return state
  ids.splice(index, 0, id)
  const cardOrder = { ...sprint.cardOrder, [lane]: ids }
  if (item.lane !== lane && cardOrder[item.lane]) {
    cardOrder[item.lane] = cardOrder[item.lane]!.filter(key => key !== id)
  }
  return {
    ...state,
    sprints: state.sprints.map(entry => entry === sprint ? { ...sprint, cardOrder } : entry),
    items: item.lane === lane ? state.items : state.items.map(entry =>
      entry === item ? { ...item, lane, archivedAt: null } : entry),
  }
}
