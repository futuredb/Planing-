import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { refreshStickerCatalog, savedSticker, useStickerCatalog, type Sticker, type StickerId } from './reaction-catalog'
import { useStore } from './store-context'
import type { Item } from './types'
import { Icon } from './ui/Icon'
import './reaction-overflow.css'

type ReactionBarProps = { item: Item; compact?: boolean; escapeClipping?: boolean; collapseOverflow?: boolean; addFirst?: boolean }

export function ReactionBar({ item, compact = false, escapeClipping = false, collapseOverflow = false, addFirst = false }: ReactionBarProps) {
  const catalog = useStickerCatalog()
  const { stickers } = catalog
  const { state, toggleReaction } = useStore()
  const [open, setOpen] = useState<'hover' | 'click' | null>(null)
  const isOpen = open !== null
  const [folded, setFolded] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popover = useRef<HTMLDivElement>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const groups = useMemo(() => {
    const result = new Map<StickerId, { count: number; mine: boolean }>()
    for (const placed of item.stickers ?? []) {
      const current = result.get(placed.sticker) ?? { count: 0, mine: false }
      result.set(placed.sticker, {
        count: current.count + 1,
        mine: current.mine || placed.by === state.currentMemberId,
      })
    }
    return [...result].flatMap(([id, counts]) => {
      const sticker = savedSticker(catalog, id)
      return sticker ? [{ ...sticker, ...counts }] : []
    }).sort((a, b) => a.order - b.order)
  }, [item.stickers, state.currentMemberId, catalog])

  useLayoutEffect(() => {
    const row = root.current
    const buttons = chips.current
    const add = trigger.current
    if (!collapseOverflow || !row || !buttons || !add) return
    const measure = () => {
      const gap = parseFloat(getComputedStyle(buttons).columnGap) || 0
      const required = buttons.getBoundingClientRect().width + gap + add.getBoundingClientRect().width
      const overflow = groups.length > 0 && required > row.getBoundingClientRect().width + 0.5
      if (overflow && buttons.contains(document.activeElement)) add.focus({ preventScroll: true })
      setFolded(overflow)
    }
    measure()
    const observer = new ResizeObserver(measure)
    for (const element of [row, buttons, add]) observer.observe(element)
    return () => observer.disconnect()
  }, [collapseOverflow, groups.length])

  function cancelClose() {
    if (leaveTimer.current !== null) clearTimeout(leaveTimer.current)
    leaveTimer.current = null
  }
  function leave() {
    cancelClose()
    // Allow crossing the gap between the icon and the floating menu.
    leaveTimer.current = setTimeout(() => setOpen(current => current === 'hover' ? null : current), 180)
  }
  useEffect(() => cancelClose, [])

  useEffect(() => {
    if (!isOpen) return
    void refreshStickerCatalog()
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (root.current?.contains(document.activeElement)) trigger.current?.focus()
      setOpen(null)
    }
    window.addEventListener('pointerdown', onPointer)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [isOpen])

  useLayoutEffect(() => {
    const menu = popover.current
    const button = trigger.current
    if (!isOpen || !(escapeClipping || collapseOverflow) || !menu || !button) return
    const place = () => {
      const anchor = button.getBoundingClientRect()
      const width = menu.offsetWidth
      const height = menu.offsetHeight
      const gutter = 8
      const maxLeft = window.innerWidth - width - gutter
      const maxTop = window.innerHeight - height - gutter
      const above = anchor.top - height - gutter
      const top = above < gutter ? anchor.bottom + gutter : above
      menu.style.left = `${Math.max(gutter, Math.min(anchor.left, maxLeft))}px`
      menu.style.top = `${Math.max(gutter, Math.min(top, maxTop))}px`
    }
    menu.showPopover?.()
    place()
    const observer = new ResizeObserver(place)
    observer.observe(menu)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      observer.disconnect()
      menu.hidePopover?.()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [isOpen, escapeClipping, collapseOverflow])

  const visibleChips = groups.map(group => (
    <button key={group.id} type="button" className={`reaction-chip${group.mine ? ' mine' : ''}`}
      aria-pressed={group.mine} onClick={() => toggleReaction(item.id, group.id)}
      title={`${group.label}: ${group.count}`} aria-label={`${group.label}, реакций: ${group.count}`}>
      <img data-emoji-repaint={group.needsRepainting || undefined} src={group.src} alt="" />
      {group.count > 1 && <span>{group.count}</span>}
    </button>
  ))
  const menuButton = (sticker: Sticker, count?: number) => {
    const group = groups.find(entry => entry.id === sticker.id)
    return (
      <button key={sticker.id} type="button" className={group?.mine ? 'selected' : ''}
        onClick={() => {
          toggleReaction(item.id, sticker.id)
          trigger.current?.focus({ preventScroll: true })
          setOpen(null)
        }}
        title={sticker.label} role="menuitem"
        aria-label={count ? `${sticker.label}, реакций: ${count}` : sticker.label}>
        <img data-emoji-repaint={sticker.needsRepainting || undefined} src={sticker.src} alt="" loading="lazy" />
        {count && <span className="reaction-menu-count">{count}</span>}
      </button>
    )
  }
  const addButton = (
    <button type="button" className="reaction-add" ref={trigger}
      onClick={() => { cancelClose(); setOpen(current => current === 'click' ? null : 'click') }}
      onPointerEnter={event => {
        if (!folded || event.pointerType !== 'mouse' || event.buttons) return
        cancelClose()
        setOpen(current => current ?? 'hover')
      }}
      onPointerLeave={folded ? leave : undefined}
      aria-label={folded ? `Реакции задачи: ${item.stickers.length}` : 'Добавить реакцию'}
      aria-haspopup="menu" aria-expanded={Boolean(open)}>
      <Icon name="reaction" size={compact ? 15 : 17} />
    </button>
  )
  const menu = open && (
    <div ref={popover} className="reaction-popover" popover={escapeClipping || collapseOverflow ? 'manual' : undefined}
      role="menu" aria-label="Выберите реакцию"
      onPointerEnter={folded ? cancelClose : undefined} onPointerLeave={folded ? leave : undefined}
      onFocus={() => setOpen('click')}>
      {folded ? <>
        <span className="reaction-menu-label" role="presentation">На задаче</span>
        {groups.map(group => menuButton(group, group.count))}
        {stickers.some(sticker => !groups.some(group => group.id === sticker.id)) && <>
          <span className="reaction-menu-label" role="presentation">Добавить реакцию</span>
          {stickers.filter(sticker => !groups.some(group => group.id === sticker.id)).map(sticker => menuButton(sticker))}
        </>}
      </> : stickers.map(sticker => menuButton(sticker))}
    </div>
  )
  return (
    <div className={`reaction-wrap${compact ? ' compact' : ''}`} ref={root}
      data-fit={collapseOverflow || undefined} data-folded={folded || undefined}
      onBlur={event => {
        if (folded && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(null)
      }}>
      <div className="reaction-list">
        {addFirst && <>{addButton}{menu}</>}
        {collapseOverflow ? (
          <div className="reaction-chips-clip" inert={folded}>
            <div className="reaction-chips-measure" ref={chips}>{visibleChips}</div>
          </div>
        ) : visibleChips}
        {!addFirst && addButton}
      </div>
      {!addFirst && menu}
    </div>
  )
}
