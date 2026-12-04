import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** 包自身 package.json 里的关键字段。 */
export interface PackageManifest {
  name: string;
  version: string;
}

/**
 * 读取包根目录的 package.json。源码与构建产物到包根的相对深度相同，
 * 因此同一路径在 src/cli 与 dist/cli 下都成立。
 */
export function readManifest(): PackageManifest {
  const raw = readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8");
  const data = JSON.parse(raw) as { name?: unknown; version?: unknown };

  if (typeof data.name !== "string" || data.name === "") {
    throw new Error("package.json 缺少 name 字段");
  }

  if (typeof data.version !== "string" || data.version === "") {
    throw new Error("package.json 缺少 version 字段");
  }

  return { name: data.name, version: data.version };
}
