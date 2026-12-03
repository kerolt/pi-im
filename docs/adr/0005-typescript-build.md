# TypeScript 直接构建

- 状态：已接受
- 日期：2026-12-03

## 背景

项目由 core、channel 和 cli 三个源码目录组成，需要生成可供 Node.js 24 执行的 ESM、类型声明和可调试的构建产物。

## 决定

项目使用一个 `tsconfig.json`，通过 `tsc -p tsconfig.json` 构建。

源码输出到 `dist/`，保留 core、channel 和 cli 的目录结构，同时生成 source map 和类型声明。

项目不以单文件打包作为分发目标，不引入额外的 JavaScript 打包器。

## 影响

- 构建产物保留模块结构。
- 调试可以使用 source map。
- 运行环境需要安装生产依赖。
- 构建配置保持为 TypeScript 配置和 pnpm 脚本。
