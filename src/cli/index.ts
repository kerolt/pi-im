#!/usr/bin/env node
import { Command } from "commander";
import { resolvePiImPaths } from "../core/config/paths.js";
import { controlSocketPath } from "../core/control/paths.js";
import { botListCommand, botShowCommand } from "./commands/bot.js";
import { personaListCommand, personaShowCommand } from "./commands/persona.js";
import { runCommand } from "./commands/run.js";
import { sessionListCommand, sessionShowCommand } from "./commands/session.js";
import { statusCommand } from "./commands/status.js";
import { doctorCommand } from "./doctor.js";
import { systemIo } from "./io.js";

const VERSION = "0.1.0";

async function main(): Promise<void> {
  const program = new Command();

  program.name("pi-im").description("Pi IM 网关与控制命令").version(VERSION);

  program
    .command("run")
    .description("前台运行网关")
    .option("--agent-dir <dir>", "覆盖 PI_CODING_AGENT_DIR")
    .option("--json", "JSON 输出")
    .action(async (options: { agentDir?: string; json?: boolean }) => {
      await runCommand({
        ...(options.agentDir === undefined ? {} : { agentDir: options.agentDir }),
        json: options.json ?? false,
        io: systemIo,
      });
    });

  program
    .command("status")
    .description("查看网关状态")
    .option("--json", "JSON 输出")
    .action(async (options: { json?: boolean }) => {
      await statusCommand({
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });

  program
    .command("doctor")
    .description("检查配置、凭据、数据库与运行时")
    .option("--json", "JSON 输出")
    .action(async (options: { json?: boolean }) => {
      const code = await doctorCommand({
        paths: resolvePiImPaths(process.env),
        json: options.json ?? false,
        io: systemIo,
      });

      if (code !== 0) {
        process.exitCode = code;
      }
    });

  const bot = program.command("bot").description("机器人管理");
  bot
    .command("list")
    .description("列出机器人")
    .option("--json", "JSON 输出")
    .action(async (options: { json?: boolean }) => {
      await botListCommand({
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });
  bot
    .command("show")
    .argument("<id>", "Bot ID")
    .description("查看机器人配置")
    .option("--json", "JSON 输出")
    .action(async (id: string, options: { json?: boolean }) => {
      await botShowCommand({
        id,
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });

  const persona = program.command("persona").description("人格管理");
  persona
    .command("list")
    .description("列出 PersonaPreset")
    .option("--json", "JSON 输出")
    .action(async (options: { json?: boolean }) => {
      await personaListCommand({
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });
  persona
    .command("show")
    .argument("<id>", "PersonaPreset ID")
    .description("查看 PersonaPreset")
    .option("--json", "JSON 输出")
    .action(async (id: string, options: { json?: boolean }) => {
      await personaShowCommand({
        id,
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });

  const session = program.command("session").description("会话绑定");
  session
    .command("list")
    .description("列出会话绑定")
    .option("--json", "JSON 输出")
    .action(async (options: { json?: boolean }) => {
      await sessionListCommand({
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });
  session
    .command("show")
    .argument("<id>", "投递目标键")
    .description("查看会话绑定")
    .option("--json", "JSON 输出")
    .action(async (id: string, options: { json?: boolean }) => {
      await sessionShowCommand({
        id,
        socketPath: currentSocketPath(),
        json: options.json ?? false,
        io: systemIo,
      });
    });

  await program.parseAsync(process.argv);
}

function currentSocketPath(): string {
  return controlSocketPath(resolvePiImPaths(process.env).imDir);
}

main().catch((error: unknown) => {
  systemIo.stderr(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
