import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface RuntimeTestEnv {
  root: string;
  agentDir: string;
  sessionDir: string;
  workspace: string;
}

/** 创建一次测试专用的 agentDir、会话目录与工作区。 */
export async function createRuntimeEnv(): Promise<RuntimeTestEnv> {
  const root = await mkdtemp(join(tmpdir(), "pi-im-runtime-"));
  const agentDir = join(root, "agent");
  const sessionDir = join(root, "data", "sessions");
  const workspace = join(root, "workspace");

  await mkdir(agentDir, { recursive: true });
  await mkdir(workspace, { recursive: true });

  return { root, agentDir, sessionDir, workspace };
}

export async function removeRuntimeEnv(env: RuntimeTestEnv): Promise<void> {
  await rm(env.root, { recursive: true, force: true });
}

/** 写一个注册 Input 事件处理器的扩展，把收到的输入写入证据文件。 */
export async function writeInputProbeExtension(
  directory: string,
  fileName: string,
  evidencePath: string,
  delayMs = 0,
): Promise<string> {
  await mkdir(directory, { recursive: true });

  const filePath = join(directory, `${fileName}.ts`);
  await writeFile(
    filePath,
    `import { writeFile } from "node:fs/promises";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.on("input", async (event) => {
    await writeFile(
      ${JSON.stringify(evidencePath)},
      JSON.stringify({ text: event.text, images: event.images ?? [] }),
    );
    await new Promise((resolve) => setTimeout(resolve, ${delayMs}));
    return { action: "handled" };
  });
}
`,
    "utf8",
  );

  return filePath;
}

/** 写一个带 Frontmatter 的技能目录。 */
export async function writeSkill(
  agentDir: string,
  name: string,
  description: string,
): Promise<string> {
  const directory = join(agentDir, "skills", name);
  await mkdir(directory, { recursive: true });

  const filePath = join(directory, "SKILL.md");
  await writeFile(
    filePath,
    `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n`,
    "utf8",
  );

  return filePath;
}

/** 写一个注册工具的扩展文件，返回文件路径。 */
export async function writeExtension(
  directory: string,
  fileName: string,
  toolName: string,
): Promise<string> {
  await mkdir(directory, { recursive: true });

  const filePath = join(directory, `${fileName}.ts`);
  await writeFile(
    filePath,
    `import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: ${JSON.stringify(toolName)},
    label: ${JSON.stringify(toolName)},
    description: "测试扩展",
    parameters: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
  });
}
`,
    "utf8",
  );

  return filePath;
}
