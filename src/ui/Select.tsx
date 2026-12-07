import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

export type SelectOption = {
  value: string
  label: string
  icon?: IconName
  visual?: ReactNode
  disabled?: boolean
}

export function Select({
  value,
  options,
  onValueChange,
  ariaLabel,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  disabled = false,
  className = '',
  showValueTitle = false,
  visualOnly,
}: {
  value: string
  options: readonly SelectOption[]
  onValueChange: (value: string) => void
  ariaLabel: string
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  disabled?: boolean
  className?: string
  showValueTitle?: boolean
  visualOnly?: { placeholder: ReactNode }
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listboxId = useId()
  const selectedIndex = options.findIndex((option) => option.value === value)
  const firstEnabledIndex = options.findIndex((option) => !option.disabled)
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(
    selectedIndex >= 0 ? selectedIndex : firstEnabledIndex,
  )
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null
  const visual = selected?.visual ?? visualOnly?.placeholder
  const triggerLabel = visualOnly && selected ? `${ariaLabel} (${selected.label})` : ariaLabel

  useEffect(() => {
    if (!open) return
    const menu = menuRef.current
    const option = menu?.children[activeIndex] as HTMLElement | undefined
    if (!menu || !option) return
    if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight
    }
  }, [open, activeIndex])

  function openMenu() {
    if (!disabled && triggerRef.current) menuRef.current?.showPopover({ source: triggerRef.current })
  }

  function closeMenu() {
    menuRef.current?.hidePopover()
  }

  function choose(index: number) {
    const option = options[index]
    if (!option || option.disabled) return
    onValueChange(option.value)
    closeMenu()
    triggerRef.current?.focus()
  }

  function moveActive(direction: -1 | 1) {
    if (!options.length) return
    let next = activeIndex
    for (let step = 0; step < options.length; step += 1) {
      next = (next + direction + options.length) % options.length
      if (!options[next]?.disabled) {
        setActiveIndex(next)
        return
      }
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        openMenu()
        return
      }
      moveActive(event.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      if (!open) openMenu()
      const ordered = event.key === 'Home' ? options : [...options].reverse()
      const option = ordered.find((entry) => !entry.disabled)
      if (option) setActiveIndex(options.indexOf(option))
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (open) choose(activeIndex)
      else openMenu()
      return
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
      return
    }
    if (event.key === 'Tab') closeMenu()
  }

  return (
    <div
      className={`select-control${open ? ' open' : ''}${className ? ` ${className}` : ''}`}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="select-trigger"
        title={visualOnly ? selected?.label ?? ariaLabel : showValueTitle ? selected?.label : undefined}
        role="combobox"
        aria-label={triggerLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-expanded={open}
        aria-activedescendant={open && activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined}
        disabled={disabled}
        popoverTarget={listboxId}
        onKeyDown={onKeyDown}
      >
        {visual && <span className="select-visual" aria-hidden="true">{visual}</span>}
        {!visualOnly && <span className="select-value">{selected?.label ?? 'Не выбрано'}</span>}
        <Icon name="down" size={16} className="select-chevron" />
      </button>
      <div
        id={listboxId}
        ref={menuRef}
        popover="auto"
        className="select-popover"
        role="listbox"
        aria-label={ariaLabel}
        onBeforeToggle={event => {
          if (event.newState === 'open') setActiveIndex(selectedIndex >= 0 && !selected?.disabled ? selectedIndex : firstEnabledIndex)
        }}
        onToggle={event => setOpen(event.newState === 'open')}
      >
        {options.map((option, index) => {
          const isSelected = option.value === value
          return (
            <button
              key={option.value}
              id={`${listboxId}-${index}`}
              type="button"
              className="select-option"
              role="option"
              aria-selected={isSelected}
              disabled={option.disabled}
              data-active={activeIndex === index ? 'true' : undefined}
              tabIndex={-1}
              onPointerEnter={() => !option.disabled && setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              {option.icon && <Icon name={option.icon} size={16} />}
              {option.visual && <span className="select-visual" aria-hidden="true">{option.visual}</span>}
              <span>{option.label}</span>
              {isSelected ? <Icon name="check" size={16} className="menu-check" /> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
