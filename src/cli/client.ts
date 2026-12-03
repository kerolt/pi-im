import { request } from "node:http";

/** CLI 请求失败。携带退出码、可选的 HTTP 状态码与错误类别。 */
export class CliError extends Error {
  readonly exitCode = 1;
  readonly status: number | undefined;
  readonly code: "control_unavailable" | "response";

  constructor(
    message: string,
    options: { status?: number; code?: "control_unavailable" | "response" } = {},
  ) {
    super(message);
    this.name = "CliError";
    this.status = options.status;
    this.code = options.code ?? "response";
  }
}

/** 控制服务未运行，调用方可以改为读取磁盘配置。 */
export function isControlUnavailable(error: unknown): boolean {
  return error instanceof CliError && error.code === "control_unavailable";
}

export interface ControlRequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
}

/**
 * 通过 Unix Socket 访问控制服务。
 * 非 2xx 响应转换为 CliError，连接失败提示控制服务未运行。
 */
export async function controlRequest<T>(
  socketPath: string,
  path: string,
  options: ControlRequestOptions = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const payload = options.body === undefined ? undefined : JSON.stringify(options.body);

  return new Promise<T>((resolve, reject) => {
    const requestStream = request(
      {
        socketPath,
        path,
        method,
        headers: {
          "content-type": "application/json",
          ...(payload === undefined
            ? {}
            : { "content-length": Buffer.byteLength(payload).toString() }),
        },
      },
      (response) => {
        const chunks: Buffer[] = [];

        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);
        });
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          const status = response.statusCode ?? 0;

          let body: unknown;

          try {
            body = text === "" ? undefined : JSON.parse(text);
          } catch {
            reject(
              new CliError(`控制服务返回了非 JSON 响应（HTTP ${status}）`, {
                status,
                code: "response",
              }),
            );
            return;
          }

          if (status < 200 || status >= 300) {
            const message = errorMessageOf(body) ?? `控制请求失败（HTTP ${status}）`;
            reject(new CliError(message, { status, code: "response" }));
            return;
          }

          resolve(body as T);
        });
      },
    );

    requestStream.on("error", (error) => {
      const code = "code" in error ? error.code : undefined;
      reject(
        new CliError(`无法连接控制服务 ${socketPath}：${error.message}`, {
          code: code === "ENOENT" || code === "ECONNREFUSED" ? "control_unavailable" : "response",
        }),
      );
    });

    if (payload !== undefined) {
      requestStream.write(payload);
    }

    requestStream.end();
  });
}

function errorMessageOf(body: unknown): string | undefined {
  if (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    typeof body.error === "string"
  ) {
    return body.error;
  }

  return undefined;
}
