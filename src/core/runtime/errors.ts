/** 会话运行时错误。运行时不做容错回退，失败直接抛出。 */
export class RuntimeError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "RuntimeError";
  }
}
