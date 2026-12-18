import { useEffect, useRef, useState, type MouseEvent, type TouchEvent } from 'react'
import { useFavoriteReactions } from './favorite-reactions'
import { endStickerDrag, startStickerDrag } from './stickers'
import { refreshStickerCatalog, useStickerCatalog, type Sticker } from './reaction-catalog'
import { startReactionCarry } from './reaction-carry'
import { startReactionTouchDrag } from './reaction-touch-drag'
import { useStore } from './store-context'
import { Icon } from './ui/Icon'
import './header-reactions.css'

function ReactionSource({ sticker, selected, onPick, onHold, onDragStart }: {
  sticker: Sticker
  selected: boolean
  onPick: (event: MouseEvent<HTMLButtonElement>, sticker: Sticker) => void
  onHold?: (event: TouchEvent<HTMLButtonElement>, sticker: Sticker) => void
  onDragStart: () => void
}) {
  return (
    <button type="button" className="reaction-drag-source" draggable
      aria-label={sticker.label} title={sticker.label} aria-pressed={selected}
      onDragStart={event => {
        if (event.defaultPrevented) return
        onDragStart()
        startStickerDrag(event, sticker.id)
      }} onDragEnd={endStickerDrag}
      onTouchStart={onHold && (event => onHold(event, sticker))}
      onClick={event => onPick(event, sticker)}>
      <img data-emoji-repaint={sticker.needsRepainting || undefined} src={sticker.src} alt="" loading="lazy" draggable={false} />
    </button>
  )
}

export function HeaderReactions({ memberId, mobile, showFavorites, onDragEnd }: {
  memberId: string
  mobile: boolean
  showFavorites: boolean
  onDragEnd: () => void
}) {
  const catalogData = useStickerCatalog()
  const [favorites] = useFavoriteReactions(memberId)
  const pins = favorites.map(id => catalogData.byId.get(id)).filter(sticker => sticker !== undefined)
  const quickReactions = mobile && !pins.length ? catalogData.stickers.slice(0, 4) : pins
  const stickers = mobile
    ? [...pins, ...catalogData.stickers.filter(sticker => !favorites.includes(sticker.id))]
    : catalogData.stickers
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [selected, setSelected] = useState<Sticker['id'] | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const catalog = useRef<HTMLDetailsElement>(null)
  const cancelCarry = useRef<(() => void) | null>(null)
  const cancelTouchDrag = useRef<(() => void) | null>(null)
  const { toggleReaction } = useStore()
  useEffect(() => () => {
    cancelCarry.current?.()
    cancelTouchDrag.current?.()
  }, [])

  function clearCarry(message = '') {
    cancelCarry.current?.()
    cancelCarry.current = null
    setSelected(null)
    setAnnouncement(message)
  }

  function hold(event: TouchEvent<HTMLButtonElement>, sticker: Sticker) {
    if (cancelTouchDrag.current || event.touches.length !== 1) return
    cancelTouchDrag.current = startReactionTouchDrag(
      event.nativeEvent.changedTouches[0], event.currentTarget, clearCarry,
      itemId => {
        toggleReaction(itemId, sticker.id, 'add')
        onDragEnd()
      },
      () => { cancelTouchDrag.current = null },
    )
  }

  function pick(event: MouseEvent<HTMLButtonElement>, sticker: Sticker) {
    const button = event.currentTarget
    const fromCatalog = catalog.current?.contains(button)
    const origin = fromCatalog ? catalog.current?.querySelector('summary') : button
    if (fromCatalog && catalog.current) {
      catalog.current.open = false
      origin?.focus({ preventScroll: true })
    }
    if (cancelCarry.current && selected === sticker.id) return clearCarry('Выбор реакции отменён.')

    cancelCarry.current?.()
    setSelected(sticker.id)
    const keyboard = event.detail === 0
    setAnnouncement(`Выбрана реакция «${sticker.label}». ${keyboard
      ? 'Перейдите к заголовку задачи и нажмите Enter. Escape отменяет выбор.'
      : 'Нажмите на задачу, чтобы добавить реакцию.'}`)
    cancelCarry.current = startReactionCarry(sticker, keyboard ? null : event, itemId => {
      clearCarry(`Реакция «${sticker.label}» на задаче.`)
      toggleReaction(itemId, sticker.id, 'add')
    }, restoreFocus => {
      clearCarry('Выбор реакции отменён.')
      if (restoreFocus) origin?.focus({ preventScroll: true })
    })
  }

  function source(sticker: Sticker) {
    return <ReactionSource key={sticker.id} sticker={sticker} selected={selected === sticker.id}
      onPick={pick} onHold={mobile ? hold : undefined} onDragStart={clearCarry} />
  }

  return (
    <>
      {showFavorites && quickReactions.length > 0 && (
        <div className="header-favorites" role="group" aria-label={mobile && !pins.length ? 'Быстрые реакции' : 'Избранные реакции'}>
          {quickReactions.map(source)}
        </div>
      )}
      <details name="board-tools" ref={catalog} onDragEnd={onDragEnd}
        onToggle={event => {
          const open = event.currentTarget.open
          setCatalogOpen(open)
          if (open) void refreshStickerCatalog()
          else cancelTouchDrag.current?.()
        }}>
        <summary className="tool-trigger" role="button" aria-label="Реакции" title="Все реакции">
          <Icon name="reaction" size={18} />
        </summary>
        <section className="tool-panel sticker-panel" aria-label="Реакции">
          <h2>Все реакции</h2>
          <div className="reaction-source-list" role="group" aria-label="Все реакции">
            {catalogOpen && stickers.map(source)}
          </div>
          <small>Нажмите на реакцию, затем на задачу. Можно перетащить.</small>
        </section>
      </details>
      <span className="sr-only" role="status">{announcement}</span>
    </>
  )
}
