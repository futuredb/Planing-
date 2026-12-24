import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CircleHelp,
  Dices, GitFork, Star, Search, X, Copy, Check, type LucideIcon, ChartNoAxesCombined,
  PanelsTopLeft, LayoutTemplate, MousePointer2, CodeXml, Globe, ScanLine, Blocks, SwatchBook, Bot, WandSparkles,
  ListChecks, Accessibility, MessagesSquare, TextCursorInput, PenTool, Palette, LayoutDashboard, Presentation, Image, Clapperboard, Camera, Workflow, Film, ScanEye, Plug, Layers, Send, GalleryHorizontalEnd, Type, Megaphone, Paintbrush, BookOpen,
} from 'lucide-react'
import { fetchBoard } from '../portal-session'
import './ideas-radar.css'

type Period = 'd1' | 'd7' | 'd30'
const names: Record<Period, string> = {d1:'Сутки', d7:'7 дней', d30:'30 дней'}
const release = import.meta.env.DEV ? 'DEV · тестовые данные' : import.meta.env.VITE_RADAR_STAGE
type Tab = 'top' | 'projects' | 'topics'
type Link = { title: string; url: string }
type Stats = { bridge?: number; eligible: number; compared: number; rising: number; min_seconds: number; max_seconds: number }
const modes = {
  absolute: 'Лидеры роста',
  spikes: 'Всплески интереса',
  early: 'Ранние сигналы',
}
type Mode = keyof typeof modes
type Reply = Link & { text: string; textRu?: string }
type Meta = {
  archive?: (Reply | { kind: 'joke'; textRu: string })[]
  interestCandidates?: boolean
  limits?: { n:number; medium?:number; popular?:number; large?:number }
  as_of: string; title: string; total: number; default: Period
  items: Reply[]; logos: Record<string, string>; periods: Record<Period, Stats>
}
type Topic = { id: string; name: string; count: number; periods: Record<Period, Stats> }
type Item = {
  id: string; place: number | null; repo: string; url: string; stars: number | null; forks: number | null
  measured: string; bridge?: boolean; scale: string | null; motion: string | null; previous: number | null; age: number | null; steady: boolean
  level: string; trend: string; at: string; text: string; benefit: string
  provisional?: boolean; target?: number
  review?:string|null; subjects?:string[]; reason?:string|null
  summaryRu?: string | null
  watchVideo?: string | null
  interest?: {now:number; normal:number|null; B:number|null; age:number; duration:number
    peak:number|null; single_day:string|null; weeks?:number[]; estimated:boolean} | null
  detail?: string; original?: boolean; documentation?: string
  windows: Record<Period, { start: string | null; change: number | null; source?: "archive" | "combined"; young?:boolean }>
  publications: (Link & { source: string; format: string; kind: 'project' | 'topic' })[]
}
type Page = { measured?: number; compared?:number; eligible?:number; rising?:number; as_of: string; total: number; items: Item[] }
const tabNames: Record<Tab, string> = { top: 'Топ-10', projects: 'Все проекты', topics: 'Темы' }
const sizes: Record<string,string> = {small:'Маленький', medium:'Средний', popular:'Заметный', large:'Крупный'}
const signed = (n:number | null) => (n != null && n > 0 ? '+' : '') + fmt(n)
const safeLink = (value?: string) => {
  try {
    const u = new URL(value || '')
    if (u.protocol === 'https:' && !u.username && !u.password) return u.href
  } catch { /* Only provide a link when the source URL is usable. */ }
}
const external = { target: '_blank', rel: 'noopener noreferrer' }
const fmt = (n: number | null) => n == null ? '—' : n.toLocaleString('ru-RU',{useGrouping:'always'})
function estimate(item: Item, period: Period) {
  const window = item.windows[period]
  if (!window.source) return null
  const title = window.young ? 'По архиву GitHub с даты запуска проекта' : 'Оценка по архиву GitHub'
  return <span className="ir-approx" title={title} aria-label={title}>≈</span>
}
function change(item: Item, k: Period) {
  const n = item.windows[k].change
  return <span className={n == null ? 'ir-muted' : n > 0 ? 'ir-green' : n < 0 ? 'ir-down' : ''}>
    {n != null && n > 0 ? '+' : ''}{fmt(n)}{estimate(item,k)}
  </span>
}
async function get<T extends { items: unknown[] }>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetchBoard('/api/radar/' + path, { signal, cache: 'no-store' })
  if (!response.ok) throw new Error('radar')
  const data = await response.json()
  if (!Array.isArray(data?.items)) throw new Error('radar')
  return data
}


function projectCount(n:number) {
  const word = n%10===1 && n%100!==11 ? 'проект'
    : n%10>=2 && n%10<=4 && !(n%100>=12 && n%100<=14) ? 'проекта' : 'проектов'
  return fmt(n)+' '+word
}

const icons: Record<string,LucideIcon> = {ui:PanelsTopLeft,wireframe:LayoutTemplate,prototype:MousePointer2,'to-code':CodeXml,'to-design':Globe,screenshot:ScanLine,system:Blocks,tokens:SwatchBook,agents:Bot,skills:WandSparkles,audit:ListChecks,accessibility:Accessibility,research:MessagesSquare,writing:TextCursorInput,icons:PenTool,branding:Palette,layout:LayoutDashboard,slides:Presentation,image:Image,motion:Clapperboard, capture:Camera, diagrams:Workflow, video:Film, 'visual-qa':ScanEye,
  'screen-analysis':ScanEye, editor:Layers, extensions:Plug, handoff:Send, palette:Type, references:BookOpen, sites:Globe,
  creatives:Megaphone, 'visual-prompts':Paintbrush, templates:GalleryHorizontalEnd }
