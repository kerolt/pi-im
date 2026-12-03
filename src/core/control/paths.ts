import { join } from "node:path";

/** 控制接口的 Unix Socket 路径。 */
export function controlSocketPath(imDir: string): string {
  return join(imDir, "control.sock");
}
