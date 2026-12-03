import type { SessionSummary } from "../../core/control/types.js";
import { CliError, controlRequest } from "../client.js";
import { printJson } from "../io.js";
import { type ControlCommandOptions, displayTargetKey, printFields } from "./common.js";

export async function sessionListCommand(options: ControlCommandOptions): Promise<void> {
  const sessions = await controlRequest<SessionSummary[]>(options.socketPath, "/v1/sessions");

  if (options.json) {
    printJson(options.io, sessions);
    return;
  }

  if (sessions.length === 0) {
    options.io.stdout("没有会话绑定");
    return;
  }

  for (const session of sessions) {
    options.io.stdout(
      `${displayTargetKey(session.targetKey)}\t${session.personaId}\t${session.sessionFile}`,
    );
  }
}

export interface SessionShowOptions extends ControlCommandOptions {
  id: string;
}

export async function sessionShowCommand(options: SessionShowOptions): Promise<void> {
  const sessions = await controlRequest<SessionSummary[]>(options.socketPath, "/v1/sessions");
  const session = sessions.find((candidate) => candidate.targetKey === options.id);

  if (session === undefined) {
    throw new CliError(`会话绑定不存在：${options.id}`);
  }

  if (options.json) {
    printJson(options.io, session);
    return;
  }

  printFields(options.io, [
    ["目标键", displayTargetKey(session.targetKey)],
    ["Bot", session.botId],
    ["渠道", session.channel],
    ["聊天", session.chatId],
    ["话题", session.threadId],
    ["人格", session.personaId],
    ["会话文件", session.sessionFile],
    ["创建时间", session.createdAt],
    ["更新时间", session.updatedAt],
  ]);
}
