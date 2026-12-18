import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { TaskNumber } from '../TaskNumber'
import { useStore } from '../store-context'
import type { Item } from '../types'
import { GrowingTextarea } from '../ui/GrowingTextarea'
import { Icon } from '../ui/Icon'
import './drawer-relations.css'

export function DrawerRelations({ itemId, links, onOpen, onLink, onUnlink, onCreate }: {
  itemId?: string
  links: string[]
  onOpen?: (id: string) => void
  onLink: (id: string) => void
  onUnlink: (id: string) => void
  onCreate?: (titles: string[], asParts: boolean) => void
}) {
  const { state } = useStore()
  const [composerStep, setComposerStep] = useState<'choose' | 'create' | null>(null)
  const [activeCandidate, setActiveCandidate] = useState('')
  const [titles, setTitles] = useState('')
  const addButton = useRef<HTMLButtonElement>(null)
  const composer = useRef<HTMLDivElement>(null)
  const relatedIds = new Set(links)
  const tasksById = new Map(state.items.map(task => [task.id, task]))
  const peers = Array.from(relatedIds, id => tasksById.get(id)).filter((task): task is Item => !!task && task.id !== itemId)
  const children = itemId ? state.items.filter(task => task.parentId === itemId && !relatedIds.has(task.id)) : []
  const relations = [...peers, ...children]
  const childIds = new Set(children.map(task => task.id))
  const candidates = state.items.filter(task =>
    task.lane !== 'archive' && task.id !== itemId && !childIds.has(task.id) && !relatedIds.has(task.id),
  )

  const currentCandidate = candidates.find(task => task.id === activeCandidate)?.id ?? candidates[0]?.id

  useEffect(() => {
    if (composerStep) composer.current?.querySelector<HTMLElement>('[role="option"], textarea, button')?.focus()
  }, [composerStep])

  function closeComposer() {
    setComposerStep(null)
    setActiveCandidate('')
    setTitles('')
    addButton.current?.focus()
  }

  function createTasks(asParts: boolean) {
    if (!titles.trim()) return
    onCreate?.(titles.split('\n'), asParts)
    closeComposer()
  }

  function navigateChoices(event: KeyboardEvent<HTMLDivElement>) {
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'))
    const index = options.indexOf(event.target as HTMLButtonElement)
    let target: HTMLButtonElement | undefined
    switch (event.key) {
      case 'ArrowDown': target = options[Math.min(index + 1, options.length - 1)]; break
      case 'ArrowUp': target = options[Math.max(0, index - 1)]; break
      case 'Home': target = options[0]; break
      case 'End': target = options.at(-1); break
      default: return
    }
    event.preventDefault()
    target?.focus()
  }

  function navigateRelations(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button.relation-add, button.relation-open'))
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    event.preventDefault()
    buttons[Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }

  return (
    <section
      id="drawer-relations"
      aria-label="Связанные задачи"
      className="drawer-relations"
      onKeyDown={event => {
        navigateRelations(event)
        if (event.key !== 'Escape' || event.defaultPrevented || !composerStep) return
        event.preventDefault()
        event.stopPropagation()
        closeComposer()
      }}
    >
      <div className="relations-head">
        <h2>Связанные задачи{relations.length > 0 && <span>{relations.length}</span>}</h2>
        <button
          ref={addButton}
          type="button"
          className="relation-add"
          aria-label="Добавить связь"
          title="Добавить связь"
          aria-expanded={composerStep !== null}
          aria-controls={composerStep ? 'drawer-relation-composer' : undefined}
          onClick={() => composerStep ? closeComposer() : setComposerStep('choose')}
        >
          <Icon name="plus" size={16} />
        </button>
      </div>
      {relations.length > 0 && <ul className="relation-list" aria-label="Список связей">
        {relations.map(task => {
          const child = itemId !== undefined && task.parentId === itemId
          const peer = relatedIds.has(task.id)
          const card = <>
            <span className="relation-meta">
              <TaskNumber number={task.number} />
              {child && <span>Часть</span>}
            </span>
            <span className="relation-title">{task.title}</span>
          </>
          return (
            <li className="relation-card" key={task.id}>
              {onOpen ? <button
                type="button"
                className="relation-open"
                aria-label={task.title}
                aria-description={child ? 'Часть задачи' : undefined}
                title={task.title}
                onClick={() => onOpen(task.id)}
              >
                {card}
              </button> : <span className="relation-open">{card}</span>}
              {peer && (
                <button
                  type="button"
                  className="relation-remove"
                  aria-label={`Убрать связь с «${task.title}»`}
                  title="Убрать связь"
                  onClick={() => {
                    onUnlink(task.id)
                    addButton.current?.focus()
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </li>
          )
        })}
      </ul>}
      {composerStep && (
        <div ref={composer} id="drawer-relation-composer" className="relation-composer">
          {composerStep === 'choose' ? (
            <>
              {candidates.length ? (
                <div role="listbox" aria-label="Выбрать связанную задачу" className="relation-choices" onKeyDown={navigateChoices}>
                  {candidates.map(task => (
                    <button
                      key={task.id}
                      type="button"
                      role="option"
                      aria-selected={false}
                      aria-label={task.title}
                      tabIndex={task.id === currentCandidate ? 0 : -1}
                      onFocus={() => setActiveCandidate(task.id)}
                      onClick={() => {
                        onLink(task.id)
                        closeComposer()
                      }}
                    >
                      {task.number != null && <span className="relation-choice-number">#{task.number}</span>}
                      <span>{task.title}</span>
                    </button>
                  ))}
                </div>
              ) : <p className="relation-no-choices">Нет доступных задач</p>}
              <div className="relation-composer-actions">
                {onCreate && <button type="button" className="secondary-button" onClick={() => setComposerStep('create')}>Создать задачи…</button>}
                <button type="button" className="text-button" onClick={closeComposer}>Отмена</button>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="drawer-related-titles">Создать задачи</label>
              <GrowingTextarea
                id="drawer-related-titles"
                value={titles}
                onChange={event => setTitles(event.target.value)}
                placeholder="Название задачи, по одной в строке"
              />
              <div className="relation-composer-actions">
                <button type="button" className="secondary-button" disabled={!titles.trim()} onClick={() => createTasks(false)}>Связать задачи</button>
                <button type="button" className="secondary-button" disabled={!titles.trim()} onClick={() => createTasks(true)}>Создать части</button>
                <button type="button" className="text-button" onClick={closeComposer}>Отмена</button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
