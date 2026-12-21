import { Modal, NavDrawerHeader } from './ui/Modal'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { FAVORITE_LIMIT, useFavoriteReactions } from './favorite-reactions'
import { useFontPreference } from './font-preference'
import { refreshStickerCatalog, savedSticker, useStickerCatalog } from './reaction-catalog'
import { useThemePreference, type ThemePreference } from './theme'
import { setTaskCreationMode, useTaskCreationMode } from './task-creation-mode'
import { HelpTooltip } from './ui/HelpTooltip'
import { Icon } from './ui/Icon'
import { Notification } from './ui/Notifications'
import { BoardCriteria } from './BoardCriteria'
import { McpTokens } from './McpTokens'
import { useStore } from './store-context'
import { backlogReviewProgress, backlogReviewQueueHint, type BacklogReviewController } from './useBacklogReview'
import './board-settings.css'

const themes = [
  { value: 'system', label: 'Системная', previews: ['light', 'dark'] },
  { value: 'light', label: 'Светлая', previews: ['light'] },
  { value: 'dark', label: 'Тёмная', previews: ['dark'] },
] as const satisfies ReadonlyArray<{
  value: ThemePreference
  label: string
  previews: readonly Exclude<ThemePreference, 'system'>[]
}>

const fonts = [
  { value: 'inter', label: 'Inter', description: 'Стандартный' },
  { value: 'open-runde', label: 'Open Runde', description: 'Скруглённый' },
] as const

const creationModes = [
  { value: 'quick', label: 'Быстрое', description: 'Окно на доске. Можно развернуть.' },
  { value: 'detailed', label: 'Детальное', description: 'Отдельная страница со свойствами' },
] as const

const sections = [
  { id: 'general', label: 'Общие', icon: 'settings' },
  { id: 'appearance', label: 'Кастомизация', icon: 'appearance' },
  { id: 'mcp-tokens', label: 'Токены MCP', icon: 'plug' },
] as const
type SettingsSection = typeof sections[number]['id']

