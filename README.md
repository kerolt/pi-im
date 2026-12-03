# pi-im

`pi-im` 是独立的后台网关命令，通过 Pi SDK 管理会话，通过消息渠道适配器连接飞书。

当前仓库处于基础工程阶段：已完成单包 ESM 工程、公共契约和领域配置定义，网关、渠道、CLI、持久化与 Web 模块尚未实现。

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
│   └── runtime/       # 会话运行时，目录名称已预留
tests/
├── contracts/
├── domain/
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
- 投递写入前用 `assertOutboundSupported()` 对照渠道能力裁剪和拦截内容。
- 适配器的 `status()` 返回连接状态与可选详情，不触发网络请求。
- Bot 只保存凭据引用，凭据值由独立的凭据文件维护。
- Bot 的 `model` 可以省略，省略时继承 Pi 默认模型。
- 访问策略的默认值为拒绝，群聊默认要求 @机器人。

## 构建

`tsconfig.json` 负责构建，`tsc` 输出 ESM、source map、类型声明到 `dist/`，并保留 `core` 的目录结构。`tsconfig.test.json` 只用于把 `tests/` 纳入类型检查，不参与构建。

## 文档

设计文档位于 `docs/`，其中 `docs/architecture.md` 描述模块边界，`docs/adr/` 记录已接受的技术决定。
