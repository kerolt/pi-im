import type { BotDetail, BotSummary } from "../../core/control/types.js";
import { controlRequest } from "../client.js";
import { printJson } from "../io.js";
import { type ControlCommandOptions, printFields } from "./common.js";

export async function botListCommand(options: ControlCommandOptions): Promise<void> {
  const bots = await controlRequest<BotSummary[]>(options.socketPath, "/v1/bots");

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

export interface BotShowOptions extends ControlCommandOptions {
  id: string;
}

export async function botShowCommand(options: BotShowOptions): Promise<void> {
  const bot = await controlRequest<BotDetail>(
    options.socketPath,
    `/v1/bots/${encodeURIComponent(options.id)}`,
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
