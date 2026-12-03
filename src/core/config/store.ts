import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { lock } from "proper-lockfile";
import { loadPiImConfig } from "./loader.js";
import { defaultPiImConfig, type PiImConfig, parsePiImConfig } from "./schema.js";

const CONFIG_FILE_MODE = 0o600;

/** 配置文件的原子写入。写前校验 Schema，写后保持 `0600`。 */
export async function writePiImConfigAtomic(path: string, config: PiImConfig): Promise<void> {
  const validated = parsePiImConfig(config);
  await writeFileAtomic(path, `${JSON.stringify(validated, null, 2)}\n`, CONFIG_FILE_MODE);
}

/**
 * 读取配置。配置文件不存在时返回默认配置，
 * 让空目录中的首次配置可以直接通过命令完成。
 */
export async function readPiImConfigOrDefault(path: string): Promise<PiImConfig> {
  try {
    return await loadPiImConfig(path);
  } catch (error) {
    if (isMissingPath(error)) {
      return defaultPiImConfig();
    }

    throw error;
  }
}

/** 串行化同一 im 目录的配置修改。进程异常退出后，锁可在过期后回收。 */
export async function withImDirLock<T>(imDir: string, work: () => Promise<T>): Promise<T> {
  await mkdir(imDir, { recursive: true, mode: 0o700 });

  const release = await lock(imDir, {
    lockfilePath: join(imDir, ".config.lock"),
    retries: { retries: 6, minTimeout: 50, maxTimeout: 1000 },
  });

  try {
    return await work();
  } finally {
    await release();
  }
}

/** 同目录临时文件 + rename，保证读取方看到完整内容。 */
export async function writeFileAtomic(path: string, content: string, mode: number): Promise<void> {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true, mode: 0o700 });

  const temporaryPath = join(directory, `.${randomUUID()}.tmp`);

  try {
    await writeFile(temporaryPath, content, { mode });
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }
}

export function isMissingPath(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}
