import { Cron } from "croner";

/** 定时任务相关的业务错误。校验失败与执行失败都使用这一类型。 */
export class JobError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "JobError";
  }
}

/** 一次性时间点必须带时区标记或 `Z`，避免依赖本地时区解释。 */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export interface CronSchedule {
  kind: "cron";
  expression: string;
  timezone: string;
}

export interface OnceSchedule {
  kind: "once";
  at: Date;
}

export type JobSchedule = CronSchedule | OnceSchedule;

export interface ParseScheduleOptions {
  expression: string;
  timezone: string;
  /** 相邻两次触发的最小间隔，单位分钟。一次性时间点不参与。 */
  minIntervalMinutes: number;
  /** 计算起点，默认当前时间。 */
  now?: Date;
}

export function assertTimezone(timezone: string): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
  } catch (error) {
    throw new JobError(`无效的 IANA 时区：${timezone}`, { cause: error });
  }
}

/**
 * 解析时间表达式。五段 cron 按 IANA 时区计算，
 * 带时区标记的 ISO 时间点作为一次性任务，触发后转 `done`。
 */
export function parseJobSchedule(options: ParseScheduleOptions): JobSchedule {
  const expression = options.expression.trim();

  if (expression === "") {
    throw new JobError("时间表达式不能为空");
  }

  assertTimezone(options.timezone);

  if (expression.split(/\s+/).length === 5) {
    return parseCronSchedule(expression, options);
  }

  if (ISO_INSTANT.test(expression)) {
    const at = new Date(expression);

    if (Number.isNaN(at.getTime())) {
      throw new JobError(`无法解析一次性时间点：${expression}`);
    }

    return { kind: "once", at };
  }

  throw new JobError(
    `无法识别的时间表达式：${expression}。请使用五段 cron 或带时区标记的 ISO 时间点`,
  );
}

function parseCronSchedule(expression: string, options: ParseScheduleOptions): CronSchedule {
  const schedule: CronSchedule = { kind: "cron", expression, timezone: options.timezone };

  try {
    // paused 只做解析与计算，不创建定时器。
    new Cron(expression, {
      timezone: options.timezone,
      mode: "5-part",
      paused: true,
    });
  } catch (error) {
    throw new JobError(`无法解析 cron 表达式：${expression}`, { cause: error });
  }

  const now = options.now ?? new Date();
  const first = nextOccurrence(schedule, now);

  if (first === undefined) {
    throw new JobError(`cron 表达式没有未来的触发时间：${expression}`);
  }

  const second = nextOccurrence(schedule, first);

  if (second !== undefined) {
    const gapMinutes = (second.getTime() - first.getTime()) / 60_000;

    if (gapMinutes < options.minIntervalMinutes) {
      throw new JobError(
        `相邻触发间隔 ${gapMinutes} 分钟小于最小间隔 ${options.minIntervalMinutes} 分钟`,
      );
    }
  }

  return schedule;
}

/** 严格晚于 `after` 的下一个触发时间。 */
export function nextOccurrence(schedule: JobSchedule, after: Date): Date | undefined {
  if (schedule.kind === "once") {
    return schedule.at.getTime() > after.getTime() ? new Date(schedule.at) : undefined;
  }

  const cron = new Cron(schedule.expression, {
    timezone: schedule.timezone,
    mode: "5-part",
    paused: true,
  });

  try {
    return cron.nextRun(after) ?? undefined;
  } finally {
    cron.stop();
  }
}
