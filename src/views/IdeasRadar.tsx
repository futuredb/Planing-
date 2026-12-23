import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleHelp, Dice5, Star, X } from 'lucide-react'
import { fetchBoard } from '../portal-session'
import './ideas-radar.css'

type Period = 'd1' | 'd7' | 'd30'
const names: Record<Period, string> = {d1:'Сутки', d7:'7 дней', d30:'30 дней'}
const release = import.meta.env.DEV ? 'DEV · тестовые данные' : import.meta.env.VITE_RADAR_STAGE
type Tab = 'top' | 'projects' | 'topics'
type Link = { title: string; url: string }
type Stats = { bridge?: number; eligible: number; compared: number; rising: number; min_seconds: number; max_seconds: number }
const modes = {
  absolute: 'Абсолютный прирост звёзд',
  rising: 'Ускорение прироста',
  steady: 'Стабильность за 2 недели',
}
type Mode = keyof typeof modes
type Reply = Link & { text: string; textRu?: string }
type Meta = {
  archive?: Reply[]
  limits?: { n:number; median?:number; popular?:number; large?:number; forks?:number }
  as_of: string; title: string; total: number; default: Period
  items: Reply[]; logos: Record<string, string>; periods: Record<Period, Stats>
}
type Topic = { id: string; name: string; count: number; periods: Record<Period, Stats> }
type Item = {
  id: string; place: number | null; repo: string; url: string; stars: number | null; forks: number | null
  measured: string; bridge?: boolean; scale: string | null; motion: string | null; previous: number | null; age: number | null; steady: boolean
  level: string; trend: string; at: string; text: string; benefit: string
  detail?: string; original?: boolean; documentation?: string
  windows: Record<Period, { start: string | null; change: number | null }>
  publications: (Link & { source: string; format: string; kind: 'project' | 'topic' })[]
}
type Page = { measured?: number; compared?:number; eligible?:number; rising?:number; as_of: string; total: number; items: Item[] }
const tabNames: Record<Tab, string> = { top: 'Топ-10', projects: 'Проекты', topics: 'Темы' }
const sizes: Record<string,string> = {small:'Небольшой', medium:'Средний', popular:'Популярный', large:'Крупный'}
const movements: Record<string,string> = {
  rising:'Взлетает', steady:'Устойчивый рост', growing:'Растёт', slight:'Слабый рост', down:'Снижение', flat:'Без изменений',
}
const signed = (n:number | null) => (n != null && n > 0 ? '+' : '') + fmt(n)
const safeLink = (value?: string) => {
  try {
    const u = new URL(value || '')
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href
  } catch { /* Only provide a link when the source URL is usable. */ }
}
const external = { target: '_blank', rel: 'noopener noreferrer' }
const fmt = (n: number | null) => n == null ? '—' : n.toLocaleString('ru-RU')
function change(item: Item, k: Period) {
  const n = item.windows[k].change
  return <span className={n == null ? 'ir-muted' : n > 0 ? 'ir-green' : n < 0 ? 'ir-down' : ''}>
    {n != null && n > 0 ? '+' : ''}{fmt(n)}
  </span>
}
async function get<T extends { items: unknown[] }>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetchBoard('/api/radar/' + path, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('radar')
  const data = await response.json()
  if (!Array.isArray(data?.items)) throw new Error('radar')
  return data
}

