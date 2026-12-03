import { type Static, Type } from "typebox";

/**
 * 平台稳定标识。飞书 chat_id、open_id 等沿用平台原值，允许字母、数字与 `._:-`。
 */
export const IdentifierSchema = Type.String({
  minLength: 1,
  maxLength: 256,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]*$",
});

/** Bot 标识由本地配置定义，使用小写字母、数字、`-` 和 `_`。 */
export const BotIdSchema = Type.String({
  minLength: 1,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
});

/** PersonaPreset 标识与 Bot 标识使用同一套字符规则。 */
export const PersonaPresetIdSchema = Type.String({
  minLength: 1,
  maxLength: 64,
  pattern: "^[a-z0-9][a-z0-9_-]*$",
});

/** 渠道标识。当前只有 `feishu`，保留字符串形式以便登记新渠道。 */
export const ChannelIdSchema = Type.String({
  minLength: 1,
  maxLength: 32,
  pattern: "^[a-z][a-z0-9-]*$",
});

/** UTC 时间戳，统一使用 ISO 8601 格式并以 `Z` 结尾。 */
export const IsoTimestampSchema = Type.String({
  pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?Z$",
});

/** 参与对话的平台用户或机器人。 */
export const MessageActorSchema = Type.Object(
  {
    id: IdentifierSchema,
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
    isBot: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type Identifier = Static<typeof IdentifierSchema>;
export type BotId = Static<typeof BotIdSchema>;
export type PersonaPresetId = Static<typeof PersonaPresetIdSchema>;
export type ChannelId = Static<typeof ChannelIdSchema>;
export type IsoTimestamp = Static<typeof IsoTimestampSchema>;
export type MessageActor = Static<typeof MessageActorSchema>;
