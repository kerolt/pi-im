import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** 与普通 `pi` 共享的 agent directory。 */
export const AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";

export interface PiImPaths {
  /** Pi 的 agent directory，普通 `pi` 与 `pi-im` 共享。 */
  agentDir: string;
  /** `pi-im` 的独立数据目录。 */
  imDir: string;
  configPath: string;
  credentialsPath: string;
  personasDir: string;
}

/**
 * 解析 `pi-im` 使用的默认路径。
 * 优先使用 `PI_CODING_AGENT_DIR`，未设置时使用 `~/.pi/agent`。
 */
export function resolvePiImPaths(env: NodeJS.ProcessEnv = process.env): PiImPaths {
  const configured = env[AGENT_DIR_ENV];
  const agentDir =
    configured === undefined || configured === ""
      ? join(homedir(), ".pi", "agent")
      : resolve(configured);
  const imDir = join(agentDir, "im");

  return {
    agentDir,
    imDir,
    configPath: join(imDir, "config.json"),
    credentialsPath: join(imDir, "credentials.json"),
    personasDir: join(imDir, "personas"),
  };
}