function Guide({limits}: {limits:Meta['limits']}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) }
    }
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', outside, true)
    }
  }, [open])
  return <div ref={root} className="ir-guide" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button type="button" aria-label="Как читать сигналы" aria-expanded={open} aria-controls="ir-help"
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={() => setOpen(true)}>
      <CircleHelp size={18} />
    </button>
    <div id="ir-help" hidden={!open} role="tooltip">
      <strong>Как читать Топ-10</strong>
      <p><b>Абсолютный прирост звёзд</b> — сколько звёзд прибавил инструмент за выбранный срок. Участвуют только проекты по теме с положительной прибавкой. При равенстве выше относительный рост. Сортировка сохраняет места.</p>
      <p><b>Масштаб</b> зависит от числа звёзд и форков, то есть копий проекта. {limits?.median != null ?
        <>Пороги по {limits.n} профильным инструментам общие для всех тем. Небольшой — ниже медианы ({fmt(limits.median)} ★), средний — от медианы, популярный — от {fmt(limits.popular!)} ★ (75-й перцентиль). Крупный — от {fmt(limits.large!)} ★ и {fmt(limits.forks!)} форков (90-й перцентиль по обоим).</> :
        <>Нужно от 30 инструментов с обоими счётчиками.</>} Новый — создан менее 30 дней назад.</p>
      <p><b>Динамика</b> показывает рост за неделю. Заметный рост — от 50 ★ или от 5 ★ при росте хотя бы на 1%. При старте с нуля достаточно 5 ★. Меньшая прибавка — слабый рост.</p>
      <p><b>Ускорение прироста</b> — разница между недельными прибавками. Для попадания в топ заметный прирост должен как минимум удвоиться и стать больше на 5 ★. После нулевой или отрицательной недели нужно от 10 ★. Выше те, кто сильнее ускорился. Потери прошлой недели считаем нулём при расчёте ускорения.</p>
      <p><b>Стабильность за 2 недели</b> — заметный рост две недели подряд. Сравниваем по меньшей из двух прибавок. Если подходят оба режима, показываем «Взлетает». Для двух недель нужны три замера. Прочерк означает, что данных мало.</p>
    </div>
  </div>
}

function Project({ item, meta, period, close }: { item: Item; meta: Meta; period: Period; close: () => void }) {
  return <aside aria-label="Карточка проекта">
    <div className="ir-flex"><h3>{item.repo.split('/').pop()}</h3>
      <button type="button" aria-label="Закрыть карточку" onClick={close}><X size={18} /></button></div>
    <div className="ir-metrics"><Star size={16} fill="currentColor" /> {fmt(item.stars)} {change(item, period)} <small>{period === 'd1' && item.bridge ? 'За переходные сутки · около 32 часов' : names[period]}</small></div>
    {item.measured !== meta.as_of && <small>Последний замер {item.measured.split('-').reverse().join('.')}</small>}
    {item.motion && <div className="ir-history">
      <b>{movements[item.motion]}</b>{item.steady && item.motion === 'rising' && ' · две недели роста'}
      <small>Последние 7 дней {signed(item.windows.d7.change)} ★{item.previous != null && <> · предыдущие {signed(item.previous)} ★</>}</small>
    </div>}
    <p>{item.text}</p>
    {item.detail && <p>{item.original && <><b>Из описания автора</b><br /></>}{item.detail}</p>}
    {safeLink(item.documentation) && <a className="ir-green" href={safeLink(item.documentation)} {...external}>Как работает проект ↗</a>}
    {item.benefit && <><h4>Польза для УД</h4><p>{item.benefit}</p></>}
    <h4 className="ir-links">Публикации по теме</h4>
    {!item.publications.length && <small>Пока нет публикаций</small>}
    {item.publications.slice(0, 3).map(post => {
      const logo = meta.logos[post.source.split(' · ')[0]]
      return safeLink(post.url) && <a key={post.url} className="ir-story" href={safeLink(post.url)} {...external}>
        {/^data:image\/(png|x-icon|webp);base64,/.test(logo) && <img alt="" src={logo} width={22} height={22} />}
        <span>{post.title}<small>{post.format} · {post.source}{post.kind === 'project' && ' · Ссылка на проект'}</small></span>
        <ArrowUpRight size={14} /></a>
    })}
    <a className="ir-repo" href={safeLink(item.url)} {...external}>Открыть на GitHub ↗</a>
  </aside>
}

