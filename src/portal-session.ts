export const portalLoginUrl = 'https://future-db.ru/login?next=%2Fopen%2Ffunban'
let actorId: string | null = null
let radar = false
export function canReadRadar() { return radar }
export function subscribeRadar(callback: () => void) {
  window.addEventListener('funban-radar-access', callback)
  return () => window.removeEventListener('funban-radar-access', callback)
}

function radarAccess(enabled: boolean) {
  if (enabled === radar) return
  radar = enabled
  window.dispatchEvent(new Event('funban-radar-access'))
}

export async function fetchBoard(input: RequestInfo | URL, init?: RequestInit) {
  const response = await fetch(input, { ...init, redirect: 'manual' })
  const nextActor = response.headers.get('X-Funban-Actor-Id')
  if (response.status === 401 || response.type === 'opaqueredirect' ||
      (actorId && nextActor && actorId !== nextActor)) {
    radarAccess(false)
    window.dispatchEvent(new Event('funban-auth-required'))
    throw new Error('Сессия портала завершилась. Войдите снова.')
  }
  if (nextActor) actorId = nextActor
  if (typeof input === 'string' && input.split('?')[0] === '/api/state' && (response.ok || response.status === 304)) {
    radarAccess(Boolean(nextActor) && response.headers.get('X-Funban-Radar') === '1')
  }
  return response
}
