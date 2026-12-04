# npm 全局安装

- 状态：已接受
- 日期：2026-12-03

## 背景

项目采用单包结构和 TypeScript 直接构建，需要独立命令和稳定的 systemd 启动路径。

## 决定

项目发布为 npm 包 `@kerolt/pi-im`，使用全局安装，安装后的命令为 `pi-im`。

`pi-im` 声明兼容的 Pi SDK 版本。`pi-im doctor` 检查当前 Pi 与 `pi-im` 使用的 Pi SDK 版本差异。

## 影响

- 用户通过 npm 安装和卸载命令。
- systemd 使用 Node.js 执行已构建的 `dist/cli/index.js`。
- 插件、技能、模型和凭据通过共享 agent directory 加载。
- 版本差异需要明确报告，避免静默使用不兼容 API。
