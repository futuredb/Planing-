import { backlogBucket } from '../priority-score.mjs'
import { defaultMatrixStages, type MatrixStage } from './matrix-stages'
import { orderedCards } from './sprint-order'
import { itemScore } from './storage'
import type { AppState, Criterion, Item, Lane } from './types'

export function isMatrixLane(lane: Lane) {
  return lane === 'backlog' || lane === 'inbox'
}

export function matrixPriorityRows(items: Item[], score: (item: Item) => number | null) {
  return items.filter(item => isMatrixLane(item.lane) && !item.parentId)
    .sort((a, b) => (score(b) ?? -1) - (score(a) ?? -1))
}

export function matrixCardLane(item: Item, criteria: Criterion[]) {
  return item.lane === 'inbox' ? 'inbox' : backlogBucket(item, criteria) ?? 'unassigned'
}

export function placeMatrixCard(state: AppState, id: string, lane: MatrixStage['id'], beforeId?: string | null): AppState {
  const stages = new Map<string, MatrixStage['id']>((state.matrixStages ?? defaultMatrixStages).map(stage => [stage.id, stage.id]))
  const item = state.items.find(candidate => candidate.id === id)
  if (!item || !isMatrixLane(item.lane) || !stages.has(lane) || beforeId === id) return state

  const laneOf = (card: Item) => stages.get(matrixCardLane(card, state.criteria)) ?? 'unassigned'
  const previousLane = laneOf(item)
  const sameColumn = previousLane === lane
  const targetLane = lane === 'inbox' ? 'inbox' : 'backlog'
  const samePlacement = sameColumn && item.lane === targetLane
  const orders = new Map(Object.entries(state.matrixCardOrder ?? {}))

  // Dropping on a column shortcut has no row position. Keep the column's default placement.
  if (beforeId !== undefined) {
    if (item.parentId) return state
    const rows = matrixPriorityRows(state.items, card => itemScore(card, state.criteria))
    const current = orderedCards(rows.filter(card => laneOf(card) === lane), orders.get(lane))
    const ids = current.filter(card => card.id !== id).map(card => card.id)
    const at = beforeId === null ? ids.length : ids.indexOf(beforeId)
    if (at < 0 || (samePlacement && current[at]?.id === id)) return state
    ids.splice(at, 0, id)
    if (ids.length > 1 || orders.has(lane)) orders.set(lane, ids)
  } else if (samePlacement) {
    return state
  }

  if (!sameColumn) {
    const oldOrder = orders.get(previousLane)
    if (oldOrder) orders.set(previousLane, oldOrder.filter(key => key !== id))
  }
  const bucket = lane === 'inbox' || lane === 'unassigned' ? null : lane
  return {
    ...state,
    matrixCardOrder: Object.fromEntries(orders),
    items: samePlacement ? state.items : state.items.map(candidate => candidate === item
      ? { ...item, lane: targetLane, sprintId: null, archivedAt: null,
          matrixBucket: bucket, placedWithoutScore: bucket !== null }
      : candidate),
  }
}
