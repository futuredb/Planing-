import type { RoleIconName, RoleMap, RoleSetting } from './roles'
import type { MatrixStage } from './matrix-stages'
import type { StickerId } from './stickers'

export type Lane = 'inbox' | 'backlog' | 'todo' | 'doing' | 'done' | 'archive'
export type SprintLane = Extract<Lane, 'todo' | 'doing' | 'done'>

export type MatrixBucket =
  | 'take-next'
  | 'need-finish'
  | 'research-next'
  | 'automate'
  | 'need-clarify'
  | `stage-${string}`

export type Member = {
  id: string
  name: string
  role: string
  avatar: string
}

export type Criterion = {
  id: string
  name: string
  weight: number
  invert: boolean
  hint: string
  max: number
  step: number
}

export type GoalIcon = RoleIconName | 'briefcase'
export type GoalDetails = { icon: GoalIcon }

export type Sprint = {
  id: string
  weekStart: string
  goal: string
  additionalGoalResults?: string[]
  goalResultDetails?: (GoalDetails | null)[]
  goalResultDone?: boolean[]
  goalClosed: boolean
  closed: boolean
  cardOrder?: Partial<Record<SprintLane, string[]>>
  roles?: RoleMap
}

export type Attachment = {
  id: string
  name: string
  mime: string
  dataUrl: string
}

export type Item = {
  /** Assigned permanently by the server; absent only on unsaved local tasks. */
  number?: number
  id: string
  title: string
  body: string
  lane: Lane
  sprintId: string | null
  parentId: string | null
  relatedIds: string[]
  assigneeId: string | null
  authorId: string | null
  scores: Record<string, number>
  priorityScore?: number
  /** The column was explicitly chosen and applies regardless of the task's score. */
  placedWithoutScore?: boolean
  matrixBucket?: MatrixBucket | null
  priorityReview?: { reviewedAt: number; returnedAt?: number; reason?: 'rejected' | 'overdue'; previousBucket?: MatrixBucket | null }
  trendwatchDecision?: {
    jobId: string
    score?: number
    preliminary?: boolean
    reviewFingerprint?: string
    confirmedAt: number
    confirmedBy: string
    confirmedByName: string
    scores: Record<string, number>
    matrixBucket: MatrixBucket | null
    comment: string
  }
  attachments: Attachment[]
  stickers: PlacedSticker[]
  createdVia?: 'agent'
  createdAt: number
  archivedAt: number | null
}

export type PlacedSticker = {
  id: string
  sticker: StickerId
  by: string
  x: number
  y: number
  rot: number
  scale: number
}

export type Comment = {
  id: string
  itemId: string
  authorId: string
  text: string
  createdAt: number
}

export type AppState = {
  updatedAt: number
  members: Member[]
  currentMemberId: string
  actors?: { id: string; name: string }[]
  roles: RoleMap
  roleSettings?: RoleSetting[]
  /** Distinguishes a legacy board from one where the incoming column was deliberately deleted. */
  inboxColumnMigrated?: boolean
  matrixStages?: MatrixStage[]
  matrixStageOrder?: MatrixStage['id'][]
  matrixCardOrder?: Partial<Record<MatrixStage['id'], string[]>>
  criteria: Criterion[]
  sprints: Sprint[]
  items: Item[]
  comments: Comment[]
}
