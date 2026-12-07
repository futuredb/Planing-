import { useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DisclosureSummary } from './DisclosureSummary'
import { Icon } from './Icon'
import { NotificationDialog, NotificationRegion, NotifyContext, type NotificationTone, type Notify } from './notification-context'
import './notifications.css'

const notificationIcons = { error: 'warning', warning: 'warning', success: 'check', info: 'info' } as const
type Notice = { id: number; message: string; tone: NotificationTone }
let nextNotice = 0

export function Notifications({ children }: { children: ReactNode }) {
  const [region, setRegion] = useState<HTMLDivElement | null>(null)
  const [dialogs, setDialogs] = useState<HTMLDialogElement[]>([])
  const [notices, setNotices] = useState<Notice[]>([])

  const updateDialog = useCallback((dialog: HTMLDialogElement, open: boolean) => {
    setDialogs(current => {
      if (current.includes(dialog) === open) return current
      return open ? [...current, dialog] : current.filter(entry => entry !== dialog)
    })
  }, [])

  const notify = useCallback<Notify>((message, tone = 'error') => {
    const notice = { id: ++nextNotice, message, tone }
    setNotices(current => [...current.filter(entry => entry.message !== message), notice].slice(-4))
  }, [])

  const dismiss = useCallback((id: number) => {
    setNotices(current => current.filter(notice => notice.id !== id))
  }, [])

  return <NotificationDialog.Provider value={updateDialog}>
    <NotifyContext.Provider value={notify}>
      <NotificationRegion.Provider value={region}>
        {children}
        {createPortal(<div className="notifications" ref={setRegion} role="region" aria-label="Уведомления" />,
          dialogs.at(-1) ?? document.body)}
        {notices.map(notice => <QueuedNotification key={notice.id} notice={notice} dismiss={dismiss} />)}
      </NotificationRegion.Provider>
    </NotifyContext.Provider>
  </NotificationDialog.Provider>
}

function QueuedNotification({ notice, dismiss }: { notice: Notice; dismiss: (id: number) => void }) {
  useEffect(() => {
    if (notice.tone !== 'success') return
    const timer = window.setTimeout(() => dismiss(notice.id), 6000)
    return () => window.clearTimeout(timer)
  }, [notice, dismiss])
  return <Notification message={notice.message} tone={notice.tone} onDismiss={() => dismiss(notice.id)} />
}

export function Notification({ message, onDismiss, action, tone = 'warning', details, detailsLabel = 'Подробности' }: {
  message: string
  onDismiss?: () => void
  action?: { label: string; run: () => void; disabled?: boolean }
  tone?: NotificationTone
  details?: ReactNode
  detailsLabel?: string
}) {
  const region = useContext(NotificationRegion)
  if (!region) return null
  return createPortal(<div className="notification" data-tone={tone}>
    <Icon name={notificationIcons[tone]} size={16} />
    <div className="notification-body">
      <span role={tone === 'error' ? 'alert' : 'status'}>{message}</span>
      {details && <details><DisclosureSummary>{detailsLabel}</DisclosureSummary>{details}</details>}
    </div>
    {action && <button type="button" className="notification-action" onClick={action.run} disabled={action.disabled}>{action.label}</button>}
    {onDismiss && <button type="button" className="icon-button" aria-label="Скрыть сообщение" onClick={onDismiss}><Icon name="close" size={16} /></button>}
  </div>, region)
}
