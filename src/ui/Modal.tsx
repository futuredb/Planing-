import { useLayoutEffect, useRef, type ComponentPropsWithoutRef, type ReactNode, type RefObject } from 'react'
import { Icon } from './Icon'
import { useNotificationDialog } from './notification-context'
import './modal.css'

type ModalProps = ComponentPropsWithoutRef<'dialog'> & {
  ref?: RefObject<HTMLDialogElement | null>
  openOnMount?: boolean
  onBackdrop?: () => void
  fitVisualViewport?: boolean
}

export function Modal({ ref, openOnMount, onBackdrop, fitVisualViewport, className = '', ...props }: ModalProps) {
  const internalRef = useRef<HTMLDialogElement>(null)
  const dialog = ref ?? internalRef
  const updateNotificationDialog = useNotificationDialog()

  // A native modal makes everything outside it inert, including the notification region.
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const update = () => updateNotificationDialog(element, element.matches(':modal'))
    const observer = new MutationObserver(update)
    observer.observe(element, { attributeFilter: ['open'] })
    update()
    return () => {
      observer.disconnect()
      updateNotificationDialog(element, false)
    }
  }, [dialog, updateNotificationDialog])

  useLayoutEffect(() => {
    if (openOnMount && !dialog.current?.open) dialog.current?.showModal()
  }, [dialog, openOnMount])

  useLayoutEffect(() => {
    const element = dialog.current
    const viewport = window.visualViewport
    if (!fitVisualViewport || !element || !viewport) return
    const reset = () => {
      element.style.removeProperty('--nav-drawer-height')
      element.style.removeProperty('--nav-drawer-bottom')
    }
    const resize = () => {
      if (viewport.scale !== 1) return
      const bottom = document.documentElement.clientHeight - viewport.height - viewport.offsetTop
      if (bottom < 1 && viewport.offsetTop < 1) {
        reset()
        return
      }
      element.style.setProperty('--nav-drawer-height', `${viewport.height}px`)
      element.style.setProperty('--nav-drawer-bottom', `${Math.max(0, bottom)}px`)
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
      reset()
    }
  }, [dialog, fitVisualViewport])

  return <dialog {...props} ref={dialog} className={`modal ${className}`} onClick={event => {
    props.onClick?.(event)
    if (!onBackdrop || event.defaultPrevented || event.target !== event.currentTarget) return
    const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) onBackdrop()
  }} />
}

export function NavDrawerHeader({ heading, back, closeLabel, onClose, className = '' }: {
  heading: ReactNode
  back?: ReactNode
  closeLabel: string
  onClose: () => void
  className?: string
}) {
  return <header className={`mobile-nav-drawer-head ${className}`.trim()}>
    {back}
    {heading}
    <button type="button" className="nav-drawer-close icon-button" aria-label={closeLabel} onClick={onClose}>
      <Icon name="close" size={18} />
    </button>
  </header>
}
