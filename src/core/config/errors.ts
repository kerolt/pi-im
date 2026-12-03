/** 配置加载失败。配置错误直接终止当前命令，不做容错重试。 */
export class ConfigError extends Error {
  readonly path: string | undefined;

  constructor(message: string, path?: string, options?: ErrorOptions) {
    super(path === undefined ? message : `${message}：${path}`, options);
    this.name = "ConfigError";
    this.path = path;
  }
}

/** 凭据读取、解析或写入失败。凭据错误不做容错处理。 */
export class CredentialError extends Error {
  readonly path: string | undefined;

  constructor(message: string, path?: string, options?: ErrorOptions) {
    super(path === undefined ? message : `${message}：${path}`, options);
    this.name = "CredentialError";
    this.path = path;
  }
}
