import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ResolvedCredentials } from "../../src/core/config/credentials.js";
import { type PiImPaths, resolvePiImPaths } from "../../src/core/config/paths.js";
import type { PiImConfig } from "../../src/core/config/schema.js";
import { writePiImConfigAtomic } from "../../src/core/config/store.js";
import type { InboundMessage } from "../../src/core/contracts/message.js";
import { deliveryTargetKey } from "../../src/core/contracts/target.js";
import type { Bot } from "../../src/core/domain/bot.js";
import type { PersonaPreset } from "../../src/core/domain/persona.js";
import { Gateway } from "../../src/core/gateway/gateway.js";
import { loadPersonas } from "../../src/core/persona/loader.js";
import { writePersonaFile } from "../../src/core/persona/store.js";
import { PiRuntime } from "../../src/core/runtime/runtime.js";
import { StateStore } from "../../src/core/state/store.js";

export const SUPPORT_BOT_ID = "support-bot";
export const REVIEW_BOT_ID = "review-bot";
export const ADMIN_ID = "ou_admin";
export const USER_ID = "ou_user";
export const GROUP_ID = "oc_group";

export interface InputEvidence {
  text: string;
  images: Array<{ type: string; mimeType: string; data: string }>;
  at: number;
}

export interface GatewayTestEnv {
  root: string;
  agentDir: string;
  workspace: string;
  statePath: string;
  evidencePath: string;
  paths: PiImPaths;
  runtime: PiRuntime;
  state: StateStore;
  personas: ReadonlyMap<string, PersonaPreset>;
  bots: Bot[];
  config: PiImConfig;
  credentials: ResolvedCredentials;
}

export interface GatewayTestEnvOptions {
  maxConcurrentTurns?: number;
  delayMs?: number;
  personas?: PersonaPreset[];
  bots?: Bot[];
  /** 写入 config.json 的内容，默认与网关使用的配置一致。 */
  configFile?: PiImConfig;
  /** 不写 config.json，用于测试配置缺失时的行为。 */
  skipConfigFile?: boolean;
  /** 写入 `<agentDir>/models.json` 的内容，在创建 PiRuntime 之前写入。 */
  modelsJson?: unknown;
}

export const defaultPersona: PersonaPreset = {
  id: "support-engineer",
  name: "支持工程师",
  systemPrompt: "你是负责构建问题的支持工程师，回答保持简洁。",
};

export function botFor(workspace: string, id: string, credentialRef: string): Bot {
  return {
    id,
    name: id,
    channel: "feishu",
    credentialRef,
    personaId: defaultPersona.id,
    workspace,
    access: {
      admins: [ADMIN_ID],
      directUsers: [USER_ID, ADMIN_ID],
      groups: [GROUP_ID],
      commands: { allow: ["/status"] },
      groupTrigger: { requireMention: true, respondToBots: false },
    },
    busyStrategy: "queue",
    enabled: true,
  };
}

export function createGateway(
  env: GatewayTestEnv,
  personas: ReadonlyMap<string, PersonaPreset> = env.personas,
): Gateway {
  return new Gateway({
    config: env.config,
    state: env.state,
    runtime: env.runtime,
    personas,
    credentials: env.credentials,
    paths: env.paths,
  });
}

export async function createGatewayTestEnv(
  options: GatewayTestEnvOptions = {},
): Promise<GatewayTestEnv> {
  const root = await mkdtemp(join(tmpdir(), "pi-im-gateway-"));
  const agentDir = join(root, "agent");
  const workspace = join(root, "workspace");
  const evidencePath = join(root, "input-log.jsonl");
  const statePath = join(root, "state.db");

  await mkdir(agentDir, { recursive: true });
  await mkdir(workspace, { recursive: true });

  await writeInputExtension(join(agentDir, "extensions"), evidencePath, options.delayMs ?? 0);

  const paths = resolvePiImPaths({ PI_CODING_AGENT_DIR: agentDir });
  const personaPresets = options.personas ?? [defaultPersona];

  for (const preset of personaPresets) {
    await writePersonaFile(paths.personasDir, preset);
  }

  // 人格从真实文件读回，与运行期加载路径一致。
  const personas = await loadPersonas(paths.personasDir);
  const bots = options.bots ?? [
    botFor(workspace, SUPPORT_BOT_ID, "feishu-support"),
    botFor(workspace, REVIEW_BOT_ID, "feishu-review"),
  ];
  const config: PiImConfig = {
    schemaVersion: 1,
    runtime: { maxConcurrentTurns: options.maxConcurrentTurns ?? 4 },
    bots,
  };

  if (options.skipConfigFile !== true) {
    await writePiImConfigAtomic(paths.configPath, options.configFile ?? config);
  }

  if (options.modelsJson !== undefined) {
    await writeFile(
      join(agentDir, "models.json"),
      `${JSON.stringify(options.modelsJson, null, 2)}\n`,
      {
        mode: 0o600,
      },
    );
  }

  const credentials: ResolvedCredentials = Object.fromEntries(
    bots.map((bot) => [bot.credentialRef, { appId: "test-app", appSecret: "test-secret" }]),
  );
  const runtime = await PiRuntime.create({ agentDir });
  const state = StateStore.open({ path: statePath });

  return {
    root,
    agentDir,
    workspace,
    statePath,
    evidencePath,
    paths,
    runtime,
    state,
    personas,
    bots,
    config,
    credentials,
  };
}

export async function disposeGatewayTestEnv(env: GatewayTestEnv): Promise<void> {
  env.state.close();
  await rm(env.root, { recursive: true, force: true });
}

export function targetKeyOf(message: InboundMessage): string {
  return deliveryTargetKey(message.target);
}

/** 直接写入一条排队任务，用于模拟重启前已经保存的入站消息。 */
export function seedQueuedTurn(env: GatewayTestEnv, message: InboundMessage, turnId: string): void {
  const targetKey = targetKeyOf(message);

  env.state.transaction(() => {
    const inserted = env.state.inboundEvents.insert({
      botId: message.target.botId,
      eventId: message.eventId,
      targetKey,
      receivedAt: message.receivedAt,
    });

    if (!inserted) {
      throw new Error(`事件已存在：${message.eventId}`);
    }

    env.state.turns.enqueue({
      id: turnId,
      botId: message.target.botId,
      eventId: message.eventId,
      targetKey,
      createdAt: message.receivedAt,
      payloadJson: JSON.stringify(message),
    });
  });
}

export async function readEvidence(env: GatewayTestEnv): Promise<InputEvidence[]> {
  const text = await readFile(env.evidencePath, "utf8").catch((error: unknown) => {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
      return "";
    }
    throw error;
  });

  return text
    .trim()
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as InputEvidence);
}

async function writeInputExtension(
  directory: string,
  evidencePath: string,
  delayMs: number,
): Promise<void> {
  await mkdir(directory, { recursive: true });

  await writeFile(
    join(directory, "gateway-input-probe.ts"),
    `import { appendFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.on("input", async (event) => {
    await appendFile(
      ${JSON.stringify(evidencePath)},
      JSON.stringify({
        text: event.text,
        images: event.images ?? [],
        at: Date.now(),
      }) + "\\n",
    );
    await new Promise((resolve) => setTimeout(resolve, ${delayMs}));
    return { action: "handled" };
  });
}
`,
    "utf8",
  );
}
