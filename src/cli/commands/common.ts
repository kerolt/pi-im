import type { CliIo } from "../io.js";

export interface ControlCommandOptions {
  socketPath: string;
  json: boolean;
  io: CliIo;
}

/** 把投递目标键中的控制字符替换为可读分隔符。 */
export function displayTargetKey(targetKey: string): string {
  return targetKey.split("\u0001").join("|");
}

export function printFields(
  io: CliIo,
  fields: ReadonlyArray<readonly [string, string | undefined]>,
): void {
  for (const [label, value] of fields) {
    io.stdout(`${label}：${value === undefined ? "-" : value}`);
  }
}
