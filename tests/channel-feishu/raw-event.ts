import type { RawMessageEvent } from "@larksuiteoapi/node-sdk";

export interface RawEventOptions {
  eventId?: string;
  tenantKey?: string;
  messageId?: string;
  chatId?: string;
  chatType?: "p2p" | "group";
  senderId?: string;
  senderIsBot?: boolean;
  messageType?: string;
  content?: object;
  mentions?: RawMessageEvent["message"]["mentions"];
  parentId?: string;
  rootId?: string;
  threadId?: string;
  createTime?: number;
}

export type RawEvent = RawMessageEvent & { event_id: string; tenant_key: string };

/** 构造真实飞书事件结构，供 SDK normalize 使用。 */
export function rawEvent(options: RawEventOptions = {}): RawEvent {
  return {
    event_id: options.eventId ?? "evt_test",
    tenant_key: options.tenantKey ?? "tenant_test",
    sender: {
      sender_id: { open_id: options.senderId ?? "ou_user", user_id: "u_test" },
      sender_type: options.senderIsBot === true ? "app" : "user",
      tenant_key: options.tenantKey ?? "tenant_test",
    },
    message: {
      message_id: options.messageId ?? "om_test",
      chat_id: options.chatId ?? "oc_test",
      chat_type: options.chatType ?? "p2p",
      message_type: options.messageType ?? "text",
      content: JSON.stringify(options.content ?? { text: "你好" }),
      create_time: String(options.createTime ?? 1764800000000),
      ...(options.mentions === undefined ? {} : { mentions: options.mentions }),
      ...(options.parentId === undefined ? {} : { parent_id: options.parentId }),
      ...(options.rootId === undefined ? {} : { root_id: options.rootId }),
      ...(options.threadId === undefined ? {} : { thread_id: options.threadId }),
    },
  };
}
