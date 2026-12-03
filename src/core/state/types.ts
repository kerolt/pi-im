import { StateError } from "./errors.js";

/** Turn 的生命周期状态。`unknown` 表示执行结果无法确认，禁止自动重发。 */
export const TURN_STATES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "unknown",
  "cancelled",
] as const;

export type TurnState = (typeof TURN_STATES)[number];

/** `updateState` 允许写入的终态。`running` 只能由 `claimNext` 产生。 */
export type TurnFinalState = Exclude<TurnState, "queued" | "running">;

/**
 * 严格状态转换表。`queued` 只能被取消或直接失败，
 * `running` 只能进入终态，终态不可再变更。
 */
const TURN_TRANSITIONS: Record<TurnState, readonly TurnState[]> = {
  queued: ["cancelled", "failed"],
  running: ["succeeded", "failed", "unknown", "cancelled"],
  succeeded: [],
  failed: [],
  unknown: [],
  cancelled: [],
};

export function isTurnState(value: string): value is TurnState {
  return (TURN_STATES as readonly string[]).includes(value);
}

/** 校验一次状态变更是否合法，非法变更直接抛出 StateError。 */
export function assertTurnTransition(from: TurnState, to: TurnState): void {
  if (!TURN_TRANSITIONS[from].includes(to)) {
    throw new StateError(`Turn 不能从 ${from} 变更为 ${to}`);
  }
}

/** 会话绑定：某个投递目标当前使用的 Pi Session 与创建时的人格快照。 */
export interface SessionBinding {
  /** 由 `deliveryTargetKey()` 生成。 */
  targetKey: string;
  botId: string;
  channel: string;
  tenantOrDomain: string;
  chatId: string;
  threadId?: string;
  /** Pi Session 文件路径。 */
  sessionFile: string;
  personaId: string;
  /** 创建 Session 时的人格正文快照。 */
  personaSnapshot: string;
  /** 创建 Session 时保存的完整 PersonaPreset 定义（JSON）。 */
  personaDefinition?: string;
  createdAt: string;
  updatedAt: string;
}

export type SessionBindingInput = Omit<SessionBinding, "createdAt" | "updatedAt">;

/** 已接受的入站事件，用于按 botId + eventId 持久去重。 */
export interface InboundEventRecord {
  botId: string;
  eventId: string;
  targetKey: string;
  receivedAt: string;
}

/** 一次入站消息触发的任务。 */
export interface Turn {
  id: string;
  botId: string;
  eventId: string;
  targetKey: string;
  state: TurnState;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  /** 入站消息的完整 JSON，用于重启后恢复排队任务。 */
  payloadJson?: string;
}

export interface EnqueueTurnInput {
  id: string;
  botId: string;
  eventId: string;
  targetKey: string;
  createdAt?: string;
  payloadJson?: string;
  /** 初始状态。立即命令直接以 `cancelled` 落库，重启后不会恢复执行。 */
  state?: "queued" | "cancelled";
}

export interface TurnUpdateOptions {
  error?: string;
}

/** 投递回执状态。`unknown` 表示结果无法确认，不得自动重发。 */
export type DeliveryStatus = "delivered" | "failed" | "unknown";

/** 出站投递回执记录。 */
export interface DeliveryReceiptRecord {
  id: string;
  turnId: string;
  targetKey: string;
  botId: string;
  channel: string;
  status: DeliveryStatus;
  platformMessageId?: string;
  error?: string;
  createdAt: string;
}

export interface DeliveryReceiptInput {
  id: string;
  turnId: string;
  targetKey: string;
  botId: string;
  channel: string;
  status: DeliveryStatus;
  platformMessageId?: string;
  error?: string;
  createdAt?: string;
}

/** 交互请求的生命周期状态。只有 `pending` 可以离开。 */
export const INTERACTION_STATES = ["pending", "answered", "cancelled", "expired"] as const;

export type InteractionState = (typeof INTERACTION_STATES)[number];

/** 交互请求离开 `pending` 时允许写入的状态。 */
export type InteractionFinalState = Exclude<InteractionState, "pending">;

/** 状态库中的交互请求记录，请求本体保留完整 JSON。 */
export interface InteractionRecord {
  requestId: string;
  botId: string;
  targetKey: string;
  /** 等待回答的回合，重启后可能已经结束。 */
  turnId?: string;
  /** 提问所在会话类型，回答鉴权时使用。 */
  conversationType?: string;
  requestJson: string;
  state: InteractionState;
  createdAt: string;
  settledAt?: string;
  answerJson?: string;
}

/** 创建交互请求时写入的字段。 */
export interface InteractionCreateInput {
  requestId: string;
  botId: string;
  targetKey: string;
  turnId?: string;
  conversationType?: string;
  requestJson: string;
  createdAt?: string;
}

/** 启动恢复结果，用于状态输出与诊断。 */
export interface RecoveryReport {
  queuedTurns: number;
  markedUnknown: number;
  cancelledInteractions: number;
}

/** 每个目标键最早的排队任务，调度器据此遍历可领取会话。 */
export interface QueuedTarget {
  targetKey: string;
  createdAt: string;
}

/** 对 unknown 任务的显式处理方式。 */
export type TurnResolutionAction = "retry" | "discard";

/** 状态库诊断信息，供 `status` 和 `doctor` 使用。 */
export interface StateDatabaseInfo {
  schemaVersion: number;
  journalMode: string;
  foreignKeys: boolean;
  busyTimeoutMs: number;
}