function RatingMark({mode}:{mode:Mode}){
 if (mode==='early') return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#268853" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
   <path d="M12 20v-6C11 8 7 8 3 8c0 6 4 8 9 7M12 13c0-7 4-9 10-10 0 7-3 10-10 10" fill="#98dea5"/><path d="M6 21q6-3 12 0"/>
 </svg>
 return <svg aria-hidden="true" className="ir-rating-mark" viewBox="0 0 24 24" width="21" height="21" fill="none" strokeLinecap="round" strokeLinejoin="round">
 {mode==='absolute'?<>
   <path d="M2 11.2 6.4 7M2.8 17.6 8 12.4M7.9 19.3 10 17.2" stroke="#1c9460" strokeWidth="2.1"/>
   <path d="m14.4 2.3 2.7 4.8 5.4.8-3.8 4 .8 5.3-5-2.4-4.9 2.5.8-5.5-3.9-3.9 5.4-.8z" fill="#ffcf53" stroke="#c07809" strokeWidth="1.55"/>
 </>:<>
   <path d="M14.6 2 4.4 13.4l6.3.1L9.5 22 20 9.8h-6.7z" fill="#ffc16a" stroke="#cc621f" strokeWidth="1.7"/>
   <path d="M18 3.8h3.2M19.6 2.2v3.2M3 18h3M4.5 16.5v3" stroke="#b65429" strokeWidth="1.5"/>
 </>}
 </svg>
}
function GrowthBadge({project}:{project:Item}){
 const [shown,show]=useState(false),anchor=useRef<HTMLButtonElement>(null),tip=useRef<HTMLDivElement>(null)
 const label='Растёт вторую неделю подряд', id=useId()
 useLayoutEffect(()=>{
  if(!shown || !anchor.current || !tip.current)return
  function dismiss(){show(false)}
  function outside(e:PointerEvent){if(e.target instanceof Node && !anchor.current?.contains(e.target))dismiss()}
  function close(e:KeyboardEvent){
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss()}
  }
  const a=anchor.current.getBoundingClientRect(), el=tip.current
  const center=a.left+a.width/2
  const x=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,center-el.offsetWidth/2))
  const above=a.top>el.offsetHeight+12
  const right=a.right+9, middle=a.top+a.height/2
  const cell=anchor.current.closest('td')?.getBoundingClientRect() ?? a
  const beside=right+el.offsetWidth<=Math.min(cell.right,innerWidth-8)
    &&middle>el.offsetHeight/2+8&&middle+el.offsetHeight/2<=innerHeight-8
  el.style.left=(beside?right:x)+'px'
  el.style.top=(beside?middle-el.offsetHeight/2:above?a.top-el.offsetHeight-7:a.bottom+7)+'px'
  el.style.setProperty('--point',(center-x)+'px')
  el.dataset.side=beside?'right':above?'above':'below'
  window.addEventListener('keydown',close,true)
  window.addEventListener('pointerdown',outside,true)
  window.addEventListener('scroll',dismiss,true)
  window.addEventListener('resize',dismiss)
  return ()=>{
    window.removeEventListener('keydown',close,true)
    window.removeEventListener('pointerdown',outside,true)
    window.removeEventListener('scroll',dismiss,true)
    window.removeEventListener('resize',dismiss)
  }
 },[shown])
 return <><button type="button" ref={anchor} aria-label={label} className="ir-growth-badge"
   aria-describedby={shown?id:undefined}
   onPointerEnter={e=>{if(e.pointerType==='mouse')show(true)}}
   onPointerLeave={e=>{if(e.pointerType==='mouse')show(false)}}
   onFocus={e=>{if(e.target.matches(':focus-visible'))show(true)}}
   onBlur={()=>show(false)}
   onClick={e=>{e.stopPropagation();show(true)}}>
    <svg viewBox="0 0 22 22" width="20" height="20" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="1" width="20" height="20" rx="6" fill="#dcf6e5"/>
      <path d="M5.5 16.5V15M10.8 16.5V13M16 16.5V11" stroke="#4cba7f" strokeWidth="2.3"/>
      <path d="m5 11.6 4-4 2.8 2.5L17 5m-4 0h4v4" stroke="#097347" strokeWidth="1.75"/>
    </svg>
 </button>{shown&&createPortal(<div className="ir-growth-tip" id={id} ref={tip} role="tooltip">
   <strong>{label}</strong>
   <span>По неделям <b>{signed(project.previous)}</b> → <b>{signed(project.windows.d7.change)}</b> ★</span>
 </div>,document.body)}</>
}

