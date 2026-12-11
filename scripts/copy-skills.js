#!/usr/bin/env node
// 把仓库 skills/ 下的内建技能复制到 dist/skills，供发布产物在运行时加载。
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const source = fileURLToPath(new URL("../skills/", import.meta.url));
const target = fileURLToPath(new URL("../dist/skills/", import.meta.url));

// 先删除旧产物，避免已移除的技能残留。
await rm(target, { recursive: true, force: true });
await cp(source, target, { recursive: true });

console.log(`已复制内建技能到 ${target.replace(projectRoot, "")}`);
