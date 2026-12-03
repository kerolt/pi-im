import { join, resolve } from "node:path";
import {
  type CreateAgentSessionOptions,
  createAgentSession,
  createCodemodeExtension,
  createMcpExtension,
  createToolSearchExtension,
  DefaultResourceLoader,
  ModelRuntime,
  type ResourceDiagnostic,
  SessionManager,
  SettingsManager,
  type Skill,
} from "@earendil-works/pi-coding-agent";
import type { Bot, ModelRef } from "../domain/bot.js";
import type { PersonaPreset } from "../domain/persona.js";
import { RuntimeError } from "./errors.js";
import { SessionHandle, type ThinkingLevel } from "./session-handle.js";

type ResolvedModel = NonNullable<ReturnType<ModelRuntime["getModel"]>>;

export interface PiRuntimeOptions {
  /** Pi agent directory，普通 `pi` 与 `pi-im` 共享。 */
  agentDir: string;
  /** 会话目录，默认 `<agentDir>/im/sessions`。 */
  sessionDir?: string;
}

export interface OpenSessionOptions {
  bot: Bot;
  /** 会话路由键，用于 IM 上下文与错误信息。 */
  targetKey: string;
  persona: PersonaPreset;
  /** 已有会话文件，提供时恢复该会话。 */
  sessionFile?: string;
  /** 工作区目录，默认使用 Bot 配置中的工作区。 */
  cwd?: string;
  thinkingLevel?: ThinkingLevel;
  /** 交互请求的默认有效期，未提供时句柄使用十分钟。 */
  interactionTimeoutMs?: number;
}

/**
 * Pi SDK 会话运行时。整个进程共享一个 `ModelRuntime`，
 * 每个聊天创建独立的 `AgentSession`。
 */
export class PiRuntime {
  readonly agentDir: string;
  readonly sessionDir: string;
  readonly modelRuntime: ModelRuntime;

  private constructor(agentDir: string, sessionDir: string, modelRuntime: ModelRuntime) {
    this.agentDir = agentDir;
    this.sessionDir = sessionDir;
    this.modelRuntime = modelRuntime;
  }

  static async create(options: PiRuntimeOptions): Promise<PiRuntime> {
    const agentDir = resolve(options.agentDir);
    const sessionDir =
      options.sessionDir === undefined
        ? join(agentDir, "im", "sessions")
        : resolve(options.sessionDir);
    const modelRuntime = await ModelRuntime.create({
      authPath: join(agentDir, "auth.json"),
      modelsPath: join(agentDir, "models.json"),
    });

    return new PiRuntime(agentDir, sessionDir, modelRuntime);
  }

  hasModel(provider: string, id: string): boolean {
    return this.modelRuntime.getModel(provider, id) !== undefined;
  }

