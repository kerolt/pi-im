import type { DatabaseSync } from 'node:sqlite'
import { StateError } from './errors.js'
import { type Row, toTurn } from './rows.js'
import { nowIso } from './time.js'
import {
  type EnqueueTurnInput,
  isTerminalState,
  isTransitionState,
  type Turn,
  type TurnState,
  type TurnTransitionState,
  type TurnUpdateOptions,
} from './types.js'

const COLUMNS =
  'id, bot_id, event_id, target_key, state, created_at, updated_at, started_at, finished_at, error'

const INTERRUPTED_ERROR = '进程重启时 Turn 正在执行，结果未知'

/** 任务仓储。每个目标键拥有独立的排队任务，领取时按创建顺序串行执行。 */
export class TurnRepository {
  readonly #db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.#db = db
  }

  enqueue(input: EnqueueTurnInput): Turn {
    const now = input.createdAt ?? nowIso()

    this.#db
      .prepare(
        `
          INSERT INTO turns (id, bot_id, event_id, target_key, state, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'queued', ?, ?)
        `,
      )
      .run(input.id, input.botId, input.eventId, input.targetKey, now, now)

    return this.require(input.id)
  }

  /**
   * 领取目标键最旧的排队任务并标记为运行中。
   * 没有可领取任务时返回 `undefined`。
   */
  claimNext(targetKey: string): Turn | undefined {
    let claimedId: string | undefined

    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const row = this.#db
        .prepare(
          `
            SELECT ${COLUMNS} FROM turns
            WHERE target_key = ? AND state = 'queued'
            ORDER BY created_at, id
            LIMIT 1
          `,
        )
        .get(targetKey)

      if (row !== undefined) {
        const turn = toTurn(row)
        const now = nowIso()

        this.#db
          .prepare(
            `
              UPDATE turns
              SET state = 'running', started_at = ?, finished_at = NULL, error = NULL, updated_at = ?
              WHERE id = ?
            `,
          )
          .run(now, now, turn.id)
        claimedId = turn.id
      }

      this.#db.exec('COMMIT')
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }

    return claimedId === undefined ? undefined : this.require(claimedId)
  }

  /** 更新任务状态。`queued` 只能通过入队产生，不能直接写回。 */
  updateState(id: string, state: TurnTransitionState, options: TurnUpdateOptions = {}): Turn {
    if (!isTransitionState(state)) {
      throw new StateError(`不允许的目标状态：${state}`)
    }

    const existing = this.require(id)
    const now = nowIso()
    const startedAt =
      state === 'running' ? (existing.startedAt ?? now) : (existing.startedAt ?? null)
    const finishedAt = isTerminalState(state) ? now : null
    const error = options.error ?? (isTerminalState(state) ? (existing.error ?? null) : null)

    this.#db
      .prepare(
        `
          UPDATE turns
          SET state = ?, started_at = ?, finished_at = ?, error = ?, updated_at = ?
          WHERE id = ?
        `,
      )
      .run(state, startedAt, finishedAt, error, now, id)

    return this.require(id)
  }

  find(id: string): Turn | undefined {
    const row = this.#db.prepare(`SELECT ${COLUMNS} FROM turns WHERE id = ?`).get(id)

    return row === undefined ? undefined : toTurn(row)
  }

  require(id: string): Turn {
    const turn = this.find(id)

    if (turn === undefined) {
      throw new StateError(`Turn 不存在：${id}`)
    }

    return turn
  }

  listByTarget(targetKey: string): Turn[] {
    return this.#db
      .prepare(`SELECT ${COLUMNS} FROM turns WHERE target_key = ? ORDER BY created_at, id`)
      .all(targetKey)
      .map((row: Row) => toTurn(row))
  }

  listByState(state: TurnState): Turn[] {
    return this.#db
      .prepare(`SELECT ${COLUMNS} FROM turns WHERE state = ? ORDER BY created_at, id`)
      .all(state)
      .map((row: Row) => toTurn(row))
  }

  countByState(state: TurnState): number {
    const row = this.#db.prepare('SELECT COUNT(*) AS count FROM turns WHERE state = ?').get(state)

    return Number(row?.count ?? 0)
  }

  /**
   * 重启恢复：正在执行的任务结果无法确认，统一标记为 `unknown`；
   * 排队中的任务保持原状，等网关重新调度。
   */
  recoverInterruptedTurns(): number {
    const now = nowIso()
    const result = this.#db
      .prepare(
        `
          UPDATE turns
          SET state = 'unknown',
              error = COALESCE(error, ?),
              finished_at = COALESCE(finished_at, ?),
              updated_at = ?
          WHERE state = 'running'
        `,
      )
      .run(INTERRUPTED_ERROR, now, now)

    return Number(result.changes)
  }
}
