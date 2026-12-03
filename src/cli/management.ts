import { readFile } from "node:fs/promises";
import {
  CREDENTIALS_SCHEMA_VERSION,
  type CredentialEntry,
  type CredentialsFile,
  readCredentialsFile,
  writeCredentialsFile,
} from "../core/config/credentials.js";
import { ConfigError, CredentialError } from "../core/config/errors.js";
import type { PiImPaths } from "../core/config/paths.js";
import { type PiImConfig, parsePiImConfig } from "../core/config/schema.js";
import {
  isMissingPath,
  readPiImConfigOrDefault,
  withImDirLock,
  writePiImConfigAtomic,
} from "../core/config/store.js";
import { type Bot, parseBot } from "../core/domain/bot.js";
import { PersonaError } from "../core/persona/errors.js";
import { loadPersonas, readPersonaDefinition } from "../core/persona/loader.js";
import { deletePersonaFile, personaFilePath, writePersonaFile } from "../core/persona/store.js";

/** 管理命令结果。命令不修改运行中的进程状态。 */
export interface MutationResult {
  action: string;
  id: string;
  configPath?: string;
  filePath?: string;
  credentialsPath?: string;
}

/** 读取 Bot 定义文件，校验为完整 Bot 配置。 */
export async function readBotDefinition(filePath: string): Promise<Bot> {
  const text = await readFile(filePath, "utf8");

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new ConfigError("Bot 定义文件不是合法 JSON", filePath, { cause: error });
  }

  try {
    return parseBot(data);
  } catch (error) {
    throw new ConfigError("Bot 定义文件校验失败", filePath, { cause: error });
  }
}

/**
 * 读取独立凭据文件。支持两种写法：完整的 `credentials.json` 结构，
 * 或直接给出字段对象。返回值只留在内存中。
 */
export async function readCredentialEntryFile(filePath: string): Promise<CredentialEntry> {
  const text = await readFile(filePath, "utf8");

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new CredentialError("凭据文件不是合法 JSON", filePath, { cause: error });
  }

  if (typeof data !== "object" || data === null) {
    throw new CredentialError("凭据文件必须是 JSON 对象", filePath);
  }

  const record = data as Record<string, unknown>;
  const entry =
    "credentials" in record
      ? firstCredentialEntry(record, filePath)
      : (record as Record<string, unknown>);

  if (Object.keys(entry).length === 0) {
    throw new CredentialError("凭据文件没有任何字段", filePath);
  }

  return entry as CredentialEntry;
}

function firstCredentialEntry(
  record: Record<string, unknown>,
  filePath: string,
): Record<string, unknown> {
  const credentials = record.credentials;

  if (typeof credentials !== "object" || credentials === null) {
    throw new CredentialError("凭据文件缺少 credentials 对象", filePath);
  }

  const entries = Object.values(credentials as Record<string, unknown>);

  if (entries.length !== 1) {
    throw new CredentialError("凭据文件必须只包含一个凭据引用", filePath);
  }

  const entry = entries[0];

  if (typeof entry !== "object" || entry === null) {
    throw new CredentialError("凭据引用必须是对象", filePath);
  }

  return entry as Record<string, unknown>;
}

/**
 * 读取现有凭据文件。缺失时返回空结构，
 * 已有文件仍按 `0600` 权限校验。
 */
export async function readCredentialsOrEmpty(path: string): Promise<CredentialsFile> {
  try {
    return await readCredentialsFile(path);
  } catch (error) {
    if (isMissingPath(error)) {
      return { schemaVersion: CREDENTIALS_SCHEMA_VERSION, credentials: {} };
    }

    throw error;
  }
}

export interface AddBotInput {
  definitionPath: string;
  credentialsPath?: string;
}

/** 新增 Bot。先校验人格与凭据引用，再原子写入配置。 */
export async function addBot(paths: PiImPaths, input: AddBotInput): Promise<MutationResult> {
  const definition = await readBotDefinition(input.definitionPath);

  return withImDirLock(paths.imDir, async () => {
    const config = await readPiImConfigOrDefault(paths.configPath);

    if (config.bots.some((bot) => bot.id === definition.id)) {
      throw new ConfigError(`Bot 已存在：${definition.id}`);
    }

    const next = parsePiImConfig({ ...config, bots: [...config.bots, definition] });
    await saveBotConfig(paths, definition, next, input.credentialsPath);

    return {
      action: "bot_added",
      id: definition.id,
      configPath: paths.configPath,
      ...(input.credentialsPath === undefined ? {} : { credentialsPath: paths.credentialsPath }),
    };
  });
}

export interface UpdateBotInput {
  id: string;
  definitionPath: string;
  credentialsPath?: string;
}

