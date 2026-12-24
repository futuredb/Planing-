import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { watchStickerCatalog } from './reaction-catalog'
import { HeaderTools, TaskSprintActions } from './HeaderTools'
import { BoardSettings } from './BoardSettings'
import { McpSettings } from './McpSettings'
import './shell.css'
import { sprintName, weekLabel } from './dates'
import { WeekSwitcher } from './ui/WeekSwitcher'
import { TaskSearch, TaskSearchResults } from './TaskSearch'
import { useStore } from './store-context'
import { useBacklogReview } from './useBacklogReview'
import { Icon } from './ui/Icon'
import { Notification } from './ui/Notifications'
import { useDisclosure } from './ui/useDisclosure'
import { StickerButton } from './ui/IconSticker'
import { installTextCaret } from './ui/text-caret'
import { canReadRadar, subscribeRadar } from './portal-session'
import { Archive } from './views/Archive'
import { Backlog } from './views/Backlog'
import { TaskPage } from './views/TaskPage'
import { TaskBreadcrumbs } from './TaskBreadcrumbs'
import { primaryViews, archiveView, radarView, viewHeading, goToRoute, routeHref, useBoardRoute, type BoardView, type TaskSection, type ViewId } from './board-route'
import { Sprint } from './views/Sprint'
import { Team } from './views/Team'

const compactSidebarQuery = '(max-width: 1199px)'
const mobileQuery = '(max-width: 767px)'
const sidebarStorageKey = 'funban-sidebar'

const IdeasRadar = lazy(() => import('./views/IdeasRadar').then(module => ({ default: module.IdeasRadar })))

function useMediaQuery(query: string) {
  const media = useMemo(() => window.matchMedia(query), [query])
  const subscribe = useCallback((notify: () => void) => {
    media.addEventListener('change', notify)
    return () => media.removeEventListener('change', notify)
  }, [media])
  return useSyncExternalStore(subscribe, () => media.matches)
}

function readSidebarPreference() {
  try {
    const saved = localStorage.getItem(sidebarStorageKey)
    if (saved === 'compact' || saved === 'expanded') return saved
  } catch {
    // Use the viewport default when storage is unavailable.
  }
  return null
}

