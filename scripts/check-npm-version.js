// 校验 npm CLI 版本支持 Trusted Publishing。发布流水线在 npm publish 之前运行。
import { execFileSync } from "node:child_process";

/** npm 官方要求的最低版本。 */
const MINIMUM = [11, 5, 1];

const raw = execFileSync("npm", ["--version"], { encoding: "utf8" }).trim();
const current = raw.split(".").map((part) => Number.parseInt(part, 10));

if (current.length !== 3 || current.some((part) => Number.isNaN(part))) {
  console.error(`无法解析 npm 版本：${raw}`);
  process.exit(1);
}

function isOlder(version, minimum) {
  for (const [index, bound] of minimum.entries()) {
    if (version[index] < bound) {
      return true;
    }

    if (version[index] > bound) {
      return false;
    }
  }

  return false;
}

if (isOlder(current, MINIMUM)) {
  console.error(`npm ${raw} 不支持 Trusted Publishing，需要 ${MINIMUM.join(".")} 及以上`);
  process.exit(1);
}

console.log(`npm ${raw} 支持 Trusted Publishing`);
