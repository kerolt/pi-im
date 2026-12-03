import {
  type CardActionEvent,
  createLarkChannel,
  type LarkChannel,
  type LarkChannelOptions,
  type NormalizedMessage,
  type ResourceType,
  type SendInput,
  type SendOptions,
  type SendResult,
} from "@larksuiteoapi/node-sdk";

import { FeishuTransportError, toFeishuTransportError, withTransportError } from "./errors.js";

export interface FeishuStreamController {
  readonly messageId: string;
  append(chunk: string): Promise<void>;
  setContent(content: string): Promise<void>;
}

export interface FeishuTransportHandlers {
  message: (message: NormalizedMessage) => void | Promise<void>;
  cardAction?: (event: CardActionEvent) => void | Promise<void>;
  error?: (error: unknown) => void;
  reconnecting?: () => void;
  reconnected?: () => void;
}

export interface FeishuMessageSender {
  senderId?: string;
  senderType?: string;
}

/** 机器人自身信息，用于自检结果展示。 */
export interface FeishuBotInfo {
  openId: string;
  name?: string;
}

/**
 * 飞书传输层边界。生产环境始终包装官方 `LarkChannel`，
 * 测试不注入替代实现。
 */
export interface FeishuTransport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(handlers: FeishuTransportHandlers): () => void;
  send(to: string, input: SendInput, options?: SendOptions): Promise<SendResult>;
  stream(
    to: string,
    producer: (controller: FeishuStreamController) => Promise<void>,
    options?: SendOptions,
  ): Promise<SendResult>;
  /** 通过 im.v1.messageResource.get 读取聊天附件。 */
  downloadMessageResource(messageId: string, fileKey: string, type: ResourceType): Promise<Buffer>;
  /** 读取被回复消息的发送者，用于确认群聊回复针对当前 Bot。 */
  getMessage(messageId: string): Promise<FeishuMessageSender | undefined>;
  /** 更新已发送卡片的内容。 */
  updateCard(messageId: string, card: object): Promise<void>;
  /** 当前 Bot 的 open_id，来自 SDK 连接后的机器人身份。 */
  botOpenId(): string | undefined;
  /** 用最小权限接口读取机器人自身信息，校验凭据与网络。 */
  probeBot(): Promise<FeishuBotInfo>;
  connectionState?(): string | undefined;
}

export function createRealFeishuTransport(options: LarkChannelOptions): FeishuTransport {
  return wrapLarkChannel(createLarkChannel(options));
}

export function wrapLarkChannel(channel: LarkChannel): FeishuTransport {
  return {
    connect: () => withTransportError("飞书连接", () => channel.connect()),
    disconnect: () => withTransportError("飞书断开", () => channel.disconnect()),
    subscribe: (handlers) =>
      channel.on({
        message: handlers.message,
        ...(handlers.cardAction === undefined ? {} : { cardAction: handlers.cardAction }),
        ...(handlers.error === undefined
          ? {}
          : {
              error: (error: unknown) =>
                handlers.error?.(toFeishuTransportError(error, "飞书渠道")),
            }),
        ...(handlers.reconnecting === undefined ? {} : { reconnecting: handlers.reconnecting }),
        ...(handlers.reconnected === undefined ? {} : { reconnected: handlers.reconnected }),
      }),
    send: (to, input, options) =>
      withTransportError("飞书发送", () => channel.send(to, input, options)),
    stream: (to, producer, options) =>
      withTransportError("飞书流式发送", () =>
        channel.stream(to, { markdown: (controller) => producer(controller) }, options),
      ),
    downloadMessageResource: (messageId, fileKey, type) =>
      withTransportError("飞书读取消息资源", async () => {
        const response = await channel.rawClient.im.v1.messageResource.get({
          params: { type },
          path: { message_id: messageId, file_key: fileKey },
        });
        const chunks: Buffer[] = [];

        for await (const chunk of response.getReadableStream()) {
          chunks.push(Buffer.from(chunk as Uint8Array));
        }

        return Buffer.concat(chunks);
      }),
    getMessage: (messageId) =>
      withTransportError("飞书读取被回复消息", async () => {
        const response = await channel.rawClient.im.v1.message.get({
          path: { message_id: messageId },
        });
        const sender = response.data?.items?.[0]?.sender;

        return sender === undefined
          ? undefined
          : {
              ...(sender.id === undefined ? {} : { senderId: sender.id }),
              ...(sender.sender_type === undefined ? {} : { senderType: sender.sender_type }),
            };
      }),
    botOpenId: () => channel.botIdentity?.openId,
    probeBot: () =>
      withTransportError("飞书自检", async () => {
        const response = await channel.rawClient.request<{
          code?: number;
          msg?: string;
          bot?: { open_id?: string; app_name?: string };
        }>({ url: "/open-apis/bot/v3/info", method: "GET" });
        const body = unwrapResponse(response);

        if (body.code !== 0) {
          throw new FeishuTransportError(
            `自检失败：${body.msg ?? "未知错误"}${body.code === undefined ? "" : `（平台码 ${body.code}）`}`,
            body.code === undefined ? {} : { code: body.code },
          );
        }

        const openId = body.bot?.open_id;

        if (openId === undefined || openId === "") {
          throw new FeishuTransportError("自检失败：飞书未返回机器人 open_id");
        }

        return {
          openId,
          ...(body.bot?.app_name === undefined ? {} : { name: body.bot.app_name }),
        };
      }),
    updateCard: (messageId, card) =>
      withTransportError("飞书更新卡片", () => channel.updateCard(messageId, card)),
    connectionState: () => channel.getConnectionStatus()?.state,
  };
}

/** HTTP 客户端可能直接返回响应体，也可能包在 `data` 中。 */
function unwrapResponse<T>(response: T | { data?: T }): T {
  if (typeof response === "object" && response !== null && "data" in response) {
    const data = (response as { data?: T }).data;

    if (data !== undefined) {
      return data;
    }
  }

  return response as T;
}