function SortMark({direction}:{direction:'ascending'|'descending'|'none'}){
 return direction==='none'?null:
   <svg aria-hidden="true" className={'ir-order '+direction} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
     <path d="M4 5h5M4 8.5h3M4 12h1M12 4.4v9.2M9.3 11l2.7 2.8 2.7-2.8"/>
   </svg>
}
function Place({rank,provisional}:{rank:number;provisional?:boolean}){
 return <span className="ir-place" data-place={rank}>{!provisional&&rank<=3&&<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
  <path d="M12 1.2 15 3l3.6.4 1.4 3.4 2.3 2.7-.8 3.5.1 3.5-3.1 1.9-2.2 2.9-3.6-.3-3.4 1-2.6-2.6-3.2-1.5-.3-3.6-1.5-3.2 2-3.1 1-3.4 3.5-1z" strokeLinejoin="round"/>
 </svg>}{rank}</span>
}
const pageSize = 12
function RankingHelp({mode, period, candidates}: {mode: Mode; period: Period; candidates: boolean}) {
  const note = candidates && <> Строки с пометкой «Кандидат» пока не прошли этот отбор.</>
  if(mode==='spikes') return <>За неделю проект набрал от 20 звёзд и как минимум вдвое больше обычного. За обычную неделю берём медиану восьми предыдущих недель.{note}</>
  if(mode==='early') return <>У небольшого проекта новый недельный рекорд или первые звёзды. Порог для сигнала — 5 новых звёзд.{note}</>
  return <>Выше проекты, которые набрали больше звёзд за {period==='d1'?'сутки':names[period]}. При равном приросте сравниваем общее число звёзд.{period!=='d1' && <p className="ir-rate-example">Знак ≈ означает оценку по архиву GitHub.</p>}</>
}

function Rule({title,children,example}:{title:string;children:ReactNode;example:ReactNode}){
  return <section>
    <div><h3>{title}</h3>{children}</div>
    <div className="ir-example"><strong>Пример</strong><p>{example}</p></div>
  </section>
}

function Methodology({candidates}:{candidates:boolean}){
  return <details className="ir-method">
    <summary>Методология рейтингов <ChevronRight size={16} aria-hidden/></summary>
    <p className="ir-method-intro">Радар следит за открытыми ИИ-инструментами для дизайна на GitHub. Звёзды показывают, какие проекты привлекли внимание. Сколько людей пользуются инструментом, по звёздам узнать нельзя.</p>
    <Rule title="Лидеры роста" example={<>Утром у open-design было 113 154 звезды, на следующее утро — 113 314. За сутки проект прибавил <b>160 звёзд</b>.</>}>
      <p>Здесь видно, какие проекты набрали больше всего звёзд за сутки, 7 или 30 дней. Из числа звёзд в конце периода вычитаем число в начале. При равной прибавке выигрывает проект с большим числом звёзд.</p>
    </Rule>
    <Rule title="Всплески интереса" example={<>Обычно CanvasAnvil набирал 32 звезды за неделю. За последние 7 дней он получил 302. Делим 302 на 32 и получаем <b>×9,44</b>. У op-studio прибавка больше (+340), но рост относительно его обычной недели меньше (×2,97). Поэтому CanvasAnvil выше.</>}>
      <p>Здесь видно, насколько быстрее обычного проект набирает звёзды. Делим прибавку за последние 7 дней на обычную недельную прибавку проекта. Для всплеска нужно набрать хотя бы 20 звёзд и как минимум вдвое превысить обычный результат.</p>
      <p>За ориентир берём восемь предыдущих полных недель. Располагаем прибавки от меньшей к большей и берём среднее между четвёртой и пятой. Это медиана, на графике её показывает пунктир. Недели с нулём учитываем. Если медиана не выше нуля или недель меньше восьми, множитель не считаем.</p>
      <p>Выше проект с большим множителем. При равенстве сравниваем прибавку в звёздах.</p>
    </Rule>
    <Rule title="Ранние сигналы" example={<>У figma-mcp-compact за шесть полных недель не появилось ни одной звезды. За следующую неделю проект получил <b>+27</b>. Все звёзды пришлись на один день. Радар заметил старт, а сохранится ли интерес, покажут следующие замеры.</>}>
      <p>Здесь видны первые успехи небольших проектов. В начале недели у проекта должно быть меньше 100 звёзд. За неделю он должен прибавить хотя бы 5 и превысить свой лучший результат за восемь предыдущих недель.</p>
      <p>У молодых проектов сравниваем все доступные полные недели, максимум восемь. Если их ещё нет, достаточно первой прибавки. Проектам до семи дней считаем рост с даты создания и проверяем, что у них всё ещё меньше 100 звёзд.</p>
      <p>Сначала сравниваем прибавку, затем общее число звёзд. Проекты из «Всплесков интереса» здесь не повторяются.</p>
    </Rule>
    {candidates && <Rule title="Как читать пометку «Кандидат»" example={<>У presentation-ai обычный недельный прирост составляет 4,5 звезды. За неделю проект прибавил 9. Это ровно <b>×2</b>, но для всплеска нужны хотя бы 20 новых звёзд.</>}>
      <p>Сначала идут проекты, которые прошли отбор. Если их меньше десяти, оставшиеся места занимают кандидаты. Они пока не прошли порог.</p>
      <p>Во «Всплесках» это проекты с ростом выше медианы. В «Ранних сигналах» — небольшие проекты, которые побили рекорд или получили первые звёзды, но набрали меньше пяти за неделю. Если подходящих проектов мало, список будет короче десяти.</p>
    </Rule>}
    <Rule title="Откуда берутся данные" example={<>Прирост open-design за сутки <b>+160</b> известен по двум замерам. Прирост за 7 дней <b>+877 ≈</b> рассчитан по архиву GitHub.</>}>
      <p>Радар сверяет число звёзд каждое утро. Если люди сняли звёзды, это уменьшит прирост. За сутки сравниваем только реальные замеры.</p>
      <p>При первом наблюдении радар загружает историю звёзд, которые остались у проекта на этот день. Знак ≈ отмечает оценку по архиву. Если период нельзя восстановить, в таблице будет прочерк.</p>
    </Rule>
    <Rule title="Масштаб проекта" example={<>У CanvasAnvil <b>1 240 звёзд</b>. Поэтому он относится к крупным проектам, сколько бы форков у него ни было.</>}>
      <p>Масштаб зависит от общего числа звёзд. До 10 — маленький проект, от 10 до 99 — средний, от 100 до 999 — заметный, от 1 000 — крупный.</p>
      <p>Форк — это отдельная копия проекта на GitHub. Число форков не влияет на место в рейтинге и на масштаб.</p>
    </Rule>
    <p>Примеры взяты из замера 24 декабря 2026 года. В разделе «Все проекты» виден весь каталог. В рейтингах участвуют только инструменты для дизайна. Когда выбираете тему, радар заново определяет лидеров внутри неё.</p>
  </details>
}

