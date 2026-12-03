import { join } from "node:path";
import { loadCredentials } from "../core/config/credentials.js";
import { loadPiImConfig } from "../core/config/loader.js";
import { type PiImPaths, resolvePiImPaths } from "../core/config/paths.js";
import { ControlServer, controlSocketPath } from "../core/control/index.js";
import { ControlService } from "../core/control/service.js";
import { Gateway } from "../core/gateway/gateway.js";
import { loadPersonas } from "../core/persona/loader.js";
import { PiRuntime } from "../core/runtime/runtime.js";
import { StateStore } from "../core/state/store.js";

export interface AgentRuntimeOptions {
  /** 覆盖 PI_CODING_AGENT_DIR。 */
  agentDir?: string;
}

export interface AgentRuntime {
  paths: PiImPaths;
  socketPath: string;
  gateway: Gateway;
  state: StateStore;
  control: ControlServer;
  stop(): Promise<void>;
}

/**
 * 加载配置、凭据、人格、状态库与 PiRuntime，创建网关并启动控制 Socket。
 * 当前版本不启动具体渠道连接。
 */
export async function startAgentRuntime(options: AgentRuntimeOptions = {}): Promise<AgentRuntime> {
  const paths = resolvePaths(options.agentDir);
  let state: StateStore | undefined;
  let gateway: Gateway | undefined;
  let control: ControlServer | undefined;

  try {
    const config = await loadPiImConfig(paths.configPath);
    const credentials = await loadCredentials(paths.credentialsPath);
    const personas = await loadPersonas(paths.personasDir);
    const runtime = await PiRuntime.create({ agentDir: paths.agentDir });

    state = StateStore.open({ path: join(paths.imDir, "state.db") });
    const startedAt = new Date().toISOString();

    gateway = new Gateway({ config, state, runtime, personas, credentials });
    gateway.start();

    const service = new ControlService({
      config,
      personas,
      credentials,
      state,
      gateway,
      startedAt,
    });
    control = new ControlServer({
      socketPath: controlSocketPath(paths.imDir),
      service,
    });
    await control.start();
  } catch (error) {
    await stopResources(control, gateway, state);
    throw error;
  }

  const readyState = requireDefined(state, "状态库未初始化");
  const readyGateway = requireDefined(gateway, "网关未初始化");
  const readyControl = requireDefined(control, "控制服务未初始化");

  let stopped = false;

  return {
    paths,
    socketPath: readyControl.socketPath,
    gateway: readyGateway,
    state: readyState,
    control: readyControl,
    async stop(): Promise<void> {
      if (stopped) {
        return;
      }

      stopped = true;
      await stopResources(readyControl, readyGateway, readyState);
    },
  };
}

function resolvePaths(agentDir: string | undefined): PiImPaths {
  if (agentDir === undefined) {
    return resolvePiImPaths(process.env);
  }

  return resolvePiImPaths({ ...process.env, PI_CODING_AGENT_DIR: agentDir });
}

async function stopResources(
  control: ControlServer | undefined,
  gateway: Gateway | undefined,
  state: StateStore | undefined,
): Promise<void> {
  try {
    await control?.stop();
  } finally {
    try {
      await gateway?.stop();
    } finally {
      state?.close();
    }
  }
}

function requireDefined<T>(value: T | undefined, message: string): T {
  if (value === undefined) {
    throw new Error(message);
  }

  return value;
}
