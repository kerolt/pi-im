import type { PiImPaths } from "../config/paths.js";
import { readPiImConfigOrDefault, withImDirLock, writePiImConfigAtomic } from "../config/store.js";
import type { Bot } from "../domain/bot.js";
import { GatewayError } from "./errors.js";

export interface PersonaSwitchRequest {
  paths: PiImPaths;
  botId: string;
  personaId: string;
}

/**
 * 把 Bot 的默认人格写进配置文件。先持久化再返回新 Bot，
 * 调用方拿到结果后才更新内存状态，避免内存与文件不一致。
 * 配置文件缺失或其中没有该 Bot 时直接报错，不凭内存快照补写。
 */
export async function persistBotPersona(request: PersonaSwitchRequest): Promise<Bot> {
  const { paths, botId, personaId } = request;

  return withImDirLock(paths.imDir, async () => {
    const config = await readPiImConfigOrDefault(paths.configPath);
    const index = config.bots.findIndex((bot) => bot.id === botId);
    const current = index >= 0 ? config.bots[index] : undefined;

    if (current === undefined) {
      throw new GatewayError(
        `配置文件 ${paths.configPath} 中没有 Bot ${botId}，请用 pi-im service restart 重启服务后再试`,
      );
    }

    const updated: Bot = { ...current, personaId };
    const bots = config.bots.map((bot, position) => (position === index ? updated : bot));

    await writePiImConfigAtomic(paths.configPath, { ...config, bots });

    return updated;
  });
}
