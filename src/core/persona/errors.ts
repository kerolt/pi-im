/** 人格文件加载失败。错误信息保留文件路径，便于直接定位。 */
export class PersonaError extends Error {
  readonly filePath: string;

  constructor(filePath: string, detail: string, options?: ErrorOptions) {
    super(`人格文件${detail}：${filePath}`, options);
    this.name = "PersonaError";
    this.filePath = filePath;
  }
}
