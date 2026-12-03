# TypeScript 与 Node.js 运行时

- 状态：已接受
- 日期：2026-12-03

## 背景

`pi-im` 需要直接使用 Pi SDK，并接入飞书官方 Node.js SDK。项目还需要独立命令、类型检查、测试和 systemd 部署。

## 决定

项目使用 TypeScript，运行时使用 Node.js 24 LTS。

项目通过 Node.js 执行已构建的 JavaScript。TypeScript 负责静态类型检查和开发期验证。

## 影响

- 直接使用 Pi SDK 和飞书官方 Node.js SDK。
- 依赖和工具优先选择支持 Node.js 24 的版本。
- systemd 直接管理 Node.js 进程。
- Bun 兼容性不属于项目验收范围。
