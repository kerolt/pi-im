/**
 * 渠道错误的业务类别。渠道层不感知 HTTP 状态码，
 * 由控制层把类别映射为响应状态。
 */
export type ChannelErrorKind = "not_found" | "conflict" | "upstream";

/** 渠道管理错误。缺少凭据、处于不可用状态或平台调用失败时抛出。 */
export class ChannelError extends Error {
  readonly kind: ChannelErrorKind;

  constructor(message: string, options: ErrorOptions & { kind?: ChannelErrorKind } = {}) {
    super(message, options);
    this.name = "ChannelError";
    this.kind = options.kind ?? "conflict";
  }
}
