import type { SQLOutputValue } from "node:sqlite";
import { StateError } from "./errors.js";
import { type InboundEventRecord, isTurnState, type SessionBinding, type Turn } from "./types.js";

export type Row = Record<string, SQLOutputValue>;

export function readString(row: Row, column: string): string {
  const value = row[column];

  if (typeof value !== "string") {
    throw new StateError(`列 ${column} 不是文本`);
  }

  return value;
}

export function readOptionalString(row: Row, column: string): string | undefined {
  const value = row[column];

  if (value === null || value === undefined) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new StateError(`列 ${column} 不是文本`);
  }

  return value;
}

export function toSessionBinding(row: Row): SessionBinding {
  const threadId = readOptionalString(row, "thread_id");
  const personaDefinition = readOptionalString(row, "persona_definition");

  return {
    targetKey: readString(row, "target_key"),
    botId: readString(row, "bot_id"),
    channel: readString(row, "channel"),
    tenantOrDomain: readString(row, "tenant_or_domain"),
    chatId: readString(row, "chat_id"),
    ...(threadId === undefined ? {} : { threadId }),
    sessionFile: readString(row, "session_file"),
    personaId: readString(row, "persona_id"),
    personaSnapshot: readString(row, "persona_snapshot"),
    ...(personaDefinition === undefined ? {} : { personaDefinition }),
    createdAt: readString(row, "created_at"),
    updatedAt: readString(row, "updated_at"),
  };
}

export function toInboundEventRecord(row: Row): InboundEventRecord {
  return {
    botId: readString(row, "bot_id"),
    eventId: readString(row, "event_id"),
    targetKey: readString(row, "target_key"),
    receivedAt: readString(row, "received_at"),
  };
}

export function toTurn(row: Row): Turn {
  const state = readString(row, "state");
  if (!isTurnState(state)) {
    throw new StateError(`未知的 Turn 状态：${state}`);
  }

  const startedAt = readOptionalString(row, "started_at");
  const finishedAt = readOptionalString(row, "finished_at");
  const error = readOptionalString(row, "error");
  const payloadJson = readOptionalString(row, "payload_json");

  return {
    id: readString(row, "id"),
    botId: readString(row, "bot_id"),
    eventId: readString(row, "event_id"),
    targetKey: readString(row, "target_key"),
    state,
    createdAt: readString(row, "created_at"),
    updatedAt: readString(row, "updated_at"),
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(finishedAt === undefined ? {} : { finishedAt }),
    ...(error === undefined ? {} : { error }),
    ...(payloadJson === undefined ? {} : { payloadJson }),
  };
}
