import { useSyncExternalStore } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'

const storageKey = 'funban-theme'
const listeners = new Set<() => void>()

function asPreference(value: string | null | undefined): ThemePreference {
  return value === 'dark' || value === 'light' ? value : 'system'
}

function readPreference(): ThemePreference {
  try {
    return asPreference(localStorage.getItem(storageKey))
  } catch {
    return 'system'
  }
}

function applyPreference(value: ThemePreference) {
  const root = document.documentElement
  if (value === 'system') root.removeAttribute('data-theme')
  else root.dataset.theme = value
}

function notify() {
  for (const listener of listeners) listener()
}

function setPreference(value: ThemePreference) {
  applyPreference(value)
  try {
    if (value === 'system') localStorage.removeItem(storageKey)
    else localStorage.setItem(storageKey, value)
  } catch {
    // The preference still applies in this tab when storage is unavailable.
  }
  notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function snapshot() {
  return asPreference(document.documentElement.dataset.theme)
}

if (typeof window !== 'undefined') {
  // The standalone demo loads this module without the site's HTML bootstrap.
  applyPreference(readPreference())
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return
    applyPreference(readPreference())
    notify()
  })
}

export function useThemePreference(): [ThemePreference, (value: ThemePreference) => void] {
  return [useSyncExternalStore(subscribe, snapshot), setPreference]
}