function Popover({ label, title, children }: {
  label: string; title: string; children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = () => { setOpen(false); anchor.current?.focus({preventScroll:true}) }
  useLayoutEffect(() => {
    if (!open) return
    function dismiss(e: Event) {
      if (e.target instanceof Node && !box.current?.contains(e.target) && !anchor.current?.contains(e.target)) setOpen(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close() }
    }
    function place() {
      const el = box.current, rect = anchor.current?.getBoundingClientRect()
      if (!el || !rect) return
      const x = rect.left + rect.width/2 - el.offsetWidth/2
      const y = rect.bottom + 8 + el.offsetHeight > innerHeight && rect.top > el.offsetHeight + 10
        ? rect.top - el.offsetHeight - 8 : rect.bottom + 8
      el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, x)) + 'px'
      el.style.top = Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8)) + 'px'
    }
    place()
    const resize = new ResizeObserver(place)
    if (box.current) resize.observe(box.current)
    window.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('focusin', dismiss, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      resize.disconnect()
      window.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('focusin', dismiss, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])
  return <div className="ir-guide">
    <button type="button" ref={anchor} aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={()=>setOpen(!open)}><CircleHelp size={15}/></button>
    {open && <div className="ir-popup" ref={box} id={id} role="dialog" aria-label={title}>
      <div className="ir-flex"><strong>{title}</strong><button type="button" onClick={close} aria-label="Закрыть подсказку"><X size={15}/></button></div>
      {children}
    </div>}
  </div>
}

function SizeGuide({limits}: {limits:Meta['limits']}) {
  const bands = limits?.medium == null || limits.popular == null || limits.large == null ? [] : [
    {name:sizes.small, from:0, to:limits.medium},
    {name:sizes.medium, from:limits.medium, to:limits.popular},
    {name:sizes.popular, from:limits.popular, to:limits.large},
    {name:sizes.large, from:limits.large, to:null},
  ]
  return <Popover label="Как определяется масштаб" title="Масштаб проекта">
    {bands.length ? <>
      Масштаб зависит от общего числа звёзд на GitHub. Смена периода и число форков на него не влияют.
      <dl>{bands.filter(b=>b.to==null || b.to>b.from).map(b=>
        <div key={b.name}><dt>{b.name}</dt><dd>{b.to==null?'от '+fmt(b.from):
          b.to===b.from+1?fmt(b.from):fmt(b.from)+'–'+fmt(b.to-1)} ★</dd></div>)}</dl>
    </> : 'Границы масштаба недоступны.'}
  </Popover>
}

function factor(value:number|null) {
  return value==null ? '—' : '×'+value.toLocaleString('ru-RU',{maximumFractionDigits:2})
}

function ageText(n:number) {
  const unit = n%100>=11 && n%100<=14 ? 'дней' : n%10===1 ? 'день' : n%10>=2 && n%10<=4 ? 'дня' : 'дней'
  return fmt(n)+' '+unit
}

