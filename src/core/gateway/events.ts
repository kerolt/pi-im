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
    };

export type GatewayEventListener = (event: GatewayEvent) => void;
