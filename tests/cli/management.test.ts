import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { controlRequest } from "../../src/cli/client.js";
import type { CliIo } from "../../src/cli/io.js";
import { runCli } from "../../src/cli/main.js";
import { readCredentialsOrEmpty } from "../../src/cli/management.js";
import { startAgentRuntime } from "../../src/cli/setup.js";
import { writeCredentialsFile } from "../../src/core/config/credentials.js";
import { type PiImPaths, resolvePiImPaths } from "../../src/core/config/paths.js";
import { readPiImConfigOrDefault } from "../../src/core/config/store.js";

let root: string;
let paths: PiImPaths;

interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pi-im-manage-"));
  paths = resolvePiImPaths({ PI_CODING_AGENT_DIR: join(root, "agent") });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function cli(...args: string[]): Promise<CliRun> {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
  };

  const code = await runCli(["node", "pi-im", "--agent-dir", paths.agentDir, ...args], io);

  return { code, stdout: out.join("\n"), stderr: err.join("\n") };
}

async function writePersonaFile(id: string, systemPrompt: string): Promise<string> {
  const filePath = join(root, `${id}-input.md`);

  await writeFile(
    filePath,
    ["---", `id: ${id}`, `name: ${id} 名称`, "description: 测试人格", "---", "", systemPrompt].join(
      "\n",
    ),
    "utf8",
  );

  return filePath;
}

