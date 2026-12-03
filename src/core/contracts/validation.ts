import type { Static, TSchema } from "typebox";
import { Compile } from "typebox/compile";

/**
 * 契约校验失败。网关在数据进入系统的位置直接抛出，由调用方决定终止范围。
 */
export class ContractError extends Error {
  readonly details: readonly string[];

  constructor(message: string, details: readonly string[]) {
    super(`${message}：${details.join("；")}`);
    this.name = "ContractError";
    this.details = details;
  }
}

/**
 * 为一个 TypeBox Schema 生成校验函数。校验失败时抛出 ContractError，
 * 成功时把输入收窄为 Schema 对应的静态类型。
 */
export function createParser<T extends TSchema>(
  schema: T,
  label: string,
): (value: unknown) => Static<T> {
  const validator = Compile(schema);

  return (value: unknown): Static<T> => {
    if (validator.Check(value)) {
      return value;
    }

    const details = validator
      .Errors(value)
      .map((error) => `${error.instancePath === "" ? "/" : error.instancePath}: ${error.message}`);

    throw new ContractError(`${label} 校验失败`, details);
  };
}

/** 校验结果版本，供需要返回布尔值的调用方使用。 */
export function createChecker<T extends TSchema>(schema: T): (value: unknown) => boolean {
  const validator = Compile(schema);

  return (value: unknown): boolean => validator.Check(value);
}
