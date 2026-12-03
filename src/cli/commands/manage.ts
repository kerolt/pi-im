import type { PiImPaths } from "../../core/config/paths.js";
import { type CliIo, printJson } from "../io.js";
import {
  addBot,
  createPersona,
  type MutationResult,
  removeBot,
  removePersona,
  updateBot,
  updatePersona,
} from "../management.js";
import { printFields } from "./common.js";

export interface MutationCommandOptions {
  paths: PiImPaths;
  json: boolean;
  io: CliIo;
}

export async function botAddCommand(
  options: MutationCommandOptions & { file: string; credentials?: string },
): Promise<void> {
  emit(
    options,
    await addBot(options.paths, {
      definitionPath: options.file,
      ...(options.credentials === undefined ? {} : { credentialsPath: options.credentials }),
    }),
  );
}

export async function botUpdateCommand(
  options: MutationCommandOptions & { id: string; file: string; credentials?: string },
): Promise<void> {
  emit(
    options,
    await updateBot(options.paths, {
      id: options.id,
      definitionPath: options.file,
      ...(options.credentials === undefined ? {} : { credentialsPath: options.credentials }),
    }),
  );
}

export async function botRemoveCommand(
  options: MutationCommandOptions & { id: string },
): Promise<void> {
  emit(options, await removeBot(options.paths, options.id));
}

export async function personaCreateCommand(
  options: MutationCommandOptions & { file: string },
): Promise<void> {
  emit(options, await createPersona(options.paths, { definitionPath: options.file }));
}

export async function personaUpdateCommand(
  options: MutationCommandOptions & { id: string; file: string },
): Promise<void> {
  emit(
    options,
    await updatePersona(options.paths, { id: options.id, definitionPath: options.file }),
  );
}

export async function personaRemoveCommand(
  options: MutationCommandOptions & { id: string },
): Promise<void> {
  emit(options, await removePersona(options.paths, options.id));
}

function emit(options: MutationCommandOptions, result: MutationResult): void {
  if (options.json) {
    printJson(options.io, result);
    return;
  }

  printFields(options.io, [
    ["操作", result.action],
    ["ID", result.id],
    ["配置文件", result.configPath],
    ["人格文件", result.filePath],
    ["凭据文件", result.credentialsPath],
  ]);
  options.io.stdout("修改已写入持久配置，下次 pi-im run 启动时生效。");
}
