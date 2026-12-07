import { useSyncExternalStore } from 'react'

export type TaskCreationMode = 'quick' | 'detailed'
const key = 'funban-task-creation-mode'
const changed = 'funban-task-creation-mode-change'
let sessionMode: TaskCreationMode | null = null

function read(): TaskCreationMode {
  if (sessionMode) return sessionMode
  try { return localStorage.getItem(key) === 'quick' ? 'quick' : 'detailed' }
  catch { return 'detailed' }
}

function subscribe(listener: () => void) {
  function storage(event: StorageEvent) {
    if (!event.key || event.key === key) { sessionMode = null; listener() }
  }
  window.addEventListener('storage', storage)
  window.addEventListener(changed, listener)
  return () => {
    window.removeEventListener('storage', storage)
    window.removeEventListener(changed, listener)
  }
}

export function setTaskCreationMode(mode: TaskCreationMode) {
  try { localStorage.setItem(key, mode); sessionMode = null }
  catch { sessionMode = mode }
  window.dispatchEvent(new Event(changed))
}

export function useTaskCreationMode() {
  return useSyncExternalStore(subscribe, read)
}
