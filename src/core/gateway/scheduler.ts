import type { StateStore } from "../state/store.js";
import type { Turn } from "../state/types.js";
import { GatewayError } from "./errors.js";

export interface TurnSchedulerOptions {
  state: StateStore;
  maxConcurrentTurns: number;
  /** 执行一个已领取的任务。实现必须自行处理业务失败，不抛出异常。 */
  runTurn: (turn: Turn) => Promise<void>;
}

/**
 * 队列调度器。全局并发受 `runtime.maxConcurrentTurns` 限制，
 * 同一目标键由状态库保证串行，存在 running 或 unknown 时不会领取后续任务。
 */
export class TurnScheduler {
  readonly #state: StateStore;
  readonly #maxConcurrentTurns: number;
  readonly #runTurn: (turn: Turn) => Promise<void>;
  readonly #active = new Set<Promise<void>>();
  readonly #activeTargets = new Set<string>();
  #pumpRunning = false;
  #wakeRequested = false;
  #stopped = false;

  constructor(options: TurnSchedulerOptions) {
    if (!Number.isInteger(options.maxConcurrentTurns) || options.maxConcurrentTurns < 1) {
      throw new GatewayError(`maxConcurrentTurns 必须是正整数，收到 ${options.maxConcurrentTurns}`);
    }

    this.#state = options.state;
    this.#maxConcurrentTurns = options.maxConcurrentTurns;
    this.#runTurn = options.runTurn;
  }

  get activeCount(): number {
    return this.#active.size;
  }

  /** 有新任务或阻塞解除时唤醒调度器。 */
  wake(): void {
    if (this.#stopped) {
      return;
    }

    if (this.#pumpRunning) {
      this.#wakeRequested = true;
      return;
    }

    void this.#pump();
  }

  /** 等待当前正在执行的任务全部结束，供测试与关闭流程使用。 */
  async drain(): Promise<void> {
    while (this.#active.size > 0 || this.#wakeRequested) {
      if (this.#active.size > 0) {
        await Promise.all([...this.#active]);
      } else {
        await Promise.resolve();
      }
    }
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    await this.drain();
  }

  async #pump(): Promise<void> {
    this.#pumpRunning = true;

    try {
      do {
        this.#wakeRequested = false;
        this.#dispatch();
      } while (this.#wakeRequested && !this.#stopped);
    } finally {
      this.#pumpRunning = false;
    }
  }

  #dispatch(): void {
    if (this.#stopped) {
      return;
    }

    for (const { targetKey } of this.#state.turns.listQueuedTargets()) {
      if (this.#active.size >= this.#maxConcurrentTurns) {
        return;
      }

      if (this.#activeTargets.has(targetKey)) {
        continue;
      }

      const turn = this.#state.turns.claimNext(targetKey);
      if (turn === undefined) {
        continue;
      }

      this.#start(turn);
    }
  }

  #start(turn: Turn): void {
    this.#activeTargets.add(turn.targetKey);

    let job: Promise<void> | undefined;
    job = (async () => {
      try {
        await this.#runTurn(turn);
      } finally {
        this.#activeTargets.delete(turn.targetKey);

        if (job !== undefined) {
          this.#active.delete(job);
        }

        this.wake();
      }
    })();

    this.#active.add(job);
  }
}
