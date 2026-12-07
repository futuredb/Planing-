import { useSyncExternalStore } from 'react'
import { fetchBoard } from './portal-session'

export const STICKERS = [
  { id: 'heart', label: 'сердце', src: '/stickers/heart.svg' },
  { id: 'star', label: 'звезда', src: '/stickers/star.svg' },
  { id: 'money', label: 'деньги', src: '/stickers/money.svg' },
  { id: 'question', label: 'вопрос', src: '/stickers/question.svg' },
  { id: 'lightning', label: 'молния', src: '/stickers/lightning.svg' },
  { id: 'cry', label: 'плачет', src: '/stickers/cry.svg' },
  { id: 'fire', label: 'огонь', src: '/stickers/fire.svg' },
  { id: 'sleep', label: 'спит', src: '/stickers/sleep.svg' },
  { id: 'up', label: 'палец вверх', src: '/stickers/up.svg' },
  { id: 'down', label: 'палец вниз', src: '/stickers/down.svg' },
] as const

type TelegramStickerId = `tg-${string}`
export type StickerId = (typeof STICKERS)[number]['id'] | TelegramStickerId
export type Sticker = { id: StickerId; label: string; src: string; needsRepainting?: boolean }

const telegramIdPattern = /^tg-[1-9]\d{0,19}$/
const listeners = new Set<() => void>()
const builtinIds = new Set<string>(STICKERS.map(sticker => sticker.id))

function makeCatalog(stickers: readonly Sticker[]) {
  const byId = new Map<string, Sticker & { order: number }>()
  stickers.forEach((sticker, order) => byId.set(sticker.id, { ...sticker, order }))
  return { stickers, byId }
}

let catalog = makeCatalog(STICKERS)
let pending = false

function isTelegramId(value: unknown): value is TelegramStickerId {
  return typeof value === 'string' && telegramIdPattern.test(value)
}

export function isStickerId(value: unknown): value is StickerId {
  return typeof value === 'string' && (builtinIds.has(value) || isTelegramId(value))
}

export function catalogSticker(id: string) {
  return catalog.byId.get(id)
}

// Old board data and saved pins can arrive before the catalog does.
export function savedSticker(snapshot: typeof catalog, id: StickerId): (Sticker & { order: number }) | undefined {
  const known = snapshot.byId.get(id)
  if (known || !isTelegramId(id)) return known
  return { id, label: `Эмодзи Telegram ${id.slice(3)}`, src: '/stickers/question.svg', order: Infinity }
}

export async function refreshStickerCatalog() {
  if (pending || document.hidden) return
  pending = true
  try {
    const response = await fetchBoard('/api/reactions', { cache: 'no-cache', signal: AbortSignal.timeout(10000) })
    if (!response.ok) return
    const data = await response.json()
    if (!Array.isArray(data?.reactions)) return
    const imported = new Map<StickerId, Sticker>()
    for (const entry of data.reactions) {
      if (!isTelegramId(entry?.id) || typeof entry.label !== 'string' || !entry.label.trim()) continue
      const src = `/api/reactions/${entry.id.slice(3)}.webp`
      if (entry.src === src) imported.set(entry.id, {
        id: entry.id, label: entry.label, src, needsRepainting: entry.needsRepainting === true,
      })
    }
    const list: Sticker[] = [...STICKERS, ...imported.values()]
    const previous = catalog.stickers
    if (list.length === previous.length && list.every((sticker, index) =>
      sticker.id === previous[index].id && sticker.label === previous[index].label &&
      sticker.needsRepainting === previous[index].needsRepainting)) return
    catalog = makeCatalog(list)
    for (const notify of listeners) notify()
  } catch {
    // A temporary outage should leave the last usable catalog on screen.
  } finally {
    pending = false
  }
}

export function watchStickerCatalog() {
  void refreshStickerCatalog()
  const poll = window.setInterval(refreshStickerCatalog, 30000)
  document.addEventListener('visibilitychange', refreshStickerCatalog)
  window.addEventListener('focus', refreshStickerCatalog)
  window.addEventListener('online', refreshStickerCatalog)
  return () => {
    window.clearInterval(poll)
    document.removeEventListener('visibilitychange', refreshStickerCatalog)
    window.removeEventListener('focus', refreshStickerCatalog)
    window.removeEventListener('online', refreshStickerCatalog)
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export function useStickerCatalog() {
  return useSyncExternalStore(subscribe, () => catalog)
}
