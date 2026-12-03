# Markdown PersonaPreset

- 状态：已接受
- 日期：2026-12-03

## 背景

用户需要为机器人定义人格，并能在多个机器人之间复用。人格正文需要便于直接编辑和版本管理。

## 决定

PersonaPreset 保存为 Markdown 文件，位于 `~/.pi/agent/im/personas/`。

Frontmatter 保存 ID、名称和说明，正文保存人格系统提示。CLI 提供创建、查看、修改和删除命令。

会话创建时记录人格内容快照。修改人格文件只影响之后新建的 Session。

## 影响

- 人格文件可以直接编辑。
- Bot 保存默认 PersonaPreset 引用。
- 飞书 `/preset` 与 `/persona` 命令使用同一套人格管理能力。
- 人格通过 Pi 的追加系统提示机制注入。
