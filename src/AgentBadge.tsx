import type { Item } from './types'
import { Icon } from './ui/Icon'

export function AgentBadge({ item }: { item: Item }) {
  if (item.createdVia !== 'agent') return null

  return (
    <span
      className="agent-badge"
      role="img"
      title="Задача создана через AI-агента"
      aria-label="Задача создана через AI-агента"
    >
      <Icon name="agent" size={12} />
    </span>
  )
}
