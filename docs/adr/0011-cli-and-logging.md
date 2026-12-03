# CLI 框架与日志

- 状态：已接受
- 日期：2026-12-03

## 背景

CLI 需要处理多层子命令、参数、选项和帮助，并在 systemd 环境中提供可诊断的日志。

## 决定

CLI 使用 Commander.js。

网关日志写入标准输出和标准错误，由 systemd journald 收集。CLI 日志命令调用 journald，不另外维护日志文件。

## 影响

- 命令定义集中在 CLI 包。
- 服务日志可以使用 `pi-im logs` 和 `journalctl` 查看。
- 日志支持结构化字段，不记录凭据。