function WeeklyChart({item, date}:{item:Item; date:string}){
  const values=item.interest?.weeks
  const normal=item.interest?.normal
  if(!values || normal==null || values.length!==9) return null
  const max=Math.max(...values,1), min=Math.min(0,...values)
  const percent=(x:number)=>100*(x-min)/(max-min)
  return <tr className="ir-expanded"><td colSpan={7}>
    <figure className="ir-chart">
      <figcaption>Прирост звёзд по неделям</figcaption>
      <div className="ir-plot">
        <i className="ir-base" style={{bottom:percent(0)+'%'}}/>
        <i className="ir-median" style={{bottom:percent(normal)+'%'}} aria-hidden="true"/>
        {values.map((v,i)=>{
          const day=new Date(Date.parse(date+'T00:00:00Z')-86400000*(1+(8-i)*7))
          const label=day.toLocaleDateString('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).replace('.','')
          return <div key={i} className="ir-week" aria-label={'Неделя по '+label+', '+signed(v)+' звёзд'}>
            <b style={{bottom:percent(Math.max(0,v))+'%'}}>{signed(v)}</b>
            <i style={{height:100*Math.abs(v)/(max-min)+'%',bottom:percent(Math.min(0,v))+'%'}}/>
            <span>{label}</span>
          </div>
        })}
      </div>
    </figure>
  </td></tr>
}

function InterestNote({item}:{item:Item}){
  const point=item.interest
  if(!point)return null
  return <p className="ir-first">
    {point.duration<7 && <>С момента создания прошло {ageText(point.duration)}. </>}
    {point.peak==null?'Предыдущей полной недели пока нет.':'Предыдущий недельный максимум — '+signed(point.peak)+' ★.'}
    {point.single_day && ' Вся прибавка пришлась на '+new Date(point.single_day+'T00:00:00Z').toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'})+'.'}
  </p>
}

function ProjectLink({ href, label, children, repo = false }: {
  href: string; label: string; children: ReactNode; repo?: boolean
}) {
  const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready')
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (state === 'manual') input.current?.select()
    if (state !== 'copied') return
    const timer = window.setTimeout(() => setState('ready'), 2000)
    return () => window.clearTimeout(timer)
  }, [state])
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(href)
      setState('copied')
    } catch {
      // Browser policies can block clipboard access even on localhost.
      setState('manual')
      input.current?.select()
    }
  }
  return <div className={'ir-resource' + (repo ? ' ir-resource-repo' : '')}>
    <a className={repo ? 'ir-repo' : 'ir-story'} href={href} {...external}>{children}</a>
    <button type="button" className="ir-copy" aria-label={'Скопировать ссылку · ' + label}
      title={state === 'copied' ? 'Ссылка скопирована' : 'Скопировать ссылку'} onClick={copyLink}>
      {state === 'copied' ? <Check size={16} className="ir-green" /> : <Copy size={15} />}
    </button>
    {state === 'copied' && <small role="status">Ссылка скопирована</small>}
    {state === 'manual' && <label>Скопируйте адрес и откройте его в своём браузере
      <input ref={input} readOnly value={href} onFocus={e => e.target.select()} onClick={e => e.currentTarget.select()} />
    </label>}
  </div>
}

// The table can start far below the toolbar. Limit the card to the part of
// the viewport that is actually visible, including while the page scrolls.
function useCardViewport(){
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const card=ref.current
    const layout=card?.parentElement
    if (!card || !layout) return
    const sheet=layout.querySelector('.ir-sheet')
    const bar=document.querySelector('.app-workspace .context-bar')
    const desktop=window.matchMedia('(min-width: 1151px)')
    const fit=()=>{
      if(!desktop.matches) return
      const inset=Math.ceil(bar?.getBoundingClientRect().bottom ?? 0)+12
      const bounds=sheet?.getBoundingClientRect() ?? layout.getBoundingClientRect()
      const top=Math.max(inset,Math.ceil(bounds.top))
      // Keep the card below the toolbar while there are table rows to read.
      // When the last rows leave the screen, let the whole panel leave with them.
      const room=Math.max(150,window.innerHeight-top-14)
      const height=Math.min(room,Math.max(360,Math.floor(bounds.bottom)-top-1))
      card.style.setProperty('--ir-top',inset+'px')
      card.style.setProperty('--ir-height',height+'px')
    }
    fit()
    const observer=new ResizeObserver(fit)
    if(bar) observer.observe(bar)
    if(sheet) observer.observe(sheet)
    if(layout.parentElement) observer.observe(layout.parentElement)
    window.addEventListener('resize',fit)
    window.addEventListener('scroll',fit,{passive:true})
    return ()=>{
      observer.disconnect()
      window.removeEventListener('resize',fit)
      window.removeEventListener('scroll',fit)
    }
  },[])
  return ref
}

