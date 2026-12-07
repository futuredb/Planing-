import { createContext, useContext } from 'react'

export type NotificationTone = 'error' | 'warning' | 'success' | 'info'
export type Notify = (message: string, tone?: NotificationTone) => void

export const NotificationRegion = createContext<HTMLDivElement | null>(null)
export const NotificationDialog = createContext<(dialog: HTMLDialogElement, open: boolean) => void>(() => {})
export const NotifyContext = createContext<Notify>(() => {})

export function useNotify() {
  return useContext(NotifyContext)
}

export function useNotificationDialog() {
  return useContext(NotificationDialog)
}
