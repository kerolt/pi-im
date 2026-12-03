/** 投递失败。状态库写入等内部错误直接向上抛出。 */
export class DeliveryError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "DeliveryError";
  }
}
