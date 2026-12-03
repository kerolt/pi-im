/**
 * 飞书传输错误。第三方客户端错误对象可能携带请求配置（含 app_id 与 app_secret）、
 * 请求对象与响应对象，这里只保留可读说明、平台返回码与 HTTP 状态码。
 */
export class FeishuTransportError extends Error {
  /** 平台返回码或底层网络错误码。 */
  readonly code: string | number | undefined;
  /** HTTP 状态码，平台调用未走到 HTTP 时不设置。 */
  readonly status: number | undefined;

  constructor(message: string, options: { code?: string | number; status?: number } = {}) {
    super(message);
    this.name = "FeishuTransportError";
    this.code = options.code;
    this.status = options.status;
  }

  /** 只暴露安全字段，避免序列化时带回原始请求。 */
  toJSON(): { name: string; message: string; code?: string | number; status?: number } {
    return {
      name: this.name,
      message: this.message,
      ...(this.code === undefined ? {} : { code: this.code }),
      ...(this.status === undefined ? {} : { status: this.status }),
    };
  }
}

/**
 * 把第三方客户端的错误转换为项目自己的错误类型。
 * 只读取 message、平台码与 HTTP 状态码，丢弃 config/request/response 与 cause。
 */
export function toFeishuTransportError(error: unknown, action: string): FeishuTransportError {
  if (error instanceof FeishuTransportError) {
    return error;
  }

  const top = recordOf(error);
  const response = recordOf(top?.response);
  const data = recordOf(response?.data);
  const code = platformCodeOf(data?.code) ?? platformCodeOf(top?.code);
  const status = statusOf(response?.status);
  const detail = stringOf(data?.msg) ?? stringOf(top?.message) ?? stringOf(top?.msg) ?? "未知错误";
  const suffix = [
    code === undefined ? undefined : `平台码 ${String(code)}`,
    status === undefined ? undefined : `HTTP ${status}`,
  ].filter((part): part is string => part !== undefined);
  const message = `${action}失败：${detail}${suffix.length === 0 ? "" : `（${suffix.join("，")}）`}`;

  return new FeishuTransportError(message, {
    ...(code === undefined ? {} : { code }),
    ...(status === undefined ? {} : { status }),
  });
}

/** 统一包装一次飞书客户端调用，失败时只抛出转换后的错误。 */
export async function withTransportError<T>(action: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw toFeishuTransportError(error, action);
  }
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringOf(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function platformCodeOf(value: unknown): string | number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  return typeof value === "string" && value !== "" ? value : undefined;
}

function statusOf(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}
