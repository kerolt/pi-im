import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * 同目录临时文件 + rename，保证读取方看到完整内容。
 * 单独成文件，让只需要原子写入的调用方不必载入配置 Schema。
 */
export async function writeFileAtomic(
  path: string,
  content: string | Buffer,
  mode: number,
): Promise<void> {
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
