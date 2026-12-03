import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFeishuChannelFactory } from "../../src/channel/feishu/factory.js";
import { ChannelError } from "../../src/core/channel/errors.js";
import { ChannelManager } from "../../src/core/channel/manager.js";
import type { ChannelAdapterFactory } from "../../src/core/contracts/index.js";
import type { Bot } from "../../src/core/domain/bot.js";
import { botFor } from "../gateway/harness.js";

let root: string;
let bot: Bot;
let factory: ChannelAdapterFactory;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pi-im-channel-"));
  bot = botFor(join(root, "workspace"), "support-bot", "feishu-support");
  factory = createFeishuChannelFactory({ mediaDir: join(root, "media") });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function createManager(
  bots: Bot[],
  registry: ReadonlyMap<string, ChannelAdapterFactory>,
  credentials: Record<string, Record<string, string>> = {},
): ChannelManager {
  return new ChannelManager({
    bots,
    credentials,
    registry,
    onInboundMessage: async () => {},
    onInteractionAnswer: async () => ({ kind: "rejected", reason: "测试环境不处理卡片回答" }),
  });
}

describe("ChannelManager", () => {
  it("没有注册工厂时不创建适配器", async () => {
    const manager = createManager([bot], new Map(), {
      "feishu-support": { appId: "test-app", appSecret: "test-secret" },
    });

    await manager.start();

    expect(manager.size).toBe(0);
    expect(manager.statuses()).toEqual([]);
    expect(manager.adapterFor("support-bot")).toBeUndefined();

    await manager.stop();
  });

  it("跳过停用的 Bot", async () => {
    const disabled: Bot = { ...bot, enabled: false };
    const manager = createManager([disabled], new Map([["feishu", factory]]), {
      "feishu-support": { appId: "test-app", appSecret: "test-secret" },
    });

    await manager.start();

    expect(manager.size).toBe(0);
    await manager.stop();
  });

  it("缺少凭据时拒绝启动", async () => {
    const manager = createManager([bot], new Map([["feishu", factory]]));

    await expect(manager.start()).rejects.toBeInstanceOf(ChannelError);
    expect(manager.size).toBe(0);
  });

  it("停止空管理器保持安静", async () => {
    const manager = createManager([bot], new Map());

    await expect(manager.stop()).resolves.toBeUndefined();
  });
});
