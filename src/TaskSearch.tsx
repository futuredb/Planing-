import { useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { weekLabel } from './dates'
import type { Item, Lane, Member } from './types'
import { searchTasks } from './task-search'
import { Icon } from './ui/Icon'
import './task-search.css'

const laneNames: Record<Lane, string> = {
  inbox: 'Входящие', backlog: 'Задачи', todo: 'Спринт',
  doing: 'В работе', done: 'Готово', archive: 'Архив',
}

type SearchControls = {
  inputRef: RefObject<HTMLInputElement | null>
  resultsRef: RefObject<HTMLElement | null>
  onClose: () => void
}

export function BoardSearchField({ value, onChange, inputRef, onClear, onKeyDown, controls, placeholder = 'Поиск задач' }: {
  value: string
  onChange: (value: string) => void
  inputRef: RefObject<HTMLInputElement | null>
  onClear?: () => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void
  controls?: string
  placeholder?: string
}) {
  function clear() {
    if (onClear) onClear()
    else {
      onChange('')
      inputRef.current?.focus()
    }
  }

  return <div className="board-search-field" role="search">
    <Icon name="search" size={16} />
    <input ref={inputRef} type="search" value={value} aria-label="Поиск по задачам" aria-controls={controls}
      placeholder={placeholder} autoComplete="off" enterKeyHint="search" onChange={event => onChange(event.target.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape' && value) {
          event.preventDefault()
          clear()
        } else onKeyDown?.(event)
      }} />
    {value && <button type="button" className="board-search-clear" aria-label="Очистить запрос" title="Очистить запрос" onClick={clear}>
      <Icon name="close" size={16} />
    </button>}
  </div>
}

export function TaskSearch({ query, onChange, onClose, inputRef, resultsRef, triggerRef, triggerDock, persistent = false, placeholder }: SearchControls & {
  query: string | null
  onChange: (value: string | null) => void
  triggerRef: RefObject<HTMLButtonElement | null>
  triggerDock?: HTMLDivElement | null
  persistent?: boolean
  placeholder?: string
}) {
  const open = query !== null

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    const first = resultsRef.current?.querySelector<HTMLButtonElement>('.search-results button')
    if (event.key === 'ArrowDown' && first) {
      event.preventDefault()
      first.focus()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      first?.click()
    }
  }

  if (persistent) return <BoardSearchField value={query ?? ''} onChange={value => onChange(value || null)}
    inputRef={inputRef} onClear={onClose} onKeyDown={handleKey} controls="main-content" placeholder={placeholder} />

  const inDock = triggerDock !== undefined
  const trigger = <button ref={triggerRef} type="button"
    className={inDock ? 'tool-trigger mobile-dock-trigger' : 'icon-button search-trigger'} aria-label="Поиск задач"
    aria-expanded={open} tabIndex={open ? -1 : 0} title="Поиск задач" onClick={() => {
      if (!open) flushSync(() => onChange(''))
      inputRef.current?.focus()
    }}>
    <Icon name="search" size={inDock ? 23 : 18} />
  </button>

  return <>
    {triggerDock && createPortal(trigger, triggerDock)}
    {(!inDock || open) && <div className="header-search" role="search" data-open={open || undefined}
      onKeyDown={event => {
        if (open && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          onClose()
        }
      }}
      onBlur={event => {
        if (open && !query.trim() && !event.currentTarget.contains(event.relatedTarget)) onChange(null)
      }}>
      {inDock ? <Icon name="search" size={18} className="header-search-icon" /> : trigger}
      {open && <>
        <input ref={inputRef} type="search" value={query} aria-label="Найти задачу" aria-controls="main-content"
          placeholder="Название, описание или #номер" autoComplete="off" enterKeyHint="search"
          onKeyDown={handleKey} onChange={event => onChange(event.target.value)} />
        <button type="button" className="icon-button search-clear"
          aria-label={query ? 'Очистить запрос' : 'Закрыть поиск'} title={query ? 'Очистить запрос' : 'Закрыть поиск'}
          onClick={() => {
            if (!query) return onClose()
            onChange('')
            inputRef.current?.focus()
          }}>
          <Icon name="close" size={16} />
        </button>
      </>}
    </div>}
  </>
}

export function TaskSearchResults({ hidden, showHeading, query, sprintId, items, members, onOpen, onClose, inputRef, resultsRef }: SearchControls & {
  hidden: boolean
  showHeading: boolean
  query: string
  sprintId?: string
  items: Item[]
  members: Member[]
  onOpen: (id: string, origin: HTMLButtonElement) => void
}) {
  const matches = useMemo(() => searchTasks(sprintId ? items.filter(item => item.sprintId === sprintId) : items, query), [items, query, sprintId])
  const names = useMemo(() => new Map(members.map(member => [member.id, member.name])), [members])

  return (
    <main id={hidden ? undefined : 'main-content'} hidden={hidden} className="app-main task-search-results" ref={resultsRef} aria-labelledby="task-search-heading"
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }}>
      <div className="search-page">
        {showHeading && <h1 className="search-heading" id="task-search-heading">Результаты поиска</h1>}
        <p role="status" className="search-count">
          {sprintId && <span>{weekLabel(sprintId)} · </span>}
          <span>{matches.length ? `Найдено: ${matches.length}` : 'Ничего не найдено. Попробуйте другие слова.'}</span>
        </p>
        {matches.length > 0 && <SearchResultList key={`${sprintId ?? ''}:${query}`} matches={matches} names={names} inputRef={inputRef} onOpen={onOpen} />}
      </div>
    </main>
  )
}

function SearchResultList({ matches, names, inputRef, onOpen }: {
  matches: { item: Item, snippet: string }[]
  names: Map<string, string>
  inputRef: RefObject<HTMLInputElement | null>
  onOpen: (id: string, origin: HTMLButtonElement) => void
}) {
  const [limit, setLimit] = useState(30)
  const list = useRef<HTMLUListElement>(null)

  function navigateResults(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    event.preventDefault()
    if (event.key === 'ArrowUp' && index === 0) inputRef.current?.focus()
    else buttons[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }

  return (
    <>
      <ul className="search-results" ref={list} onKeyDown={navigateResults}>
        {matches.slice(0, limit).map(({ item, snippet }) => (
          <li key={item.id}>
            <button type="button" data-task-id={item.id} onClick={event => onOpen(item.id, event.currentTarget)}>
              <strong>{item.title || 'Без названия'}</strong>
              <span className="search-result-meta">{[item.number && `#${item.number}`, laneNames[item.lane], names.get(item.assigneeId ?? '')].filter(Boolean).join(' · ')}</span>
              {snippet && <span className="search-result-body">{snippet}</span>}
            </button>
          </li>
        ))}
      </ul>
      {matches.length > limit && <button type="button" className="secondary-button search-more" onClick={() => {
        flushSync(() => setLimit(limit + 30))
        list.current?.querySelectorAll('button')[limit]?.focus()
      }}>Показать ещё</button>}
    </>
  )
}
