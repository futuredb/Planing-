import { Notification } from '../ui/Notifications'
import { SlidersHorizontal } from 'lucide-react'
import { Modal } from '../ui/Modal'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { goToRoute, routeHref, type BoardRoute } from '../board-route'
import { AgentBadge } from '../AgentBadge'
import { Avatar } from '../Avatar'
import { TaskNumber } from '../TaskNumber'
import { memberDropBind } from '../member'
import { ReactionBar } from '../StickerBar'
import { filesToAttachments, taskFilesMayFit } from '../storage'
import { useStore } from '../store-context'
import type { Attachment, Item, Lane } from '../types'
import { Icon } from '../ui/Icon'
import { GrowingTextarea } from '../ui/GrowingTextarea'
import { SprintLaneIcon } from '../ui/SprintLaneIcon'
import { TaskProperties } from './TaskProperties'
import { TaskAttachmentPreview, TaskFiles } from './TaskAttachments'
import { TaskDescriptionField, TaskTitleField } from './TaskTextFields'
import './drawer.css'
import './drawer-details.css'
import './drawer-sections.css'

const saveIndicators = {
  saved: { icon: 'check', label: 'Изменения доски сохранены' },
  saving: { icon: 'loading', label: 'Сохраняем изменения доски…' },
  retry: { icon: 'retry', label: 'Повторяем сохранение доски…' },
  error: { icon: 'warning', label: 'На доске есть несохранённые изменения' },
  conflict: { icon: 'fork', label: 'Нужно разрешить конфликт изменений доски' },
} as const

const taskSections = [
  ['details', 'Задача'],
  ['properties', 'Свойства'],
  ['comments', 'Комментарии'],
] as const

function DrawerSaveStatus({ lane, status }: { lane: Lane; status: keyof typeof saveIndicators }) {
  const [hint, setHint] = useState<'transient' | 'pinned' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const { icon, label } = saveIndicators[status]
  const visible = Boolean(hint)

  useEffect(() => {
    if (!visible) return
    const dismissOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setHint(null)
    }
    document.addEventListener('pointerdown', dismissOutside)
    return () => document.removeEventListener('pointerdown', dismissOutside)
  }, [visible])

  return (
    <div
      ref={root}
      className="drawer-save-status"
      onPointerEnter={event => {
        if (event.pointerType === 'mouse') setHint(current => current ?? 'transient')
      }}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse' && !event.currentTarget.querySelector(':focus-visible')) {
          setHint(current => current === 'pinned' ? current : null)
        }
      }}
      onBlur={() => setHint(null)}
    >
      <button
        type="button"
        className="drawer-save-trigger"
        aria-label="Статус сохранения"
        aria-describedby="drawer-save-message"
        aria-expanded={visible}
        aria-controls="drawer-save-message"
        onFocus={event => {
          if (event.currentTarget.matches(':focus-visible')) setHint(current => current ?? 'transient')
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && visible) {
            event.preventDefault()
            setHint(null)
          }
        }}
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true })
          setHint(current => current === 'pinned' ? null : 'pinned')
        }}
      >
        <span className="drawer-lane-icon">
          {lane === 'todo' || lane === 'doing' || lane === 'done'
            ? <SprintLaneIcon lane={lane} />
            : <Icon name={lane} size={18} />}
          <span className={`drawer-save-mark autosave-${status}`}><Icon name={icon} size={10} /></span>
        </span>
      </button>
      <span id="drawer-save-message" className={visible ? 'drawer-save-hint' : 'sr-only'}>{label}</span>
    </div>
  )
}

