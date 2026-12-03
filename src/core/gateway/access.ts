import type { InboundMessage } from "../contracts/message.js";
import type { Bot } from "../domain/bot.js";

/** 访问控制拒绝原因，属于业务拒绝，不抛异常。 */
export type AccessRejectionReason =
  | "sender_not_allowed"
  | "group_not_allowed"
  | "command_not_allowed"
  | "bot_message_not_allowed"
  | "mention_required";

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; reason: AccessRejectionReason; detail: string };

/**
 * 按 Bot 的访问策略判断一条入站消息是否允许触发 Turn。
 * 管理员跳过白名单与命令权限检查，但仍需遵守机器人消息规则。
 */
export function evaluateAccess(bot: Bot, message: InboundMessage): AccessDecision {
  const senderId = message.sender.id;
  const isAdmin = bot.access.admins.includes(senderId);

  if (message.sender.isBot && !bot.access.groupTrigger.respondToBots) {
    return reject("bot_message_not_allowed", `未允许响应 Bot 消息：${senderId}`);
  }

  if (message.conversation.type === "direct") {
    if (!isAdmin && !message.sender.isBot && !bot.access.directUsers.includes(senderId)) {
      return reject("sender_not_allowed", `私聊用户不在白名单：${senderId}`);
    }
  } else {
    if (!isAdmin && !bot.access.groups.includes(message.target.chatId)) {
      return reject("group_not_allowed", `群聊不在白名单：${message.target.chatId}`);
    }

    if (bot.access.groupTrigger.requireMention && message.trigger.kind === "direct") {
      return reject("mention_required", "群聊消息需要 @机器人 或直接回复");
    }
  }

  if (message.trigger.kind === "command") {
    const command = message.trigger.command;
    const allow = bot.access.commands.allow;

    if (!isAdmin && !allow.includes("*") && !allow.includes(command)) {
      return reject("command_not_allowed", `命令未被允许：${command}`);
    }
  }

  return { allowed: true };
}

function reject(reason: AccessRejectionReason, detail: string): AccessDecision {
  return { allowed: false, reason, detail };
}
