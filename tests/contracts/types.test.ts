import { describe, expectTypeOf, it } from "vitest";
import {
  type ChannelAdapter,
  type ChannelAdapterContext,
  type ChannelCapabilities,
  type ChannelStatus,
  type DeliveryReceipt,
  type DeliveryUpdate,
  type InboundMessage,
  type OutboundMessage,
  parseInboundMessage,
} from "../../src/core/contracts/index.js";
import type { Bot, BusyStrategy } from "../../src/core/domain/index.js";
import { inboundMessage } from "../fixtures.js";

describe("契约类型", () => {
  it("投递回执只包含三种状态", () => {
    expectTypeOf<DeliveryReceipt["status"]>().toEqualTypeOf<"delivered" | "failed" | "unknown">();
  });

  it("渠道交互能力限定为三种输入", () => {
    expectTypeOf<ChannelCapabilities["interactions"][number]>().toEqualTypeOf<
      "confirm" | "select" | "text"
    >();
  });

  it("入站消息的正文只由内容块组成", () => {
    expectTypeOf<InboundMessage["blocks"][number]["kind"]>().toEqualTypeOf<
      "text" | "image" | "file"
    >();
  });

  it("出站消息可以携带交互块", () => {
    expectTypeOf<OutboundMessage["blocks"][number]["kind"]>().toEqualTypeOf<
      "text" | "image" | "file" | "interaction"
    >();
  });

  it("忙碌策略与 Bot 配置保持一致", () => {
    expectTypeOf<Bot["busyStrategy"]>().toEqualTypeOf<BusyStrategy>();
  });

  it("Bot 模型可以继承 Pi 默认模型", () => {
    expectTypeOf<Bot["model"]>().toEqualTypeOf<{ provider: string; id: string } | undefined>();
  });

  it("命令触发携带命令名，其它触发不带", () => {
    expectTypeOf<InboundMessage["trigger"]>().toEqualTypeOf<
      | { kind: "direct" }
      | { kind: "mention" }
      | { kind: "reply" }
      | { kind: "command"; command: string; via?: "mention" | "reply" }
    >();
  });

  it("解析函数返回强类型结果", () => {
    const parsed = parseInboundMessage(inboundMessage);
    expectTypeOf(parsed).toEqualTypeOf<InboundMessage>();
  });

  it("适配器只在支持的渠道上提供流式更新", () => {
    expectTypeOf<ChannelAdapter["update"]>().toEqualTypeOf<
      ((update: DeliveryUpdate) => Promise<DeliveryReceipt>) | undefined
    >();
    expectTypeOf<ChannelAdapterContext["bot"]>().toEqualTypeOf<Bot>();
  });

  it("适配器提供同步连接状态", () => {
    expectTypeOf<ChannelAdapter["status"]>().toEqualTypeOf<() => ChannelStatus>();
    expectTypeOf<ChannelStatus["state"]>().toEqualTypeOf<
      "disconnected" | "connecting" | "connected" | "failed"
    >();
  });
});
