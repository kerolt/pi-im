/** 网关错误。启动校验失败或路由异常直接抛出。 */
export class GatewayError extends Error {
  readonly details: readonly string[];

  constructor(message: string, details: readonly string[] = [], options?: ErrorOptions) {
    super(details.length === 0 ? message : `${message}：${details.join("；")}`, options);
    this.name = "GatewayError";
    this.details = details;
  }
}
