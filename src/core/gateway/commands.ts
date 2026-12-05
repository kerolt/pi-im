import { stat } from "node:fs/promises";
import { resolveWorkspacePath } from "../config/paths.js";
import type { PiImConfig } from "../config/schema.js";
import { isMissingPath } from "../config/store.js";
import {
  COMMAND_NAMES,
  COMMAND_SPECS,
  type CommandName,
  type CommandSpec,
} from "../contracts/commands.js";
import type { InboundMessage } from "../contracts/message.js";
import { deliveryTargetKey } from "../contracts/target.js";
import type { Bot, ModelRef } from "../domain/bot.js";
import type { PersonaPreset } from "../domain/persona.js";
import type { SessionHandle } from "../runtime/session-handle.js";
import type { StateStore } from "../state/store.js";
import { GatewayError } from "./errors.js";
import type { SessionRouter } from "./router.js";

/** 命令别名与规范名的对应关系。 */
export const COMMAND_ALIASES = { "/persona": "/preset" } as const;

export type CommandAlias = keyof typeof COMMAND_ALIASES;

/** 必须立即执行、不能排在运行中回合之后的命令。 */
const IMMEDIATE_COMMANDS: readonly CommandName[] = ["/stop", "/steer", "/workspace"];

export interface CommandServices {
  state: StateStore;
  router: SessionRouter;
  config: PiImConfig;
  startedAt: string;
  beginAbortRequest: (turnId: string) => void;
  finishAbortRequest: (turnId: string) => void;
  /** 当前可用人格，解析回调保证切人格后读到最新值。 */
  personas: () => ReadonlyMap<string, PersonaPreset>;
  /**
   * 切换 Bot 的默认人格：先写配置文件，成功后更新内存中的 Bot。
   * 返回更新后的 Bot。
   */
  switchPersona: (botId: string, personaId: string) => Promise<Bot>;
  /** 模型目录：可用模型、已注册模型与已注册 provider。 */
  modelCatalog: () => Promise<ModelCatalog>;
  /**
   * 切换或清除 Bot 的默认模型：先写配置文件，成功后更新内存中的 Bot。
   * `model` 为 undefined 时清除默认模型。
   */
  switchModel: (botId: string, model: ModelRef | undefined) => Promise<Bot>;
  deleteWorkspace: (targetKey: string) => void;
  setWorkspace: (targetKey: string, workspace: string) => Promise<void>;
}
/** 模型目录快照，全部为 `provider/id` 形式的真实模型定义。 */
export interface ModelCatalog {
  /** 本机可用的模型；没有配置凭据时列出已注册模型。 */
  available: readonly ModelRef[];
  /** `available` 是否来自凭据已配置的可用性快照。 */
  credentialsConfigured: boolean;
  /** 已注册的全部模型，包含未配置凭据的 provider。 */
  registered: readonly ModelRef[];
  /** 已注册的 provider ID。 */
  providers: readonly string[];
}

/** 把别名折算成规范名，未知命令原样返回。 */
export function normalizeCommandName(name: string): string {
  const aliases: Readonly<Record<string, string>> = COMMAND_ALIASES;

  return aliases[name] ?? name;
}

export function isKnownCommand(name: string): name is CommandName {
  return (COMMAND_NAMES as readonly string[]).includes(normalizeCommandName(name));
}

export function isImmediateCommand(name: string): boolean {
  return (IMMEDIATE_COMMANDS as readonly string[]).includes(normalizeCommandName(name));
}

/** 命令权限：管理员或命令白名单（含通配符）。别名与规范名均可写入白名单。 */
export function commandAllowed(bot: Bot, senderId: string, name: string): boolean {
  if (bot.access.admins.includes(senderId)) {
    return true;
  }

  const allow = bot.access.commands.allow;
  const canonical = normalizeCommandName(name);

  return allow.includes("*") || allow.includes(name) || allow.includes(canonical);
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
  rawName: string,
): Promise<string> {
  const targetKey = deliveryTargetKey(message.target);
  const name = normalizeCommandName(rawName);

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
    case "/preset":
      return presetText(services, bot, message);
    case "/model":
      return modelText(services, bot, message, targetKey);
    case "/workspace":
      return workspaceText(services, bot, message, targetKey);
    case "/history":
      return historyText(services, bot, message, targetKey);
    default:
      throw new GatewayError(`未知命令：${rawName}`);
  }
}

