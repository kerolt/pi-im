import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { basename } from "node:path";
import { type Static, Type } from "typebox";
import type { PiImConfig } from "../config/schema.js";
import type { ChannelCapabilities } from "../contracts/channel.js";
import type { OutboundMessage } from "../contracts/message.js";
import type { DeliveryTarget } from "../contracts/target.js";
import { createParser } from "../contracts/validation.js";
import type { SessionBinding } from "../state/types.js";
import { ControlError } from "./errors.js";

const CHAT_ID = Type.String({ minLength: 1, maxLength: 256 });
const TENANT = Type.String({ minLength: 1, maxLength: 256 });

/** 主动投递的附件。path 必须是绝对路径，name 缺省取文件名。 */
export const SendAttachmentSchema = Type.Object(
  {
    kind: Type.Union([Type.Literal("image"), Type.Literal("file")]),
    path: Type.String({ minLength: 1, maxLength: 4096, pattern: "^/" }),
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
  },
  { additionalProperties: false },
);

export type SendAttachment = Static<typeof SendAttachmentSchema>;

const sendCommonProperties = {
  botId: Type.String({ minLength: 1, maxLength: 128 }),
  chatId: CHAT_ID,
  threadId: Type.Optional(Type.String({ minLength: 1, maxLength: 256 })),
  tenantOrDomain: Type.Optional(TENANT),
};

/**
 * `POST /v1/send` 请求体。text 与 attachments 至少提供一个，
 * 附件最多 10 个。
 */
export const SendBodySchema = Type.Union([
  Type.Object(
    {
      ...sendCommonProperties,
      text: Type.String({ minLength: 1, maxLength: 30000 }),
      attachments: Type.Optional(Type.Array(SendAttachmentSchema, { minItems: 1, maxItems: 10 })),
    },
    { additionalProperties: false },
  ),
  Type.Object(
    {
      ...sendCommonProperties,
      text: Type.Optional(Type.String({ minLength: 1, maxLength: 30000 })),
      attachments: Type.Array(SendAttachmentSchema, { minItems: 1, maxItems: 10 }),
    },
    { additionalProperties: false },
  ),
]);

export type SendBody = Static<typeof SendBodySchema>;

export const parseSendBody = createParser(SendBodySchema, "send 请求");

export interface SendResponse {
  messageId: string;
  target: DeliveryTarget;
}

/**
 * 解析投递目标。显式传入 `tenantOrDomain` 时直接使用；
 * 否则按 botId、chatId 与可选 threadId 在会话绑定中查找，
 * 只接受唯一取值，并校验渠道与 Bot 当前渠道一致。
 */
export function resolveSendTarget(input: {
  config: PiImConfig;
  bindings: readonly SessionBinding[];
  request: Pick<SendBody, "botId" | "chatId" | "threadId" | "tenantOrDomain">;
}): DeliveryTarget {
  const bot = input.config.bots.find((candidate) => candidate.id === input.request.botId);

  if (bot === undefined) {
    throw new ControlError(404, `Bot 不存在：${input.request.botId}`);
  }

  const base = {
    botId: bot.id,
    channel: bot.channel,
    chatId: input.request.chatId,
    ...(input.request.threadId === undefined ? {} : { threadId: input.request.threadId }),
  };

  if (input.request.tenantOrDomain !== undefined) {
    return { ...base, tenantOrDomain: input.request.tenantOrDomain };
  }

  const matches = input.bindings.filter(
    (binding) =>
      binding.botId === bot.id &&
      binding.chatId === input.request.chatId &&
      (input.request.threadId === undefined || binding.threadId === input.request.threadId),
  );
  const channels = [...new Set(matches.map((binding) => binding.channel))];

  if (channels.some((channel) => channel !== bot.channel)) {
    throw new ControlError(
      400,
      `目标渠道 ${channels.join("，")} 与 Bot 渠道 ${bot.channel} 不一致`,
    );
  }

  const tenants = [...new Set(matches.map((binding) => binding.tenantOrDomain))];

  if (tenants.length === 1) {
    return { ...base, tenantOrDomain: tenants[0] ?? "" };
  }

  if (tenants.length > 1) {
    throw new ControlError(
      400,
      `无法据此推导 tenantOrDomain：存在 ${tenants.length} 个取值，请显式传入`,
    );
  }

  throw new ControlError(400, "找不到对应的会话绑定，请显式传入 tenantOrDomain");
}

/** 附件必须存在且可读，错误信息附具体路径。 */
export async function assertAttachmentsReadable(
  attachments: readonly SendAttachment[],
): Promise<void> {
  for (const attachment of attachments) {
    try {
      await access(attachment.path, constants.R_OK);
    } catch {
      throw new ControlError(400, `附件不存在或不可读：${attachment.path}`);
    }
  }
}

/** 按内容块构造主动投递消息，文本格式按渠道能力选择。 */
export function buildSendMessage(input: {
  request: SendBody;
  target: DeliveryTarget;
  capabilities: ChannelCapabilities;
}): OutboundMessage {
  const blocks: OutboundMessage["blocks"] = [];

  if (input.request.text !== undefined && input.request.text !== "") {
    blocks.push({
      kind: "text",
      text: input.request.text,
      format: input.capabilities.markdown ? "markdown" : "plain",
    });
  }

  for (const attachment of input.request.attachments ?? []) {
    const source = { kind: "localPath" as const, path: attachment.path };

    if (attachment.kind === "image") {
      blocks.push({ kind: "image", source });
      continue;
    }

    blocks.push({
      kind: "file",
      source,
      name: attachment.name ?? basename(attachment.path),
    });
  }

  return { target: input.target, blocks };
}
