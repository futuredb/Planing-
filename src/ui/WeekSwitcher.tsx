import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { SHORT_MONTHS, weekDateLabels } from '../dates'
import { Icon } from './Icon'
import './week-switcher.css'

const digits = [...'0123456789']

function wheel(values: string[]) {
  return { values, strip: [...values, ...values, ...values].join('\n') }
}

const digitWheel = wheel(digits)
const monthWheel = wheel(SHORT_MONTHS)
type Direction = -1 | 0 | 1

function Reel({ value, wheel, direction }: { value: string; wheel: typeof digitWheel; direction: Direction }) {
  const strip = useRef<HTMLSpanElement>(null)
  const lastValue = useRef(value)
  const count = wheel.values.length
  const target = wheel.values.indexOf(value)
  const position = (index: number) => `translateY(${-100 * index}%)`

  useLayoutEffect(() => {
    const element = strip.current!
    const previous = lastValue.current
    lastValue.current = value
    const running = element.getAnimations()[0]
    if (!direction || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      running?.cancel()
      return
    }
    if (previous === value) return

    // On a rapid click, continue from the fractional row currently visible in the drum.
    const from = running
      ? -new DOMMatrixReadOnly(getComputedStyle(element).transform).m42 / element.offsetHeight
      : wheel.values.indexOf(previous)
    running?.cancel()
    // The middle copy leaves a full revolution available in either direction.
    const start = count + ((from % count) + count) % count
    let distance = (target - start + 2 * count) % count
    if (direction < 0 && distance > 0) distance -= count
    element.animate([{ transform: position(start) }, { transform: position(start + distance) }], {
      duration: 195 + Math.abs(distance) * 9,
      easing: 'cubic-bezier(.22,.68,.25,1)',
    })
  }, [value, wheel, target, count, direction])

  return <span className="week-reel">
    <span className="week-reel-value">{value}</span>
    <span ref={strip} className="week-reel-strip" data-faces={wheel.strip}
      style={{ transform: position(count + target) }} />
  </span>
}

function RollingDate({ label, direction }: { label: string; direction: Direction }) {
  const [day, month] = label.split(' ')
  return <span className="week-date" aria-hidden="true">
    <Reel wheel={digitWheel} value={day[0]} direction={direction} /><Reel wheel={digitWheel} value={day[1]} direction={direction} />
    {' '}<Reel wheel={monthWheel} value={month} direction={direction} />
  </span>
}

export function WeekSwitcher({ weekId, liveWeek, shiftWeek, goThisWeek }: {
  weekId: string
  liveWeek: boolean
  shiftWeek: (step: -1 | 1) => void
  goThisWeek: () => void
}) {
  const [from, setFrom] = useState<string | null>(null)
  const [start, end] = weekDateLabels(weekId)
  const label = `${start} – ${end}`
  const direction = !from || from === weekId ? 0 : weekId > from ? 1 : -1

  function navigate(event: MouseEvent<HTMLButtonElement>, step?: -1 | 1) {
    setFrom(event.detail > 0 ? weekId : null)
    if (step) shiftWeek(step)
    else goThisWeek()
  }

  return <div className="week-switcher" role="group" aria-label="Выбор недели">
    <button type="button" className="icon-button" onClick={event => navigate(event, -1)} aria-label="Предыдущая неделя">
      <Icon name="left" />
    </button>
    <button type="button" className="week-range" aria-disabled={liveWeek || undefined}
      aria-label={liveWeek ? label : `${label}. Вернуться к текущей неделе`}
      title={liveWeek ? 'Текущий спринт' : 'Вернуться к текущей неделе'}
      onClick={liveWeek ? undefined : event => navigate(event)}>
      <RollingDate label={start} direction={direction} />{' – '}<RollingDate label={end} direction={direction} />
    </button>
    <button type="button" className="icon-button" onClick={event => navigate(event, 1)} aria-label="Следующая неделя">
      <Icon name="right" />
    </button>
  </div>
}
