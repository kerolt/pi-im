/** Turn 的生命周期状态。`unknown` 表示执行结果无法确认，禁止自动重发。 */
export const TURN_STATES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'unknown',
  'cancelled',
] as const

export type TurnState = (typeof TURN_STATES)[number]

/** 可以从 `queued` 进入的状态。 */
export type TurnTransitionState = Exclude<TurnState, 'queued'>

const TRANSITION_STATES: readonly TurnTransitionState[] = [
  'running',
  'succeeded',
  'failed',
  'unknown',
  'cancelled',
]

const TERMINAL_STATES: readonly TurnState[] = ['succeeded', 'failed', 'unknown', 'cancelled']

export function isTurnState(value: string): value is TurnState {
  return (TURN_STATES as readonly string[]).includes(value)
}

export function isTransitionState(value: string): value is TurnTransitionState {
  return (TRANSITION_STATES as readonly string[]).includes(value)
}

export function isTerminalState(state: TurnState): boolean {
  return TERMINAL_STATES.includes(state)
}

/** 会话绑定：某个投递目标当前使用的 Pi Session 与创建时的人格快照。 */
export interface SessionBinding {
  /** 由 `deliveryTargetKey()` 生成。 */
  targetKey: string
  botId: string
  channel: string
  tenantOrDomain: string
  chatId: string
  threadId?: string
  /** Pi Session 文件路径。 */
  sessionFile: string
  personaId: string
  /** 创建 Session 时的人格正文快照。 */
  personaSnapshot: string
  createdAt: string
  updatedAt: string
}

export type SessionBindingInput = Omit<SessionBinding, 'createdAt' | 'updatedAt'>

/** 已接受的入站事件，用于按 botId + eventId 持久去重。 */
export interface InboundEventRecord {
  botId: string
  eventId: string
  targetKey: string
  receivedAt: string
}

/** 一次入站消息触发的任务。 */
export interface Turn {
  id: string
  botId: string
  eventId: string
  targetKey: string
  state: TurnState
  createdAt: string
  updatedAt: string
  startedAt?: string
  finishedAt?: string
  error?: string
}

export interface EnqueueTurnInput {
  id: string
  botId: string
  eventId: string
  targetKey: string
  createdAt?: string
}

export interface TurnUpdateOptions {
  error?: string
}

/** 启动恢复结果，用于状态输出与诊断。 */
export interface RecoveryReport {
  queuedTurns: number
  markedUnknown: number
}

/** 状态库诊断信息，供 `status` 和 `doctor` 使用。 */
export interface StateDatabaseInfo {
  schemaVersion: number
  journalMode: string
  foreignKeys: boolean
  busyTimeoutMs: number
}
