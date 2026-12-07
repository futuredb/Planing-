import { useId, useRef, type ComponentPropsWithoutRef, type PointerEvent } from 'react'
import { roleGlyphPaths } from './RoleGlyph'
import type { GoalIcon } from '../types'
import { Icon } from './Icon'
import './icon-sticker.css'

const stickerPaths = {
  ...roleGlyphPaths,
  funban: [
    'M44 12h80q26 0 26 26v73q0 8-6 15l-20 21q-4 5-8 0-7-7-18-7H45q-27 0-27-27V39q0-27 26-27Z',
    'M40 145h57q22 0 22 22v53q0 22-22 22H40q-22 0-22-22v-53q0-22 22-22Z',
    'M173 117h42q23 0 23 23v79q0 23-23 23h-69q-22 0-22-22v-50q0-12 8-21l25-25q7-7 16-7Z',
  ].join(' '),
  briefcase: 'M88 64V48a20 20 0 0 1 20-20h40a20 20 0 0 1 20 20v16h36a22 22 0 0 1 22 22v31c-22 12-51 18-84 20v-7h-28v7c-33-2-62-8-84-20V86a22 22 0 0 1 22-22Zm16 0h48V48a4 4 0 0 0-4-4h-40a4 4 0 0 0-4 4Zm122 67v65a22 22 0 0 1-22 22H52a22 22 0 0 1-22-22v-65c25 12 53 18 84 19v12h28v-12c31-1 59-7 84-19Z',
}

type Props = {
  icon: GoalIcon
  complete: boolean
  disabled?: boolean
  label: string
  onToggle: () => void
}

export function IconSticker({ icon, complete, disabled, label, onToggle }: Props) {
  return <StickerButton icon={icon} className="icon-sticker" disabled={disabled} aria-pressed={complete}
    aria-label={label} title={complete ? 'Снять отметку о выполнении' : 'Отметить результат выполненным'}
    onClick={onToggle} />
}

type StickerButtonProps = ComponentPropsWithoutRef<'button'> & { icon: keyof typeof stickerPaths }

const front = { '--check-visibility': 'hidden' }
const back = { '--check-visibility': 'visible' }
const turnDuration = 100
// [elapsed %, distance %] for the final half-turn, including its 75 ms landing.
const landing = [[0, 0], [25, 25], [40, 42.4], [55, 62.2], [70, 80.8], [85, 94.6], [94, 99.1], [100, 100]]

function spinTiming(stops: number[][]) {
  return {
    easing: `linear(${stops.map(([time, distance]) => `${distance / 100} ${time}%`).join(', ')})`,
    timeAt(position: number) {
      // Invert the same segments so that reversing preserves the exact angle.
      const distance = position * 100
      for (let i = 1; i < stops.length; i++) {
        const [endTime, endDistance] = stops[i]
        if (distance > endDistance) continue
        const [startTime, startDistance] = stops[i - 1]
        const fraction = (distance - startDistance) / (endDistance - startDistance)
        return (startTime + fraction * (endTime - startTime)) * turnDuration / 100
      }
      return turnDuration
    },
  }
}

const markTiming = spinTiming(landing)
const undoTiming = spinTiming(landing.map(([time, distance]) => [100 - time, 100 - distance]).reverse())
const stickerTurn: Keyframe[] = [
  { ...front, transform: 'rotateY(0deg)' },
  // Swap faces edge-on, keeping a narrow strip visible on Retina.
  { ...front, transform: 'rotateY(85deg)', offset: .5 },
  { ...back, transform: 'rotateY(-85deg)', offset: .5 },
  { ...back, transform: 'rotateY(0deg)' },
]

