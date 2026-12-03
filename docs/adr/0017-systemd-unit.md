# systemd 单元生成

- 状态：已接受
- 日期：2026-12-03

## 背景

systemd 不使用交互式 Shell 的 PATH。用户服务需要稳定的 Node.js 路径、工作目录和 agent directory。

## 决定

`pi-im service install` 自动解析 Node.js 和 `pi-im` 入口的绝对路径，并生成用户服务单元。

单元使用以下配置：

- `WorkingDirectory` 为用户主目录。
- `PI_CODING_AGENT_DIR` 指向 `~/.pi/agent`。
- `ExecStart` 使用绝对 Node.js 路径、`dist/cli/index.js` 和 `run`。
- `Restart=on-failure`。
- `RestartSec=5`。
- `WantedBy=default.target`。
- `NoNewPrivileges=true`。

## 影响

- 用户不需要手工填写可执行文件路径。
- 具体聊天工作区由 Pi Session 决定。
- 服务在用户登录后启动。
- 安装过程覆盖项目拥有的单元文件。
