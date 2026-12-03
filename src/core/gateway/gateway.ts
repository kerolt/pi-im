import type { ResolvedCredentials } from "../config/credentials.js";
import type { PiImConfig } from "../config/schema.js";
import { parseInboundMessage } from "../contracts/message.js";
import { deliveryTargetKey } from "../contracts/target.js";
import type { Bot } from "../domain/bot.js";
import type { PersonaPreset } from "../domain/persona.js";
import type { PiRuntime } from "../runtime/runtime.js";
import type { SessionHandle } from "../runtime/session-handle.js";
import type { StateStore } from "../state/store.js";
import type { Turn } from "../state/types.js";
import { GatewayError } from "./errors.js";
import type { GatewayEvent, GatewayEventListener, TurnTerminalState } from "./events.js";
import { type InboundAcceptance, InboundService } from "./inbound.js";
import { buildPromptInput } from "./input.js";
import { SessionRouter } from "./router.js";
import { TurnScheduler } from "./scheduler.js";

export interface GatewayOptions {
  config: PiImConfig;
  state: StateStore;
  runtime: PiRuntime;
  personas: ReadonlyMap<string, PersonaPreset>;
  credentials: ResolvedCredentials;
}

/**
 * 网关：校验入站消息、持久化队列、路由会话并调度执行。
 * 启动时恢复状态库并把排队任务交回调度器。
 */
export class Gateway {
  readonly state: StateStore;
  readonly router: SessionRouter;
  readonly scheduler: TurnScheduler;
  readonly inbound: InboundService;
  readonly #bots: ReadonlyMap<string, Bot>;
  readonly #listeners = new Set<GatewayEventListener>();
  #started = false;

  constructor(options: GatewayOptions) {
    this.#bots = new Map(options.config.bots.map((bot) => [bot.id, bot]));
    validateBots(options.config.bots, options.personas, options.credentials);

    this.state = options.state;
    this.router = new SessionRouter({
      runtime: options.runtime,
      state: options.state,
      personas: options.personas,
    });
    this.scheduler = new TurnScheduler({
      state: options.state,
      maxConcurrentTurns: options.config.runtime.maxConcurrentTurns,
      runTurn: (turn) => this.#runTurn(turn),
    });
    this.inbound = new InboundService({
      bots: this.#bots,
      state: options.state,
      onAccepted: () => this.scheduler.wake(),
    });
  }

  /** 恢复状态库并启动队列调度。 */
  start(): void {
    if (this.#started) {
      return;
    }

    this.#started = true;
    this.state.recoverAfterRestart();
    this.scheduler.wake();
  }

  accept(raw: unknown): InboundAcceptance {
    if (!this.#started) {
      throw new GatewayError("网关尚未启动");
    }

    return this.inbound.accept(raw);
  }

  subscribe(listener: GatewayEventListener): () => void {
    this.#listeners.add(listener);

    return () => {
      this.#listeners.delete(listener);
    };
  }

  session(targetKey: string): SessionHandle | undefined {
    return this.router.getHandle(targetKey);
  }

  async drain(): Promise<void> {
    await this.scheduler.drain();
  }

  async stop(): Promise<void> {
    await this.scheduler.stop();
    this.router.dispose();
    this.#listeners.clear();
    this.#started = false;
  }

  async #runTurn(turn: Turn): Promise<void> {
    let finished = false;

    const finish = (state: TurnTerminalState, error?: string): void => {
      if (finished) {
        return;
      }

      finished = true;
      this.state.turns.updateState(turn.id, state, error === undefined ? {} : { error });
      this.#emit({
        type: "turn_finished",
        turnId: turn.id,
        targetKey: turn.targetKey,
        state,
        ...(error === undefined ? {} : { error }),
      });
    };

    this.#emit({
      type: "turn_started",
      turnId: turn.id,
      targetKey: turn.targetKey,
      botId: turn.botId,
    });

    try {
      const message = decodeTurnPayload(turn);
      if (deliveryTargetKey(message.target) !== turn.targetKey) {
        throw new GatewayError(`Turn 目标键与入站消息不一致：${turn.id}`);
      }

      const bot = this.#bots.get(turn.botId);
      if (bot === undefined) {
        throw new GatewayError(`Bot 不存在：${turn.botId}`);
      }

      const handle = await this.router.resolve(bot, message);
      const input = await buildPromptInput(message);
      let aborted = false;
      let errorMessage: string | undefined;

      const unsubscribe = handle.subscribe((event) => {
        this.#emit({
          type: "turn_event",
          turnId: turn.id,
          targetKey: turn.targetKey,
          event,
        });

        if (event.type === "error") {
          errorMessage = event.message;
        }

        if (event.type === "settled" && event.aborted) {
          aborted = true;
        }
      });

      try {
        await handle.submit(input.text, input.images);
      } finally {
        unsubscribe();
      }

      if (aborted) {
        finish("cancelled");
      } else if (errorMessage !== undefined) {
        finish("failed", errorMessage);
      } else {
        finish("succeeded");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finish("failed", message);
    }
  }

  #emit(event: GatewayEvent): void {
    for (const listener of this.#listeners) {
      listener(event);
    }
  }
}

function decodeTurnPayload(turn: Turn): ReturnType<typeof parseInboundMessage> {
  if (turn.payloadJson === undefined) {
    throw new GatewayError(`Turn 缺少入站消息负载：${turn.id}`);
  }

  return parseInboundMessage(JSON.parse(turn.payloadJson));
}

function validateBots(
  bots: readonly Bot[],
  personas: ReadonlyMap<string, PersonaPreset>,
  credentials: ResolvedCredentials,
): void {
  const problems: string[] = [];

  for (const bot of bots) {
    if (!personas.has(bot.personaId)) {
      problems.push(`Bot ${bot.id} 引用了不存在的人格 ${bot.personaId}`);
    }

    if (credentials[bot.credentialRef] === undefined) {
      problems.push(`Bot ${bot.id} 引用了不存在的凭据 ${bot.credentialRef}`);
    }
  }

  if (problems.length > 0) {
    throw new GatewayError("网关配置校验失败", problems);
  }
}