/** 更新 Bot。要求定义中的 ID 与目标一致，并原子覆盖。 */
export async function updateBot(paths: PiImPaths, input: UpdateBotInput): Promise<MutationResult> {
  const definition = await readBotDefinition(input.definitionPath);

  if (definition.id !== input.id) {
    throw new ConfigError(`Bot 定义 ID 与目标不一致：${definition.id} ≠ ${input.id}`);
  }

  return withImDirLock(paths.imDir, async () => {
    const config = await readPiImConfigOrDefault(paths.configPath);
    const index = config.bots.findIndex((bot) => bot.id === input.id);

    if (index < 0) {
      throw new ConfigError(`Bot 不存在：${input.id}`);
    }

    const bots = [...config.bots];
    bots[index] = definition;
    await saveBotConfig(paths, definition, { ...config, bots }, input.credentialsPath);

    return { action: "bot_updated", id: input.id, configPath: paths.configPath };
  });
}

async function saveBotConfig(
  paths: PiImPaths,
  bot: Bot,
  config: PiImConfig,
  credentialsPath: string | undefined,
): Promise<void> {
  const personas = await loadPersonas(paths.personasDir);
  if (!personas.has(bot.personaId)) {
    throw new PersonaError(
      personaFilePath(paths.personasDir, bot.personaId),
      `引用了不存在的人格 ${bot.personaId}`,
    );
  }

  const credentials = await readCredentialsOrEmpty(paths.credentialsPath);
  if (credentialsPath !== undefined) {
    const entry = await readCredentialEntryFile(credentialsPath);
    await writeCredentialsFile(paths.credentialsPath, {
      ...credentials,
      credentials: { ...credentials.credentials, [bot.credentialRef]: entry },
    });
  } else if (!Object.hasOwn(credentials.credentials, bot.credentialRef)) {
    throw new CredentialError(
      `凭据引用不存在：${bot.credentialRef}（可用 --credentials 提供）`,
      paths.credentialsPath,
    );
  }

  await writePiImConfigAtomic(paths.configPath, config);
}

/** 移除 Bot。只删除配置，保留凭据与历史数据。 */
export async function removeBot(paths: PiImPaths, id: string): Promise<MutationResult> {
  return withImDirLock(paths.imDir, async () => {
    const config = await readPiImConfigOrDefault(paths.configPath);
    const bots = config.bots.filter((bot) => bot.id !== id);

    if (bots.length === config.bots.length) {
      throw new ConfigError(`Bot 不存在：${id}`);
    }

    await writePiImConfigAtomic(paths.configPath, { ...config, bots });

    return { action: "bot_removed", id, configPath: paths.configPath };
  });
}

export interface CreatePersonaInput {
  definitionPath: string;
}

/** 按 Frontmatter 的 ID 创建人格。 */
export async function createPersona(
  paths: PiImPaths,
  input: CreatePersonaInput,
): Promise<MutationResult> {
  const preset = await readPersonaDefinition(input.definitionPath);

  return withImDirLock(paths.imDir, async () => {
    const personas = await loadPersonas(paths.personasDir);

    if (personas.has(preset.id)) {
      throw new PersonaError(
        personaFilePath(paths.personasDir, preset.id),
        `人格已存在：${preset.id}`,
      );
    }

    const filePath = await writePersonaFile(paths.personasDir, preset);

    return { action: "persona_created", id: preset.id, filePath };
  });
}

export interface UpdatePersonaInput {
  id: string;
  definitionPath: string;
}

/** 更新人格。要求定义中的 ID 与目标一致。 */
export async function updatePersona(
  paths: PiImPaths,
  input: UpdatePersonaInput,
): Promise<MutationResult> {
  const preset = await readPersonaDefinition(input.definitionPath);

  if (preset.id !== input.id) {
    throw new PersonaError(
      input.definitionPath,
      `Frontmatter ID ${preset.id} 与目标 ${input.id} 不一致`,
    );
  }

  return withImDirLock(paths.imDir, async () => {
    const personas = await loadPersonas(paths.personasDir);

    if (!personas.has(input.id)) {
      throw new PersonaError(
        personaFilePath(paths.personasDir, input.id),
        `人格不存在：${input.id}`,
      );
    }

    const filePath = await writePersonaFile(paths.personasDir, preset);

    return { action: "persona_updated", id: preset.id, filePath };
  });
}

/** 删除人格。仍被 Bot 引用时拒绝。 */
export async function removePersona(paths: PiImPaths, id: string): Promise<MutationResult> {
  return withImDirLock(paths.imDir, async () => {
    const config = await readPiImConfigOrDefault(paths.configPath);
    const referencing = config.bots.filter((bot) => bot.personaId === id);

    if (referencing.length > 0) {
      throw new PersonaError(
        personaFilePath(paths.personasDir, id),
        `仍被 Bot 引用：${referencing.map((bot) => bot.id).join("，")}`,
      );
    }

    const removed = await deletePersonaFile(paths.personasDir, id);

    if (!removed) {
      throw new PersonaError(personaFilePath(paths.personasDir, id), `人格不存在：${id}`);
    }

    return { action: "persona_removed", id };
  });
}