export function TaskPage({ item, hidden, route, mobile, headerTools, actions, onOpen, onBack }: {
  item: Item
  hidden: boolean
  route: BoardRoute
  mobile: boolean
  headerTools?: ReactNode
  actions?: ReactNode
  onOpen: (id: string) => void
  onBack: () => void
}) {
  const {
    state,
    syncStatus,
    updateItem,
    removeItem,
    addComment,
    assignItem,
  } = useStore()
  const [titleDraft, setTitleDraft] = useState(item.title)
  const [titleFocused, setTitleFocused] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  const commentRef = useRef<HTMLTextAreaElement>(null)
  const columnsRef = useRef<HTMLDivElement>(null)
  const followComments = useRef(false)
  const pageRef = useRef<HTMLElement>(null)
  const overlayRef = useRef<HTMLDialogElement>(null)
  const [preview, setPreview] = useState<Attachment | null>(null)
  const [fileError, setFileError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const thread = state.comments.filter((entry) => entry.itemId === item.id)
  const parent = state.items.find((candidate) => candidate.id === item.parentId)
  const memberDrop = memberDropBind((id, from) => assignItem(item.id, id, from))
  const { section } = route
  const activeSection = section === 'links' || section === 'score' ? 'properties' : section

  useEffect(() => {
    const composer = commentRef.current
    if (!composer) return
    const observer = new IntersectionObserver(([entry]) => {
      followComments.current = entry.intersectionRatio >= 0.99
    }, { threshold: [0, 0.99] })
    observer.observe(composer)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (followComments.current) commentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [thread.length])

  useLayoutEffect(() => {
    pageRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    const previous = document.title
    document.title = (item.title || 'Без названия') + ' · Funban'
    return () => { document.title = previous }
  }, [item.title])

  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay) return
    const opener = document.activeElement
    overlay.showModal()
    document.body.classList.add('modal-open')
    return () => {
      overlay.close()
      document.body.classList.remove('modal-open')
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [confirmDelete])

  useLayoutEffect(() => {
    if (section === 'comments' && !mobile) {
      commentRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' })
      commentRef.current?.focus({ preventScroll: true })
    } else if (section === 'links' || section === 'score') {
      const page = pageRef.current
      const target = section === 'links'
        ? page?.querySelector<HTMLElement>('#drawer-relations button')
        : page?.querySelector<HTMLElement>('input#drawer-priority-score, #drawer-score input[type="range"]')
          ?? page?.querySelector<HTMLElement>('#drawer-score')
      target?.scrollIntoView({ block: 'center', behavior: 'instant' })
      target?.focus({ preventScroll: true })
    } else if (mobile) columnsRef.current?.scrollTo({ top: 0, behavior: 'instant' })
  }, [mobile, section])

  function sendComment(event: FormEvent) {
    event.preventDefault()
    const text = commentDraft.trim()
    if (!text) return
    followComments.current = true
    addComment(item.id, text)
    setCommentDraft('')
    commentRef.current?.focus({ preventScroll: true })
  }

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list)
    if (!taskFilesMayFit(files)) {
      setFileError('Файлы слишком большие. Выберите файлы меньшего размера.')
      return
    }
    setFileError('')
    try {
      const next = await filesToAttachments(files)
      if (next.length) {
        updateItem(item.id, current => ({ attachments: [...current.attachments, ...next] }))
      }
    } catch {
      setFileError('Не удалось прочитать файл. Попробуйте добавить его ещё раз.')
    }
  }

  const heading = <header className="drawer-head" hidden={mobile && route.search !== null}>
    <button type="button" className="icon-button task-back" onClick={onBack} aria-label="Назад" title="Назад">
      <Icon name="left" size={18} />
    </button>
    <div className="drawer-heading">
      <div className="drawer-lane">
        <DrawerSaveStatus lane={item.lane} status={syncStatus} />
      </div>
      {item.number != null && <TaskNumber number={item.number} />}
      <AgentBadge item={item} compact />
    </div>
    {mobile ? <div className="drawer-head-tools">{headerTools}</div>
      : <button type="button" className="icon-button task-properties-jump" aria-label="Свойства задачи" title="Свойства задачи"
      onClick={() => pageRef.current?.querySelector<HTMLElement>('#task-properties-heading')?.focus()}>
      <SlidersHorizontal size={15} aria-hidden="true" />
    </button>}
  </header>

  return (
    <>
      <main
        id={hidden ? undefined : 'main-content'}
        hidden={hidden}
        ref={pageRef}
        className="app-main task-page"
        tabIndex={-1}
        aria-label={`Задача: ${item.title || 'Без названия'}`}
        onKeyDown={event => {
          if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing
            && !pageRef.current?.querySelector('.reaction-popover, [role="tooltip"]:popover-open')) onBack()
        }}
        onDragOver={memberDrop.onDragOver}
        onDrop={async (event) => {
          memberDrop.onDrop(event)
          if (event.defaultPrevented) return
          if (event.dataTransfer.files.length) {
            event.preventDefault()
            await addFiles(event.dataTransfer.files)
          }
        }}
      >
        <div className="task-sheet">
          <h1 className="sr-only">{item.title || 'Без названия'}</h1>
          {heading}

          {mobile && <div className="task-sections-bar">
            <nav className="task-sections segmented-control" aria-label="Разделы задачи"
              style={{ '--segment-count': taskSections.length, '--segment-index': taskSections.findIndex(([target]) => target === activeSection) } as CSSProperties}>
              {taskSections.map(([target, label]) => {
                const next = { ...route, section: target, search: null }
                return <a key={target} href={routeHref(next)} aria-current={activeSection === target ? 'location' : undefined}
                  onClick={event => {
                    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
                    event.preventDefault()
                    goToRoute(next, { replace: true })
                  }}>{label}</a>
              })}
            </nav>
          </div>}

          <div ref={columnsRef} className="task-columns" data-section={mobile ? activeSection : undefined}>
            <div className="drawer-content">
              <div className="drawer-section drawer-details">
                <TaskTitleField value={titleFocused ? titleDraft : item.title}
                  onFocus={() => {
                    setTitleDraft(item.title)
                    setTitleFocused(true)
                  }}
                  onBlur={() => setTitleFocused(false)}
                  onChange={event => {
                    setTitleDraft(event.target.value)
                    updateItem(item.id, { title: event.target.value })
                  }} />
                {actions}
                {parent && (
                  <button type="button" className="parent-link" onClick={() => onOpen(parent.id)}>
                    <Icon name="left" size={15} />
                    <span>Часть задачи «{parent.title}»</span>
                  </button>
                )}

                <TaskDescriptionField title={item.title} body={item.body} attachments={item.attachments}
                  onChange={(body, files, _hasContent, title) => updateItem(item.id, current => ({
                    body,
                    ...(title !== undefined && { title }),
                    ...(files && { attachments: [...current.attachments, ...files] }),
                  }))}
                  onOpenAttachment={setPreview} />

                {fileError && <Notification tone="error" message={fileError} onDismiss={() => setFileError('')} />}
                <div className="detail-resources">
                  <TaskFiles attachments={item.attachments} onAdd={files => { void addFiles(files) }}
                    onOpen={setPreview} onRemove={id => updateItem(item.id, current => ({
                      attachments: current.attachments.filter(entry => entry.id !== id),
                    }))} />
                  <section className="detail-reactions" aria-labelledby="drawer-reactions-heading">
                    <h2 className="sr-only" id="drawer-reactions-heading">Реакции</h2>
                    <ReactionBar item={item} escapeClipping />
                  </section>
                </div>
              </div>
              <section className="drawer-discussion" aria-labelledby="discussion-heading">
                <h2 id="discussion-heading">Комментарии</h2>
                <div className="discussion-history" role="region" aria-label="История обсуждения">
                  {thread.length ? (
                    <ul className="comments discussion-list" aria-label="Комментарии">
                      {thread.map((entry) => {
                        const member = state.members.find((candidate) => candidate.id === entry.authorId)
                        const name = member?.name ?? state.actors?.find((actor) => actor.id === entry.authorId)?.name
                        return (
                          <li key={entry.id}>
                            <div className="comment-avatar" aria-hidden="true">
                              {member ? <Avatar member={member} size="card" /> : <Icon name="team" size={16} />}
                            </div>
                            <div className="comment-content">
                              <div className="comment-byline">
                                <strong>{name ?? '—'}</strong>
                                <time>
                                  {new Date(entry.createdAt).toLocaleString('ru-RU', {
                                    day: 'numeric',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </time>
                              </div>
                              <p>{entry.text}</p>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  ) : null}
                </div>
                <form onSubmit={sendComment} className="discussion-form">
                  <GrowingTextarea
                    ref={commentRef}
                    aria-label="Написать комментарий"
                    value={commentDraft}
                    onChange={(event) => setCommentDraft(event.target.value)}
                    onKeyDown={event => {
                      const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
                      if (composing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }}
                    placeholder="Написать комментарий…"
                  />
                  <button type="submit" className="discussion-send primary-icon-button" disabled={!commentDraft.trim()}
                    aria-label="Отправить" title="Отправить (Ctrl+Enter или Cmd+Enter)">
                    <Icon name="arrow-up" size={18} />
                  </button>
                </form>
              </section>
            </div>
            <TaskProperties item={item} scoreSection={section === 'score'} alwaysShowCriteria={mobile}
              onOpen={onOpen} onDelete={() => setConfirmDelete(true)} />
          </div>
        </div>
      </main>

      {preview && <TaskAttachmentPreview attachment={preview} onClose={() => setPreview(null)} />}

      {confirmDelete ? (
        <Modal ref={overlayRef} role="alertdialog" aria-labelledby="delete-task-title"
          onCancel={() => setConfirmDelete(false)} onBackdrop={() => setConfirmDelete(false)}>
          <header className="modal-header"><h2 id="delete-task-title">Удалить задачу?</h2></header>
          <div className="modal-body">
            <p className="modal-copy">Задача, её части и комментарии будут удалены без возможности восстановления.</p>
          </div>
          <footer className="modal-footer">
            <button type="button" className="secondary-button" onClick={() => setConfirmDelete(false)}>Отмена</button>
            <button
              type="button"
              className="danger-button"
              onClick={() => {
                removeItem(item.id)
                onBack()
              }}
            >
              Удалить
            </button>
          </footer>
        </Modal>
      ) : null}
    </>
  )
}
