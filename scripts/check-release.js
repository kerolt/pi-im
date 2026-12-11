// 发布前校验：tag 与 package.json 版本一致，且该版本尚未出现在 npm registry 上。
import { readFile } from "node:fs/promises";

const projectRoot = new URL("../", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("package.json", projectRoot), "utf8"));
const tag = process.argv[2];

if (typeof manifest.name !== "string" || typeof manifest.version !== "string") {
  console.error("package.json 缺少 name 或 version");
  process.exit(1);
}

const expectedTag = `v${manifest.version}`;

if (tag !== undefined && tag !== expectedTag) {
  console.error(`tag ${tag} 与 package.json 版本不一致，应为 ${expectedTag}`);
  process.exit(1);
}

const scoped = manifest.name.replace("/", "%2F");
const response = await fetch(`https://registry.npmjs.org/${scoped}/${manifest.version}`);

if (response.status === 200) {
  console.error(`${manifest.name}@${manifest.version} 已经发布`);
  process.exit(1);
}

if (response.status !== 404) {
  console.error(`查询 registry 失败，HTTP ${response.status}`);
  process.exit(1);
}

console.log(`${manifest.name}@${manifest.version} 尚未发布，可以发布`);
