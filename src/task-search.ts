import type { Item } from './types'
import { parseTaskNumber } from '../task-numbers.mjs'

function normalize(value: string) {
  return value.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е').trim()
}

export function searchTasks(items: Item[], query: string) {
  const terms = normalize(query).split(/\s+/)
  const number = parseTaskNumber(query)
  return items.flatMap(item => {
    const title = normalize(item.title)
    const body = item.body?.trim() ?? ''
    const normalizedBody = normalize(body)
    const content = title + ' ' + normalizedBody
    const matches = number !== null
      ? item.number === number
      : item.id === query || terms.every(term => content.includes(term))
    if (!matches) return []
    const byTitle = terms.every(term => title.includes(term))
    const termInBody = terms.find(term => !title.includes(term))
    const start = termInBody ? normalizedBody.indexOf(termInBody) : -1
    const snippet = start > 50 ? '…' + body.slice(start - 24) : body
    return [{ item, byTitle, snippet: start < 0 ? '' : snippet }]
  }).sort((a, b) => Number(b.byTitle) - Number(a.byTitle) || b.item.createdAt - a.item.createdAt)
}
