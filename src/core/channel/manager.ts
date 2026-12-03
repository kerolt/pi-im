import type { ResolvedCredentials } from "../config/credentials.js";
import type {
  ChannelAdapter,
  ChannelAdapterFactory,
  ChannelConnectionState,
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
  readonly #adapters = new Map<string, ChannelAdapter>();
  #started = false;

  constructor(options: ChannelManagerOptions) {
    this.#options = options;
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
      for (const bot of this.#options.bots) {
        if (!bot.enabled) {
          continue;
        }

        const factory = this.#options.registry.get(bot.channel);
        if (factory === undefined) {
          continue;
        }

        const credentials = this.#options.credentials[bot.credentialRef];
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

  statuses(): ChannelRuntimeStatus[] {
    return [...this.#adapters.entries()].map(([botId, adapter]) => {
      const status = adapter.status();

      return {
        botId,
        channel: adapter.capabilities.channel,
        state: status.state,
        ...(status.detail === undefined ? {} : { detail: status.detail }),
        updatedAt: status.updatedAt,
      };
    });
  }
}
