# 无终端项目的资源信任

- 状态：已接受
- 日期：2026-12-03

## 背景

Pi 工作区中的 `.pi/extensions`、项目技能和 MCP 配置可能执行代码。`pi-im` 以当前用户权限长期运行，无法依赖终端中的交互式信任确认。

## 决定

`pi-im` 默认只加载 agent directory 中的全局 extensions、skills、prompts 和 MCP 配置。

工作区加载 `AGENTS.md` 等上下文文件，不自动加载工作区 `.pi/extensions`、项目技能或项目 MCP 配置。

## 影响

- 全局 Pi 生态继续共享。
- 工作区内容变化不会自动改变后台服务的可执行代码。
- 项目本地资源需要未来的显式信任机制。
- 运行时创建 `DefaultResourceLoader` 时保持项目信任关闭。
