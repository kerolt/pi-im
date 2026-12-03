import type { PersonaPreset, PersonaSummary } from "../../core/control/types.js";
import { controlRequest } from "../client.js";
import { printJson } from "../io.js";
import { type ControlCommandOptions, printFields } from "./common.js";

export async function personaListCommand(options: ControlCommandOptions): Promise<void> {
  const personas = await controlRequest<PersonaSummary[]>(options.socketPath, "/v1/personas");

  if (options.json) {
    printJson(options.io, personas);
    return;
  }

  if (personas.length === 0) {
    options.io.stdout("没有 PersonaPreset");
    return;
  }

  for (const persona of personas) {
    options.io.stdout(`${persona.id}\t${persona.name}\t${persona.description ?? "-"}`);
  }
}

export interface PersonaShowOptions extends ControlCommandOptions {
  id: string;
}

export async function personaShowCommand(options: PersonaShowOptions): Promise<void> {
  const persona = await controlRequest<PersonaPreset>(
    options.socketPath,
    `/v1/personas/${encodeURIComponent(options.id)}`,
  );

  if (options.json) {
    printJson(options.io, persona);
    return;
  }

  printFields(options.io, [
    ["ID", persona.id],
    ["名称", persona.name],
    ["说明", persona.description ?? "-"],
    ["技能", persona.skills === undefined ? "-" : persona.skills.join("，")],
    ["工具", persona.tools === undefined ? "-" : persona.tools.join("，")],
  ]);
  options.io.stdout("");
  options.io.stdout(persona.systemPrompt);
}
