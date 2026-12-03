import { readFile } from "node:fs/promises";
import { ConfigError } from "./errors.js";
import { type PiImConfig, parsePiImConfig } from "./schema.js";

/**
 * 读取并校验配置 JSON。缺失文件、语法错误、Schema 不匹配和重复 Bot ID
 * 都在读取位置直接抛出 ConfigError。
 */
export async function loadPiImConfig(path: string): Promise<PiImConfig> {
  const text = await readFile(path, "utf8");

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new ConfigError("配置文件不是合法 JSON", path, { cause: error });
  }

  let config: PiImConfig;
  try {
    config = parsePiImConfig(data);
  } catch (error) {
    throw new ConfigError("配置文件校验失败", path, { cause: error });
  }

  assertUniqueBotIds(config);

  return config;
}

function assertUniqueBotIds(config: PiImConfig): void {
  const seen = new Set<string>();

  for (const bot of config.bots) {
    if (seen.has(bot.id)) {
      throw new ConfigError(`Bot ID 重复：${bot.id}`);
    }
    seen.add(bot.id);
  }
}
