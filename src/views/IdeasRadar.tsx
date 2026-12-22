import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, CircleHelp, Dice5, Star, X } from 'lucide-react'
import { fetchBoard } from '../portal-session'
import './ideas-radar.css'

type Period = 'd1' | 'd7' | 'd30'
const names: Record<Period, string> = {d1:'Сутки', d7:'7 дней', d30:'30 дней'}
const release = import.meta.env.DEV ? 'DEV · тестовые данные' : import.meta.env.VITE_RADAR_STAGE
type Tab = 'top' | 'projects' | 'topics'
type Link = { title: string; url: string }
type Stats = { eligible: number; compared: number; rising: number; min_seconds: number; max_seconds: number }
type Meta = {
  as_of: string; title: string; total: number; default: Period
  items: (Link & { text: string })[]; logos: Record<string, string>; periods: Record<Period, Stats>
}
type Topic = { id: string; name: string; count: number; periods: Record<Period, Stats> }
type Item = {
  id: string; place: number | null; repo: string; url: string; stars: number | null; forks: number | null
  level: string; trend: string; at: string; text: string; benefit: string
  detail?: string; original?: boolean; documentation?: string
  windows: Record<Period, { start: string | null; change: number | null }>
  publications: (Link & { source: string; format: string; kind: 'project' | 'topic' })[]
}
type Page = { as_of: string; total: number; items: Item[] }
const tabNames: Record<Tab, string> = { top: 'Топ-10', projects: 'Проекты', topics: 'Темы' }
const levels: Record<string, string> = {
  strong: 'Сильный', popular: 'Популярный', middle: 'Средний', early: 'Ранний', weak: 'Слабый',
  growing: 'Рост за 7 д.', sustained: 'Рост 2 нед.',
}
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

function Guide() {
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
      <p><b>Место</b> зависит от прибавки звёзд за выбранный период. В топ попадают до десяти инструментов с положительным приростом. При равенстве выше относительный рост от известной ненулевой базы.</p>
      <p>Выберите тему, чтобы собрать её собственный топ. Сортировка по столбцу меняет порядок строк, сохраняя места. Прочерк означает, что данных для сравнения не хватает.</p>
      <strong>Что означает сигнал</strong>
      <p><b>Рост за 7 д.</b> означает прибавку от 50 звёзд за неделю либо от 5 звёзд и не менее 1%. Если проект достиг порога две недели подряд, показываем «Рост 2 нед.».</p>
      <p>В остальных случаях показан <b>масштаб</b>. Популярный проект набрал от 100 звёзд и опережает по ним не менее 90% каталога. У сильного ещё и от 10 форков, место в верхних 10% по ним и обновление кода за 90 дней.</p>
      <p>Если у проекта меньше 5 звёзд и меньше 2 форков, до 90-го дня он считается ранним, затем — слабым. Остальные с достаточными данными — средние. Эти оценки сами по себе не доказывают рост.</p>
    </div>
  </div>
}

