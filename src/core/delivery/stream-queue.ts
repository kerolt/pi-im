/** 流式命令：追加增量或整体替换内容。 */
export type StreamCommand = { kind: "append"; text: string } | { kind: "setContent"; text: string };

/**
 * 流式命令队列。适配器的生产者按顺序消费命令，
 * 投递层在收到运行时事件时写入队列，不使用轮询。
 */
export class StreamCommandQueue {
  readonly #items: StreamCommand[] = [];
  readonly #waiters: Array<(command: StreamCommand | undefined) => void> = [];
  #closed = false;

  push(command: StreamCommand): void {
    if (this.#closed) {
      throw new Error("流式队列已关闭");
    }

    const waiter = this.#waiters.shift();

    if (waiter !== undefined) {
      waiter(command);
      return;
    }

    this.#items.push(command);
  }

  close(): void {
    if (this.#closed) {
      return;
    }

    this.#closed = true;

    for (const waiter of this.#waiters.splice(0)) {
      waiter(undefined);
    }
  }

  async *drain(): AsyncGenerator<StreamCommand, void, void> {
    while (true) {
      const item = this.#items.shift();

      if (item !== undefined) {
        yield item;
        continue;
      }

      if (this.#closed) {
        return;
      }

      const command = await new Promise<StreamCommand | undefined>((resolve) => {
        this.#waiters.push(resolve);
      });

      if (command === undefined) {
        return;
      }

      yield command;
    }
  }
}
