# 单包仓库结构

- 状态：已接受
- 日期：2026-12-03

## 背景

网关核心需要与消息渠道隔离。项目使用静态渠道注册表，所有渠道随应用一起构建和发布。

## 决定

项目采用单一 npm 包，包名为 `pi-im`，提供 `pi-im` 命令。

源码结构如下：

```text
src/
├── core/
├── channel/
│   └── feishu/
└── cli/
```

依赖方向为 `cli -> core`、`cli -> channel/feishu`、`channel/feishu -> core`。核心包不依赖具体渠道 SDK。

## 影响

- 使用一个 TypeScript 配置构建到 `dist/`。
- 渠道与核心通过目录和 TypeScript 接口隔离。
- 新增渠道放在 `src/channel/` 下，并在静态注册表中登记。
- 不管理多个 npm 包的版本和发布。
- pnpm 用于单包依赖管理和脚本执行。
