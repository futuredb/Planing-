import type { Item } from '../types'
import { Icon } from '../ui/Icon'
import './inbox-cards.css'

export function InboxFileCount({ item }: { item: Item }) {
  if (!item.attachments.length) return null
  return <span className="inbox-file-count" aria-label={`Вложений: ${item.attachments.length}`}>
    <Icon name="attachment" size={14} />{item.attachments.length}
  </span>
}