  /**
   * 新建或恢复一个会话。新建时 SessionManager 会在会话目录下创建文件，
   * 恢复时按 `sessionFile` 打开既有记录。
   */
  async openSession(options: OpenSessionOptions): Promise<SessionHandle> {
    const { bot, persona, targetKey } = options;
    const workspace = resolve(options.cwd ?? bot.workspace);
    const settingsManager = SettingsManager.create(workspace, this.agentDir, {
      projectTrusted: false,
    });
    const resourceLoader = await createResourceLoader({
      agentDir: this.agentDir,
      workspace,
      bot,
      targetKey,
      persona,
      settingsManager,
    });
    const sessionManager =
      options.sessionFile === undefined
        ? SessionManager.create(workspace, this.sessionDir)
        : SessionManager.open(resolve(options.sessionFile), this.sessionDir);
    // Bot.model 只作为新会话的默认值。恢复已有会话时把模型留给 Pi
    // 从会话记录中恢复，避免覆盖会话内切换过的模型。
    const model =
      options.sessionFile === undefined && bot.model !== undefined
        ? this.requireModel(bot.model)
        : undefined;

    const sessionOptions: CreateAgentSessionOptions = {
      cwd: workspace,
      agentDir: this.agentDir,
      modelRuntime: this.modelRuntime,
      settingsManager,
      resourceLoader,
      sessionManager,
      ...(model === undefined ? {} : { model }),
      ...(options.thinkingLevel === undefined ? {} : { thinkingLevel: options.thinkingLevel }),
      ...(persona.tools === undefined ? {} : { tools: persona.tools }),
    };

    const { session, modelFallbackMessage } = await createAgentSession(sessionOptions);

    const handle = new SessionHandle({
      session,
      botId: bot.id,
      targetKey,
      personaId: persona.id,
      ...(modelFallbackMessage === undefined ? {} : { modelFallbackMessage }),
      ...(options.interactionTimeoutMs === undefined
        ? {}
        : { interactionTimeoutMs: options.interactionTimeoutMs }),
    });

    // 扩展的交互请求通过句柄转成聊天里的提问；
    // 同时触发 session_start，MCP 扩展在这一步连接服务。
    await session.bindExtensions({ uiContext: handle.uiContext, mode: "rpc" });

    return handle;
  }

  private requireModel(ref: ModelRef): ResolvedModel {
    const model = this.modelRuntime.getModel(ref.provider, ref.id);

    if (model === undefined) {
      throw new RuntimeError(`模型不可用：${ref.provider}/${ref.id}`);
    }

    return model;
  }
}

interface ResourceLoaderInput {
  agentDir: string;
  workspace: string;
  bot: Bot;
  targetKey: string;
  persona: PersonaPreset;
  settingsManager: SettingsManager;
}

/**
 * 加载全局扩展、技能、提示模板与 MCP 配置，并显式加入
 * codemode、tool_search 和 MCP 三个内置扩展。
 * 人格声明的技能会过滤全局技能列表，工作区项目信任保持关闭。
 */
async function createResourceLoader(input: ResourceLoaderInput): Promise<DefaultResourceLoader> {
  const loader = new DefaultResourceLoader({
    cwd: input.workspace,
    agentDir: input.agentDir,
    settingsManager: input.settingsManager,
    extensionFactories: [
      { name: "codemode", factory: createCodemodeExtension(), replaceable: true },
      { name: "tool_search", factory: createToolSearchExtension(), replaceable: true },
      { name: "mcp", factory: createMcpExtension(), replaceable: true },
    ],
    skillsOverride: (base) => filterPersonaSkills(input.persona.skills, base),
    appendSystemPromptOverride: (base) => [
      ...base,
      buildImContext(input.bot, input.targetKey, input.workspace),
      buildPersonaContext(input.persona),
    ],
  });

  await loader.reload({ resolveProjectTrust: async () => false });

  return loader;
}

interface SkillsResult {
  skills: Skill[];
  diagnostics: ResourceDiagnostic[];
}

/** 人格未声明技能时保留全部技能，声明后按名称过滤。 */
function filterPersonaSkills(
  skills: readonly string[] | undefined,
  base: SkillsResult,
): SkillsResult {
  if (skills === undefined) {
    return base;
  }

  const allowed = new Set(skills);

  return {
    skills: base.skills.filter((skill) => allowed.has(skill.name)),
    diagnostics: base.diagnostics,
  };
}

function buildImContext(bot: Bot, targetKey: string, workspace: string): string {
  return [
    "## IM 运行环境",
    `- Bot：${bot.id}（${bot.name}）`,
    `- 渠道：${bot.channel}`,
    `- 会话路由键：${targetKey}`,
    `- 工作区：${workspace}`,
    "用户消息来自聊天平台，回复内容会直接投递到对应会话。",
  ].join("\n");
}

function buildPersonaContext(persona: PersonaPreset): string {
  return ["## PersonaPreset", persona.name, persona.systemPrompt].join("\n\n");
}
