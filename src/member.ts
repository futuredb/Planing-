import type { DragEvent } from 'react'
import type { Member } from './types'
import { beginDetach, markDropConsumed } from './detach'

const MEMBER_MIME = 'text/x-member'
const MEMBER_FROM = 'text/x-member-from'

export const DEFAULT_AVATARS: Record<string, string> = {
  m1: '/avatars/m1.png?v=2',
  m2: '/avatars/m2.png?v=2',
  m3: '/avatars/m3.png?v=2',
  m4: '/avatars/m4.png?v=2',
  m5: '/avatars/m5.png?v=2',
}

export function memberAvatar(member: Member) {
  return member.avatar || DEFAULT_AVATARS[member.id] || DEFAULT_AVATARS.m1
}

function setMemberDragImage(event: DragEvent<HTMLElement>) {
  const source = event.currentTarget
  const bounds = source.getBoundingClientRect()
  // Keep the snapshot independent of the toolbar and the popover that hides during a drag.
  const preview = source.cloneNode(true) as HTMLElement
  preview.classList.add('member-drag-preview')
  preview.inert = true
  preview.setAttribute('aria-hidden', 'true')
  preview.style.left = `${bounds.left}px`
  preview.style.top = `${bounds.top}px`
  preview.style.maxWidth = `${bounds.width}px`
  preview.style.height = `${bounds.height}px`
  document.body.append(preview)
  const { width, height } = preview.getBoundingClientRect()
  event.dataTransfer.setDragImage(preview,
    Math.max(0, Math.min(width - 1, event.clientX - bounds.left)),
    Math.max(0, Math.min(height - 1, event.clientY - bounds.top)),
  )
  requestAnimationFrame(() => preview.remove())
}

export function startMemberDrag(event: DragEvent<HTMLElement>, memberId: string | null, fromItemId?: string) {
  event.dataTransfer.setData(MEMBER_MIME, memberId ?? '')
  event.dataTransfer.setData('text/plain', `member:${memberId ?? ''}`)
  if (fromItemId) {
    event.dataTransfer.setData(MEMBER_FROM, fromItemId)
    beginDetach({ kind: 'member', itemId: fromItemId })
  }
  event.dataTransfer.effectAllowed = 'copyMove'
  setMemberDragImage(event)
  document.documentElement.classList.add('item-drag-active')
}

export function endMemberDrag() {
  document.documentElement.classList.remove('item-drag-active')
  document.querySelectorAll('.item-drop-over').forEach((element) => {
    element.classList.remove('item-drop-over')
  })
}

export function readMemberFromItem(event: DragEvent) {
  return event.dataTransfer.getData(MEMBER_FROM) || null
}

export function readMemberDrop(event: DragEvent) {
  const typed = event.dataTransfer.getData(MEMBER_MIME)
  if (event.dataTransfer.types.includes(MEMBER_MIME)) return typed || null
  const plain = event.dataTransfer.getData('text/plain')
  if (plain.startsWith('member:') && plain.length > 7) return plain.slice(7)
  return undefined
}

export function memberDropBind(
  onAssign: (memberId: string | null, fromItemId?: string | null) => void,
) {
  function isMemberDrag(event: DragEvent) {
    return Array.from(event.dataTransfer.types).includes(MEMBER_MIME)
  }

  return {
    onDragEnter: (event: DragEvent) => {
      if (!isMemberDrag(event)) return
      event.currentTarget.classList.add('item-drop-over')
    },
    onDragOver: (event: DragEvent) => {
      if (!isMemberDrag(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (event: DragEvent) => {
      const next = event.relatedTarget
      if (next instanceof Node && event.currentTarget.contains(next)) return
      event.currentTarget.classList.remove('item-drop-over')
    },
    onDrop: (event: DragEvent) => {
      const memberId = readMemberDrop(event)
      if (memberId === undefined) return
      event.preventDefault()
      event.stopPropagation()
      endMemberDrag()
      markDropConsumed()
      onAssign(memberId, readMemberFromItem(event) || null)
    },
  }
}
