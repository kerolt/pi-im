/** 渠道管理错误。缺少凭据或启动失败直接抛出。 */
export class ChannelError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ChannelError";
  }
}