function helpText(specs: readonly CommandSpec[] = COMMAND_SPECS): string {
  const lines = ["可用命令："];

  for (const spec of specs) {
    const usage = spec.usage === undefined ? spec.name : `${spec.name} ${spec.usage}`;
    const admin = spec.adminOnly === true ? "（仅管理员）" : "";
    // /preset 的别名不在面板里，只在帮助文本里说明。
    const alias = spec.name === "/preset" ? "，别名 /persona" : "";
    lines.push(`${usage} — ${spec.description}${admin}${alias}`);
  }

  return lines.join("\n");
}

function statusText(services: CommandServices, bot: Bot, message: InboundMessage): string {
  const targetKey = deliveryTargetKey(message.target);
  const handle = services.router.getHandle(targetKey);
  const binding = services.state.bindings.findByTargetKey(targetKey);
  const workspace = services.state.workspaces.findByTargetKey(targetKey);

  return [
    `Bot：${bot.id}（${bot.channel}）`,
    `人格：${binding?.personaId ?? bot.personaId}`,
    `会话：${binding === undefined ? "未建立" : handle === undefined ? "已绑定未加载" : "已加载"}`,
    `状态：${handle?.isBusy === true ? "正在执行" : "空闲"}`,
    `模型：${handle?.model === undefined ? "Pi 默认" : `${handle.model.provider}/${handle.model.id}`}`,
    contextWindowText(handle),
    `工作区：${workspace?.workspace ?? bot.workspace}`,
  ].join("\n");
}

/** 上下文占用；未加载的会话与尚未产生模型响应的会话分别给出明确说明。 */
function contextWindowText(handle: SessionHandle | undefined): string {
  const usage = handle?.contextUsage;

  if (usage === undefined) return "上下文窗口：未加载";

  const window = `${formatTokens(usage.contextWindow)} tokens`;

  if (usage.tokens === null || usage.percent === null) {
    return `上下文窗口：待统计 / ${window}`;
  }

  return `上下文窗口：${formatTokens(usage.tokens)} / ${window}（${Math.round(usage.percent)}%）`;
}