async function writeBotFile(id: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const filePath = join(root, `${id}-input.json`);

  await writeFile(
    filePath,
    `${JSON.stringify(
      {
        id,
        name: `${id} 名称`,
        channel: "feishu",
        credentialRef: `${id}-cred`,
        personaId: "support-engineer",
        workspace: join(root, "workspace"),
        access: {
          admins: [],
          directUsers: [],
          groups: [],
          commands: { allow: [] },
          groupTrigger: { requireMention: true, respondToBots: false },
        },
        busyStrategy: "queue",
        enabled: true,
        ...overrides,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );

  await writeCredentialEntry(`${id}-cred`, "test-secret");
  return filePath;
}

async function writeCredentialEntry(ref: string, secret: string): Promise<void> {
  await mkdir(paths.dataDir, { recursive: true, mode: 0o700 });

  const current = await readCredentialsOrEmpty(paths.credentialsPath);

  await writeCredentialsFile(paths.credentialsPath, {
    ...current,
    credentials: { ...current.credentials, [ref]: { appId: "cli_test_app", appSecret: secret } },
  });
}

describe("首次配置与人格管理", () => {
  it("空目录可以用命令创建人格与 Bot", async () => {
    const personaFile = await writePersonaFile("support-engineer", "你是支持工程师。");

    const createdPersona = await cli("persona", "create", "--file", personaFile, "--json");
    expect(createdPersona.code).toBe(0);
    expect(JSON.parse(createdPersona.stdout)).toMatchObject({
      action: "persona_created",
      id: "support-engineer",
    });

    const personaStat = await stat(join(paths.personasDir, "support-engineer.md"));
    expect(personaStat.mode & 0o777).toBe(0o600);

    const botFile = await writeBotFile("support-bot");
    await writeCredentialEntry("support-bot-cred", "top-secret-value");

    const createdBot = await cli("bot", "add", "--file", botFile, "--json");

    expect(createdBot.code).toBe(0);
    expect(JSON.parse(createdBot.stdout)).toMatchObject({
      action: "bot_added",
      id: "support-bot",
    });
    expect(createdBot.stdout).not.toContain("top-secret-value");

    const credentialsStat = await stat(paths.credentialsPath);
    expect(credentialsStat.mode & 0o777).toBe(0o600);

    const config = JSON.parse(await readFile(paths.configPath, "utf8")) as {
      bots: Array<{ id: string }>;
    };
    expect(config.bots.map((bot) => bot.id)).toEqual(["support-bot"]);
  });

  it("离线 list 与 show 读取持久配置", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"), "--json");

    const bots = await cli("bot", "list", "--json");
    expect(bots.code).toBe(0);
    expect(JSON.parse(bots.stdout)).toMatchObject([
      { id: "support-bot", hasCredential: true, personaId: "support-engineer" },
    ]);

    const bot = await cli("bot", "show", "support-bot", "--json");
    expect(JSON.parse(bot.stdout)).toMatchObject({
      id: "support-bot",
      workspace: expect.any(String),
    });

    const personas = await cli("persona", "list", "--json");
    expect(JSON.parse(personas.stdout)).toEqual([
      { id: "support-engineer", name: "support-engineer 名称", description: "测试人格" },
    ]);

    const persona = await cli("persona", "show", "support-engineer", "--json");
    expect(JSON.parse(persona.stdout)).toMatchObject({ systemPrompt: "正文。" });
  });

  it("更新 Bot 接受完整定义并要求同 ID", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    const updatedFile = await writeBotFile("support-bot", {
      name: "新名称",
      busyStrategy: "steer",
    });
    const updated = await cli("bot", "update", "support-bot", "--file", updatedFile, "--json");

    expect(updated.code).toBe(0);
    const bot = await cli("bot", "show", "support-bot", "--json");
    expect(JSON.parse(bot.stdout)).toMatchObject({ name: "新名称", busyStrategy: "steer" });

    const mismatched = await writeBotFile("other-bot");
    const rejected = await cli("bot", "update", "support-bot", "--file", mismatched);

    expect(rejected.code).toBe(1);
    expect(rejected.stderr).toContain("Bot 定义 ID 与目标不一致");
  });

  it("更新人格保持 Frontmatter 与正文", async () => {
    await cli(
      "persona",
      "create",
      "--file",
      await writePersonaFile("support-engineer", "旧正文。"),
    );

    const updatedFile = await writePersonaFile("support-engineer", "新正文。");
    const updated = await cli("persona", "update", "support-engineer", "--file", updatedFile);
    expect(updated.code).toBe(0);

    const persona = await cli("persona", "show", "support-engineer", "--json");
    expect(JSON.parse(persona.stdout)).toMatchObject({ systemPrompt: "新正文。" });

    const mismatched = await writePersonaFile("other-persona", "正文。");
    const rejected = await cli("persona", "update", "support-engineer", "--file", mismatched);
    expect(rejected.code).toBe(1);
    expect(rejected.stderr).toContain("与目标 support-engineer 不一致");
  });
});

describe("错误与约束", () => {
  it("拒绝包含目录分隔符的人格 ID", async () => {
    const result = await cli("persona", "remove", "invalid/id");

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("PersonaPreset ID 校验失败");
  });

  it("拒绝声明 JavaScript 引擎的人格文件", async () => {
    const filePath = join(root, "javascript.md");
    await writeFile(filePath, '---javascript\n({ id: "persona", name: "人格" })\n---\n正文。');

    const result = await cli("persona", "create", "--file", filePath);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Frontmatter 解析失败");
  });
  it("拒绝重复的人格与 Bot", async () => {
    const personaFile = await writePersonaFile("support-engineer", "正文。");
    await cli("persona", "create", "--file", personaFile);

    const duplicatePersona = await cli("persona", "create", "--file", personaFile);
    expect(duplicatePersona.code).toBe(1);
    expect(duplicatePersona.stderr).toContain("人格已存在");

    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    const duplicateBot = await cli(
      "bot",
      "add",
      "--file",
      await writeBotFile("support-bot"),
      "--json",
    );
    expect(duplicateBot.code).toBe(1);
    expect(duplicateBot.stderr).toContain("Bot 已存在");
  });

  it("拒绝更新或移除不存在的对象", async () => {
    const missingBot = await cli("bot", "remove", "missing-bot");
    expect(missingBot.code).toBe(1);
    expect(missingBot.stderr).toContain("Bot 不存在");

    const updateMissing = await cli(
      "bot",
      "update",
      "missing-bot",
      "--file",
      await writeBotFile("missing-bot"),
    );
    expect(updateMissing.code).toBe(1);
    expect(updateMissing.stderr).toContain("Bot 不存在");

    const missingPersona = await cli("persona", "remove", "missing-persona");
    expect(missingPersona.code).toBe(1);
    expect(missingPersona.stderr).toContain("人格不存在");
  });

  it("拒绝引用不存在的人格", async () => {
    const result = await cli(
      "bot",
      "add",
      "--file",
      await writeBotFile("support-bot", { personaId: "ghost-persona" }),
    );

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("引用了不存在的人格 ghost-persona");
  });

  it("拒绝删除仍被 Bot 引用的人格", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    const rejected = await cli("persona", "remove", "support-engineer");
    expect(rejected.code).toBe(1);
    expect(rejected.stderr).toContain("仍被 Bot 引用：support-bot");

    await cli("bot", "remove", "support-bot");

    const removed = await cli("persona", "remove", "support-engineer", "--json");
    expect(removed.code).toBe(0);
    expect(JSON.parse(removed.stdout)).toMatchObject({ action: "persona_removed" });
  });

  it("拒绝只给引用名但不存在的凭据", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));

    const botFile = await writeBotFile("support-bot");
    await rm(paths.credentialsPath, { force: true });
    const result = await cli("bot", "add", "--file", botFile);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("凭据引用不存在：support-bot-cred");
  });

  it("移除 Bot 保留已存凭据", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    await cli("bot", "remove", "support-bot");

    const credentials = JSON.parse(await readFile(paths.credentialsPath, "utf8")) as {
      credentials: Record<string, unknown>;
    };
    expect(Object.keys(credentials.credentials)).toEqual(["support-bot-cred"]);
    expect((await stat(paths.credentialsPath)).mode & 0o777).toBe(0o600);
  });

  it("写入不留下临时文件", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    const imEntries = await readdir(paths.dataDir);
    const personaEntries = await readdir(paths.personasDir);

    expect(imEntries.filter((name) => name.endsWith(".tmp"))).toEqual([]);
    expect(personaEntries.filter((name) => name.endsWith(".tmp"))).toEqual([]);
    expect(imEntries).toContain("config.json");
    expect(imEntries).not.toContain(".config.lock");
  });

  it("配置校验失败时不覆盖已有数据", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    const before = await readFile(paths.configPath, "utf8");
    const invalidBot = join(root, "invalid-bot.json");
    await writeFile(invalidBot, JSON.stringify({ id: "broken" }), "utf8");

    const result = await cli("bot", "update", "support-bot", "--file", invalidBot);

    expect(result.code).toBe(1);
    expect(await readFile(paths.configPath, "utf8")).toBe(before);

    const bots = await cli("bot", "list", "--json");
    expect(JSON.parse(bots.stdout)).toHaveLength(1);
  });

  it("回收异常退出后留下的过期配置锁", async () => {
    const lockPath = join(paths.dataDir, ".config.lock");
    await mkdir(lockPath, { recursive: true });
    const expired = new Date(Date.now() - 120_000);
    await utimes(lockPath, expired, expired);

    const persona = await writePersonaFile("support-engineer", "正文。");
    const result = await cli("persona", "create", "--file", persona);

    expect(result.code).toBe(0);
    expect(await readdir(paths.dataDir)).not.toContain(".config.lock");
  });

  it("并发修改同一配置时串行化且不丢数据", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));

    const firstFile = await writeBotFile("support-bot");
    const secondFile = await writeBotFile("review-bot");
    const credentialsFile = join(root, "shared-credentials.json");
    await writeFile(
      credentialsFile,
      `${JSON.stringify({ appId: "app", appSecret: "secret" })}\n`,
      "utf8",
    );

    const results = await Promise.all([
      cli("bot", "add", "--file", firstFile),
      cli("bot", "add", "--file", secondFile),
    ]);

    expect(results.map((result) => result.code)).toEqual([0, 0]);

    const bots = await cli("bot", "list", "--json");
    expect((JSON.parse(bots.stdout) as Array<{ id: string }>).map((bot) => bot.id).sort()).toEqual([
      "review-bot",
      "support-bot",
    ]);
  });
});

describe("扫码入口与文件入口的边界", () => {
  it("文件入口省略 workspace 时使用默认工作区", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));

    const botFile = await writeBotFile("support-bot", { workspace: undefined });
    const result = await cli("bot", "add", "--file", botFile);

    expect(result.code).toBe(0);

    const config = await readPiImConfigOrDefault(paths.configPath);

    expect(config.bots[0]?.workspace).toBe(join(homedir(), ".pi", "im"));
    expect(config.bots[0]?.busyStrategy).toBe("queue");
  });

  it("--workspace 覆盖文件里的工作区", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));

    const override = join(root, "override-workspace");
    const result = await cli(
      "bot",
      "add",
      "--file",
      await writeBotFile("support-bot"),
      "--workspace",
      override,
    );

    expect(result.code).toBe(0);

    const config = await readPiImConfigOrDefault(paths.configPath);

    expect(config.bots[0]?.workspace).toBe(override);
  });

  it("--file 与扫码选项互斥", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));

    const botFile = await writeBotFile("support-bot");

    for (const extra of [
      ["--channel", "feishu"],
      ["--bot-id", "other-bot"],
      ["--name", "另一个名字"],
      ["--persona", "support-engineer"],
      ["--credentials", join(root, "some-credentials.json")],
    ]) {
      const result = await cli("bot", "add", "--file", botFile, ...extra);

      expect(result.code).toBe(1);
      expect(result.stderr).toContain("--file 不能与");
    }
  });

  it("扫码入口拒绝 --json 与 --credentials", async () => {
    const withJson = await cli("bot", "add", "--json");

    expect(withJson.code).toBe(1);
    expect(withJson.stderr).toContain("扫码添加不支持 --credentials 或 --json");

    const withCredentials = await cli(
      "bot",
      "add",
      "--credentials",
      join(root, "some-credentials.json"),
    );

    expect(withCredentials.code).toBe(1);
    expect(withCredentials.stderr).toContain("扫码添加不支持 --credentials 或 --json");
  });
});

describe("全局 --data-dir", () => {
  it("把配置、人格与凭据写入自定义数据目录", async () => {
    const dataDir = join(root, "custom-data");
    const out: string[] = [];
    const err: string[] = [];
    const io: CliIo = {
      stdout: (text) => out.push(text),
      stderr: (text) => err.push(text),
    };

    const code = await runCli(
      [
        "node",
        "pi-im",
        "--agent-dir",
        paths.agentDir,
        "--data-dir",
        dataDir,
        "persona",
        "create",
        "--file",
        await writePersonaFile("support-engineer", "正文。"),
      ],
      io,
    );

    expect(err.join("\n")).toBe("");
    expect(code).toBe(0);
    expect(await readdir(join(dataDir, "personas"))).toEqual(["support-engineer.md"]);
    await expect(readdir(join(paths.agentDir, "im", "personas"))).rejects.toThrow();
  });
});

describe("加载时机", () => {
  it("管理命令写入的配置由下一次启动加载", async () => {
    await cli("persona", "create", "--file", await writePersonaFile("support-engineer", "正文。"));
    await cli("bot", "add", "--file", await writeBotFile("support-bot"));

    const runtime = await startAgentRuntime({ agentDir: paths.agentDir });

    try {
      const bots = await controlRequest<Array<{ id: string; personaId: string }>>(
        runtime.socketPath,
        "/v1/bots",
      );

      expect(bots).toMatchObject([{ id: "support-bot", personaId: "support-engineer" }]);
    } finally {
      await runtime.stop();
    }
  });
});
