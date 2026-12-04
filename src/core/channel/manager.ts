import type { ResolvedCredentials } from "../config/credentials.js";
import type {
  ChannelAdapter,
  ChannelAdapterFactory,
  ChannelConnectionState,
  ChannelCredentials,
  ChannelProbeResult,
  InboundMessage,
  InteractionAnswer,
  InteractionAnswerOutcome,
} from "../contracts/index.js";
import type { Bot } from "../domain/bot.js";
import { ChannelError } from "./errors.js";

export interface ChannelManagerOptions {
  bots: readonly Bot[];
  credentials: ResolvedCredentials;
  /** 静态渠道注册表，按渠道标识查找工厂。 */
  registry: ReadonlyMap<string, ChannelAdapterFactory>;
  onInboundMessage: (message: InboundMessage) => Promise<void>;
  onInteractionAnswer: (answer: InteractionAnswer) => Promise<InteractionAnswerOutcome>;
}

/** 渠道运行状态，控制接口与状态输出使用。 */
export interface ChannelRuntimeStatus {
  botId: string;
  channel: string;
  state: ChannelConnectionState;
  detail?: string;
  updatedAt: string;
}

/**
 * 按静态工厂与启用的 Bot 创建渠道适配器，汇总真实连接状态。
 * 同一进程内每个 Bot 最多一个适配器。
 */
export class ChannelManager {
  readonly #options: ChannelManagerOptions;
  readonly #bots = new Map<string, Bot>();
  #credentials: ResolvedCredentials;
  readonly #registry: ReadonlyMap<string, ChannelAdapterFactory>;
  readonly #adapters = new Map<string, ChannelAdapter>();
  #started = false;

  constructor(options: ChannelManagerOptions) {
    this.#options = options;
    this.#credentials = options.credentials;
    this.#registry = options.registry;
    for (const bot of options.bots) this.#bots.set(bot.id, bot);
  }

  get size(): number {
    return this.#adapters.size;
  }

  adapterFor(botId: string): ChannelAdapter | undefined {
    return this.#adapters.get(botId);
  }

  async start(): Promise<void> {
    if (this.#started) {
      return;
    }

    this.#started = true;

    try {
      for (const bot of this.#bots.values()) {
        if (!bot.enabled) {
          continue;
        }

        const factory = this.#registry.get(bot.channel);
        if (factory === undefined) {
          continue;
        }

        const credentials = this.#credentials[bot.credentialRef];
        if (credentials === undefined) {
          throw new ChannelError(`Bot ${bot.id} 缺少凭据：${bot.credentialRef}`);
        }

        const adapter = factory.create(bot, credentials);
        await adapter.start({
          bot,
          credentials,
          onInboundMessage: this.#options.onInboundMessage,
          onInteractionAnswer: this.#options.onInteractionAnswer,
        });
        this.#adapters.set(bot.id, adapter);
      }
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async stop(): Promise<void> {
    const adapters = [...this.#adapters.values()].reverse();
    this.#adapters.clear();
    this.#started = false;

    let failure: unknown;

    for (const adapter of adapters) {
      try {
        await adapter.stop();
      } catch (error) {
        failure ??= error;
      }
    }

    if (failure !== undefined) {
      throw failure;
    }
  }

  /**
   * 运行期连接一个 Bot 的渠道。已连接时直接返回当前状态，
   * 不重复创建适配器。
   */
  async connect(botId: string): Promise<ChannelRuntimeStatus> {
    const bot = this.#requireBot(botId);
    const existing = this.#adapters.get(bot.id);

    if (existing !== undefined) {
      return statusOf(bot.id, existing);
    }

    const factory = this.#requireFactory(bot);
    const credentials = this.#requireCredentials(bot);
    const adapter = factory.create(bot, credentials);

    try {
      await adapter.start({
        bot,
        credentials,
        onInboundMessage: this.#options.onInboundMessage,
        onInteractionAnswer: this.#options.onInteractionAnswer,
      });
    } catch (error) {
      throw new ChannelError(`Bot ${bot.id} 连接失败：${messageOf(error)}`, { kind: "upstream" });
    }

    this.#adapters.set(bot.id, adapter);

    return statusOf(bot.id, adapter);
  }

  /** 断开一个 Bot 的渠道；未连接时幂等返回未连接状态。 */
  async disconnect(botId: string): Promise<ChannelRuntimeStatus> {
    const bot = this.#requireBot(botId);
    const adapter = this.#adapters.get(bot.id);

    if (adapter === undefined) {
      return disconnectedStatus(bot);
    }

    try {
      await adapter.stop();
    } catch (error) {
      throw new ChannelError(`Bot ${bot.id} 断开失败：${messageOf(error)}`, { kind: "upstream" });
    }

    this.#adapters.delete(bot.id);

    return disconnectedStatus(bot);
  }

  /**
   * 用真实凭据执行一次最小权限的平台调用。不要求适配器已经连接：
   * 已连接时复用现有适配器，否则新建一个不启动的适配器。
   */
  async probe(botId: string): Promise<ChannelProbeResult> {
    const bot = this.#requireBot(botId);
    const factory = this.#requireFactory(bot);
    const credentials = this.#requireCredentials(bot);
    const adapter = this.#adapters.get(bot.id) ?? factory.create(bot, credentials);

    if (adapter.probe === undefined) {
      throw new ChannelError(`Bot ${bot.id} 的渠道不支持自检`, { kind: "conflict" });
    }

    try {
      return await adapter.probe();
    } catch (error) {
      throw new ChannelError(`Bot ${bot.id} 自检失败：${messageOf(error)}`, { kind: "upstream" });
    }
  }

  #requireBot(botId: string): Bot {
    const bot = this.#bots.get(botId);

    if (bot === undefined) {
      throw new ChannelError(`Bot 不存在：${botId}`, { kind: "not_found" });
    }

    if (!bot.enabled) {
      throw new ChannelError(`Bot 已停用：${bot.id}`, { kind: "conflict" });
    }

    return bot;
  }

  #requireFactory(bot: Bot): ChannelAdapterFactory {
    const factory = this.#registry.get(bot.channel);

    if (factory === undefined) {
      throw new ChannelError(`Bot ${bot.id} 的渠道未注册：${bot.channel}`, { kind: "conflict" });
    }

    return factory;
  }

  #requireCredentials(bot: Bot): ChannelCredentials {
    const credentials = this.#credentials[bot.credentialRef];

    if (credentials === undefined) {
      throw new ChannelError(`Bot ${bot.id} 缺少凭据：${bot.credentialRef}`, { kind: "conflict" });
    }

    return credentials;
  }

  hasBot(id: string): boolean {
    return this.#bots.has(id);
  }

  addBot(bot: Bot, credentials: ChannelCredentials): void {
    this.#bots.set(bot.id, bot);
    this.#credentials = { ...this.#credentials, [bot.credentialRef]: credentials };
  }

  statuses(): ChannelRuntimeStatus[] {
    return [...this.#adapters.entries()].map(([botId, adapter]) => statusOf(botId, adapter));
  }
}

function statusOf(botId: string, adapter: ChannelAdapter): ChannelRuntimeStatus {
  const status = adapter.status();

  return {
    botId,
    channel: adapter.capabilities.channel,
    state: status.state,
    ...(status.detail === undefined ? {} : { detail: status.detail }),
    updatedAt: status.updatedAt,
  };
}

function disconnectedStatus(bot: Bot): ChannelRuntimeStatus {
  return {
    botId: bot.id,
    channel: bot.channel,
    state: "disconnected",
    updatedAt: new Date().toISOString(),
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
