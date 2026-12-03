import type { PiImConfig } from "../config/schema.js";
import type { InboundMessage } from "../contracts/message.js";
import { deliveryTargetKey } from "../contracts/target.js";
import type { Bot } from "../domain/bot.js";
import type { StateStore } from "../state/store.js";
import { TURN_STATES } from "../state/types.js";
import type { SessionRouter } from "./router.js";

/** 网关支持的控制命令。 */
export const COMMAND_NAMES = ["/help", "/status", "/new", "/stop", "/steer", "/compact"] as const;

export type CommandName = (typeof COMMAND_NAMES)[number];

/** 必须立即执行、不能排在运行中回合之后的命令。 */
const IMMEDIATE_COMMANDS: readonly CommandName[] = ["/stop", "/steer"];

export interface CommandServices {
  state: StateStore;
  router: SessionRouter;
  config: PiImConfig;
  startedAt: string;
  beginAbortRequest: (turnId: string) => void;
  finishAbortRequest: (turnId: string) => void;
}

export function isKnownCommand(name: string): name is CommandName {
  return (COMMAND_NAMES as readonly string[]).includes(name);
}

export function isImmediateCommand(name: string): boolean {
  return (IMMEDIATE_COMMANDS as readonly string[]).includes(name);
}

/** 命令权限：管理员或命令白名单（含通配符）。 */
export function commandAllowed(bot: Bot, senderId: string, name: string): boolean {
  if (bot.access.admins.includes(senderId)) {
    return true;
  }

  const allow = bot.access.commands.allow;

  return allow.includes("*") || allow.includes(name);
}

/** 取命令名之后的文本参数。 */
export function commandArgs(message: InboundMessage): string {
  const text = textOf(message).trim();
  const firstSpace = text.search(/\s/);

  return firstSpace < 0 ? "" : text.slice(firstSpace).trim();
}

function textOf(message: InboundMessage): string {
  return message.blocks
    .filter((block) => block.kind === "text")
    .map((block) => (block.kind === "text" ? block.text : ""))
    .join("\n");
}

/**
 * 执行一条控制命令，返回回复文本。回复由调用方通过渠道投递，
 * 命令本身不进入 Pi 模型。
 */
export async function executeCommand(
  services: CommandServices,
  bot: Bot,
  message: InboundMessage,
  name: CommandName,
): Promise<string> {
  const targetKey = deliveryTargetKey(message.target);

  switch (name) {
    case "/help":
      return helpText();
    case "/status":
      return statusText(services, bot, message);
    case "/new":
      return newSessionText(services, targetKey);
    case "/stop":
      return stopText(services, targetKey);
    case "/steer":
      return steerText(services, targetKey, commandArgs(message));
    case "/compact":
      return compactText(services, bot, message, targetKey);
  }
}

function helpText(): string {
  const lines = [
    "可用命令：",
    "/help — 查看命令列表",
    "/status — 查看当前会话与队列状态",
    "/new — 解除当前会话绑定，下一条消息新建会话",
    "/stop — 停止当前正在执行的回答",
    "/steer <文字> — 向正在执行的回答补充说明",
    "/compact — 压缩当前会话上下文",
  ];

  return lines.join("\n");
}

function statusText(services: CommandServices, bot: Bot, message: InboundMessage): string {
  const targetKey = deliveryTargetKey(message.target);
  const handle = services.router.getHandle(targetKey);
  const binding = services.state.bindings.findByTargetKey(targetKey);
  const counts = TURN_STATES.map(
    (state) => `${state} ${services.state.turns.countByState(state)}`,
  ).join("，");

  return [
    `Bot：${bot.id}（${bot.channel}）`,
    `人格：${binding?.personaId ?? bot.personaId}`,
    `会话：${binding === undefined ? "未建立" : handle === undefined ? "已绑定未加载" : "已加载"}`,
    `状态：${handle?.isBusy === true ? "正在执行" : "空闲"}`,
    `模型：${handle?.model === undefined ? "Pi 默认" : `${handle.model.provider}/${handle.model.id}`}`,
    `队列：${counts}`,
  ].join("\n");
}

function newSessionText(services: CommandServices, targetKey: string): string {
  const handle = services.router.getHandle(targetKey);

  if (handle?.isBusy === true) {
    return "会话正在执行，暂时无法新建会话。可以先用 /stop 停止当前回答。";
  }

  const queued = services.state.turns
    .listByTarget(targetKey)
    .filter((turn) => turn.state === "queued").length;

  if (queued > 0) {
    return `队列中还有 ${queued} 条待处理消息，暂不新建会话。`;
  }

  const dropped = services.router.drop(targetKey);

  return dropped
    ? "已解除当前会话绑定并释放缓存，旧会话文件保留。下一条消息将使用默认人格新建会话。"
    : "当前没有已绑定的会话，下一条消息会直接新建会话。";
}

async function stopText(services: CommandServices, targetKey: string): Promise<string> {
  const turnId = runningTurnId(services, targetKey);
  if (turnId === undefined) {
    return "当前没有正在执行的任务。";
  }

  const handle = await waitForHandle(services, targetKey, turnId);
  if (services.state.turns.find(turnId)?.state !== "running") {
    return "要停止的任务已结束。";
  }

  if (handle === undefined) {
    return "会话正在准备，请稍后重试 /stop。";
  }

  services.beginAbortRequest(turnId);
  try {
    await handle.abort();
  } finally {
    services.finishAbortRequest(turnId);
  }

  return "已停止当前回答。排队中的消息保持不变。";
}

async function steerText(
  services: CommandServices,
  targetKey: string,
  text: string,
): Promise<string> {
  if (text === "") {
    return "用法：/steer <需要补充的文字>";
  }

  const turnId = runningTurnId(services, targetKey);
  if (turnId === undefined) {
    return "当前没有正在执行的任务，请直接发送这条消息。";
  }

  const handle = await waitForHandle(services, targetKey, turnId);
  if (services.state.turns.find(turnId)?.state !== "running") {
    return "要补充的任务已结束，请直接发送这条消息。";
  }

  if (handle === undefined) {
    return "会话正在准备，请稍后重试 /steer。";
  }

  await handle.steer(text);

  return "已把补充说明交给正在执行的回答。";
}

/**
 * 等待正在创建的会话就绪。/stop 与 /steer 可能在会话建立过程中到达，
 * 短暂等待比直接报错更符合预期。
 */
async function waitForHandle(
  services: CommandServices,
  targetKey: string,
  turnId: string,
  timeoutMs = 2000,
): Promise<Awaited<ReturnType<CommandServices["router"]["resolve"]>> | undefined> {
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const handle = services.router.getHandle(targetKey);

    if (handle !== undefined) {
      return handle;
    }

    if (services.state.turns.find(turnId)?.state !== "running" || Date.now() > deadline) {
      return undefined;
    }

    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function runningTurnId(services: CommandServices, targetKey: string): string | undefined {
  return services.state.turns.listByTarget(targetKey).find((turn) => turn.state === "running")?.id;
}

async function compactText(
  services: CommandServices,
  bot: Bot,
  message: InboundMessage,
  targetKey: string,
): Promise<string> {
  if (services.state.bindings.findByTargetKey(targetKey) === undefined) {
    return "当前没有已建立的会话，无法压缩。";
  }

  const handle = await services.router.resolve(bot, message);
  if (handle.isBusy) {
    return "会话正在执行，暂时无法压缩。可以先用 /stop 停止当前回答。";
  }

  await handle.compact();

  return "已压缩当前会话上下文。";
}
