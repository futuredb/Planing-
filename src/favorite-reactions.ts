import { useMemo, useSyncExternalStore } from 'react'
import { isStickerId, type StickerId } from './reaction-catalog'

export const FAVORITE_LIMIT = 5
const keyPrefix = 'funban-favorite-reactions:'
const listeners = new Set<() => void>()
const unsaved = new Map<string, string>()

function read(key: string) {
  const local = unsaved.get(key)
  if (local !== undefined) return local
  try {
    return localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function parse(raw: string): StickerId[] {
  try {
    const value: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(value)) return []
    const valid = value.filter(isStickerId)
    return [...new Set(valid)].slice(0, FAVORITE_LIMIT)
  } catch {
    return []
  }
}

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== null && !event.key.startsWith(keyPrefix)) return
    if (event.key === null) unsaved.clear()
    else unsaved.delete(event.key)
    notify()
  })
}

export function useFavoriteReactions(memberId: string): [readonly StickerId[], (id: StickerId) => void] {
  const key = keyPrefix + memberId
  const raw = useSyncExternalStore(subscribe, () => read(key))
  const favorites = useMemo(() => parse(raw), [raw])
  function toggle(id: StickerId) {
    const current = parse(read(key))
    const pinned = current.includes(id)
    if (!pinned && current.length >= FAVORITE_LIMIT) return
    const next = JSON.stringify(pinned ? current.filter(entry => entry !== id) : [...current, id])
    try {
      localStorage.setItem(key, next)
      unsaved.delete(key)
    } catch {
      unsaved.set(key, next)
    }
    notify()
  }
  return [favorites, toggle]
}
