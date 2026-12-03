# systemd 用户服务生命周期

- 状态：已接受
- 日期：2026-12-03

## 背景

`pi-im` 需要独立后台运行。用户希望登录后自动启动，并且不需要启用 linger。

## 决定

项目使用 systemd 用户服务。

- `pi-im run` 在前台运行网关。
- `pi-im service install` 生成、启用并启动用户服务。
- `pi-im start`、`stop`、`restart` 调用 `systemctl --user`。
- `pi-im service uninstall` 停止并移除项目安装的服务。
- 服务在用户登录后自动启动，不管理 linger。
- 未安装服务时，管理命令直接报告错误。

## 影响

- 项目不维护 PID 文件或第二套后台进程管理。
- 自动重启、日志和退出状态由 systemd 负责。
- 服务不覆盖用户登录之前的时间段。
- 服务安装必须由用户显式执行。
