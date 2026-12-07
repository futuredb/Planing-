import { Avatar } from './Avatar'
import { DEFAULT_AVATARS } from './member'
import type { Item, Member } from './types'
import { Icon } from './ui/Icon'

export function AuthorMeta({
  item,
  members,
  actors = [],
  compact = false,
  detailed = false,
}: {
  item: Pick<Item, 'authorId' | 'createdVia'>
  members: Member[]
  actors?: { id: string; name: string }[]
  compact?: boolean
  detailed?: boolean
}) {
  const member = members.find(candidate => candidate.id === item.authorId)
  const author = member ?? actors.find(candidate => candidate.id === item.authorId)
  if (detailed) {
    const fromAgent = !author && item.createdVia === 'agent'
    const name = author?.name ?? (fromAgent ? 'Создано через агента' : 'Автор не указан')

    return (
      <span className="drawer-author" role="group" aria-label={author ? `Автор задачи: ${name}` : name}>
        <span className="drawer-author-avatar" aria-hidden="true">
          {member && (member.avatar || DEFAULT_AVATARS[member.id])
            ? <Avatar member={member} size="card" />
            : <Icon name={fromAgent ? 'agent' : 'team'} size={15} />}
        </span>
        <span>{name}</span>
      </span>
    )
  }

  if (!author) return null

  return (
    <span
      className={`author-meta${compact ? ' compact' : ''}`}
      aria-label={`Автор задачи: ${author.name}`}
    >
      Автор <span aria-hidden="true">·</span> {author.name}
    </span>
  )
}
