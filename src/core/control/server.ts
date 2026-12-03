import { chmod, mkdir, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { connect } from "node:net";
import { dirname } from "node:path";
import { Type } from "typebox";
import { ContractError, createParser } from "../contracts/validation.js";
import { StateError } from "../state/errors.js";
import type { TurnResolutionAction } from "../state/types.js";
import { ControlError } from "./errors.js";
import type { ControlService } from "./service.js";

const MAX_BODY_BYTES = 64 * 1024;

export const ResolveUnknownBodySchema = Type.Union([
  Type.Object(
    {
      action: Type.Union([Type.Literal("retry"), Type.Literal("discard")]),
    },
    { additionalProperties: false },
  ),
  Type.Literal("retry"),
  Type.Literal("discard"),
]);

type ResolveUnknownBody = ReturnType<typeof parseResolveBody>;

const parseResolveBody = createParser(ResolveUnknownBodySchema, "resolve 请求");

export interface ControlServerOptions {
  socketPath: string;
  service: ControlService;
}

/** HTTP/JSON over Unix Socket 控制服务。Socket 权限固定为 0600。 */
export class ControlServer {
  readonly socketPath: string;
  readonly #service: ControlService;
  #server: Server | undefined;

  constructor(options: ControlServerOptions) {
    this.socketPath = options.socketPath;
    this.#service = options.service;
  }

  get isListening(): boolean {
    return this.#server !== undefined;
  }

  async start(): Promise<void> {
    if (this.#server !== undefined) {
      return;
    }

    await mkdir(dirname(this.socketPath), { recursive: true, mode: 0o700 });
    await removeStaleSocket(this.socketPath);

    const server = createServer((request, response) => {
      void this.#handle(request, response);
    });

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.socketPath, () => {
        server.off("error", reject);
        resolve();
      });
    });

    try {
      await chmod(this.socketPath, 0o600);
    } catch (error) {
      await closeServer(server);
      throw error;
    }

    this.#server = server;
  }

  async stop(): Promise<void> {
    const server = this.#server;

    if (server === undefined) {
      return;
    }

    this.#server = undefined;
    await closeServer(server);
    await rm(this.socketPath, { force: true });
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      const body = await this.#dispatch(request.method ?? "GET", url.pathname, request);

      writeJson(response, 200, body);
    } catch (error) {
      if (error instanceof ControlError) {
        writeJson(response, error.status, { error: error.message });
        return;
      }

      if (error instanceof ContractError || error instanceof StateError) {
        writeJson(response, 400, { error: error.message });
        return;
      }

      writeJson(response, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async #dispatch(method: string, path: string, request: IncomingMessage): Promise<unknown> {
    if (method === "GET") {
      if (path === "/v1/status") {
        return this.#service.status();
      }

      if (path === "/v1/bots") {
        return this.#service.listBots();
      }

      if (path === "/v1/personas") {
        return this.#service.listPersonas();
      }

      if (path === "/v1/sessions") {
        return this.#service.listSessions();
      }

      if (path === "/v1/turns/unknown") {
        return this.#service.listUnknownTurns();
      }

      const botId = matchPath(path, /^\/v1\/bots\/([^/]+)$/);
      if (botId !== undefined) {
        return this.#service.getBot(botId);
      }

      const personaId = matchPath(path, /^\/v1\/personas\/([^/]+)$/);
      if (personaId !== undefined) {
        return this.#service.getPersona(personaId);
      }
    }

    if (method === "POST") {
      const turnId = matchPath(path, /^\/v1\/turns\/unknown\/([^/]+)\/resolve$/);

      if (turnId !== undefined) {
        const raw = await readBody(request);
        const body = parseResolveBody(parseBodyValue(raw));

        return this.#service.resolveUnknown(turnId, resolveActionOf(body));
      }
    }

    throw new ControlError(404, `未知路由：${method} ${path}`);
  }
}

function resolveActionOf(body: ResolveUnknownBody): TurnResolutionAction {
  return typeof body === "string" ? body : body.action;
}

/** JSON 请求体解析为值，非 JSON 文本按纯文本处理。 */
function parseBodyValue(raw: string): unknown {
  const trimmed = raw.trim();

  if (trimmed === "") {
    return trimmed;
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

function matchPath(path: string, pattern: RegExp): string | undefined {
  const match = pattern.exec(path);
  const value = match?.[1];

  if (value === undefined) {
    return undefined;
  }

  try {
    return decodeURIComponent(value);
  } catch {
    throw new ControlError(400, `路径参数编码无效：${value}`);
  }
}

function isMissingPath(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;

  for await (const chunk of request) {
    const buffer = Buffer.from(chunk as Uint8Array);
    size += buffer.length;

    if (size > MAX_BODY_BYTES) {
      throw new ControlError(413, `请求体超过 ${MAX_BODY_BYTES} 字节`);
    }

    chunks.push(buffer);
  }

  return Buffer.concat(chunks).toString("utf8");
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);

  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload).toString(),
  });
  response.end(payload);
}

/**
 * 清理陈旧 Socket。只有文件不存在时视为无需清理，
 * 其他 stat 错误直接抛出。
 */
export async function removeStaleSocket(socketPath: string): Promise<void> {
  try {
    await stat(socketPath);
  } catch (error) {
    if (isMissingPath(error)) {
      return;
    }

    throw error;
  }

  const reachable = await new Promise<boolean>((resolve) => {
    const socket = connect(socketPath);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });

  if (reachable) {
    throw new ControlError(409, `控制接口已被占用：${socketPath}`);
  }

  await rm(socketPath, { force: true });
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}
