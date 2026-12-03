import type { StatusResponse } from "../../core/control/types.js";
import { controlRequest } from "../client.js";
import { printJson } from "../io.js";
import type { ControlCommandOptions } from "./common.js";

export async function statusCommand(options: ControlCommandOptions): Promise<void> {
  const status = await controlRequest<StatusResponse>(options.socketPath, "/v1/status");

  if (options.json) {
    printJson(options.io, status);
    return;
  }

  const io = options.io;
  const channels = status.channels
    .map((channel) => `${channel.channel}（${channel.state}）`)
    .join("，");
  const queue = Object.entries(status.queue)
    .map(([state, count]) => `${state} ${count}`)
    .join("，");

  io.stdout(`网关：运行中，pid ${status.gateway.pid}`);
  io.stdout(`启动时间：${status.gateway.startedAt}`);
  io.stdout(`渠道：${channels === "" ? "无" : channels}`);
  io.stdout(`队列：${queue}`);
  io.stdout(
    `数据库：schema v${status.database.schemaVersion}，journal ${status.database.journalMode}`,
  );
  io.stdout(`会话绑定：${status.sessions.bindings}`);
}
