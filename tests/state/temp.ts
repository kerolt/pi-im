import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface TempDatabase {
  directory: string;
  path: string;
}

/** 创建一次测试专用的临时目录与 SQLite 文件路径。 */
export async function createTempDatabase(): Promise<TempDatabase> {
  const directory = await mkdtemp(join(tmpdir(), "pi-im-state-"));

  return { directory, path: join(directory, "state.db") };
}

/** 删除测试数据库及其 WAL 文件。 */
export async function removeTempDatabase(temp: TempDatabase): Promise<void> {
  await rm(temp.directory, { recursive: true, force: true });
}
