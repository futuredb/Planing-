import { chipStickerPose, roleById, type WeekRole } from './roles'
import { useStore } from './store-context'
import { Icon } from './ui/Icon'
import { RoleGlyph } from './ui/RoleGlyph'

export function MemberRoleName({ name, role, outline = false }: { name: string; role: WeekRole | null; outline?: boolean }) {
  return (
    <span className="member-role-name">
      <span className="member-role-label" title={name}>{name}</span>
      {role && (
        <span className="week-role-icon" role="img" aria-label={role.name} title={role.name}>
          <RoleGlyph name={role.icon} size={16} outline={outline} />
        </span>
      )}
    </span>
  )
}

export function RoleChip({
  roleId,
  empty = 'роль',
  sticker,
}: {
  roleId?: string | null
  empty?: string
  sticker?: string
}) {
  const { rolesCatalog } = useStore()
  const role = roleById(roleId, rolesCatalog)
  const pose = sticker ? chipStickerPose(sticker) : null
  const className = `role-chip${role ? '' : ' empty'}${sticker ? ' on-face' : ''}`

  return (
    <span
      className={className}
      title={role?.hint ?? role?.name}
      style={
        pose
          ? {
              top: pose.top ? '-5px' : 'auto',
              bottom: pose.top ? 'auto' : '-5px',
              left: '50%',
              transform: `translateX(calc(-50% + ${pose.shift}px)) rotate(${pose.rot}deg)`,
            }
          : undefined
      }
    >
      {role && <Icon name={role.icon} size={14} />}
      {role ? role.tag : empty}
    </span>
  )
}
