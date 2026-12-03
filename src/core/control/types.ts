import type { ChannelConnectionState } from "../contracts/channel.js";
import type { Bot } from "../domain/bot.js";
import type { PersonaPreset } from "../domain/persona.js";
import type { StateDatabaseInfo, TurnState } from "../state/types.js";

export interface GatewayStatus {
  pid: number;
  startedAt: string;
  uptimeSeconds: number;
}

/** 渠道真实运行状态。没有适配器时该渠道不会出现。 */
export interface ChannelStatus {
  botId: string;
  channel: string;
  state: ChannelConnectionState;
  detail?: string;
  updatedAt: string;
}

export interface StatusResponse {
  gateway: GatewayStatus;
  channels: ChannelStatus[];
  queue: Record<TurnState, number>;
  database: StateDatabaseInfo;
  sessions: { bindings: number };
}

export interface BotSummary {
  id: string;
  name: string;
  channel: string;
  enabled: boolean;
  personaId: string;
  credentialRef: string;
  hasCredential: boolean;
  model?: { provider: string; id: string };
}

export interface BotDetail extends BotSummary {
  workspace: string;
  busyStrategy: Bot["busyStrategy"];
  access: Bot["access"];
}

export interface PersonaSummary {
  id: string;
  name: string;
  description?: string;
}

export interface SessionSummary {
  targetKey: string;
  botId: string;
  channel: string;
  tenantOrDomain: string;
  chatId: string;
  threadId?: string;
  personaId: string;
  sessionFile: string;
  createdAt: string;
  updatedAt: string;
}

export interface UnknownTurnSummary {
  id: string;
  botId: string;
  eventId: string;
  targetKey: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface ResolveUnknownResult {
  id: string;
  state: TurnState;
  targetKey: string;
}

export type { PersonaPreset };
