import type { PiImPaths } from "../../core/config/paths.js";
import type { BotDetail, BotSummary } from "../../core/control/types.js";
import { controlRequest, isControlUnavailable } from "../client.js";
import { printJson } from "../io.js";
import { getBotFromDisk, listBotsFromDisk } from "../offline.js";
import { type ControlCommandOptions, printFields } from "./common.js";

export interface BotListOptions extends ControlCommandOptions {
  paths: PiImPaths;
}

/**
 * 列出机器人。优先向运行中的网关查询；只有确认控制服务未运行时
 * 才读取磁盘配置，用于启动前核验。
 */
export async function botListCommand(options: BotListOptions): Promise<void> {
  const bots = await withFallback(
    () => controlRequest<BotSummary[]>(options.socketPath, "/v1/bots"),
    () => listBotsFromDisk(options.paths),
  );

  if (options.json) {
    printJson(options.io, bots);
    return;
  }

  if (bots.length === 0) {
    options.io.stdout("没有机器人");
    return;
  }

  for (const bot of bots) {
    const state = bot.enabled ? "启用" : "停用";
    const credential = bot.hasCredential ? "凭据已配置" : "凭据缺失";

    options.io.stdout(`${bot.id}\t${bot.channel}\t${state}\t${bot.personaId}\t${credential}`);
  }
}

export interface BotShowOptions extends BotListOptions {
  id: string;
}

export async function botShowCommand(options: BotShowOptions): Promise<void> {
  const bot = await withFallback(
    () =>
      controlRequest<BotDetail>(options.socketPath, `/v1/bots/${encodeURIComponent(options.id)}`),
    () => getBotFromDisk(options.paths, options.id),
  );

  if (options.json) {
    printJson(options.io, bot);
    return;
  }

  printFields(options.io, [
    ["ID", bot.id],
    ["名称", bot.name],
    ["渠道", bot.channel],
    ["状态", bot.enabled ? "启用" : "停用"],
    ["人格", bot.personaId],
    ["凭据引用", bot.credentialRef],
    ["凭据状态", bot.hasCredential ? "已配置" : "缺失"],
    ["工作区", bot.workspace],
    ["忙碌策略", bot.busyStrategy],
    ["模型", bot.model === undefined ? "Pi 默认" : `${bot.model.provider}/${bot.model.id}`],
  ]);
}

async function withFallback<T>(online: () => Promise<T>, offline: () => Promise<T>): Promise<T> {
  try {
    return await online();
  } catch (error) {
    if (!isControlUnavailable(error)) {
      throw error;
    }

    return offline();
  }
}