function Project({ item, meta, period, mode, close }: { item: Item; meta: Meta; period: Period; mode:Mode; close: () => void }) {
  const card=useCardViewport()
  const repo = safeLink(item.url)
  const isYouTube = (link: string) => /^https:\/\/(?:(?:www\.)?youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[\w-]{11}(?:[?&].*)?$/.test(link)
  const direct = new Map<string, Item['publications'][number]>()
  for (const post of item.publications) {
    const url = safeLink(post.url)
    if (post.kind === 'project' && url && url !== repo && !direct.has(url)) direct.set(url, { ...post, url })
  }
  const watch = [...direct.keys()].find(isYouTube) ?? safeLink(item.watchVideo ?? undefined)
  const materials = [...direct.values()].filter(post => !isYouTube(post.url))
  if (watch && isYouTube(watch)) {
    const title=direct.get(watch)?.title?.trim()
    materials.unshift({url:watch,title:title && !/^((смотреть на )?youtube|видео|https?:\/\/.*)$/i.test(title) ? title : 'Видео о проекте',source:'YouTube',format:'Видео',kind:'project'})
  }
  return <aside aria-label="Карточка проекта" tabIndex={0} ref={card}>
    <div className="ir-flex"><h3>{item.repo.split('/').pop()}</h3>
      <button type="button" aria-label="Закрыть карточку" onClick={close}><X size={18} /></button></div>
    <div className="ir-metrics"><Star size={16} fill="currentColor"/><strong>{fmt(item.stars)}</strong>
      {item.interest ? <span className="ir-green">{signed(item.interest.now)}{mode==='spikes' && ' · '+factor(item.interest.B)}</span> : change(item,period)}
    </div>
    {item.provisional && item.interest && item.target != null && <p className="ir-first"><strong>Кандидат.</strong> {mode==='spikes'
      ? 'Для всплеска'
      : 'Для раннего сигнала'} нужно набрать за неделю хотя бы {fmt(item.target)} ★. Пока {signed(item.interest.now)} ★.</p>}
    {mode==='early' && <InterestNote item={item}/>}
    {item.measured !== meta.as_of && <small>Последний замер {item.measured.split('-').reverse().join('.')}</small>}
    <p>{item.summaryRu || item.text}</p>
    {item.benefit && <><h4>Польза для УД</h4><p>{item.benefit}</p></>}
    {materials.length > 0 && <section aria-label="Материалы проекта">
      <h4 className="ir-links">Материалы проекта</h4>
      {materials.slice(0,3).map(post => {
        const logo = meta.logos[post.source.split(' · ')[0]] ?? (post.source === 'YouTube' ? meta.logos['YouTube Shorts'] : undefined)
        const Icon = post.format === 'Видео' ? Film : post.format === 'Пример' ? PanelsTopLeft : BookOpen
        return <ProjectLink key={post.url} href={post.url} label={post.title}>
          {/^data:image\/(png|x-icon|webp);base64,/.test(logo)
            ? <img alt="" src={logo} width={22} height={22} />
            : <Icon aria-hidden="true" size={18} className="ir-material-icon" />}
          <span>{post.title}<small>{post.source === 'YouTube' ? 'YouTube' : post.format+' · '+post.source}</small></span>
          <ArrowUpRight size={14} /></ProjectLink>
      })}
    </section>}
    {repo && <ProjectLink repo key={repo} href={repo} label="GitHub">Открыть на GitHub ↗</ProjectLink>}
  </aside>
}

function Results({ meta, mode, stats, path, period, tab, page, sort, toggleSort, move, seeAll }:
  { meta: Meta; mode: Mode; stats: Stats; path: string; period: Period; tab: Tab; page: number; sort: string
    toggleSort: (key: string) => void; move: (page: number) => void; seeAll: () => void }) {
  const [data, setData] = useState<Page>()
  const [failed, setFailed] = useState(false)
  const [index, select] = useState(() => tab !== 'top' || mode === 'spikes' || window.matchMedia('(max-width: 1150px)').matches ? -1 : 0)
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 1150px)')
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
  // Rankings come ordered by the API. Reverse only those ten, retaining place.
  const items = top && sort === '-rank' ? [...data.items].reverse() : data.items
  const selected = items[index]
  const pages = Math.ceil(data.total / pageSize)
  const spikes=top && mode==='spikes', early=top && mode==='early'
  const maximum = Math.max(1, ...data.items.map(item => item.windows[period].change ?? 0))
  const column = (key: string, label: string) => {
    const active = sort.replace(/^-/, '') === key
    const direction = active ? (sort.startsWith('-') ? 'ascending' : 'descending') : 'none'
    return <th scope="col" aria-sort={direction} data-column={key}>
      <div className="ir-heading">
        <button type="button" className="ir-sort" onClick={() => toggleSort(key)}>
          {key === 'stars' && <Star size={14} className="ir-star" fill="currentColor" aria-hidden/>}
          {key === 'forks' && <GitFork size={14} aria-hidden/>}
          {label}<SortMark direction={direction}/>
        </button>
        {key === 'scale' && <SizeGuide limits={meta.limits}/>}
      </div>
    </th>
  }
  if (!data.items.length) return <div className="ir-empty" role="status">
    <ChartNoAxesCombined size={25}/>
    <h3>{!top ? 'Проектов не найдено' : !stats.eligible ? 'Пока нет проектов для рейтинга'
      : spikes ? data.compared ? 'За неделю всплесков нет' : 'Пока нет базы для сравнения'
      : early ? 'За неделю ранних сигналов нет' : stats.compared ? 'Пока нет проектов с ростом' : 'Пока мало замеров'}</h3>
    <p>{!top ? 'Попробуйте другое название или имя автора.' : spikes && !data.compared ?
      'Для расчёта нужна неделя роста и восемь полных недель с положительной медианой перед ней.' :
      'Другие инструменты можно посмотреть в общем списке.'}</p>
    {top && <button className="ir-green" type="button" onClick={seeAll}>Открыть проекты →</button>}
  </div>
  return <div className={'ir-layout' + (selected ? ' ir-show' : '')}>
    <div className="ir-sheet"><div className="ir-scroll">
      <table className={top ? 'ir-top ir-'+mode : 'ir-projects'}>
        <thead><tr>{column('repo', 'Проект')}{top && column('rank',early?'За 7 дней':'Прирост')}
          {spikes && <>{column('now','За 7 дней')}{column('normal','Медиана')}</>}
          {column('stars',spikes || early ? 'Всего':'Звёзды')}{early ? column('age','Возраст проекта') : column('forks','Форки')}
          {!top && <>{column('d1',names.d1)}{column('d7',names.d7)}{column('d30',names.d30)}</>}
          {column('scale','Масштаб')}</tr></thead>
        <tbody>{items.map((item,i) => {
          const [owner,name] = item.repo.split('/')
          const point=item.interest
          const gain=point?.now ?? item.windows[period].change
          return <Fragment key={item.id}><tr data-id={item.id} className={selected?.id === item.id ? 'ir-selected' : ''}
            onClick={event=>{trigger.current=event.currentTarget.querySelector('.ir-project'); select(i===index ? -1 : i)}}>
            <td><div className="ir-identity">
              <button type="button" className="ir-project" title={item.repo} aria-expanded={selected?.id===item.id}>
                {top && item.place!=null && <Place rank={item.place} provisional={item.provisional}/>}
                <span className="ir-name">{name}<small>{owner}</small></span>
              </button>
              {!spikes && !early && item.steady && item.previous!=null && item.windows.d7.change!=null && <GrowthBadge project={item}/>}
            </div></td>
            {top && <td><div className="ir-gain">
              <span className="ir-green">{spikes ? factor(point?.B ?? null) : signed(gain)}{!point && estimate(item,period)}</span>
              {!spikes && !early && gain!=null && gain>0 && <i aria-hidden style={{ width: Math.max(3,68*gain/maximum) }}/>}
            </div>{item.provisional && <small className="ir-provisional" title="Проект пока не прошёл порог рейтинга">Кандидат</small>}</td>}
            {spikes && <><td className="ir-green">{signed(gain)}</td><td>{signed(point?.normal ?? null)}</td></>}
            <td>{fmt(item.stars)}</td><td>{early && point ? ageText(point.age) : fmt(item.forks)}</td>
            {!top && <><td>{change(item,'d1')}</td><td>{change(item,'d7')}</td><td>{change(item,'d30')}</td></>}
            <td className="ir-size">{sizes[item.scale ?? ''] ?? '—'}</td>
          </tr>
          {spikes && selected?.id===item.id && <WeeklyChart item={item} date={data.as_of}/>}
          </Fragment>
        })}</tbody>
      </table>
    </div>
    {!top && <div className="ir-pages">
      <span>{fmt((page-1)*pageSize+1)}–{fmt((page-1)*pageSize+items.length)} из {fmt(data.total)}</span>
      {pages>1 && <>
        <button type="button" disabled={page===1} aria-label="Первая страница" onClick={()=>move(1)}><ChevronsLeft size={16}/></button>
        <button type="button" disabled={page===1} aria-label="Назад" onClick={()=>move(page-1)}><ChevronLeft size={16}/></button>
        <label><input aria-label="Номер страницы" inputMode="numeric" defaultValue={page}
          onFocus={e=>e.target.select()} onBlur={e=>{
            const value=Number(e.target.value)
            if(Number.isInteger(value) && value>=1 && value<=pages) move(value)
            else e.target.value=String(page)
          }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/> из {pages}</label>
        <button type="button" disabled={page===pages} aria-label="Дальше" onClick={()=>move(page+1)}><ChevronRight size={16}/></button>
        <button type="button" disabled={page===pages} aria-label="Последняя страница" onClick={()=>move(pages)}><ChevronsRight size={16}/></button>
      </>}
    </div>}</div>
    {selected && <>
      <button className="ir-scrim" type="button" aria-label="К списку" onClick={close}/>
      <Project key={selected.id} item={selected} meta={meta} period={period} mode={top?mode:'absolute'} close={close}/>
    </>}
  </div>
}

const nextQuoteKey='funban.radar.nextQuote'
function firstQuote(count:number) {
  if (count < 2) return 0
  try {
    const next=Number(sessionStorage.getItem(nextQuoteKey))
    return Number.isInteger(next) && next>=0 && next<count ? next : 0
  } catch { return 0 }
}

type CatalogData = { meta: Meta; topics: Topic[] }
function Catalog({meta,topics}:CatalogData) {
  const [tab,setTab]=useState<Tab>('top')
  const [mode,setMode]=useState<Mode>('absolute')
  const [period,setPeriod]=useState<Period>('d1')
  const [sort,setSort]=useState('')
  const [topic,filter]=useState<Topic>()
  const [page,move]=useState(1)
  const [topicSort,orderTopics]=useState<'count'|'name'>('count')
  const [search,setSearch]=useState(false)
  const [text,setText]=useState('')
  const [query,submit]=useState('')
  const quotes=[...new Set([...meta.items,...(meta.archive ?? [])].map(x=>x.textRu?.trim()).filter((text):text is string=>!!text))]
  const [quote,pick]=useState(()=>firstQuote(quotes.length))
  const entry=quotes[quote]
  useEffect(()=>{
    if (quotes.length<2) return
    try {
      sessionStorage.setItem(nextQuoteKey,String((quote+1)%quotes.length))
    } catch { /* The button still works when tab storage is disabled. */ }
  },[quote,quotes.length])
  const special=mode!=='absolute' && tab==='top'
  const stats=(topic?.periods ?? meta.periods)[period]
  const ordered=[...topics].sort((a,b)=>(topicSort==='count' && b.count-a.count) || a.name.localeCompare(b.name,'ru'))
  const params=new URLSearchParams()
  if(tab==='top') {
    params.set('period',special?mode:period)
    if(special && meta.interestCandidates) params.set('candidates','1')
  }
  else {
    params.set('size',String(pageSize))
    params.set('page',String(page))
    if(query) params.set('q',query)
  }
  if(topic) params.set('topic',topic.id)
  if(sort && sort!=='rank' && sort!=='-rank') params.set('sort',sort)
  const path=tab+'?'+params.toString()
  const metric=sort.replace(/^-/,'')
  const cardPeriod=metric==='d7' || metric==='d30' ? metric : 'd1'
  const resetSearch=()=>{setSearch(false); setText(''); submit(''); move(1)}
  const go=(next:Tab,scope?:Topic)=>{
    setTab(next); setSort(''); filter(scope); resetSearch()
    if(next==='top') setMode('absolute')
  }
  const toggleSort=(key:string)=>{
    setSort(sort===key || (key==='repo' && sort!=='-repo') ? '-'+key : key)
    move(1)
  }
  useEffect(()=>{
    if(!search || query===text.trim()) return
    const timer=window.setTimeout(()=>{submit(text.trim()); move(1)},280)
    return ()=>clearTimeout(timer)
  },[search,text,query])
  return <div className="ir-catalog">
    <div className="ir-flex"><h2>{meta.title}</h2>
      {release && <small className="ir-version">{release}</small>}
      <time dateTime={meta.as_of}>{meta.as_of.split('-').reverse().join('.')}</time>
    </div>
    {entry && <div className="ir-reply">
      {quotes.length>1 ? <button type="button" aria-label="Другой комментарий" title="Другой комментарий"
        onClick={()=>pick((quote+1)%quotes.length)}><Dices size={18}/></button> : null}
      <span lang="ru" aria-live="polite">{entry}</span>
    </div>}
    <div className="ir-tabs">{(Object.keys(tabNames) as Tab[]).map(k=>
      <button type="button" key={k} data-tab={k} aria-pressed={k===tab}
        onClick={()=>{if(tab!==k)go(k,k==='topics'?undefined:topic)}}>
        {topic && k==='top' ? 'Топ-10 темы' : topic && k==='projects' ? 'Проекты темы' : tabNames[k]}
      </button>)}</div>
    {topic && <div className="ir-scope">
      <button type="button" onClick={()=>go('topics')}><ChevronLeft size={15}/>Темы</button><strong>{topic.name}</strong>
      <button type="button" onClick={()=>go(tab)} aria-label="Снять фильтр по теме"><X size={15}/></button>
    </div>}
    {tab==='top' && <div className="ir-tools">
      <div className="ir-modes">
        <div className="ir-ratings" role="group" aria-label="Рейтинг">
          {(Object.keys(modes) as Mode[]).map(k=>
            <button key={k} type="button" data-mode={k} aria-pressed={mode===k}
              onClick={()=>{if (k!==mode) {setMode(k); setSort('')}}}>
              <RatingMark mode={k}/>{modes[k]}
            </button>)}
        </div>
        <Popover label="Как считается рейтинг" title={modes[mode]}>
          <RankingHelp mode={mode} period={period} candidates={!!meta.interestCandidates}/>
        </Popover>
      </div>
      {!special && <div className="ir-periods"><div>{(Object.keys(names) as Period[]).map(k=>
        <button type="button" key={k} data-period={k} aria-pressed={period===k}
          onClick={()=>{setPeriod(k);setSort('')}}>{names[k]}</button>)}</div></div>}
    </div>}
    {tab==='projects' && <div className="ir-tools ir-find">
      <span>{projectCount(topic?.count ?? meta.total)}</span>
      {search ? <div className="ir-search"><Search size={16}/>
        <input autoFocus type="search" aria-label="Проект или автор" placeholder="Проект или автор" maxLength={150}
          value={text} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Escape') resetSearch()}}/>
        <button type="button" aria-label="Закрыть поиск" onClick={resetSearch}><X size={16}/></button>
      </div> : <button type="button" aria-label="Найти проект" onClick={()=>setSearch(true)}><Search size={17}/></button>}
    </div>}
    {tab==='topics' ? <>
      <div className="ir-periods"><div>
        <button type="button" aria-pressed={topicSort==='count'} onClick={()=>orderTopics('count')}>По числу проектов</button>
        <button type="button" aria-pressed={topicSort==='name'} onClick={()=>orderTopics('name')}>По алфавиту</button>
      </div>
      </div>
      <div className="ir-topics">{ordered.map(t=>{
        const Icon=icons[t.id] ?? Blocks
        return <button type="button" key={t.id} data-topic={t.id} onClick={()=>go('projects',t)}>
          <span className="ir-flex"><Icon/><ArrowUpRight size={16}/></span>{t.name}<small>{projectCount(t.count)}</small>
        </button>
      })}</div></> :
      params.toString().length>256 ? <div className="ir-empty" role="status">Сократите запрос.</div> :
      <Results mode={mode} key={path+(sort==='-rank'?'#reverse':'')} path={path} tab={tab} sort={sort} page={page} move={n=>{if(n!==page) {
        move(n); document.querySelector('.ir-tabs')?.scrollIntoView({block:'nearest'})
      }}} meta={meta} stats={stats} period={tab==='top'?period:cardPeriod}
        toggleSort={toggleSort} seeAll={()=>go('projects',topic)} />}
    <Methodology candidates={!!meta.interestCandidates}/>
  </div>
}

export function IdeasRadar() {
  const [data, setData] = useState<CatalogData>()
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