function Results({ meta, mode, stats, path, period, tab, page, sort, toggleSort, move, seeAll }:
  { meta: Meta; mode: Mode; stats: Stats; path: string; period: Period; tab: Tab; page: number; sort: string
    toggleSort: (key: string) => void; move: (page: number) => void; seeAll: () => void }) {
  const [data, setData] = useState<Page>()
  const [failed, setFailed] = useState(false)
  const [index, select] = useState(() => window.matchMedia('(max-width: 1050px)').matches ? -1 : 0)
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 1050px)')
    const collapse = () => { if (mobile.matches) select(-1) }
    mobile.addEventListener('change', collapse)
    return () => mobile.removeEventListener('change', collapse)
  }, [])
  const trigger = useRef<HTMLButtonElement | null>(null)
  const close = () => { select(-1); trigger.current?.focus({ preventScroll: true }) }
  useEffect(() => {
    const request = new AbortController()
    get<Page>(path, request.signal).then(result => {
      if (result.as_of !== meta.as_of) throw new Error('changed')
      setData(result)
    }).catch(() => { if (!request.signal.aborted) setFailed(true) })
    return () => request.abort()
  }, [path, meta.as_of])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && index >= 0) close() }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [index])
  if (failed) return <p role="alert">Данные изменились или недоступны. Обновите раздел.</p>
  if (!data) return <p role="status">Загружаем проекты…</p>
  const top = tab === 'top'
  // Weekly rankings come ordered by the API. Reverse only those ten, retaining place.
  const items = top && sort === '-rank' ? [...data.items].reverse() : data.items
  const selected = items[index]
  const pages = Math.ceil(data.total / 8)
  const special = top && mode !== 'absolute'
  const score = (item: Item) => {
    const gain = item.windows[period].change
    if (!special || gain == null) return gain
    if (item.previous == null) return null
    return mode === 'rising' ? gain - Math.max(0, item.previous) : Math.min(gain, item.previous)
  }
  const max = Math.max(1, ...data.items.map(item => score(item) ?? 0))
  const column = (key: string, label: string) => {
    const active = sort.replace(/^-/, '') === key || (top && mode === 'absolute' && sort === 'rank' && key === period)
    const asc = sort.startsWith('-')
    return <th scope="col" aria-sort={active ? (asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => toggleSort(key)}>{label}<span aria-hidden="true">{active ? (asc ? ' ↑' : ' ↓') : ' ↕'}</span></button>
    </th>
  }
  if (!data.items.length) return <div className="ir-empty" role="status">
    {!top || !stats.eligible ? 'В этой теме пока нет подходящих проектов.' : special ? (data.compared
      ? 'За две недели ни один проект не прошёл условия этого режима.'
      : 'Для сравнения двух недель нужны три замера с интервалом 7 дней. Пока их нет.') : stats.compared
      ? 'Среди сравнимых проектов за этот период прироста звёзд нет.'
      : 'Для рейтинга нужны два сопоставимых замера за выбранный период. Пока их нет.'}
    {top && stats.eligible > 0 && <button className="ir-green" type="button" onClick={seeAll}>Открыть проекты →</button>}
  </div>
  return <div className={'ir-layout' + (selected ? ' ir-show' : '')}>
    <div className="ir-sheet">{special && <div className="ir-legend">
      {mode === 'rising' ? 'Выше те, кто сильнее ускорился относительно прошлой недели' : 'Выше те, кто набрал больше звёзд даже в менее удачную неделю'} · Сравнили {data.compared} из {data.eligible} · Подошли {data.rising}
    </div>}<div className="ir-scroll"><table className={top ? 'ir-top' : ''}>
      <thead><tr>{column('repo', 'Проект')}{top && column(special ? 'rank' : period, mode === 'rising' ? 'Ускорение ★' : mode === 'steady' ? 'Мин. за неделю ★' : 'Прирост ★')}{column('stars', 'Звёзды')}{column('forks', 'Форки')}
        {!top && <>{column('d1', names.d1)}{column('d7', '7 дней')}{column('d30', '30 дней')}</>}
        {column('scale', 'Масштаб')}{column('motion', 'Динамика · 7 д.')}</tr></thead>
      <tbody>{items.map((item, i) => {
        const [owner, name] = item.repo.split('/')
        const fresh = item.age != null && item.age >= 0 && item.age < 30
        return <tr key={item.id} className={selected?.id === item.id ? 'ir-selected' : ''}
          onClick={event => { trigger.current = event.currentTarget.querySelector('button'); select(i) }}>
          <td><button type="button" title={item.repo}>{top && <span className="ir-place">{item.place}</span>}
            <span>{name}<small>{owner}{fresh && <em>Новый</em>}</small></span></button></td>
          {top && <td>{special ? <span className="ir-green">{signed(score(item))}</span> : change(item, period)}<i aria-hidden="true" style={{ width: 65 * Math.max(0, score(item) ?? 0) / max }} />
            <small>{special ? <span title="Прирост звёзд по неделям">{signed(item.previous)} → {signed(item.windows.d7.change)}</span> :
              period === 'd1' && item.bridge ? '≈32 ч' : names[period]}</small></td>}
          <td>{fmt(item.stars)}</td><td>{fmt(item.forks)}</td>
          {!top && <><td>{change(item, 'd1')}</td><td>{change(item, 'd7')}</td><td>{change(item, 'd30')}</td></>}
          <td className="ir-size">{sizes[item.scale || ''] || '—'}</td>
          <td><span className="ir-signal" data-motion={item.motion || 'unknown'}
            title={item.motion ? 'За 7 дней ' + signed(item.windows.d7.change) + ' ★' : 'Нет пары за 7 дней'}>
            {movements[item.motion || ''] || '—'}</span></td></tr>
      })}</tbody>
    </table></div>
    {!top && <div className="ir-pages"><span>{data.measured == null ? fmt(data.total) + ' всего' : 'Измерено ' + fmt(data.measured) + ' из ' + fmt(data.total)}</span>
      <button type="button" disabled={page <= 1} aria-label="Назад" onClick={() => move(page - 1)}><ChevronLeft size={16} /></button>
      {page} из {pages}
      <button type="button" disabled={page >= pages} aria-label="Дальше" onClick={() => move(page + 1)}><ChevronRight size={16} /></button>
    </div>}</div>
    {selected && <Project key={selected.id} item={selected} meta={meta} period={period} close={close} />}
  </div>
}

