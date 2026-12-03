import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { resolvePiImPaths } from "../../src/core/config/paths.js";

describe("resolvePiImPaths", () => {
  it("使用 PI_CODING_AGENT_DIR 作为 agent directory", () => {
    const paths = resolvePiImPaths({ PI_CODING_AGENT_DIR: "/srv/pi-agent" });

    expect(paths.agentDir).toBe("/srv/pi-agent");
    expect(paths.imDir).toBe(join("/srv/pi-agent", "im"));
    expect(paths.configPath).toBe(join("/srv/pi-agent", "im", "config.json"));
    expect(paths.credentialsPath).toBe(join("/srv/pi-agent", "im", "credentials.json"));
    expect(paths.personasDir).toBe(join("/srv/pi-agent", "im", "personas"));
  });

  it("把相对目录解析为绝对路径", () => {
    const paths = resolvePiImPaths({ PI_CODING_AGENT_DIR: "relative/agent" });

    expect(paths.agentDir).toBe(resolve("relative/agent"));
    expect(paths.agentDir.startsWith("/")).toBe(true);
  });

  it("未设置变量时使用 ~/.pi/agent", () => {
    const paths = resolvePiImPaths({});

    expect(paths.agentDir).toBe(join(homedir(), ".pi", "agent"));
    expect(paths.imDir).toBe(join(homedir(), ".pi", "agent", "im"));
    expect(paths.configPath).toBe(join(homedir(), ".pi", "agent", "im", "config.json"));
  });

  it("空字符串按未设置处理", () => {
    const paths = resolvePiImPaths({ PI_CODING_AGENT_DIR: "" });

    expect(paths.agentDir).toBe(join(homedir(), ".pi", "agent"));
  });
});
