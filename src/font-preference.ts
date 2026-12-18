import { useSyncExternalStore } from 'react'

type FontPreference = 'inter' | 'open-runde'

const storageKey = 'funban-font'
const listeners = new Set<() => void>()

function apply(font: FontPreference) {
  const root = document.documentElement
  if (font === 'open-runde') root.dataset.font = font
  else delete root.dataset.font
}

function applyStoredFont() {
  try {
    apply(localStorage.getItem(storageKey) === 'open-runde' ? 'open-runde' : 'inter')
  } catch {
    // Keep the current font when browser storage is unavailable.
  }
}

function notify() {
  for (const listener of listeners) listener()
}

function setFont(font: FontPreference) {
  apply(font)
  try {
    if (font === 'open-runde') localStorage.setItem(storageKey, font)
    else localStorage.removeItem(storageKey)
  } catch {
    // The font is still applied in the current tab.
  }
  notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function snapshot(): FontPreference {
  return document.documentElement.dataset.font === 'open-runde' ? 'open-runde' : 'inter'
}

if (typeof window !== 'undefined') {
  applyStoredFont()
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return
    applyStoredFont()
    notify()
  })
}

export function useFontPreference() {
  return [useSyncExternalStore(subscribe, snapshot), setFont] as const
}
