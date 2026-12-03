import { execFile, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { PiImPaths } from "../../core/config/paths.js";
import type { CliIo } from "../io.js";
import { printJson } from "../io.js";
import { serviceControl, serviceStatus } from "../systemd/service.js";
import { SystemdUnavailableError } from "../systemd/systemctl.js";

const PACKAGE_NAME = "pi-im";
const INSTALL_COMMAND = ["install", "--global", `${PACKAGE_NAME}@latest`];

export interface UpgradeOptions {
  paths: PiImPaths;
  json: boolean;
  dryRun: boolean;
  io: CliIo;
}

/** 一次升级的结果。dry-run 时只包含将要执行的计划。 */
export interface UpgradeReport {
  previousVersion: string;
  command: string;
  dryRun: boolean;
  serviceInstalled: boolean;
  willRestart: boolean;
  newVersion?: string;
  restarted?: boolean;
  note?: string;
}

/** 升级失败。npm 或重启失败时以非零退出码结束。 */
export class UpgradeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpgradeError";
  }
}

/**
 * 升级全局安装：npm 安装最新版本，读取实际安装版本，
 * 服务已安装时重启。配置与状态库的迁移由下次启动自动完成。
 */
export async function upgradeCommand(options: UpgradeOptions): Promise<void> {
  const previousVersion = await readPackageVersion();
  const serviceInstalled = await detectServiceInstalled(options.paths, options.io);
  const command = `npm ${INSTALL_COMMAND.join(" ")}`;

  if (options.dryRun) {
    const report: UpgradeReport = {
      previousVersion,
      command,
      dryRun: true,
      serviceInstalled,
      willRestart: serviceInstalled,
      note: serviceInstalled ? "将重启已安装的用户服务" : "未安装用户服务，跳过重启",
    };

    printReport(options, report);
    return;
  }

  await runInstall(options.io);

  const newVersion = await readInstalledVersion();
  let restarted = false;

  if (serviceInstalled) {
    try {
      await serviceControl("restart", { paths: options.paths, json: options.json, io: options.io });
      restarted = true;
    } catch (error) {
      throw new UpgradeError(
        `服务已升级到 ${newVersion}，但重启失败：${messageOf(error)}。请手动执行 pi-im restart`,
      );
    }
  }

  printReport(options, {
    previousVersion,
    command,
    dryRun: false,
    serviceInstalled,
    willRestart: serviceInstalled,
    newVersion,
    restarted,
    note: "配置与状态库迁移会在下次启动时自动完成",
  });
}

/** 读取本包的当前版本。 */
export async function readPackageVersion(): Promise<string> {
  const raw = await readFile(
    fileURLToPath(new URL("../../../package.json", import.meta.url)),
    "utf8",
  );
  const data = JSON.parse(raw) as { version?: unknown };

  if (typeof data.version !== "string" || data.version === "") {
    throw new UpgradeError("package.json 缺少 version 字段");
  }

  return data.version;
}

async function detectServiceInstalled(paths: PiImPaths, io: CliIo): Promise<boolean> {
  try {
    const status = await serviceStatus({ paths, json: false, io });

    return status.installed && status.owned;
  } catch (error) {
    if (error instanceof SystemdUnavailableError) {
      return false;
    }

    throw error;
  }
}

function runInstall(io: CliIo): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("npm", INSTALL_COMMAND, { stdio: ["ignore", "pipe", "pipe"] });

    // npm 的实时输出写标准错误，标准输出留给结果对象。
    child.stdout.on("data", (chunk: Buffer) => {
      io.stderr(chunk.toString("utf8").trimEnd());
    });
    child.stderr.on("data", (chunk: Buffer) => {
      io.stderr(chunk.toString("utf8").trimEnd());
    });
    child.on("error", (error) => {
      reject(new UpgradeError(`无法执行 npm：${error.message}`));
    });
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new UpgradeError(`npm 安装失败，退出码 ${code ?? "未知"}`));
    });
  });
}

async function readInstalledVersion(): Promise<string> {
  const { stdout } = await execFileAsync("npm", ["ls", "--global", "pi-im", "--json", "--depth=0"]);

  const data = JSON.parse(stdout) as { dependencies?: Record<string, { version?: unknown }> };
  const version = data.dependencies?.[PACKAGE_NAME]?.version;

  if (typeof version !== "string" || version === "") {
    throw new UpgradeError("无法读取全局安装后的版本");
  }

  return version;
}

function execFileAsync(command: string, args: readonly string[]): Promise<{ stdout: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, [...args], { encoding: "utf8" }, (error, stdout) => {
      if (error !== null) {
        reject(new UpgradeError(`读取全局版本失败：${error.message}`));
        return;
      }

      resolve({ stdout });
    });
  });
}

function printReport(options: UpgradeOptions, report: UpgradeReport): void {
  if (options.json) {
    printJson(options.io, report);
    return;
  }

  const io = options.io;
  io.stdout(`当前版本：${report.previousVersion}`);
  io.stdout(`升级命令：${report.command}`);

  if (report.dryRun) {
    io.stdout(report.willRestart ? "将会重启已安装的用户服务" : "未安装用户服务，跳过重启");
    return;
  }

  io.stdout(`新版本：${report.newVersion ?? "未知"}`);
  io.stdout(report.restarted === true ? "已重启用户服务" : "未安装用户服务，跳过重启");

  if (report.note !== undefined) {
    io.stdout(report.note);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
