import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** 创建一次测试专用的临时目录。 */
export async function createTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "pi-im-test-"));
}

/** 删除测试目录及其全部内容。 */
export async function removeTempDir(directory: string): Promise<void> {
  await rm(directory, { recursive: true, force: true });
}