export function StickerButton({ icon, children, className, onClick, ...buttonProps }: StickerButtonProps) {
  const id = useId()
  const shape = `#${id}-shape`
  const rotor = useRef<HTMLSpanElement>(null)
  const animation = useRef<Animation | null>(null)
  const lamp = useRef<SVGFEPointLightElement>(null)
  const sheen = useRef<SVGRadialGradientElement>(null)
  const isBrand = icon === 'funban'

  function setLight(x: number, y: number) {
    lamp.current?.setAttribute('x', String(x))
    lamp.current?.setAttribute('y', String(y))
    sheen.current?.setAttribute('cx', String(x))
    sheen.current?.setAttribute('cy', String(y))
  }

  function follow(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === 'touch' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const box = (isBrand && rotor.current ? rotor.current : event.currentTarget).getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width))
    const y = Math.max(0, Math.min(1, (event.clientY - box.top) / box.height))
    setLight(x * 256, y * 256)
    if (isBrand) return
    event.currentTarget.style.setProperty('--tilt-x', `${(0.5 - y) * 18}deg`)
    event.currentTarget.style.setProperty('--tilt-y', `${(x - 0.5) * 18}deg`)
  }

  return <button type="button" {...buttonProps} className={`foil-button ${className}`}
    onPointerMove={follow} onPointerLeave={event => {
      setLight(76, 52)
      event.currentTarget.style.removeProperty('--tilt-x')
      event.currentTarget.style.removeProperty('--tilt-y')
    }} onClick={event => {
      onClick?.(event)
      if (isBrand || !rotor.current) return
      if (!event.detail || matchMedia('(prefers-reduced-motion: reduce)').matches) {
        animation.current?.cancel()
        return
      }
      const completing = buttonProps['aria-pressed'] !== true
      const turn = animation.current ??= new Animation(
        new KeyframeEffect(rotor.current, stickerTurn, { duration: turnDuration }), document.timeline,
      )
      const effect = turn.effect!
      const resting = turn.playState === 'idle' || turn.playState === 'finished'
      const position = resting ? Number(!completing) : effect.getComputedTiming().progress ?? Number(turn.currentTime) / turnDuration
      const timing = completing ? markTiming : undoTiming
      effect.updateTiming({ easing: timing.easing })
      turn.currentTime = timing.timeAt(position)
      // Two clicks can land before the first frame. Keep the resting face at the endpoint.
      if (turn.currentTime === (completing ? turnDuration : 0)) {
        turn.cancel()
        return
      }
      turn.playbackRate = completing ? 1 : -1
      turn.play()
    }}>
    <span ref={rotor} aria-hidden="true" className={isBrand ? 'icon-sticker-spin brand-mark' : 'icon-sticker-spin'}>
      <svg className="icon-sticker-art" data-icon={icon} viewBox="-20 -20 296 304" aria-hidden="true" focusable="false">
        <defs>
          <path id={id + '-shape'} d={stickerPaths[icon] ?? stickerPaths.briefcase} />
          <clipPath id={id + '-clip'}><use href={shape} /></clipPath>
          <linearGradient id={id + '-foil'} x1="0" y1="0" x2=".8" y2="1">
            <stop stopColor="var(--foil-pale)" /><stop offset=".23" stopColor="var(--foil-base)" />
            <stop offset=".46" stopColor="var(--foil-pearl)" /><stop offset=".63" stopColor="var(--foil-base)" />
            <stop offset=".82" stopColor="var(--foil-shadow)" /><stop offset="1" stopColor="var(--foil-pale)" />
          </linearGradient>
          <radialGradient ref={sheen} id={id + '-sheen'} gradientUnits="userSpaceOnUse" cx="76" cy="52" r="115">
            <stop stopColor="white" stopOpacity=".9" /><stop offset=".34" stopColor="var(--foil-pearl)" stopOpacity=".65" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <pattern id={id + '-grain'} width="22" height="19" patternUnits="userSpaceOnUse" patternTransform="rotate(-16)">
            <circle cx="3" cy="3" r="1.7" fill="var(--foil-ink)" opacity=".55" />
            <circle cx="12" cy="11" r="1.4" fill="white" opacity=".8" />
          </pattern>
          <filter id={id + '-relief'} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceAlpha" stdDeviation="3" />
            <feSpecularLighting surfaceScale="6" specularConstant=".9" specularExponent="18" lightingColor="white">
              <fePointLight ref={lamp} x="76" y="52" z="112" />
            </feSpecularLighting>
            <feComposite in2="SourceAlpha" operator="in" />
          </filter>
        </defs>
        <g strokeLinejoin="round" strokeLinecap="round">
          <use href={shape} fill="var(--foil-ink)" stroke="var(--foil-ink)" strokeWidth="38" transform="translate(0 8)" />
          <use href={shape} fill="var(--foil-pale)" stroke="var(--foil-pale)" strokeWidth="33" />
          <use href={shape} fill={`url(#${id}-foil)`} stroke="var(--foil-ink)" strokeWidth="8" paintOrder="stroke fill" />
        </g>
        <g clipPath={`url(#${id}-clip)`}>
          <rect width="256" height="256" fill={`url(#${id}-grain)`} />
          <rect className="icon-sticker-sheen" width="256" height="256" fill={`url(#${id}-sheen)`} />
          <path className="icon-sticker-sparks" fill="white" d="m83 50 3 12 11 3-11 3-3 12-3-12-11-3 11-3z M175 131l3 9 9 3-9 2-3 10-2-10-9-2 9-3z M108 191l2 7 7 2-7 2-2 7-2-7-7-2 7-2z" />
        </g>
        <use href={shape} className="icon-sticker-relief" filter={`url(#${id}-relief)`} />
      </svg>
      {!isBrand && <span className="icon-sticker-check"><Icon name="check" size={11} /></span>}
    </span>
    {children}
  </button>
}
