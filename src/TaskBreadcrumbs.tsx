import { useLayoutEffect, useRef } from 'react'
import { viewHeading, routeHref, type BoardRoute } from './board-route'
import { sprintName } from './dates'
import type { Item } from './types'

export function TaskBreadcrumbs({ route, items, liveWeek }: { route: BoardRoute; items: Item[]; liveWeek: boolean }) {
  const trail = useRef<HTMLOListElement>(null)
  const tasks = route.tasks
  const root: BoardRoute = { ...route, tasks: [], newTask: false, section: 'details', search: null }
  const sprint = route.view === 'sprint'
  const name = sprint ? sprintName(route.week) : viewHeading(route.view)
  useLayoutEffect(() => {
    const list = trail.current
    if (list) list.scrollLeft = list.scrollWidth
  }, [tasks])

  return <nav className="task-crumbs" aria-label="Хлебные крошки">
    <a className={sprint ? 'sprint-name' : 'crumb-root'} data-live={(sprint && liveWeek) || undefined} href={routeHref(root)}
        title={sprint && liveWeek ? 'Текущий спринт' : name}>{name}</a>
    <ol ref={trail}>
      {route.newTask && <li><span aria-hidden="true">/</span><strong aria-current="page">Новая задача</strong></li>}
      {tasks.map((id, index) => {
        const item = items.find(task => task.id === id)
        const current = index === tasks.length - 1
        if (!item && !current) return null
        const title = item ? item.title || 'Без названия' : 'Задача'
        return <li key={index}>
          <span aria-hidden="true">/</span>
          {current ? <strong aria-current="page" title={title}>{title}</strong>
            : <a title={title} href={routeHref({ ...route, tasks: tasks.slice(0, index + 1), section: 'details', search: null })}>{title}</a>}
        </li>
      })}
    </ol>
  </nav>
}
