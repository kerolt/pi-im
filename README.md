# pi-im

`pi-im` 是独立的后台网关命令，通过 Pi SDK 管理会话，通过消息渠道适配器连接飞书。

当前仓库已完成基础工程、公共契约、领域配置、配置与凭据加载、人格文件加载以及 SQLite 状态库。网关、渠道、CLI、Pi runtime 与 Web 模块尚未实现。

## 环境要求

- Node.js 24
- pnpm 12

## 常用脚本

| 命令 | 作用 |
|---|---|
| `pnpm install` | 安装依赖 |
| `pnpm typecheck` | 检查源码和测试的类型 |
| `pnpm test` | 运行 Vitest 测试 |
| `pnpm lint` | 运行 Biome 格式与静态检查 |
| `pnpm build` | 用 `tsc` 构建到 `dist/` |

## 目录结构

```text
src/
├── core/
│   ├── contracts/     # 消息、投递、交互与渠道契约
│   ├── domain/        # Bot 与 PersonaPreset 配置
│   ├── config/        # 路径、配置、凭据加载
│   ├── persona/       # Markdown 人格加载
│   ├── state/         # SQLite 状态库、迁移与恢复记录
│   └── runtime/       # 会话运行时，目录名称已预留
tests/
├── contracts/
├── domain/
├── config/
├── persona/
├── state/
└── fixtures.ts
```

后续模块按 `docs/architecture.md` 的目录规划加入，`core` 不导入具体渠道 SDK。

## 公共契约

| 模块 | 内容 |
|---|---|
| `contracts/primitives.ts` | 标识、时间戳与消息参与者 |
| `contracts/message.ts` | `InboundMessage`、`OutboundMessage` |
| `contracts/blocks.ts` | 文本、图片、文件与交互内容块 |
| `contracts/target.ts` | `DeliveryTarget` 与会话路由键 |
| `contracts/delivery.ts` | `DeliveryReceipt`、`DeliveryUpdate` |
| `contracts/interaction.ts` | `InteractionRequest`、回答与回答记录 |
| `contracts/channel.ts` | `ChannelAdapter`、渠道能力、连接状态与投递前检查 |
| `domain/bot.ts` | `Bot`、访问策略与忙碌策略 |
| `domain/persona.ts` | `PersonaPreset` 与人格 Frontmatter |

契约规则：

- 每个 Schema 关闭附加属性，未知字段直接判定为校验失败。
- 校验函数由 `createParser()` 生成，失败时抛出 `ContractError` 并携带字段路径。
- 时间戳统一为 UTC，格式为 `2026-12-03T08:30:00Z`。
- 会话路由键由 `deliveryTargetKey()` 生成，包含 Bot、渠道、租户、聊天和话题；租户字段只接受稳定标识字符，控制字符和分隔符会被拒绝。
- 媒体引用中的 `url` 只接受 https。
- 入站触发原因使用可辨识联合：`command` 必须携带命令名，`direct` 和 `mention` 不得携带。
- 投递回执区分 `delivered`、`failed` 和 `unknown`，结果未知时不自动重发。
- 投递写入前用 `assertOutboundSupported()` 对照渠道能力拦截不支持的内容。
- 适配器的 `status()` 返回连接状态与可选详情，不触发网络请求。
- Bot 只保存凭据引用，凭据值由独立的凭据文件维护。
- Bot 的 `model` 可以省略，省略时继承 Pi 默认模型。
- 访问策略的默认值为拒绝，群聊默认要求 @机器人。

## 配置与凭据

默认路径基于 `PI_CODING_AGENT_DIR`，未设置时使用 `~/.pi/agent`：

| 数据 | 路径 |
|---|---|
| 普通配置 | `<agentDir>/im/config.json` |
| 机器人凭据 | `<agentDir>/im/credentials.json`，权限 `0600` |
| 人格文件 | `<agentDir>/im/personas/*.md` |

`config.json` 包含 `schemaVersion`（当前为 `1`）、`runtime.maxConcurrentTurns`（1 到 64，默认 4）和 `bots` 数组。加载时校验 JSON 语法、Schema 与重复的 Bot ID，任一失败直接抛出 `ConfigError`。

`credentials.json` 按凭据引用名分组，字段值可以是字面值，也可以是 `{ "env": "NAME" }` 形式的环境变量引用。文件权限不是 `0600` 时拒绝读取；引用的环境变量缺失或为空时直接报错。写入先落同目录临时文件并设为 `0600`，再用 `rename` 原子替换目标文件。

人格文件使用 Markdown Frontmatter，由 `gray-matter` 解析：

```markdown
---
id: support-engineer
name: 支持工程师
description: 回答构建问题
---
你是负责构建问题的支持工程师。
```

Frontmatter 保存 `id`、`name` 和可选的 `description`，正文是人格系统提示。文件名必须与 `id` 一致，正文不能为空；ID 重复或任一文件解析失败都会整体报错。人格目录不存在时返回空集合。

## 状态库

状态库位于 `<agentDir>/im/state.db`，使用 Node.js 内置 `node:sqlite`，不引入额外 SQLite 依赖。JSON 配置与 Markdown 人格是权威来源，数据库只保存运行状态与人格快照。

连接使用 `WAL` 日志模式、外键约束和 `busy_timeout`（默认 5000 毫秒）。迁移记录在 `schema_migrations`，每个版本在独立事务中执行，重复打开不会重复应用。迁移 2 为 `turns` 建立部分唯一索引，保证每个 `target_key` 最多只有一条 `running` 记录。打开时会校验已应用版本：未知版本、高于程序支持的版本和不连续的版本直接报错，并同时给出数据库版本与程序支持版本。

| 表 | 内容 |
|---|---|
| `session_bindings` | 按 `target_key` 保存 Pi Session 文件、人格 ID 与人格快照 |
| `inbound_events` | 以 `(bot_id, event_id)` 为主键的入站去重记录 |
| `turns` | 任务目标键、事件、状态、时间与错误 |

任务状态为 `queued`、`running`、`succeeded`、`failed`、`unknown`、`cancelled`。状态转换受限：`queued` 只能进入 `cancelled` 或 `failed`，`running` 只能进入 `succeeded`、`failed`、`unknown` 或 `cancelled`，终态不可再变更。`running` 只能由 `claimNext` 产生；同一目标键已有 `running` 时，`claimNext` 返回 `undefined`，保证会话串行执行。`StateStore` 提供三个仓储：

- `bindings`：`upsert`、`findByTargetKey`、`require`、`list`、`delete`
- `inboundEvents`：`insert` 返回是否为首次接受，`has` 查询是否已接受
- `turns`：`enqueue`、`claimNext`、`updateState`、`find`、`listByTarget`、`listByState`、`countByState`、`recoverInterruptedTurns`

启动恢复调用 `store.recoverAfterRestart()`：排队任务保留，运行中的任务标记为 `unknown` 并记录错误说明，返回标记数量与剩余排队数量。`store.info()` 返回 Schema 版本、日志模式、外键状态与 `busy_timeout`，供后续 `status` 与 `doctor` 使用。

## 构建

`tsconfig.json` 负责构建，`tsc` 输出 ESM、source map、类型声明到 `dist/`，并保留 `core` 的目录结构。`tsconfig.test.json` 只用于把 `tests/` 纳入类型检查，不参与构建。

## 文档

设计文档位于 `docs/`，其中 `docs/architecture.md` 描述模块边界，`docs/adr/` 记录已接受的技术决定。