/** 千位分隔，便于在聊天里读大数。 */
function formatTokens(tokens: number): string {
  return tokens.toLocaleString("en-US");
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

  services.deleteWorkspace(targetKey);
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

/** 查看或切换 Bot 的默认人格。 */
async function presetText(
  services: CommandServices,
  bot: Bot,
  message: InboundMessage,
): Promise<string> {
  const personas = services.personas();
  const requested = commandArgs(message)
    .split(/\s+/)
    .filter((part) => part !== "")[0];

  if (requested === undefined) {
    return presetListText(bot, personas);
  }

  if (!bot.access.admins.includes(message.sender.id)) {
    return "只有管理员可以切换人格。";
  }

  const target = personas.get(requested);

  if (target === undefined) {
    return `人格不存在：${requested}。\n可用 ID：${[...personas.keys()].join("，")}`;
  }

  if (requested === bot.personaId) {
    return `当前默认人格已经是 ${requested}，无需切换。`;
  }

  const updated = await services.switchPersona(bot.id, requested);

  return [
    `已把默认人格切换为 ${updated.personaId}（${target.name}）。`,
    "新会话将使用该人格；当前会话沿用原有快照，发送 /new 后可立即切换。",
  ].join("\n");
}

function presetListText(bot: Bot, personas: ReadonlyMap<string, PersonaPreset>): string {
  const current = personas.get(bot.personaId);
  const lines = [
    `当前默认人格：${bot.personaId}${current === undefined ? "（人格文件缺失）" : `（${current.name}）`}`,
    "可用人格：",
  ];

  for (const persona of personas.values()) {
    const description = persona.description === undefined ? "" : ` — ${persona.description}`;
    const marker = persona.id === bot.personaId ? "（当前）" : "";
    lines.push(`- ${persona.id}（${persona.name}）${description}${marker}`);
  }

  lines.push("用法：/preset <id> 切换默认人格（仅管理员）");

  return lines.join("\n");
}

/** 模型参数格式：单个 provider/id。 */
const PROVIDER_PATTERN = /^[a-z][a-z0-9-]*$/;
const MODEL_ID_PATTERN = /^[^/\s]+$/;
const MODEL_USAGE = "用法：/model <provider>/<id> 切换默认模型；/model default 回到 Pi 默认模型。";

/** 查看当前模型与可用模型，或切换 Bot 的默认模型。 */
async function modelText(
  services: CommandServices,
  bot: Bot,
  message: InboundMessage,
  targetKey: string,
): Promise<string> {
  const argument = commandArgs(message)
    .split(/\s+/)
    .filter((part) => part !== "")[0];

  if (argument === undefined) {
    return modelListText(services, bot, targetKey);
  }

  if (!bot.access.admins.includes(message.sender.id)) {
    return "只有管理员可以切换模型。";
  }

  if (argument === "default") {
    return clearModelText(services, bot);
  }

  const requested = parseModelRef(argument);
  if (requested === undefined) {
    return MODEL_USAGE;
  }

  const catalog = await services.modelCatalog();
  const known = catalog.registered.some(
    (model) => model.provider === requested.provider && model.id === requested.id,
  );

  if (!known) {
    return unavailableModelText(requested, catalog);
  }

  if (bot.model?.provider === requested.provider && bot.model.id === requested.id) {
    return `当前默认模型已经是 ${formatModel(requested)}，无需切换。`;
  }

  await services.switchModel(bot.id, requested);

  return [
    `已把默认模型切换为 ${formatModel(requested)}。`,
    "当前会话沿用原模型，发送 /new 后可使用新模型。",
  ].join("\n");
}

async function clearModelText(services: CommandServices, bot: Bot): Promise<string> {
  if (bot.model === undefined) {
    return "当前已经是 Pi 默认模型，无需切换。";
  }

  await services.switchModel(bot.id, undefined);

  return [
    "已清除默认模型，新会话使用 Pi 默认模型。",
    "当前会话沿用原模型，发送 /new 后可使用 Pi 默认模型。",
  ].join("\n");
}

async function modelListText(
  services: CommandServices,
  bot: Bot,
  targetKey: string,
): Promise<string> {
  const handle = services.router.getHandle(targetKey);
  const current = handle?.model;
  const catalog = await services.modelCatalog();
  const lines = [
    `当前会话模型：${current === undefined ? "未建立会话" : `${current.provider}/${current.id}`}`,
    `Bot 默认模型：${bot.model === undefined ? "Pi 默认" : formatModel(bot.model)}`,
  ];

  if (catalog.available.length === 0) {
    lines.push("可用模型：本机没有可用模型，请检查 Pi 的 auth.json 与 models.json。", MODEL_USAGE);

    return lines.join("\n");
  }

  lines.push(
    catalog.credentialsConfigured
      ? "可用模型："
      : "可用模型（未检测到凭据配置，列出本机注册的模型）：",
  );

  for (const [provider, ids] of groupByProvider(catalog.available)) {
    const shown = ids.slice(0, 10);
    const rest = ids.length - shown.length;
    const suffix = rest > 0 ? ` …（还有 ${rest} 个）` : "";
    lines.push(`- ${provider}: ${shown.join("，")}${suffix}`);
  }

  lines.push(MODEL_USAGE);

  return lines.join("\n");
}

function unavailableModelText(requested: ModelRef, catalog: ModelCatalog): string {
  const model = formatModel(requested);
  const providerKnown = catalog.providers.includes(requested.provider);

  if (!providerKnown) {
    const providers = [...new Set(catalog.available.map((entry) => entry.provider))];
    const hint =
      providers.length === 0
        ? "本机没有可用 provider，请检查 Pi 的 auth.json 与 models.json。"
        : `可用 provider：${providers.join("，")}`;

    return `模型不可用：${model}\n${hint}`;
  }

  const ids = catalog.registered
    .filter((entry) => entry.provider === requested.provider)
    .map((entry) => entry.id);

  return `模型不可用：${model}\n${requested.provider} 的可用模型：${ids.join("，")}`;
}

function groupByProvider(models: readonly ModelRef[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();

  for (const model of models) {
    const ids = groups.get(model.provider) ?? [];
    ids.push(model.id);
    groups.set(model.provider, ids);
  }

  return groups;
}

function parseModelRef(argument: string): ModelRef | undefined {
  const parts = argument.split("/");

  if (parts.length !== 2) {
    return undefined;
  }

  const [provider, id] = parts;

  if (provider === undefined || id === undefined) {
    return undefined;
  }

  if (!PROVIDER_PATTERN.test(provider) || !MODEL_ID_PATTERN.test(id)) {
    return undefined;
  }

  return { provider, id };
}

function formatModel(model: ModelRef): string {
  return `${model.provider}/${model.id}`;
}

/** 历史消息内容的最大展示长度。 */
const HISTORY_CONTENT_LIMIT = 200;
const HISTORY_DEFAULT_LIMIT = 10;
const HISTORY_MAX_LIMIT = 30;
const HISTORY_USAGE = `用法：/history [1-${HISTORY_MAX_LIMIT}]，默认 ${HISTORY_DEFAULT_LIMIT} 条`;

const WORKSPACE_MAX_LENGTH = 4096;
const WORKSPACE_USAGE = "用法：/workspace <绝对路径或 ~/路径>，/workspace default";

async function workspaceText(
  services: CommandServices,
  bot: Bot,
  message: InboundMessage,
  targetKey: string,
): Promise<string> {
  const argument = commandArgs(message);
  const override = services.state.workspaces.findByTargetKey(targetKey);

  if (argument === "") {
    return [
      `当前工作区：${override?.workspace ?? bot.workspace}`,
      `来源：${override === undefined ? "Bot 默认" : "聊天覆盖"}`,
      `Bot 默认工作区：${bot.workspace}`,
      WORKSPACE_USAGE,
    ].join("\n");
  }

  if (!bot.access.admins.includes(message.sender.id)) {
    return "只有管理员可以切换工作区。";
  }

  const busy = busyText(services, targetKey);

  if (argument === "default") {
    if (busy !== undefined) return busy;

    services.deleteWorkspace(targetKey);
    services.router.evict(targetKey);

    return "已恢复 Bot 默认工作区。下一条消息将按默认工作区打开当前会话文件。";
  }

  if (argument.length > WORKSPACE_MAX_LENGTH) {
    return `工作区路径长度不能超过 ${WORKSPACE_MAX_LENGTH}。`;
  }

  if (!argument.startsWith("/") && !argument.startsWith("~/")) {
    return "工作区必须是绝对路径或 ~/ 开头的路径。";
  }

  const workspace = resolveWorkspacePath(argument);
  const directory = await isDirectory(workspace);

  if (!directory) {
    return `工作区必须是已存在的目录：${workspace}`;
  }

  if (busy !== undefined) return busy;

  await services.setWorkspace(targetKey, workspace);
  services.router.evict(targetKey);

  return `已切换工作区：${workspace}。下一条消息将按新工作区打开当前会话文件。`;
}

/** 会话忙碌或队列非空时返回拒绝原因。 */
function busyText(services: CommandServices, targetKey: string): string | undefined {
  const handle = services.router.getHandle(targetKey);
  const queued = services.state.turns
    .listByTarget(targetKey)
    .filter((turn) => turn.state === "queued").length;
  const running = runningTurnId(services, targetKey) !== undefined;

  return handle?.isBusy === true || running || queued > 0
    ? "当前会话正在执行或队列中有消息，暂时无法切换工作区。"
    : undefined;
}

/** 检查路径存在且为目录；路径缺失按不存在处理。 */
async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch (error) {
    if (isMissingPath(error)) return false;

    throw error;
  }
}

/** 查看当前会话最近的消息，不调用模型。 */
async function historyText(
  services: CommandServices,
  bot: Bot,
  message: InboundMessage,
  targetKey: string,
): Promise<string> {
  const argument = commandArgs(message)
    .split(/\s+/)
    .filter((part) => part !== "")[0];
  let limit = HISTORY_DEFAULT_LIMIT;

  if (argument !== undefined) {
    const parsed = Number(argument);

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > HISTORY_MAX_LIMIT) {
      return HISTORY_USAGE;
    }

    limit = parsed;
  }

  if (services.state.bindings.findByTargetKey(targetKey) === undefined) {
    return "当前没有已建立的会话，发送消息后会自动创建。";
  }

  const handle = await services.router.resolve(bot, message);
  const entries = handle.history(limit);

  if (entries.length === 0) {
    return "当前会话还没有消息。";
  }

  const lines = [`最近 ${entries.length} 条消息：`];

  for (const entry of entries) {
    lines.push(
      `${formatHistoryTime(entry.timestamp)} ${roleLabel(entry.role)}：${truncate(entry.content)}`,
    );
  }

  return lines.join("\n");
}

function roleLabel(role: "user" | "assistant" | "tool"): string {
  switch (role) {
    case "user":
      return "用户";
    case "assistant":
      return "助手";
    case "tool":
      return "工具";
  }
}

/** 本地时间 HH:MM。 */
function formatHistoryTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");

  return `${hours}:${minutes}`;
}

function truncate(content: string): string {
  return content.length > HISTORY_CONTENT_LIMIT
    ? `${content.slice(0, HISTORY_CONTENT_LIMIT)}…（已截断）`
    : content;
}
