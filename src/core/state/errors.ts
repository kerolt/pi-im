/** 状态库操作失败。数据库错误直接终止当前操作，不做容错回退。 */
export class StateError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StateError";
  }
}
