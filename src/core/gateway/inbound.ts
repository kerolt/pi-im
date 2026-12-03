import { randomUUID } from "node:crypto";
import { type InboundMessage, parseInboundMessage } from "../contracts/message.js";
import { deliveryTargetKey } from "../contracts/target.js";
import type { Bot } from "../domain/bot.js";
import type { StateStore } from "../state/store.js";
import { type AccessRejectionReason, evaluateAccess } from "./access.js";

export type InboundRejectionReason =
  | "unknown_bot"
  | "bot_disabled"
  | "duplicate"
  | AccessRejectionReason;

export type InboundAcceptance =
  | { accepted: true; turnId: string; targetKey: string; immediate?: boolean }
  | { accepted: false; reason: InboundRejectionReason; detail: string };

export interface InboundServiceOptions {
  bots: ReadonlyMap<string, Bot>;
  state: StateStore;
  /** 任务落库后通知调度器。 */
  onAccepted: () => void;
  /**
   * 判断是否需要立即执行（例如 /stop 与 /steer）。
   * 立即命令只做去重与副作用，不进入串行队列。
   */
  isImmediate?: (message: InboundMessage) => boolean;
  onImmediate?: (message: InboundMessage, turnId: string) => void;
}

/**
 * 入站处理：校验 Bot 与访问策略、持久去重、保存完整入站消息并入队。
 * 业务拒绝返回 `accepted: false`，适配器错误仍由 Schema 校验抛出。
 */
export class InboundService {
  readonly #bots: ReadonlyMap<string, Bot>;
  readonly #state: StateStore;
  readonly #onAccepted: () => void;
  readonly #isImmediate: (message: InboundMessage) => boolean;
  readonly #onImmediate: (message: InboundMessage, turnId: string) => void;

  constructor(options: InboundServiceOptions) {
    this.#bots = options.bots;
    this.#state = options.state;
    this.#onAccepted = options.onAccepted;
    this.#isImmediate = options.isImmediate ?? (() => false);
    this.#onImmediate = options.onImmediate ?? (() => {});
  }

  accept(raw: unknown): InboundAcceptance {
    const message = parseInboundMessage(raw);
    const bot = this.#bots.get(message.target.botId);

    if (bot === undefined) {
      return reject("unknown_bot", `Bot 不存在：${message.target.botId}`);
    }

    if (!bot.enabled) {
      return reject("bot_disabled", `Bot 已停用：${bot.id}`);
    }

    const decision = evaluateAccess(bot, message);
    if (!decision.allowed) {
      return reject(decision.reason, decision.detail);
    }

    const targetKey = deliveryTargetKey(message.target);
    const turnId = randomUUID();
    const immediate = this.#isImmediate(message);

    const accepted = this.#state.transaction(() => {
      const inserted = this.#state.inboundEvents.insert({
        botId: message.target.botId,
        eventId: message.eventId,
        targetKey,
        receivedAt: message.receivedAt,
      });

      if (!inserted) {
        return false;
      }

      if (immediate) {
        // 立即命令直接记为已结束，重启后不会被恢复执行。
        this.#state.turns.enqueue({
          id: turnId,
          botId: message.target.botId,
          eventId: message.eventId,
          targetKey,
          createdAt: message.receivedAt,
          payloadJson: JSON.stringify(message),
          state: "cancelled",
        });

        return true;
      }

      this.#state.turns.enqueue({
        id: turnId,
        botId: message.target.botId,
        eventId: message.eventId,
        targetKey,
        createdAt: message.receivedAt,
        payloadJson: JSON.stringify(message),
      });

      return true;
    });

    if (!accepted) {
      return reject("duplicate", `事件已接受：${message.eventId}`);
    }

    if (immediate) {
      this.#onImmediate(message, turnId);

      return { accepted: true, turnId, targetKey, immediate: true };
    }

    this.#onAccepted();

    return { accepted: true, turnId, targetKey };
  }
}

function reject(reason: InboundRejectionReason, detail: string): InboundAcceptance {
  return { accepted: false, reason, detail };
}