export default function App() {
  useEffect(installTextCaret, [])
  useEffect(watchStickerCatalog, [])
  const {
    state,
    weekId,
    liveWeek,
    shiftWeek,
    goThisWeek,
  } = useStore()
  const mobile = useMediaQuery(mobileQuery)
  const route = useBoardRoute()
  const { view, search, tasks } = route
  const query = search?.trim() ?? ''
  const [originSearch, setOriginSearch] = useState<{ query: string; sprintId?: string } | null>(null)
  const searchTrigger = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const backlogSearchInput = useRef<HTMLInputElement>(null)
  const searchResults = useRef<HTMLElement>(null)
  const boardOrigin = useRef<{ href: string; control: HTMLElement | null; scroll: number; id: string } | null>(null)
  const sectionScroll = useRef<number | null>(null)
  const [sidebarPreference, setSidebarPreference] = useState(readSidebarPreference)
  const [animateSidebar, setAnimateSidebar] = useState(false)
  const compactByDefault = useMediaQuery(compactSidebarQuery)
  const sidebarCompact = sidebarPreference === null ? compactByDefault : sidebarPreference === 'compact'
  const sidebarAction = sidebarCompact ? 'Развернуть боковую панель' : 'Свернуть боковую панель'
  const sidebarToggleRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Text fields also match :focus-visible on pointer input. Keep the extra cue for Tab navigation.
    const root = document.documentElement
    const onPointer = () => root.setAttribute('data-pointer-focus', '')
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') root.removeAttribute('data-pointer-focus')
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
      root.removeAttribute('data-pointer-focus')
    }
  }, [])
  const openId = tasks.at(-1)
  const openItem = useMemo(() => state.items.find(item => item.id === openId), [state.items, openId])
  const onTaskPage = Boolean(openId && !query)
  const onCreationPage = route.newTask && !mobile && !query
  const resultsQuery = query || (onTaskPage ? originSearch?.query : '')
  const boardVisible = !onTaskPage && !onCreationPage && !query
  const boardHeader = !openId && !onCreationPage && (view === 'sprint' || view === 'backlog')
  const backlogHeader = boardHeader && view === 'backlog'
  const sprintHeader = boardHeader && view === 'sprint'
  const liveSprintHeading = sprintHeader && liveWeek
  const mobileBoardHeader = mobile && boardHeader
  const mobileSprintHeader = mobile && sprintHeader
  const sprintPeriod = mobileSprintHeader ? weekLabel(weekId) : undefined
  const resultsSprintId = query ? (mobileSprintHeader ? weekId : undefined) : originSearch?.sprintId
  const [backlogToolbar, setBacklogToolbar] = useState<HTMLDivElement | null>(null)
  const [backlogSearchToolbar, setBacklogSearchToolbar] = useState<HTMLDivElement | null>(null)
  const [mobileDockSlot, setMobileDockSlot] = useState<HTMLDivElement | null>(null)
  const weekSwitcher = <WeekSwitcher weekId={weekId} liveWeek={liveWeek} shiftWeek={shiftWeek} goThisWeek={goThisWeek} />
  const currentSprint = <strong className="sprint-name">{sprintName(weekId)}</strong>
  const backlogControls = mobile && backlogHeader && <div className="section-toolbar backlog-toolbar" ref={setBacklogToolbar} />
  const { open: mobileMoreOpen, setOpen: setMobileMoreOpen, root: mobileMore } = useDisclosure()
  const mobileMoreTrigger = useRef<HTMLButtonElement>(null)
  const [settingsPanel, setSettingsPanel] = useState<'board' | 'mcp' | 'tokens' | null>(null)
  const backlogReview = useBacklogReview(state.updatedAt, view === 'backlog' || (mobile && settingsPanel === 'board'))
  const { protocol, origin } = window.location
  const mcpUrl = protocol === 'https:' || protocol === 'http:' ? `${origin}/mcp` : null
  const taskSearchInline = mobile && onTaskPage && Boolean(openItem)
  const radarEnabled = useSyncExternalStore(subscribeRadar, canReadRadar)
  const archiveSearchInDock = mobile && view === 'archive' && !openId
  const hasMobileDockAction = boardVisible || archiveSearchInDock
  const inlineSearch = search === null && taskSearchInline ? (
    <button ref={searchTrigger} type="button" className="icon-button inline-search-trigger" aria-label="Поиск задач"
      aria-expanded={false} title="Поиск задач" onClick={() => {
        flushSync(() => changeSearch(''))
        searchInput.current?.focus()
      }}>
      <Icon name="search" size={18} />
    </button>
  ) : null

  function openTask(id: string, section: TaskSection = 'details', control?: HTMLElement) {
    if (!onTaskPage && !route.newTask) {
      setOriginSearch(query ? { query, sprintId: resultsSprintId } : null)
      boardOrigin.current = {
        href: routeHref(route), id, scroll: window.scrollY,
        control: control ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
      }
    }
    const trail = onTaskPage ? tasks : []
    const existing = trail.indexOf(id)
    goToRoute({
      ...route, section, search: null, newTask: false,
      tasks: existing === -1 ? [...trail, id] : trail.slice(0, existing + 1),
    }, { taskEntry: true, replace: route.newTask })
  }

  function returnFromTask() {
    if (history.state?.taskEntry) history.back()
    else goToRoute({ ...route, tasks: tasks.slice(0, -1), section: 'details', search: null })
  }

  function changeSearch(value: string | null) {
    if (!query && value?.trim()) sectionScroll.current = window.scrollY
    goToRoute({ ...route, search: value }, { replace: true })
  }

  function closeSearch() {
    flushSync(() => changeSearch(null))
    const target = searchTrigger.current ?? searchInput.current ?? backlogSearchInput.current
    target?.focus({ preventScroll: true })
  }

  const useBacklogFilter = backlogHeader && search === null
  const boardSearch = boardHeader && <div className={`board-header-search${mobileSprintHeader ? ' sprint-week-search' : ''}`}
    ref={useBacklogFilter ? setBacklogSearchToolbar : undefined}
    role={mobileSprintHeader ? 'group' : undefined} aria-label={mobileSprintHeader ? 'Выбор недели' : undefined}
    aria-describedby={mobileSprintHeader ? 'sprint-search-period' : undefined}>
    {mobileSprintHeader && <>
      <span className="sr-only" id="sprint-search-period" aria-live={query ? 'off' : 'polite'}>{sprintPeriod}</span>
      <button type="button" className="icon-button" aria-label="Предыдущая неделя"
        onClick={() => shiftWeek(-1, { keepSearch: true })}><Icon name="left" /></button>
    </>}
    {!useBacklogFilter && <TaskSearch query={search} onChange={changeSearch} onClose={closeSearch} persistent
      placeholder={sprintPeriod} triggerRef={searchTrigger} inputRef={searchInput} resultsRef={searchResults} />}
    {mobileSprintHeader && <button type="button" className="icon-button" aria-label="Следующая неделя"
      onClick={() => shiftWeek(1, { keepSearch: true })}><Icon name="right" /></button>}
  </div>

  useLayoutEffect(() => {
    if (query || openId || onCreationPage) window.scrollTo({ top: 0, behavior: 'instant' })
    else if (sectionScroll.current !== null) {
      window.scrollTo({ top: sectionScroll.current, behavior: 'instant' })
      sectionScroll.current = null
    }
  }, [query, openId, onCreationPage])

  useLayoutEffect(() => {
    const origin = boardOrigin.current
    if (!origin || routeHref(route) !== origin.href) return
    const control = origin.control?.isConnected ? origin.control
      : searchResults.current?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(origin.id)}"]`) ?? searchInput.current
    window.scrollTo({ top: origin.scroll, behavior: 'instant' })
    control?.focus({ preventScroll: true })
    boardOrigin.current = null
  }, [route])

  function navigate(next: ViewId) {
    if (next !== view) sectionScroll.current = null
    goToRoute({ ...route, view: next, tasks: [], newTask: false, section: 'details', search: null })
    setMobileMoreOpen(false)
  }

  function toggleSidebar(event: MouseEvent<HTMLButtonElement>) {
    const preference = sidebarCompact ? 'expanded' : 'compact'
    flushSync(() => {
      setAnimateSidebar(event.detail > 0)
      setSidebarPreference(preference)
    })
    sidebarToggleRef.current?.focus({ preventScroll: true })
    try {
      localStorage.setItem(sidebarStorageKey, preference)
    } catch {
      // The side panel still responds in the current tab.
    }
  }

  function navButton(item: BoardView, inDock = false) {
    return (
      <button
        key={item.id}
        type="button"
        className={`nav-item${view === item.id ? ' active' : ''}`}
        onClick={() => {
          if (inDock && (item.id === 'archive' || item.id === 'radar')) mobileMoreTrigger.current?.focus({ preventScroll: true })
          navigate(item.id)
        }}
        aria-label={item.label}
        aria-current={view === item.id && boardVisible ? 'page' : undefined}
        title={item.label}
      >
        <Icon name={item.icon} size={inDock ? 20 : 16} />
        <span>{item.label}</span>
      </button>
    )
  }

  function settingsButton(panel: 'board' | 'mcp', inDock = false) {
    const label = panel === 'mcp' ? 'MCP' : 'Настройки'
    return (
      <button type="button" className="nav-item" aria-label={label} title={panel === 'mcp' ? 'Подключение MCP' : label}
        aria-haspopup="dialog" aria-expanded={settingsPanel === panel} onClick={event => {
          const trigger = inDock ? mobileMoreTrigger.current : event.currentTarget
          trigger?.focus({ preventScroll: true })
          setMobileMoreOpen(false)
          setSettingsPanel(panel)
        }}>
        <Icon name={panel === 'mcp' ? 'plug' : 'settings'} size={inDock ? 20 : 16} /><span>{label}</span>
      </button>
    )
  }

  const sidebarToggle = (
    <button
      ref={sidebarToggleRef}
      type="button"
      className="icon-button sidebar-toggle"
      aria-label={sidebarAction}
      title={sidebarAction}
      aria-expanded={!sidebarCompact}
      aria-controls="sidebar-navigation"
      onClick={toggleSidebar}
    >
      <Icon name="sidebar-close" size={16} />
    </button>
  )

  return (
    <div className="app-shell" data-view={query ? 'search' : onTaskPage || onCreationPage ? 'task' : view} data-sidebar={sidebarCompact ? 'compact' : 'expanded'}
      data-sidebar-motion={animateSidebar || undefined}>
      <aside className="side-nav" aria-label="Основная навигация">
        <div className="sidebar-head">
          <StickerButton icon="funban" className="brand" onClick={() => navigate('sprint')} aria-label="Funban — к спринту">
            <span className="brand-name">Funban</span>
          </StickerButton>
          {!sidebarCompact && sidebarToggle}
        </div>
        <nav id="sidebar-navigation" className="nav-list">
          {primaryViews.map((item) => navButton(item))}
          {navButton(archiveView)}
          {radarEnabled && navButton(radarView)}
          <div className="nav-footer">
            {mcpUrl && settingsButton('mcp')}
            {settingsButton('board')}
          </div>
        </nav>
      </aside>

      <div className="app-workspace">
        <header className="context-bar" hidden={Boolean(taskSearchInline && inlineSearch)}
          data-board-controls={mobileBoardHeader ? view : undefined} data-search-board={boardHeader ? view : undefined}>
          <div className="header-top">
            {!mobile && sidebarCompact && sidebarToggle}
            {!mobile && query && !boardHeader && <h1 className="context-heading" id="task-search-heading">Результаты поиска</h1>}
            {(boardVisible || boardHeader) && <h1 className={`context-heading ${view}-heading`} id={`${view}-title`}
              data-live={liveSprintHeading || undefined} aria-current={liveSprintHeading || undefined}
              title={liveSprintHeading ? 'Текущий спринт' : undefined}>{viewHeading(view)}</h1>}
            {!mobile && sprintHeader && currentSprint}
            {(onCreationPage || (onTaskPage && !mobile)) && <TaskBreadcrumbs route={route} items={state.items} liveWeek={liveWeek} />}
            {mobileBoardHeader && <HeaderTools mobileLayout="strip" />}
          </div>

          {sprintHeader && !mobile && weekSwitcher}
          {backlogControls}
          <div className="context-actions">
            {!inlineSearch && !boardHeader && <TaskSearch query={search} onChange={changeSearch} onClose={closeSearch}
              triggerRef={searchTrigger} inputRef={searchInput} resultsRef={searchResults}
              triggerDock={archiveSearchInDock ? mobileDockSlot : undefined} />}
            {mobile && !mobileBoardHeader && !taskSearchInline && search === null && <HeaderTools key={view} mobileLayout="compact" />}
            {!mobile && <HeaderTools key={view} task={onTaskPage ? openItem : undefined} />}
            {boardSearch}
          </div>
        </header>

        {resultsQuery && <TaskSearchResults hidden={!query} showHeading={mobile || boardHeader} query={resultsQuery} sprintId={resultsSprintId}
          items={state.items} members={state.members}
          inputRef={searchInput} resultsRef={searchResults} onClose={closeSearch}
          onOpen={(id, origin) => openTask(id, 'details', origin)} />}
        {openId && (openItem
          ? <TaskPage key={openItem.id} hidden={!onTaskPage} item={openItem} route={route} mobile={mobile}
              headerTools={taskSearchInline && <>{inlineSearch}<HeaderTools mobileLayout="compact" /></>}
              actions={mobile ? <TaskSprintActions item={openItem} /> : undefined}
              onOpen={openTask} onBack={returnFromTask} />
          : <main id={onTaskPage ? 'main-content' : undefined} hidden={!onTaskPage} className="app-main"><h1>Задача</h1>
              {onTaskPage && <Notification tone="error" message="Задача недоступна." />}
              <button type="button" className="secondary-button" onClick={returnFromTask}>Назад</button></main>)}
        <main id={query || onTaskPage ? undefined : 'main-content'} hidden={Boolean(query || onTaskPage)}
          aria-labelledby={onCreationPage ? 'quick-task-heading' : undefined}
          className={onCreationPage ? 'app-main task-page task-create-page' : view === 'sprint' ? 'sprint-page'
            : view === 'backlog' ? 'app-main backlog-workspace' : 'app-main'} key={view}>
          {view === 'sprint' ? (
            <Sprint visible={boardVisible} mobile={mobile} mobileSprintName={mobile ? currentSprint : undefined}
              assigneeDock={mobile ? mobileDockSlot : undefined} onOpen={openTask} />
          ) : (
            <div className="view-enter">
              {view === 'backlog' ? <Backlog route={route} mobile={mobile} toolbar={mobile && backlogHeader ? backlogToolbar : null}
                review={backlogReview}
                assigneeDock={mobile ? mobileDockSlot : undefined}
                searchField={backlogSearchInput}
                searchToolbar={useBacklogFilter ? backlogSearchToolbar : null} onOpen={openTask} /> : null}
              {view === 'team' ? <Team addDock={mobile ? mobileDockSlot : undefined} /> : null}
              {view === 'archive' ? <Archive onOpen={openTask} /> : null}
              {view === 'radar' && (radarEnabled ? <Suspense fallback={<p>Загружаем радар…</p>}><IdeasRadar /></Suspense> : <p>Раздел недоступен.</p>)}
            </div>
          )}
        </main>
      </div>

      {mobile && <div className="mobile-dock">
        <nav className="mobile-nav" aria-label="Мобильная навигация">
          {primaryViews.map(item => navButton(item, true))}
          <div className="mobile-more-control" ref={mobileMore}>
            <button type="button" className={`nav-item${view === 'archive' || view === 'radar' ? ' active' : ''}`} ref={mobileMoreTrigger}
              aria-expanded={mobileMoreOpen} aria-controls={mobileMoreOpen ? 'mobile-more' : undefined}
              onClick={() => setMobileMoreOpen(open => !open)}>
              <Icon name="more" size={20} /><span>Ещё</span>
            </button>
            {mobileMoreOpen && <div className="mobile-more" id="mobile-more" role="group" aria-label="Дополнительная навигация">
              {navButton(archiveView, true)}
              {radarEnabled && navButton(radarView, true)}
              {mcpUrl && settingsButton('mcp', true)}
              {settingsButton('board', true)}
            </div>}
          </div>
        </nav>
        {hasMobileDockAction && <div className="mobile-dock-slot" ref={setMobileDockSlot} />}
      </div>}

      {(settingsPanel === 'board' || settingsPanel === 'tokens') && <BoardSettings initialSection={settingsPanel === 'tokens' ? 'mcp-tokens' : null} memberId={state.currentMemberId} mobile={mobile}
        review={backlogReview}
        showMcpTokens={Boolean(mcpUrl)} onClose={() => setSettingsPanel(null)} />}
      {settingsPanel === 'mcp' && mcpUrl && <McpSettings url={mcpUrl} onTokens={() => setSettingsPanel('tokens')} onClose={() => setSettingsPanel(null)} />}
    </div>
  )
}
