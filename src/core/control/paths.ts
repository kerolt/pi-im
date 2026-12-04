import { join } from "node:path";

/** 控制接口的 Unix Socket 路径。 */
export function controlSocketPath(dataDir: string): string {
  return join(dataDir, "control.sock");
}
