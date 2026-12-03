import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import type { InteractionInput, InteractionResponse } from "../contracts/interaction.js";

/** 交互请求被结算的原因。 */
export type InteractionSettledReason = "answered" | "cancelled" | "expired";

/** 运行时通知的严重程度，与 Pi 扩展的 notify 一致。 */
export type NoticeLevel = "info" | "warning" | "error";

/** 运行时向网关与投递层暴露的会话事件。 */
export type RuntimeEvent =
  | { type: "text_delta"; delta: string }
  | { type: "reasoning_delta"; delta: string }
  | { type: "tool_start"; toolCallId: string; toolName: string; args: unknown }
  | {
      type: "tool_update";
      toolCallId: string;
      toolName: string;
      partialResult: unknown;
    }
  | {
      type: "tool_end";
      toolCallId: string;
      toolName: string;
      isError: boolean;
      durationMs?: number;
    }
  | { type: "settled"; aborted: boolean }
  | {
      type: "interaction_request";
      requestId: string;
      prompt: string;
      input: InteractionInput;
      expiresAt: string;
    }
  | {
      type: "interaction_settled";
      requestId: string;
      response: InteractionResponse;
      reason: InteractionSettledReason;
    }
  | { type: "notice"; message: string; level: NoticeLevel }
  | { type: "error"; message: string };

export type RuntimeEventListener = (event: RuntimeEvent) => void;

const DEFAULT_ERROR_MESSAGE = "模型请求失败";

/**
 * 把 Pi SDK 的会话事件转换为 `pi-im` 的运行时事件：
 * 文本与推理增量、工具开始/更新/结束、落定与错误。
 * 其他事件由 Pi 内部处理，不进入投递流程。
 */
export function translateSessionEvent(event: AgentSessionEvent): RuntimeEvent | undefined {
  switch (event.type) {
    case "message_update": {
      const update = event.assistantMessageEvent;

      if (update.type === "text_delta") {
        return { type: "text_delta", delta: update.delta };
      }

      if (update.type === "thinking_delta") {
        return { type: "reasoning_delta", delta: update.delta };
      }

      if (update.type === "error") {
        return { type: "error", message: update.error.errorMessage ?? DEFAULT_ERROR_MESSAGE };
      }

      return undefined;
    }
    case "tool_execution_start":
      return {
        type: "tool_start",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        args: event.args,
      };
    case "tool_execution_update":
      return {
        type: "tool_update",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        partialResult: event.partialResult,
      };
    case "tool_execution_end":
      return {
        type: "tool_end",
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        isError: event.isError,
        ...(event.durationMs === undefined ? {} : { durationMs: event.durationMs }),
      };
    case "agent_settled":
      return { type: "settled", aborted: event.aborted };
    default:
      return undefined;
  }
}