function Project({ item, meta, period, close }: { item: Item; meta: Meta; period: Period; close: () => void }) {
  return <aside aria-label="Карточка проекта">
    <div className="ir-flex"><h3>{item.repo.split('/').pop()}</h3>
      <button type="button" aria-label="Закрыть карточку" onClick={close}><X size={18} /></button></div>
    <div className="ir-metrics"><Star size={16} fill="currentColor" /> {fmt(item.stars)} {change(item, period)} <small>{names[period]}</small></div>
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

function Results({ meta, stats, path, period, tab, page, sort, toggleSort, move, seeAll }:
  { meta: Meta; stats: Stats; path: string; period: Period; tab: Tab; page: number; sort: string
    toggleSort: (key: string) => void; move: (page: number) => void; seeAll: () => void }) {
  const [data, setData] = useState<Page>()
  const [failed, setFailed] = useState(false)
  const [index, select] = useState(() => window.matchMedia('(max-width: 1050px)').matches ? -1 : 0)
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
  const selected = data.items[index]
  const pages = Math.ceil(data.total / 8)
  const max = Math.max(1, ...data.items.map(item => item.windows[period].change ?? 0))
  const column = (key: string, label: string) => {
    const active = sort.replace(/^-/, '') === key || (top && sort === 'rank' && key === period)
    const asc = sort.startsWith('-')
    return <th scope="col" aria-sort={active ? (asc ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => toggleSort(key)}>{label}<span aria-hidden="true">{active ? (asc ? ' ↑' : ' ↓') : ' ↕'}</span></button>
    </th>
  }
  if (!data.items.length) return <div className="ir-empty" role="status">
    {!top || !stats.eligible ? 'В этой теме пока нет подходящих проектов.' : stats.compared
      ? 'Среди сравнимых проектов за этот период прироста звёзд нет.'
      : 'Для рейтинга нужны два сопоставимых замера за выбранный период. Пока их нет.'}
    {top && stats.eligible > 0 && <button className="ir-green" type="button" onClick={seeAll}>Открыть проекты →</button>}
  </div>
  return <div className={'ir-layout' + (selected ? ' ir-show' : '')}>
    <div className="ir-sheet"><div className="ir-scroll"><table className={top ? 'ir-top' : ''}>
      <thead><tr>{column('repo', 'Проект')}{top && column(period, 'Прирост ★')}{column('stars', 'Звёзды')}{column('forks', 'Форки')}
        {!top && <>{column('d1', names.d1)}{column('d7', '7 дней')}{column('d30', '30 дней')}</>}
        {column('signal', 'Сигнал')}</tr></thead>
      <tbody>{data.items.map((item, i) => {
        const [owner, name] = item.repo.split('/')
        const signal = ['growing','sustained'].includes(item.trend) ? item.trend : item.level
        return <tr key={item.id} className={selected?.id === item.id ? 'ir-selected' : ''}
          onClick={event => { trigger.current = event.currentTarget.querySelector('button'); select(i) }}>
          <td><button type="button" title={item.repo}>{top && <span className="ir-place">{item.place}</span>}
            <span>{name}<small>{owner}</small></span></button></td>
          {top && <td>{change(item, period)}<i style={{ width: 65 * (item.windows[period].change || 0) / max }} />
            <small>{names[period]}</small></td>}
          <td>{fmt(item.stars)}</td><td>{fmt(item.forks)}</td>
          {!top && <><td>{change(item, 'd1')}</td><td>{change(item, 'd7')}</td><td>{change(item, 'd30')}</td></>}
          <td><span className="ir-signal">{levels[signal] || '—'}</span></td></tr>
      })}</tbody>
    </table></div>
    {!top && <div className="ir-pages"><span>{fmt(data.total)} всего</span>
      <button type="button" disabled={page <= 1} aria-label="Назад" onClick={() => move(page - 1)}><ChevronLeft size={16} /></button>
      {page} из {pages}
      <button type="button" disabled={page >= pages} aria-label="Дальше" onClick={() => move(page + 1)}><ChevronRight size={16} /></button>
    </div>}</div>
    {selected && <Project key={selected.id} item={selected} meta={meta} period={period} close={close} />}
  </div>
}

function Catalog({ meta, topics }: { meta: Meta; topics: Topic[] }) {
  const [tab, setTab] = useState<Tab>('top')
  const [period, setPeriod] = useState<Period>('d1')
  const [sort, setSort] = useState('rank')
  const [topic, filter] = useState<Topic>()
  const [page, move] = useState(1)
  const [quote, pick] = useState(() => Math.floor(Math.random() * meta.items.length))
  const entry = meta.items[quote]
  const [topicSort, orderTopics] = useState('-name')
  const ordered = [...topics].sort((a, b) => {
    const diff = topicSort.endsWith('count') ? a.count - b.count : a.name.localeCompare(b.name, 'ru')
    return (topicSort.startsWith('-') ? diff : -diff) || a.name.localeCompare(b.name, 'ru')
  })
  const stats = (topic?.periods ?? meta.periods)[period]
  const query = tab === 'top' ? 'top?period=' + period + (sort === 'rank' ? '' : '&sort=' + sort)
    : 'projects?page=' + page + '&sort=' + sort
  const path = query + (topic ? '&topic=' + encodeURIComponent(topic.id) : '')
  const go = (next: Tab, scope?: Topic) => { setTab(next); move(1); setSort('rank'); filter(scope) }
  const toggleSort = (key: string) => {
    const active = sort === 'rank' && tab === 'top' ? period : sort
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
    <div className="ir-flex"><h2>{meta.title}</h2><Guide />{release && <small className="ir-version">{release}</small>}<time>{meta.as_of.split('-').reverse().join('.')}</time></div>
    {entry && safeLink(entry.url) && <div className="ir-reply">
      {meta.items.length > 1 && <button type="button" aria-label="Другой комментарий"
        onClick={() => pick((quote + 1) % meta.items.length)}><Dice5 size={19} /></button>}
      <a href={safeLink(entry.url)} {...external}>«{entry.text}» <small>{entry.title} ↗</small></a>
    </div>}
    <div className="ir-tabs">{(Object.keys(tabNames) as Tab[]).map(key =>
      <button type="button" key={key} aria-pressed={key === tab} onClick={() => go(key, key === 'topics' ? undefined : topic)}>
        {key === 'top' && topic ? 'Топ-10 темы' : tabNames[key]} {key !== 'top' && <span>{key === 'projects' ? (topic?.count ?? meta.total) : topics.length}</span>}</button>)}</div>
    {topic && <div className="ir-scope">
      <button type="button" onClick={() => go('topics')}>← Темы / {topic.name}</button>
      <button type="button" onClick={() => go(tab)} aria-label="Снять фильтр по теме">Сбросить <X size={13} /></button>
    </div>}
    {tab === 'top' && <div className="ir-periods"><div>{(Object.keys(names) as Period[]).map(k =>
      <button type="button" key={k} aria-pressed={k === period} onClick={() => { setPeriod(k); setSort('rank') }}>{names[k]}</button>)}</div>
      <span>{!stats.eligible ? 'Нет подходящих проектов' : stats.compared ? <>Сравнили {stats.compared} из {stats.eligible} инструментов · Выросли {stats.rising}</>
        : <>Ждём замеров · {stats.eligible} инструментов в наблюдении</>}</span></div>}
    {tab === 'topics' ? <>
      <div className="ir-periods"><div>{topicButton('name', 'По названию')}{topicButton('count', 'По числу проектов')}</div></div>
      <div className="ir-topics">{ordered.map(t =>
      <button type="button" key={t.id} onClick={() => go('projects', t)}>{t.name}<small>Проектов · {t.count}</small></button>)}</div></> :
      <Results key={path} path={path} tab={tab} sort={sort} page={page} move={move} meta={meta} stats={stats}
        period={tab === 'top' ? period : cardPeriod} toggleSort={toggleSort} seeAll={() => go('projects', topic)} />}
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
