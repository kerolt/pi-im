import { randomUUID } from "node:crypto";
import { parseInboundMessage } from "../contracts/message.js";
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
  | { accepted: true; turnId: string; targetKey: string }
  | { accepted: false; reason: InboundRejectionReason; detail: string };

export interface InboundServiceOptions {
  bots: ReadonlyMap<string, Bot>;
  state: StateStore;
  /** 任务落库后通知调度器。 */
  onAccepted: () => void;
}

/**
 * 入站处理：校验 Bot 与访问策略、持久去重、保存完整入站消息并入队。
 * 业务拒绝返回 `accepted: false`，适配器错误仍由 Schema 校验抛出。
 */
export class InboundService {
  readonly #bots: ReadonlyMap<string, Bot>;
  readonly #state: StateStore;
  readonly #onAccepted: () => void;

  constructor(options: InboundServiceOptions) {
    this.#bots = options.bots;
    this.#state = options.state;
    this.#onAccepted = options.onAccepted;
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

    this.#onAccepted();

    return { accepted: true, turnId, targetKey };
  }
}

function reject(reason: InboundRejectionReason, detail: string): InboundAcceptance {
  return { accepted: false, reason, detail };
}
