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

interface TurnOutcome {
  state: TurnTerminalState;
  error?: string;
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
  #scheduling = false;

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
      onAccepted: () => {
        // 调度未开启时只持久化，不领取任务。
        if (this.#scheduling) {
          this.scheduler.wake();
        }
      },
    });
  }

  /**
   * 开始持久接收入站消息。恢复状态库但暂不调度，
   * 等渠道与投递就绪后再调用 `resumeScheduling()`。
   */
  start(options: { schedule?: boolean } = {}): void {
    if (this.#started) {
      return;
    }

    this.#started = true;
    this.state.recoverAfterRestart();

    if (options.schedule ?? true) {
      this.resumeScheduling();
    }
  }

  /** 唤醒调度器并开始领取排队任务。 */
  resumeScheduling(): void {
    if (!this.#started) {
      throw new GatewayError("网关尚未启动");
    }

    this.#scheduling = true;
    this.scheduler.wake();
  }

  /**
   * 关闭入站接收与新任务领取，等待正在执行的任务结束。
   * 用于停止流程的中间阶段：渠道仍在，投递仍可完成。
   */
  async pause(): Promise<void> {
    this.#started = false;
    this.#scheduling = false;
    await this.scheduler.stop();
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
    try {
      await this.pause();
    } finally {
      this.router.dispose();
      this.#listeners.clear();
      this.#started = false;
      this.#scheduling = false;
    }
  }

  /**
   * 执行一个任务。终态写入只在这里发生一次，
   * 状态库写入失败向上抛出，不进入业务失败分支。
   */
  async #runTurn(turn: Turn): Promise<void> {
    this.#emit({
      type: "turn_started",
      turnId: turn.id,
      targetKey: turn.targetKey,
      botId: turn.botId,
    });

    let outcome: TurnOutcome;

    try {
      outcome = await this.#executeTurn(turn);
    } catch (error) {
      outcome = { state: "failed", error: errorMessageOf(error) };
    }

    this.state.turns.updateState(
      turn.id,
      outcome.state,
      outcome.error === undefined ? {} : { error: outcome.error },
    );
    this.#emit({
      type: "turn_finished",
      turnId: turn.id,
      targetKey: turn.targetKey,
      state: outcome.state,
      ...(outcome.error === undefined ? {} : { error: outcome.error }),
    });
  }

  /** 准备输入、路由会话并提交执行，返回本次任务的终态。 */
  async #executeTurn(turn: Turn): Promise<TurnOutcome> {
    const message = decodeTurnPayload(turn);

    if (deliveryTargetKey(message.target) !== turn.targetKey) {
      throw new GatewayError(`Turn 目标键与入站消息不一致：${turn.id}`);
    }

    const bot = this.#bots.get(turn.botId);
    if (bot === undefined) {
      throw new GatewayError(`Bot 不存在：${turn.botId}`);
    }

    // 先准备输入，避免缺失图片等输入错误创建空会话绑定。
    const input = await buildPromptInput(message);
    const handle = await this.router.resolve(bot, message);

    let aborted = false;
    let runtimeError: string | undefined;

    const unsubscribe = handle.subscribe((event) => {
      this.#emit({
        type: "turn_event",
        turnId: turn.id,
        targetKey: turn.targetKey,
        event,
      });

      if (event.type === "error") {
        runtimeError = event.message;
      }

      if (event.type === "settled" && event.aborted) {
        aborted = true;
      }
    });

    let submitError: string | undefined;

    try {
      await handle.submit(input.text, input.images);
    } catch (error) {
      submitError = errorMessageOf(error);
    } finally {
      unsubscribe();
    }

    if (aborted) {
      return { state: "cancelled" };
    }

    if (submitError !== undefined) {
      return { state: "failed", error: submitError };
    }

    if (runtimeError !== undefined) {
      return { state: "failed", error: runtimeError };
    }

    return { state: "succeeded" };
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

function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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
