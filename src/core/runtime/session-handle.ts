import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { RuntimeError } from "./errors.js";
import { type RuntimeEventListener, translateSessionEvent } from "./events.js";

/** 运行时接受的思考等级，与 Pi SDK 的 ThinkingLevel 一致。 */
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

/** 用户随消息发送的图片，结构与 Pi 的 ImageContent 一致。 */
export interface RuntimeImage {
  type: "image";
  mimeType: string;
  /** Base64 编码的图片数据。 */
  data: string;
}

export interface SessionHandleOptions {
  session: AgentSession;
  botId: string;
  targetKey: string;
  personaId: string;
  modelFallbackMessage?: string;
}

/**
 * 一个聊天对应的 Pi 会话。每个句柄拥有独立的 AgentSession，
 * 网关按会话串行调用 `submit`，消息拥挤时使用 `steer`。
 */
export class SessionHandle {
  readonly session: AgentSession;
  readonly botId: string;
  readonly targetKey: string;
  readonly personaId: string;
  readonly modelFallbackMessage: string | undefined;

  readonly #listeners = new Set<RuntimeEventListener>();
  #sessionSubscription: (() => void) | undefined;
  #submitInFlight = false;
  #disposed = false;

  constructor(options: SessionHandleOptions) {
    this.session = options.session;
    this.botId = options.botId;
    this.targetKey = options.targetKey;
    this.personaId = options.personaId;
    this.modelFallbackMessage = options.modelFallbackMessage;
  }

  get sessionId(): string {
    return this.session.sessionManager.getSessionId();
  }

  get sessionFile(): string | undefined {
    return this.session.sessionFile;
  }

  get model(): { provider: string; id: string } | undefined {
    const model = this.session.model;

    return model === undefined ? undefined : { provider: model.provider, id: model.id };
  }

  get thinkingLevel(): ThinkingLevel {
    return this.session.thinkingLevel;
  }

  get isBusy(): boolean {
    return !this.session.isIdle;
  }

  get systemPrompt(): string {
    return this.session.systemPrompt;
  }

  get subscriberCount(): number {
    return this.#listeners.size;
  }

  /** 是否已经订阅底层 AgentSession 的事件。 */
  get isSubscribed(): boolean {
    return this.#sessionSubscription !== undefined;
  }

  /**
   * 订阅转换后的运行时事件。返回取消订阅函数，
   * 最后一个订阅者退出时同时断开 SDK 事件订阅。
   */
  subscribe(listener: RuntimeEventListener): () => void {
    this.#assertActive();
    this.#listeners.add(listener);

    if (this.#sessionSubscription === undefined) {
      this.#sessionSubscription = this.session.subscribe((event) => {
        const runtimeEvent = translateSessionEvent(event);
        if (runtimeEvent === undefined) {
          return;
        }

        for (const current of this.#listeners) {
          current(runtimeEvent);
        }
      });
    }

    return () => {
      if (!this.#listeners.delete(listener)) {
        return;
      }

      if (this.#listeners.size === 0) {
        this.#sessionSubscription?.();
        this.#sessionSubscription = undefined;
      }
    };
  }

  /**
   * 提交一次用户输入，可携带图片。会话忙碌或已有提交在执行时直接拒绝，
   * 由网关决定排队或插话。
   */
  async submit(text: string, images: readonly RuntimeImage[] = []): Promise<void> {
    this.#assertActive();

    if (this.#submitInFlight) {
      throw new RuntimeError(`会话已有提交正在处理：${this.targetKey}`);
    }

    if (!this.session.isIdle) {
      throw new RuntimeError(`会话正在执行，拒绝提交：${this.targetKey}`);
    }

    // 同步置位，保证同一时间只有一个 submit 能穿过忙碌检查。
    this.#submitInFlight = true;

    try {
      if (images.length === 0) {
        await this.session.prompt(text);
        return;
      }

      await this.session.prompt(text, { images: [...images] });
    } finally {
      this.#submitInFlight = false;
    }
  }

  /** 在当前执行过程中插入消息。 */
  async steer(text: string): Promise<void> {
    this.#assertActive();
    await this.session.steer(text);
  }

  async abort(): Promise<void> {
    this.#assertActive();
    await this.session.abort();
  }

  async compact(instructions?: string): Promise<void> {
    this.#assertActive();
    await this.session.compact(instructions);
  }

  /** 切换模型，只影响当前会话，不写入全局默认值。 */
  async setModel(provider: string, id: string): Promise<void> {
    this.#assertActive();

    const model = this.session.modelRuntime.getModel(provider, id);

    if (model === undefined) {
      throw new RuntimeError(`模型不可用：${provider}/${id}`);
    }

    await this.session.setModel(model, { persist: false });
  }

  /** 切换思考等级，只影响当前会话，不写入全局默认值。 */
  setThinkingLevel(level: ThinkingLevel): void {
    this.#assertActive();
    this.session.setThinkingLevel(level, { persist: false });
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }

    this.#disposed = true;
    this.#sessionSubscription?.();
    this.#sessionSubscription = undefined;
    this.#listeners.clear();
    this.session.dispose();
  }

  #assertActive(): void {
    if (this.#disposed) {
      throw new RuntimeError(`会话已释放：${this.targetKey}`);
    }
  }
}
