import type { AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { translateSessionEvent } from "../../src/core/runtime/events.js";

type MessageUpdateEvent = Extract<AgentSessionEvent, { type: "message_update" }>;
type AssistantMessage = Extract<
  MessageUpdateEvent["assistantMessageEvent"],
  { type: "text_delta" }
>["partial"];

function assistantMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "anthropic-messages",
    provider: "anthropic",
    model: "claude-sonnet-4-5",
    timestamp: 0,
    usage: {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    ...overrides,
  };
}

describe("translateSessionEvent", () => {
  it("转换文本增量", () => {
    const message = assistantMessage();
    const event: MessageUpdateEvent = {
      type: "message_update",
      message,
      assistantMessageEvent: {
        type: "text_delta",
        contentIndex: 0,
        delta: "你好",
        partial: message,
      },
    };

    expect(translateSessionEvent(event)).toEqual({ type: "text_delta", delta: "你好" });
  });

  it("转换模型错误", () => {
    const error = assistantMessage({ stopReason: "error", errorMessage: "请求被拒绝" });
    const event: MessageUpdateEvent = {
      type: "message_update",
      message: error,
      assistantMessageEvent: { type: "error", reason: "error", error },
    };

    expect(translateSessionEvent(event)).toEqual({ type: "error", message: "请求被拒绝" });
  });

  it("模型错误缺少说明时使用默认文案", () => {
    const error = assistantMessage({ stopReason: "error" });
    const event: MessageUpdateEvent = {
      type: "message_update",
      message: error,
      assistantMessageEvent: { type: "error", reason: "error", error },
    };

    expect(translateSessionEvent(event)).toEqual({ type: "error", message: "模型请求失败" });
  });

  it("转换工具开始与结束", () => {
    expect(
      translateSessionEvent({
        type: "tool_execution_start",
        toolCallId: "call_1",
        toolName: "read",
        args: { path: "a.txt" },
      }),
    ).toEqual({
      type: "tool_start",
      toolCallId: "call_1",
      toolName: "read",
      args: { path: "a.txt" },
    });

    expect(
      translateSessionEvent({
        type: "tool_execution_end",
        toolCallId: "call_1",
        toolName: "read",
        result: {},
        isError: false,
        durationMs: 12,
      }),
    ).toEqual({
      type: "tool_end",
      toolCallId: "call_1",
      toolName: "read",
      isError: false,
      durationMs: 12,
    });
  });

  it("转换落定事件", () => {
    expect(translateSessionEvent({ type: "agent_settled", aborted: false })).toEqual({
      type: "settled",
      aborted: false,
    });
  });

  it("忽略无关事件", () => {
    expect(translateSessionEvent({ type: "turn_start" })).toBeUndefined();
  });
});