function BacklogReviewSettings({ review }: { review: BacklogReviewController }) {
  const { state, syncStatus } = useStore()
  const id = useId()
  const batch = review.data?.batch
  const hint = backlogReviewQueueHint(review, syncStatus === 'saved', state.items.some(item => item.lane === 'backlog' && !item.parentId))
  return <section className="settings-section" aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`}>Массовая переоценка</h4>
    <p id={`${id}-help`}>ИИ предложит новые оценки для всех задач бэклога. Каждую оценку можно подтвердить отдельно.</p>
    <div className="settings-review-actions">
      <button type="button" className="secondary-button" aria-describedby={`${id}-help`}
        disabled={Boolean(hint) || review.loadFailed || !review.data?.available} onClick={() => void review.run()}>
        <Icon name="agent" size={16} />Переоценить задачи
      </button>
      {batch?.active && <button type="button" className="secondary-button" disabled={review.busy}
        onClick={() => void review.run(true)}>Остановить</button>}
    </div>
    {batch && <p role="status">{backlogReviewProgress(batch)}</p>}
    {hint && <p role="status">{hint}</p>}
    {review.loadFailed && <Notification tone="error" message="Не удалось проверить доступность ИИ."
      action={{ label: 'Повторить проверку', run: review.refresh }} />}
    {review.actionError && <Notification tone="error" message={review.actionError} onDismiss={review.dismissActionError} />}
    {!review.loadFailed && review.data && !review.data.available && <p>
      {review.data.configurationMessage || 'На этой доске массовая ИИ-переоценка не подключена.'}
    </p>}
  </section>
}

export function BoardSettings({ memberId, mobile, review, showMcpTokens, initialSection, onClose }: {
  initialSection: SettingsSection | null
  memberId: string
  mobile: boolean
  review: BacklogReviewController
  showMcpTokens: boolean
  onClose: () => void
}) {
  const creationMode = useTaskCreationMode()
  const catalog = useStickerCatalog()
  const [theme, setTheme] = useThemePreference()
  const [font, setFont] = useFontPreference()
  const [favorites, toggle] = useFavoriteReactions(memberId)
  const [section, setSection] = useState<SettingsSection | null>(initialSection)
  const availableSections = showMcpTokens ? sections : sections.filter(entry => entry.id !== 'mcp-tokens')
  const activeSection = availableSections.find(entry => entry.id === section) ?? (mobile ? null : sections[0])
  const unresolved = favorites.filter(id => !catalog.byId.has(id)).map(id => savedSticker(catalog, id)).filter(sticker => sticker !== undefined)
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const sectionList = useRef<HTMLElement>(null)
  const returnToSection = useRef<SettingsSection | null>(null)
  const id = useId()
  useEffect(() => { void refreshStickerCatalog() }, [])

  useLayoutEffect(() => {
    if (!mobile) return
    if (activeSection) {
      title.current?.focus({ preventScroll: true })
    } else if (returnToSection.current) {
      sectionList.current?.querySelector<HTMLButtonElement>(`[data-section="${returnToSection.current}"]`)?.focus({ preventScroll: true })
      returnToSection.current = null
    }
  }, [activeSection, mobile])

  function selectSection(next: SettingsSection | null) {
    setSection(next)
    if (content.current) content.current.scrollTop = 0
  }

  function onNavigationKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    switch (event.key) {
      case 'Home': next = 0; break
      case 'End': next = availableSections.length - 1; break
      case 'ArrowDown': next = (index + 1) % availableSections.length; break
      case 'ArrowUp': next = (index + availableSections.length - 1) % availableSections.length; break
      default: return
    }
    event.preventDefault()
    selectSection(availableSections[next].id)
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  return (
    <Modal ref={dialog} openOnMount className="board-settings mobile-nav-drawer"
      aria-label={mobile ? 'Настройки' : undefined} aria-labelledby={mobile ? undefined : 'board-settings-title'}
      onClose={onClose} onBackdrop={() => dialog.current?.close()}>
      <NavDrawerHeader className="settings-topbar" closeLabel="Закрыть настройки" onClose={() => dialog.current?.close()}
        back={mobile && activeSection && <button type="button" className="settings-back icon-button" aria-label="К разделам настроек"
          onClick={() => {
            returnToSection.current = activeSection.id
            selectSection(null)
          }}>
          <Icon name="left" size={20} />
        </button>}
        heading={<h2 id="board-settings-title" ref={title} tabIndex={mobile && activeSection ? -1 : undefined}>
          {mobile && activeSection ? activeSection.label : 'Настройки'}
        </h2>} />
      {!mobile && <div className="nav-list settings-navigation" role="tablist" aria-label="Разделы настроек"
        aria-orientation="vertical">
        {availableSections.map((entry, index) => <button key={entry.id} className="nav-item" type="button" role="tab"
          id={`${id}-${entry.id}-tab`} aria-controls={`${id}-${entry.id}-panel`} aria-selected={activeSection?.id === entry.id}
          tabIndex={activeSection?.id === entry.id ? 0 : -1} onClick={() => selectSection(entry.id)}
          onKeyDown={event => onNavigationKeyDown(event, index)}>
          <Icon name={entry.icon} size={16} /><span>{entry.label}</span>
        </button>)}
      </div>}
      <div className="settings-content" ref={content}>
        {mobile && <nav ref={sectionList} className="settings-section-list settings-stacked-list" aria-label="Разделы настроек"
          hidden={activeSection !== null}>
          {availableSections.map(entry => <button key={entry.id} className="settings-section-link" type="button"
            data-section={entry.id} aria-controls={`${id}-${entry.id}-panel`} onClick={() => selectSection(entry.id)}>
            <Icon name={entry.icon} size={19} /><span>{entry.label}</span><Icon name="right" size={18} />
          </button>)}
        </nav>}
        <section className="settings-page" role={mobile ? undefined : 'tabpanel'} id={`${id}-general-panel`}
          tabIndex={mobile ? undefined : 0} aria-labelledby={mobile ? 'board-settings-title' : `${id}-general-tab`}
          hidden={activeSection?.id !== 'general'}>
          <h3 className="settings-page-title">Общие</h3>
          {!mobile && <section className="settings-section" aria-labelledby="settings-creation">
            <h4 id="settings-creation">Создание задач</h4>
            <div className="settings-creation" role="radiogroup" aria-labelledby="settings-creation">
              {creationModes.map(option => {
                const quick = option.value === 'quick'
                const optionId = `${id}-creation-${option.value}`
                return (
                  <div key={option.value} className="settings-choice settings-preview-option">
                    <label className="settings-creation-illustration">
                      <input id={optionId} type="radio" name={`${id}-creation`} value={option.value}
                        checked={creationMode === option.value} aria-describedby={`${optionId}-description`}
                        onChange={() => setTaskCreationMode(option.value)} />
                      <span className="settings-choice-preview settings-creation-preview" data-mode={option.value} aria-hidden="true">
                        {quick && (
                          <span className="settings-theme-scene settings-creation-backdrop">
                            <span className="settings-theme-rail" />
                            <span className="settings-theme-board"><span /><span /><span /></span>
                          </span>
                        )}
                        <span className="settings-creation-sheet">
                          <span className="settings-creation-header">
                            <span className="settings-creation-line" />
                          </span>
                          <span className="settings-creation-fields">
                            <span className="settings-creation-line" />
                            <span className="settings-creation-description">
                              <span className="settings-creation-line" /><span className="settings-creation-line" />
                            </span>
                          </span>
                          {quick ? (
                            <span className="settings-creation-footer">
                              <span /><span /><span className="settings-creation-action" />
                            </span>
                          ) : (
                            <span className="settings-creation-properties">
                              <span className="settings-creation-line" />
                              <span className="settings-creation-property" />
                              <span className="settings-creation-property" />
                              <span className="settings-creation-score" />
                              <span className="settings-creation-action" />
                            </span>
                          )}
                        </span>
                        <span className="settings-choice-mark" />
                      </span>
                    </label>
                    <div className="settings-creation-label">
                      <label htmlFor={optionId}>{option.label}</label>
                      <HelpTooltip label={`О режиме «${option.label}»`} descriptionId={`${optionId}-description`}>
                        {option.description}
                      </HelpTooltip>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>}
          {mobile && activeSection?.id === 'general' && <BacklogReviewSettings review={review} />}
          <BoardCriteria mobile={mobile} />
        </section>
        <section className="settings-page" role={mobile ? undefined : 'tabpanel'} id={`${id}-appearance-panel`}
          tabIndex={mobile ? undefined : 0} aria-labelledby={mobile ? 'board-settings-title' : `${id}-appearance-tab`}
          hidden={activeSection?.id !== 'appearance'}>
          <h3 className="settings-page-title">Кастомизация</h3>
          <section className="settings-section" aria-labelledby="settings-theme">
            <h4 id="settings-theme">Тема оформления</h4>
            <div className="settings-themes" role="radiogroup" aria-labelledby="settings-theme">
              {themes.map(option => (
                <label key={option.value} className="settings-choice settings-preview-option">
                  <input type="radio" name={`${id}-theme`} value={option.value} checked={theme === option.value}
                    onChange={() => setTheme(option.value)} />
                  <span className="settings-choice-preview" aria-hidden="true">
                    {option.previews.map(scheme => (
                      <span key={scheme} className="settings-theme-scene" data-scheme={scheme}>
                        <span className="settings-theme-rail" />
                        <span className="settings-theme-board"><span /><span /><span /></span>
                      </span>
                    ))}
                    <span className="settings-choice-mark" />
                  </span>
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </section>
          <section className="settings-section" aria-labelledby="settings-font">
            <h4 id="settings-font">Шрифт интерфейса</h4>
            <div className="settings-fonts" role="radiogroup" aria-labelledby="settings-font">
              {fonts.map(option => (
                <label key={option.value} className="settings-choice settings-font-option" data-font-option={option.value}>
                  <input type="radio" name={`${id}-font`} value={option.value} checked={font === option.value}
                    onChange={() => setFont(option.value)} />
                  <span className="settings-choice-mark" aria-hidden="true" />
                  <span className="settings-font-sample" aria-hidden="true">Аа</span>
                  <span className="settings-font-name">{option.label}</span>
                  <small>{option.description}</small>
                </label>
              ))}
            </div>
          </section>
          <section className="settings-section" aria-labelledby="settings-favorites">
            <div className="settings-favorites-head">
              <div className="settings-favorites-title">
                <h4 id="settings-favorites">Избранные реакции</h4>
                <HelpTooltip label="Как работают избранные реакции">
                  Закрепите до пяти эмодзи в шапке доски.
                </HelpTooltip>
              </div>
              <span aria-live="polite" aria-atomic="true">{favorites.length} из {FAVORITE_LIMIT}</span>
            </div>
            <div className="settings-stickers modal-icon-grid">
              {[...catalog.stickers, ...unresolved].map(sticker => {
                const pinned = favorites.includes(sticker.id)
                return (
                  <button type="button" key={sticker.id} aria-label={sticker.label} title={sticker.label} aria-pressed={pinned}
                    disabled={!pinned && favorites.length >= FAVORITE_LIMIT} onClick={() => toggle(sticker.id)}>
                    <img data-emoji-repaint={sticker.needsRepainting || undefined} src={sticker.src} alt="" loading="lazy" draggable={false} />
                    {pinned && <Icon className="settings-pin-mark" name="check" size={12} />}
                  </button>
                )
              })}
            </div>
          </section>
        </section>
        {showMcpTokens && <section className="settings-page" role={mobile ? undefined : 'tabpanel'} id={`${id}-mcp-tokens-panel`}
          tabIndex={mobile ? undefined : 0} aria-labelledby={mobile ? 'board-settings-title' : `${id}-mcp-tokens-tab`}
          hidden={activeSection?.id !== 'mcp-tokens'}>
          {activeSection?.id === 'mcp-tokens' && <McpTokens />}
        </section>}
      </div>
    </Modal>
  )
}
