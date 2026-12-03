import type { ChannelManager } from "../channel/manager.js";
import type { ResolvedCredentials } from "../config/credentials.js";
import type { PiImConfig } from "../config/schema.js";
import type { Bot } from "../domain/bot.js";
import type { PersonaPreset } from "../domain/persona.js";
import type { Gateway } from "../gateway/gateway.js";
import type { StateStore } from "../state/store.js";
import { TURN_STATES, type TurnResolutionAction, type TurnState } from "../state/types.js";
import { ControlError } from "./errors.js";
import type {
  BotDetail,
  BotSummary,
  ChannelStatus,
  PersonaSummary,
  ResolveUnknownResult,
  SessionSummary,
  StatusResponse,
  UnknownTurnSummary,
} from "./types.js";

export interface ControlServiceOptions {
  config: PiImConfig;
  personas: ReadonlyMap<string, PersonaPreset>;
  credentials: ResolvedCredentials;
  state: StateStore;
  gateway: Gateway;
  channelManager?: ChannelManager;
  startedAt?: string;
}

/**
 * 控制应用服务。传输层只负责解析请求与序列化响应，
 * HTTP 与未来的 Web 传输共用这一组只读方法。
 */
export class ControlService {
  readonly #config: PiImConfig;
  readonly #personas: ReadonlyMap<string, PersonaPreset>;
  readonly #credentials: ResolvedCredentials;
  readonly #state: StateStore;
  readonly #gateway: Gateway;
  readonly #channelManager: ChannelManager | undefined;
  readonly #startedAt: string;

  constructor(options: ControlServiceOptions) {
    this.#config = options.config;
    this.#personas = options.personas;
    this.#credentials = options.credentials;
    this.#state = options.state;
    this.#gateway = options.gateway;
    this.#channelManager = options.channelManager;
    this.#startedAt = options.startedAt ?? new Date().toISOString();
  }

  status(): StatusResponse {
    const counts = {} as Record<TurnState, number>;

    for (const state of TURN_STATES) {
      counts[state] = this.#state.turns.countByState(state);
    }

    return {
      gateway: {
        pid: process.pid,
        startedAt: this.#startedAt,
        uptimeSeconds: Math.max(0, Math.floor((Date.now() - Date.parse(this.#startedAt)) / 1000)),
      },
      channels: this.#channels(),
      queue: counts,
      database: this.#state.info(),
      sessions: { bindings: this.#state.bindings.list().length },
    };
  }

  listBots(): BotSummary[] {
    return this.#config.bots.map((bot) => botSummary(bot, this.#credentials));
  }

  getBot(id: string): BotDetail {
    const bot = this.#config.bots.find((candidate) => candidate.id === id);

    if (bot === undefined) {
      throw new ControlError(404, `Bot 不存在：${id}`);
    }

    return {
      ...botSummary(bot, this.#credentials),
      workspace: bot.workspace,
      busyStrategy: bot.busyStrategy,
      access: bot.access,
    };
  }

  listPersonas(): PersonaSummary[] {
    return [...this.#personas.values()].map((persona) => ({
      id: persona.id,
      name: persona.name,
      ...(persona.description === undefined ? {} : { description: persona.description }),
    }));
  }

  getPersona(id: string): PersonaPreset {
    const persona = this.#personas.get(id);

    if (persona === undefined) {
      throw new ControlError(404, `PersonaPreset 不存在：${id}`);
    }

    return persona;
  }

  listSessions(): SessionSummary[] {
    return this.#state.bindings.list().map((binding) => ({
      targetKey: binding.targetKey,
      botId: binding.botId,
      channel: binding.channel,
      tenantOrDomain: binding.tenantOrDomain,
      chatId: binding.chatId,
      ...(binding.threadId === undefined ? {} : { threadId: binding.threadId }),
      personaId: binding.personaId,
      sessionFile: binding.sessionFile,
      createdAt: binding.createdAt,
      updatedAt: binding.updatedAt,
    }));
  }

  listUnknownTurns(): UnknownTurnSummary[] {
    return this.#state.turns.listByState("unknown").map((turn) => ({
      id: turn.id,
      botId: turn.botId,
      eventId: turn.eventId,
      targetKey: turn.targetKey,
      createdAt: turn.createdAt,
      updatedAt: turn.updatedAt,
      ...(turn.error === undefined ? {} : { error: turn.error }),
    }));
  }

  resolveUnknown(id: string, action: TurnResolutionAction): ResolveUnknownResult {
    const turn = this.#state.turns.find(id);

    if (turn === undefined) {
      throw new ControlError(404, `Turn 不存在：${id}`);
    }

    if (turn.state !== "unknown") {
      throw new ControlError(409, `Turn 不是 unknown 状态：${id}`);
    }

    const resolved = this.#state.turns.resolveUnknown(id, action);
    this.#gateway.scheduler.wake();

    return { id: resolved.id, state: resolved.state, targetKey: resolved.targetKey };
  }

  #channels(): ChannelStatus[] {
    return this.#channelManager?.statuses() ?? [];
  }
}

function botSummary(bot: Bot, credentials: ResolvedCredentials): BotSummary {
  return {
    id: bot.id,
    name: bot.name,
    channel: bot.channel,
    enabled: bot.enabled,
    personaId: bot.personaId,
    credentialRef: bot.credentialRef,
    hasCredential: credentials[bot.credentialRef] !== undefined,
    ...(bot.model === undefined ? {} : { model: bot.model }),
  };
}
