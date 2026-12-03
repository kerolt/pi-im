import { join } from "node:path";
import { createFeishuChannelFactory } from "../channel/feishu/factory.js";
import type { PiImPaths } from "../core/config/paths.js";
import type { ChannelAdapterFactory } from "../core/contracts/index.js";

/** CLI composition：注册飞书渠道工厂与媒体目录。 */
export function defaultChannelRegistry(
  paths: PiImPaths,
): ReadonlyMap<string, ChannelAdapterFactory> {
  return new Map([
    ["feishu", createFeishuChannelFactory({ mediaDir: join(paths.imDir, "media") })],
  ]);
}
