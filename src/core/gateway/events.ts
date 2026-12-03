import type { DeliveryTarget } from "../contracts/target.js";
import type { RuntimeEvent } from "../runtime/events.js";

export type TurnTerminalState = "succeeded" | "failed" | "cancelled";

/** 网关对外事件。运行时事件附带 turnId 与 targetKey 后输出。 */
export type GatewayEvent =
  | { type: "turn_started"; turnId: string; targetKey: string; botId: string }
  | { type: "turn_event"; turnId: string; targetKey: string; event: RuntimeEvent }
  | {
      type: "turn_finished";
      turnId: string;
      targetKey: string;
      state: TurnTerminalState;
      error?: string;
    }
  /** 不属于任何会话回合的控制命令回复（如 /stop、/steer）。 */
  | {
      type: "notice";
      botId: string;
      targetKey: string;
      target: DeliveryTarget;
      text: string;
      turnId: string;
      replyToMessageId?: string;
    };

export type GatewayEventListener = (event: GatewayEvent) => void;
