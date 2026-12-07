export const ROLE_ICONS = {
  palette: 'Палитра',
  lightbulb: 'Лампочка',
  glasses: 'Очки',
  target: 'Мишень',
  binoculars: 'Бинокль',
  compass: 'Компас',
  flask: 'Колба',
  flag: 'Флаг',
  tag: 'Метка',
} as const

export type RoleIconName = keyof typeof ROLE_ICONS
export type RoleSetting = { id: string; name: string; icon: RoleIconName; hint?: string }
export type WeekRole = RoleSetting & { tag: string }
export type RoleMap = Record<string, string>

export const WEEK_ROLES = [
  {
    id: 'maker',
    icon: 'palette',
    name: 'Творец',
    tag: 'творец',
    hint: 'Изучает исследования и отзывы продуктовых команд, чтобы улучшать интерфейсы Дейли Банкинга.',
  },
  {
    id: 'dreamer',
    icon: 'lightbulb',
    name: 'Фантазер',
    tag: 'фантазер',
    hint: 'Спрашивает пользователей, что улучшить в наших продуктах и инструментах команды.',
  },
  {
    id: 'geek',
    icon: 'glasses',
    name: 'Гик',
    tag: 'гик',
    hint: 'Собирает находки из открытых чатов, каналов и других источников.',
  },
  {
    id: 'strategist',
    icon: 'target',
    name: 'Стратег',
    tag: 'стратег',
    hint: 'Ищет идеи в стратегиях и целях руководства.',
  },
  {
    id: 'scout',
    icon: 'binoculars',
    name: 'Разведчик',
    tag: 'разведчик',
    hint: 'Уточняет задачи, чтобы команда могла взять их в работу.',
  },
] as const satisfies readonly WeekRole[]

export function roleCatalog(settings: RoleSetting[] = []): WeekRole[] {
  const roles = new Map<string, WeekRole>(WEEK_ROLES.map(role => [role.id, role]))
  for (const setting of settings) {
    const preset = roles.get(setting.id)
    const icon = Object.hasOwn(ROLE_ICONS, setting.icon) ? setting.icon : preset?.icon ?? 'tag'
    roles.set(setting.id, preset ? { ...preset, icon, hint: setting.hint ?? preset.hint } : { ...setting, icon, tag: setting.name })
  }
  return [...roles.values()]
}

export function upsertRoleSetting(settings: RoleSetting[] = [], setting: RoleSetting) {
  return settings.some(role => role.id === setting.id)
    ? settings.map(role => role.id === setting.id ? { ...role, ...setting } : role)
    : [...settings, setting]
}

export function roleById(id: string | undefined | null, catalog: readonly WeekRole[]): WeekRole | null {
  if (!id) return null
  return catalog.find(role => role.id === id) ?? { id, name: id, tag: id, icon: 'tag' }
}

export function preserveRoles(map: RoleMap | undefined, memberIds: string[]): RoleMap {
  const used = new Set<string>()
  const next: RoleMap = {}
  for (const memberId of memberIds) {
    const role = map?.[memberId]
    if (typeof role === 'string' && role.trim() && !used.has(role)) {
      next[memberId] = role
      used.add(role)
    }
  }
  return next
}

export function sanitizeRoles(map: RoleMap | undefined, memberIds: string[]): RoleMap {
  const next = preserveRoles(map, memberIds)
  const used = new Set(Object.values(next))
  const leftover = WEEK_ROLES.map(role => role.id).filter(id => !used.has(id))
  for (const memberId of memberIds) {
    if (!next[memberId] && leftover.length) next[memberId] = leftover.shift()!
  }
  return next
}

function hash(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function shuffle<T>(items: T[], rand: () => number) {
  const next = [...items]
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

function mulberry32(seed: number) {
  let t = seed
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export function assignRoles(memberIds: string[], rand: () => number = Math.random, catalog: readonly WeekRole[] = WEEK_ROLES): RoleMap {
  const ids = catalog.map((r) => r.id)
  const shuffled = shuffle(ids, rand)
  const roles: RoleMap = {}
  memberIds.forEach((memberId, i) => {
    const role = shuffled[i]
    if (role) roles[memberId] = role
  })
  return roles
}

export function defaultRoles(weekId: string, memberIds: string[]) {
  return assignRoles(memberIds, mulberry32(hash(weekId)))
}

export function rollRoles(memberIds: string[], catalog: readonly WeekRole[] = WEEK_ROLES) {
  return assignRoles(memberIds, Math.random, catalog)
}

export function chipStickerPose(seed: string) {
  const rand = mulberry32(hash(`chip:${seed}`))
  return {
    top: rand() < 0.5,
    shift: -8 + rand() * 16,
    rot: -8 + rand() * 16,
  }
}
