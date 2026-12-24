import {
  Archive, ArrowDown, ArrowRight, ArrowUp, Bot, BriefcaseBusiness, Calendar, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleAlert, CircleCheck, Info, ClipboardList, CloudCheck, CloudOff, Contrast, Copy, Dice4, Ellipsis, Funnel, GitFork, Hammer, Image, Inbox, List, LoaderCircle, PanelLeftClose,
  PanelLeftOpen, Paperclip, TextAlignStart, PencilLine, Plug, Plus, RefreshCw, Search, LayoutGrid, LockKeyhole,
  Monitor, Moon, Radar, Settings, Smile, SquareKanban, Sun, Trash2, Users, X,
} from 'lucide-react'
import { ROLE_ICONS, type RoleIconName } from '../roles'
import { RoleGlyph } from './RoleGlyph'

const icons = {
  briefcase: BriefcaseBusiness,
  sprint: SquareKanban,
  todo: ClipboardList,
  doing: Hammer,
  done: CircleCheck,
  backlog: List,
  matrix: LayoutGrid,
  inbox: Inbox,
  team: Users,
  archive: Archive,
  radar: Radar,
  lock: LockKeyhole,
  left: ChevronLeft,
  right: ChevronRight,
  down: ChevronDown,
  dice: Dice4,
  more: Ellipsis,
  close: X,
  plus: Plus,
  edit: PencilLine,
  'sidebar-close': PanelLeftClose,
  'sidebar-open': PanelLeftOpen,
  settings: Settings,
  plug: Plug,
  image: Image,
  attachment: Paperclip,
  context: TextAlignStart,
  reaction: Smile,
  check: Check,
  copy: Copy,
  arrow: ArrowRight,
  'arrow-up': ArrowUp,
  'arrow-down': ArrowDown,
  trash: Trash2,
  agent: Bot,
  search: Search,
  appearance: Contrast,
  system: Monitor,
  light: Sun,
  dark: Moon,
  warning: CircleAlert,
  info: Info,
  filter: Funnel,
  calendar: Calendar,
  'cloud-saved': CloudCheck,
  'cloud-off': CloudOff,
  loading: LoaderCircle,
  retry: RefreshCw,
  fork: GitFork,
}

export type IconName = keyof typeof icons | RoleIconName

function isRoleIcon(name: IconName): name is RoleIconName {
  return Object.hasOwn(ROLE_ICONS, name)
}

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  if (isRoleIcon(name)) return <RoleGlyph name={name} size={size} className={className} />
  const Glyph = icons[name]
  return <Glyph size={size} className={className} aria-hidden="true" focusable="false" />
}
