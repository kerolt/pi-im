import { type Static, Type } from "typebox";
import { createParser } from "../contracts/validation.js";
import { BotSchema } from "../domain/bot.js";

/** 配置文件格式版本。字段含义变化时递增。 */
export const CONFIG_SCHEMA_VERSION = 1;

/** 网关运行时限制。全局并发上限同时约束模型请求与工具执行。 */
export const RuntimeConfigSchema = Type.Object(
  {
    maxConcurrentTurns: Type.Integer({ minimum: 1, maximum: 64 }),
  },
  { additionalProperties: false },
);

export type RuntimeConfig = Static<typeof RuntimeConfigSchema>;

/**
 * `~/.pi/agent/im/config.json` 的内容。
 * 普通配置只保存机器人配置和运行时限制，凭据值存放在独立的凭据文件。
 */
export const PiImConfigSchema = Type.Object(
  {
    schemaVersion: Type.Literal(CONFIG_SCHEMA_VERSION),
    runtime: RuntimeConfigSchema,
    bots: Type.Array(BotSchema, { maxItems: 64 }),
  },
  { additionalProperties: false },
);

export type PiImConfig = Static<typeof PiImConfigSchema>;

export const parsePiImConfig = createParser(PiImConfigSchema, "PiImConfig");

/** 默认配置：没有机器人，并发上限为 4。 */
export function defaultPiImConfig(): PiImConfig {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    runtime: { maxConcurrentTurns: 4 },
    bots: [],
  };
}
