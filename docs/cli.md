# CLI 命令

所有命令支持 `--json`。JSON 模式输出结构化结果，错误写入标准错误并返回非零退出码。

## 服务

| 命令 | 作用 |
|---|---|
| `pi-im run` | 前台运行网关，供 systemd 和调试使用 |
| `pi-im start` | 启动已安装的 systemd 用户服务 |
| `pi-im stop` | 停止 systemd 用户服务 |
| `pi-im restart` | 重启 systemd 用户服务 |
| `pi-im status` | 查看进程、渠道、队列和会话状态 |
| `pi-im logs` | 查看 journald 中的最近日志 |
| `pi-im doctor` | 检查配置、凭据、权限、数据库和渠道连接 |
| `pi-im service install` | 生成、启用并启动 systemd 用户服务 |
| `pi-im service uninstall` | 交互确认后停止并移除服务，可选择删除数据 |
| `pi-im service status` | 查看 systemd 服务状态 |
| `pi-im upgrade` | 通过 npm 升级到最新稳定版并自动重启服务 |

`start`、`stop` 和 `restart` 只操作已安装的服务。服务不存在时直接报告错误。

服务在用户登录后自动启动，不启用 linger。`service uninstall` 只支持交互式运行，并在删除数据前要求确认。非交互环境直接失败。

## Bot

| 命令 | 作用 |
|---|---|
| `pi-im bot list` | 列出机器人 |
| `pi-im bot show <id>` | 查看机器人配置 |
| `pi-im bot add` | 添加机器人 |
| `pi-im bot remove <id>` | 移除机器人 |
| `pi-im bot update <id>` | 修改模型、工作区、人格和访问策略 |
| `pi-im bot connect <id>` | 连接机器人 |
| `pi-im bot disconnect <id>` | 断开机器人 |
| `pi-im bot test <id>` | 测试凭据、权限和消息路由 |

Bot 配置包含渠道、凭据引用、默认 PersonaPreset、模型、工作区、访问策略和忙碌策略。

## PersonaPreset

| 命令 | 作用 |
|---|---|
| `pi-im persona list` | 列出人格 |
| `pi-im persona show <id>` | 查看人格 |
| `pi-im persona create` | 创建人格 |
| `pi-im persona update <id>` | 修改人格 |
| `pi-im persona remove <id>` | 删除人格 |

`persona` 是 CLI 名称，飞书聊天命令使用 `/preset` 和 `/persona` 两个别名。

## Session

| 命令 | 作用 |
|---|---|
| `pi-im session list` | 列出聊天会话绑定 |
| `pi-im session show <id>` | 查看会话和绑定详情 |
| `pi-im session bind` | 把聊天绑定到已有 Pi Session |
| `pi-im session unbind` | 解除聊天绑定 |

Session 命令操作持久绑定，不直接修改 Pi 的会话内容。

## 管理命令的输入与生效时机

Bot 与 PersonaPreset 的写命令使用文件输入：

| 命令 | 输入 |
|---|---|
| `pi-im bot add --file <json>` | 完整 Bot JSON |
| `pi-im bot update <id> --file <json>` | 完整 Bot JSON，ID 必须与目标一致 |
| `pi-im bot add/update --credentials <json>` | 该 Bot 的凭据字段对象 |
| `pi-im persona create --file <md>` | Markdown Frontmatter |
| `pi-im persona update <id> --file <md>` | Markdown Frontmatter，ID 必须与目标一致 |

用文件提供凭据值。配置和人格以原子替换方式写入，同一 `im` 目录的写命令通过配置锁串行执行。进程异常退出后，配置锁可在过期时回收。空目录可以直接完成首次配置。

写命令只修改持久配置，下一次 `pi-im run` 启动时生效。运行中的进程继续使用启动时的配置与人格快照。`list` 与 `show` 优先查询运行中的控制服务，仅当控制服务未运行时读取磁盘配置，因此可以在启动前完成首次配置与核验。

## 主动投递

| 命令 | 作用 |
|---|---|
| `pi-im send` | 向指定聊天主动发送消息 |

目标由 Bot 和稳定聊天标识组成。话题和线程使用对应的目标字段。
