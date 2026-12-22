import { useMemo, useSyncExternalStore } from 'react'
import type { IconName } from './ui/Icon'
import { mondayOf } from './dates'

export const primaryViews = [
  { id: 'sprint', label: 'Спринт', icon: 'sprint' },
  { id: 'backlog', label: 'Задачи', icon: 'backlog' },
  { id: 'team', label: 'Команда', icon: 'team' },
] as const satisfies ReadonlyArray<{ id: string; label: string; icon: IconName }>

export const archiveView = { id: 'archive', label: 'Архив', icon: 'archive' } as const
export const radarView = { id: 'radar', label: 'Ideas Radar', icon: 'radar' } as const
const views = [...primaryViews, archiveView, radarView] as const

export type ViewId = typeof views[number]['id']
export type BoardView = typeof views[number]
export function viewHeading(view: ViewId) {
  return views.find(entry => entry.id === view)!.label
}

export type TaskSection = 'details' | 'properties' | 'comments' | 'links' | 'score'
export type BoardRoute = {
  view: ViewId
  week: string
  tasks: string[]
  newTask: boolean
  section: TaskSection
  search: string | null
}

function readHash() { return window.location.hash }
function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify)
  return () => window.removeEventListener('hashchange', notify)
}

function parseRoute(hash: string): BoardRoute {
  const [path, query] = hash.slice(1).split('?')
  const [, view, week, marker, ...ids] = path.split('/')
  const params = new URLSearchParams(query)
  const section = params.get('section')
  let tasks: string[] = []
  if (marker === 'task') {
    try { tasks = ids.filter(Boolean).map(decodeURIComponent) } catch { /* Invalid pasted URL. */ }
  }
  return {
    view: view === 'inbox' || view === 'tasks' ? 'backlog' : views.find(entry => entry.id === view)?.id ?? 'sprint',
    week: /^\d{4}-\d{2}-\d{2}$/.test(week) && mondayOf(new Date(week + 'T00:00:00')) === week ? week : mondayOf(),
    tasks,
    newTask: marker === 'new-task' && ['backlog', 'inbox', 'tasks'].includes(view),
    section: section === 'properties' || section === 'links' || section === 'score' || section === 'comments' ? section : 'details',
    search: params.get('q'),
  }
}

export function useBoardRoute() {
  const hash = useSyncExternalStore(subscribe, readHash)
  return useMemo(() => parseRoute(hash), [hash])
}

export function routeHref(route: BoardRoute) {
  const params = new URLSearchParams()
  if (route.tasks.length && route.section !== 'details') params.set('section', route.section)
  if (route.search !== null) params.set('q', route.search)
  const path = route.newTask ? '/new-task' : route.tasks.length ? '/task/' + route.tasks.map(encodeURIComponent).join('/') : ''
  // A fragment-only link in the offline demo's srcdoc resolves against its host document.
  const url = new URL(window.location.href)
  url.hash = '/' + route.view + '/' + route.week + path + (params.size ? '?' + params : '')
  return url.href
}

export function goToRoute(route: BoardRoute, options: { replace?: boolean; taskEntry?: boolean } = {}) {
  const href = routeHref(route)
  if (href === window.location.href) return
  if (options.replace) history.replaceState(history.state, '', href)
  else history.pushState({ taskEntry: options.taskEntry === true }, '', href)
  window.dispatchEvent(new Event('hashchange'))
}

export function useRouteWeek() {
  return useSyncExternalStore(subscribe, () => parseRoute(readHash()).week)
}

export function goToWeek(week: string, { keepSearch = false } = {}) {
  const route = parseRoute(readHash())
  goToRoute({ ...route, week, tasks: [], newTask: false, section: 'details', search: keepSearch ? route.search : null })
}
