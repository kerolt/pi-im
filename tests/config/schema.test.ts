import { describe, expect, it } from "vitest";
import {
  defaultPiImConfig,
  PiImConfigSchema,
  parsePiImConfig,
} from "../../src/core/config/schema.js";
import { botConfig } from "./fixtures.js";

const validConfig = {
  schemaVersion: 1,
  runtime: { maxConcurrentTurns: 8 },
  bots: [botConfig],
};

describe("defaultPiImConfig", () => {
  it("默认配置通过自身校验", () => {
    const config = defaultPiImConfig();

    expect(parsePiImConfig(config)).toEqual(config);
    expect(config.schemaVersion).toBe(1);
    expect(config.runtime.maxConcurrentTurns).toBe(4);
    expect(config.bots).toEqual([]);
  });
});

describe("PiImConfig", () => {
  it("接受完整配置", () => {
    expect(parsePiImConfig(validConfig)).toEqual(validConfig);
  });

  it("接受省略模型的 Bot", () => {
    const { model: _model, ...withoutModel } = botConfig;
    const config = { ...validConfig, bots: [withoutModel] };

    expect(parsePiImConfig(config).bots[0]?.model).toBeUndefined();
  });

  it("拒绝其它版本号", () => {
    expect(() => parsePiImConfig({ ...validConfig, schemaVersion: 2 })).toThrow(
      "PiImConfig 校验失败",
    );
  });

  it("拒绝超出范围的并发上限", () => {
    for (const maxConcurrentTurns of [0, 65]) {
      expect(() => parsePiImConfig({ ...validConfig, runtime: { maxConcurrentTurns } })).toThrow(
        "PiImConfig 校验失败",
      );
    }
  });

  it("拒绝缺少运行时配置", () => {
    const { runtime: _runtime, ...withoutRuntime } = validConfig;

    expect(() => parsePiImConfig(withoutRuntime)).toThrow("PiImConfig 校验失败");
  });

  it("拒绝未知顶层字段", () => {
    expect(() => parsePiImConfig({ ...validConfig, logging: { level: "debug" } })).toThrow(
      "PiImConfig 校验失败",
    );
  });

  it("拒绝不合法的 Bot", () => {
    const config = { ...validConfig, bots: [{ ...botConfig, workspace: "relative/path" }] };

    expect(() => parsePiImConfig(config)).toThrow("PiImConfig 校验失败");
  });

  it("Schema 可以直接作为 JSON Schema 导出", () => {
    expect(PiImConfigSchema.type).toBe("object");
  });
});