function Catalog({ meta, topics }: { meta: Meta; topics: Topic[] }) {
  const [tab, setTab] = useState<Tab>('top')
  const [mode, setMode] = useState<Mode>('absolute')
  const quotes = [...meta.items, ...(meta.archive ?? [])]
    .map(reply => reply.textRu?.trim())
    .filter((text): text is string => !!text)
  const [period, setPeriod] = useState<Period>('d1')
  const [sort, setSort] = useState('rank')
  const [topic, filter] = useState<Topic>()
  const [page, move] = useState(1)
  const [quote, pick] = useState(() => Math.floor(Math.random() * Math.max(1, quotes.length)))
  const entry = quotes[quote]
  const [topicSort, orderTopics] = useState('-name')
  const ordered = [...topics].sort((a, b) => {
    const diff = topicSort.endsWith('count') ? a.count - b.count : a.name.localeCompare(b.name, 'ru')
    return (topicSort.startsWith('-') ? diff : -diff) || a.name.localeCompare(b.name, 'ru')
  })
  const special = mode !== 'absolute' && tab === 'top'
  const stats = (topic?.periods ?? meta.periods)[period]
  const query = tab === 'top' ? 'top?period=' + (special ? mode : period) + (sort === 'rank' || sort === '-rank' ? '' : '&sort=' + sort)
    : 'projects?page=' + page + '&sort=' + sort
  const path = query + (topic ? '&topic=' + encodeURIComponent(topic.id) : '')
  const go = (next: Tab, scope?: Topic) => { setTab(next); move(1); setSort('rank'); filter(scope) }
  const toggleSort = (key: string) => {
    const active = sort === 'rank' && tab === 'top' && !special ? period : sort
    setSort(active === key || (key === 'repo' && !active.endsWith('repo')) ? '-' + key : key)
    move(1)
  }
  const topicButton = (key: string, label: string) => {
    const active = topicSort.endsWith(key)
    return <button type="button" aria-pressed={active} onClick={() => orderTopics(
      topicSort === key || (key === 'name' && !active) ? '-' + key : key
    )}>{label}{active ? (topicSort.startsWith('-') ? ' ↑' : ' ↓') : ' ↕'}</button>
  }
  const metric = sort.replace(/^-/, '')
  const cardPeriod = metric === 'd7' || metric === 'd30' ? metric : 'd1'
  return <div className="ir-catalog">
    <div className="ir-flex"><h2>{meta.title}</h2><Guide limits={meta.limits} />{release && <small className="ir-version">{release}</small>}<time>{meta.as_of.split('-').reverse().join('.')}</time></div>
    {entry && <div className="ir-reply">
      {quotes.length > 1 && <button type="button" aria-label="Другой комментарий"
        onClick={() => pick((quote + 1) % quotes.length)}><Dice5 size={19} /></button>}
      <span lang="ru" aria-live="polite">{entry}</span>
    </div>}
    <div className="ir-tabs">{(Object.keys(tabNames) as Tab[]).map(key =>
      <button type="button" key={key} aria-pressed={key === tab} onClick={() => go(key, key === 'topics' ? undefined : topic)}>
        {key === 'top' && topic ? 'Топ-10 темы' : tabNames[key]} {key !== 'top' && <span>{key === 'projects' ? (topic?.count ?? meta.total) : topics.length}</span>}</button>)}</div>
    {topic && <div className="ir-scope">
      <button type="button" onClick={() => go('topics')}>← Темы / {topic.name}</button>
      <button type="button" onClick={() => go(tab)} aria-label="Снять фильтр по теме">Сбросить <X size={13} /></button>
    </div>}
    {tab === 'top' && <div className="ir-modes" role="group" aria-label="Как ранжировать Топ-10">{(Object.keys(modes) as Mode[]).map(k =>
      <button key={k} type="button" aria-pressed={mode===k} onClick={() => {setMode(k); setSort('rank')}}>{modes[k]}</button>)}
    </div>}
    {tab === 'top' && !special && <div className="ir-periods"><div>{(Object.keys(names) as Period[]).map(k =>
      <button type="button" key={k} aria-pressed={k === period} onClick={() => { setPeriod(k); setSort('rank') }}>{names[k]}</button>)}</div>
      <span>{!stats.eligible ? 'Нет подходящих проектов' : stats.compared ? <>Сравнили {stats.compared} из {stats.eligible} инструментов · Выросли {stats.rising}{!!stats.bridge && <> · У {stats.bridge} интервал около 32 часов</>}</>
        : <>Ждём замеров · {stats.eligible} инструментов в наблюдении</>}</span></div>}
    {tab === 'topics' ? <>
      <div className="ir-periods"><div>{topicButton('name', 'По названию')}{topicButton('count', 'По числу проектов')}</div></div>
      <div className="ir-topics">{ordered.map(t =>
      <button type="button" key={t.id} onClick={() => go('projects', t)}>{t.name}<small>Проектов · {t.count}</small></button>)}</div></> :
      <Results mode={mode} key={path + (sort === '-rank' ? '#reverse' : '')} path={path} tab={tab} sort={sort} page={page} move={move} meta={meta} stats={stats}
        period={special ? 'd7' : tab === 'top' ? period : cardPeriod} toggleSort={toggleSort} seeAll={() => go('projects', topic)} />}
  </div>
}

export function IdeasRadar() {
  const [data, setData] = useState<{ meta: Meta; topics: Topic[] }>()
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const request = new AbortController()
    Promise.all([get<Meta>('info', request.signal), get<{ items: Topic[]; as_of: string }>('topics', request.signal)])
      .then(([meta, topics]) => {
        if (meta.as_of !== topics.as_of || (meta.as_of && !(Object.keys(names) as Period[]).every(key => meta.periods?.[key]))) throw new Error('invalid')
        setData({ meta, topics: topics.items })
      })
      .catch(() => { if (!request.signal.aborted) setError(true) })
    return () => request.abort()
  }, [attempt])
  if (error) return <div role="alert">Ideas Radar временно недоступен. <button type="button" onClick={() => {
    setError(false); retry(attempt + 1)
  }}>Попробовать снова</button></div>
  if (!data) return <p role="status">Загружаем радар…</p>
  if (!data.meta.as_of) return <p>Пока нет сохранённых наблюдений.</p>
  return <Catalog {...data} />
}
