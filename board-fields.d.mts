import type { AppState, Criterion, GoalDetails, Sprint } from './src/types'
import type { MatrixStage } from './src/matrix-stages'

export const incomingStage: MatrixStage
export const defaultMatrixStages: MatrixStage[]
export function unplacedStage(stages: MatrixStage[]): MatrixStage
export function withUnassignedStage(stages: MatrixStage[], fallback?: MatrixStage): MatrixStage[]
export function orderedMatrixStages(board: Pick<AppState, 'matrixStages' | 'matrixStageOrder'>): MatrixStage[]
export function boardColumns(state: AppState): Pick<AppState, 'matrixStages' | 'matrixStageOrder' | 'matrixCardOrder' | 'inboxColumnMigrated'>

export const maxResults: 3
export const defaultGoalDetails: GoalDetails
export function readGoalTexts(sprint?: Sprint): string[]
export function goalFlags(sprint: Sprint | undefined, texts?: string[]): boolean[]
export function withGoalFlags(sprint: Sprint, flags: boolean[]): Sprint
export function changeGoalText(sprint: Sprint, index: number, text: string, detail?: GoalDetails): Sprint
export function toggleGoal(sprint: Sprint, index: number): Sprint

export const DEFAULT_CRITERIA: Criterion[]
export function isLegacyCriteria(criteria: Criterion[] | undefined): boolean
