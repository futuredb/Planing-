import { useEffect, useRef, useState } from 'react'
import type { PriorityReview } from './trendwatch'
import { fetchBoard } from './portal-session'

type BacklogReview = {
  configurationMessage?: string
  available: boolean
  busy: boolean
  batch: null | { id: string; total: number; completed: number; ready: number; failed: number; cancelled: number; active: boolean }
  jobs: { itemId: string; id: string; status: string; score: number | null; stale: boolean; reviewDue: boolean }[]
  reviews?: (PriorityReview & { itemId: string })[]
}

// An HTML fallback or an incomplete response cannot describe a review queue.
async function readQueue(response: Response): Promise<BacklogReview> {
  const queue = await response.json().catch(() => null)
  if (!response.ok || typeof queue?.available !== 'boolean' || typeof queue.busy !== 'boolean' || !Array.isArray(queue.jobs)) {
    throw new Error('Invalid queue response')
  }
  return queue
}

export function useBacklogReview(revision: number, enabled = true) {
  const [data, setData] = useState<BacklogReview | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const requestId = useRef<string | null>(null)
  const refresh = () => setTick(n => n + 1)
  const shouldPoll = enabled || Boolean(data?.batch?.active)

  useEffect(() => {
    if (!shouldPoll) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      let delay = 15000
      try {
        const queue = await readQueue(await fetchBoard('/api/backlog/trendwatch'))
        if (!alive) return
        setData(queue)
        setLoadFailed(false)
        delay = queue.busy ? 2000 : 60000
      } catch {
        if (!alive) return
        setLoadFailed(true)
      }
      timer = setTimeout(poll, delay)
    }
    void poll()
    return () => { alive = false; clearTimeout(timer) }
  }, [revision, tick, shouldPoll])

  useEffect(() => {
    window.addEventListener('funban-research-refresh', refresh)
    return () => window.removeEventListener('funban-research-refresh', refresh)
  }, [])

  async function run(stop = false) {
    if (busy) return
    setBusy(true)
    setActionError('')
    try {
      if (!stop) requestId.current ??= crypto.randomUUID()
      const response = await fetchBoard('/api/backlog/trendwatch', {
        method: stop ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stop ? { batchId: data?.batch?.id } : { requestId: requestId.current }),
      })
      if (response.status >= 400 && response.status < 500) requestId.current = null
      setData(await readQueue(response))
      requestId.current = null
    } catch {
      setActionError(stop ? 'Не удалось подтвердить остановку переоценки.' : 'Не удалось подтвердить запуск переоценки.')
    } finally {
      setBusy(false)
      refresh()
    }
  }
  return { data, loadFailed, actionError, busy, run, refresh, dismissActionError: () => setActionError('') }
}

export type BacklogReviewController = ReturnType<typeof useBacklogReview>

export function backlogReviewQueueHint(review: BacklogReviewController, saved: boolean, hasTasks: boolean) {
  if (review.loadFailed) return ''
  if (!review.data) return 'Проверяем доступность ИИ…'
  if (!review.data.available) return ''
  if (!saved) return 'Запуск станет доступен после синхронизации доски.'
  if (!hasTasks) return 'В списке задач пока нет задач для переоценки.'
  if (review.busy) return 'Отправляем запрос…'
  if (review.data.batch?.active) return 'Переоценка задач уже идёт.'
  if (review.data.busy) return 'ИИ оценивает другую задачу. Дождитесь окончания.'
  return ''
}

export function backlogReviewProgress(batch: NonNullable<BacklogReview['batch']>) {
  return `Обработано ${batch.completed} из ${batch.total}${batch.failed ? ` · Ошибок ${batch.failed}` : ''}${batch.cancelled ? ` · Отменено ${batch.cancelled}` : ''}`
}
