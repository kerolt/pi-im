# ADR 0024：定时任务

- 状态：已审核
- 日期：2026-12-09

## 背景

pi-im 目前只有入站消息驱动的回合。周期性的推送任务需要放在外部实现：系统 crontab 负责触发，脚本启动一次性的 agent 子进程写内容，再由脚本直接调用平台接口把结果发到群聊。另一套同类做法把任务定义保存在别的 harness 的私有存储里，由该 harness 的常驻进程按时间把 prompt 投进会话。

这两种做法带来的问题：

- 任务定义不在 pi-im 的状态库里，`pi-im` CLI 无法列出、修改、停用。
- 执行不在网关内，失败的轮次只写外部日志。触发环境里 `MAILTO` 为空，模型调用失败时任务静默丢失，用户在群里看到的只是“今天没有日报”。
- 抓取脚本与写稿步骤绑在一个 shell 文件里，改任务要改脚本。
- 任务与聊天会话耦合，只有“投递到某个会话”一种做法，脚本产出的成品文本也被迫再经过一次模型改写。

定时任务需要在聊天里由 agent 根据对话内容创建，结果回到创建它的那个聊天。任务执行时不依赖那段对话，每次都是一份自包含的 prompt。

## 决定

### 任务保存到 SQLite

迁移 7 新建两张表。版本号按此前最新的迁移 6 连续递增。

`scheduled_jobs` 保存任务定义与调度位置：`bot_id`、`channel`、`tenant_or_domain`、`chat_id`、`thread_id`（投递目标）、`creator_id`、`creator_name`、`title`、`kind`（`agent` 或 `command`）、`prompt`、`command`、`model`、`expression`、`timezone`、`catch_up_minutes`、`status`（`active`、`paused`、`done`）、`failure_count`、`next_run_at`、`last_run_at`、`created_at`、`updated_at`。

`scheduled_job_runs` 保存每次到期的执行记录：`occurrence_at`、`state`（`missed`、`skipped`、`running`、`succeeded`、`failed`、`unknown`、`cancelled`）、`session_file`、`message_id`、`error`、`started_at`、`finished_at`，并对 `(job_id, occurrence_at)` 加唯一约束。

任务定义只存在于状态库，配置文件不保存任务。删除任务时级联删除运行记录。

### 执行不占用聊天会话

任务运行时不写 `session_bindings`，不写 `turns`，不进入聊天的回合队列，也不需要 `/new` 或解绑。执行器在每次到期时打开一个临时 `AgentSession`：`SessionManager` 在 `<dataDir>/sessions/jobs/<jobId>/` 下新建会话文件，`submit()` 之后订阅事件累计助手文本，遇到工具调用时丢掉之前的文字，只保留最后一次工具调用之后的文本作为结果，`settled` 后关闭并释放。

临时会话使用 pi-im 的默认工作区（`PI_IM_WORKSPACE`，未设置时为 `$HOME/.pi/im`），不读取 Bot 的 `workspace` 字段。系统提示沿用运行时的 Bot 默认人格，全局技能与 MCP 配置照常加载。

模型按任务记录里的 `model` 解析；未设置时使用 Bot 的 `model`，再缺省时使用 Pi 默认模型。运行时的模型不可用直接判定本次失败，不退回其他模型。

会话文件保留在磁盘上供排查，`pi-im job history` 输出路径。这些文件不与任何聊天绑定，`session list` 不列出。

### 两类任务

| 类型 | 执行方式 | 输出 |
|---|---|---|
| `agent` | 把 `prompt` 交给临时会话执行 | 最后一次工具调用之后的助手文本 |
| `command` | 用 shell 执行 `command` | 标准输出，模型调用为零 |

`command` 类型覆盖脚本已经产出成品文本的场景（例如 `go-daily`），避免多一次改写、多一次失败点。退出码非零判为失败，错误里附标准错误的前若干行。

任务运行时的会话不注册创建任务的工具，防止任务自己再创建任务。`ctx.ui` 发起的交互请求在任务会话里直接按取消结算，prompt 必须自包含，缺少信息时任务应直接报错。

### 投递

结果通过渠道适配器的 `send()` 整条发出，目标取任务记录里的 `botId + channel + tenantOrDomain + chatId + threadId`，文本格式按渠道的 Markdown 能力选择。任务结果不建流式卡片，一条消息就是一次运行的全部输出。

每个任务有一个投递形式字段 `delivery`，取 `markdown`（默认）或 `card`。`markdown` 发一条 Markdown 消息；`card` 发一张渠道卡片：结果的首个 Markdown 标题行做卡片标题，其余正文按每段不超过 8000 字符切开。渠道不具备卡片能力时本次运行按失败结算，不退回文本。

发送结果不确定时不重发，与 ADR 0012 的投递原则一致，结果写入运行记录的 `state` 与 `message_id`。

### 调度

新增 `JobRunner`，按 `next_run_at` 的最小值设置定时器。单次定时器上限六小时并用 `unref()` 不保持进程存活，唤醒后重新扫描，系统时间跳变与长时间休眠都能自愈。

`Gateway.resumeScheduling()` 之后启动，`Gateway.pause()` 停止。到期处理：

- 迟到时间不超过 `catch_up_minutes`（默认 15）时执行一次，超过窗口记 `missed`，`next_run_at` 推到下一个未来时间点。
- 同一任务同时只允许一次运行。上一次仍在 `running` 时，本次到期记 `skipped`，不再启动第二个进程。
- 跨任务的并发受 `maxConcurrentRuns` 限制。
- `next_run_at` 由上一次的 `occurrence_at` 推进，与当前时间无关，时钟漂移和补跑都不会丢周期。

启动时把遗留的 `running` 运行记录标记为 `unknown` 并写入说明，任务按 `next_run_at` 继续。

时间表达式支持五段 cron 加 IANA 时区，另支持一次性时间点（触发后任务转 `done`）。时间计算引入 `croner`（11.1.0，零依赖）。创建与更新时校验：表达式能算出下次触发时间；同一任务相邻两次触发的间隔不小于 `minIntervalMinutes`；每个 Bot 的任务数量不超过 `maxJobsPerBot`。

### 失败可见

运行失败时向目标聊天发一条提示，包含任务标题与错误原文，同时写入运行记录。连续失败达到 5 次自动转 `paused`，保留最近一次错误。任务停用后不再触发，恢复由管理员执行。

### Agent 入口

内建工具沿用动作式接口，一个工具 `job` 带 `action`：`create`、`list`、`pause`、`resume`、`run`、`remove`。`create` 的参数是标题、`kind`、`prompt` 或 `command`、日程、时区、可选的模型；投递目标与创建者由服务端从当前聊天补齐，模型不传聊天标识。

权限校验放在 `ScheduleService`：读取该目标键正在运行的聊天回合，解析 payload 中的 `sender.id`，修改类动作要求属于 `bot.access.admins`，`list` 对访问策略内的用户开放。拒绝时把原因原样返回给模型。

内建 skill 源文件放在仓库 `skills/pi-im-jobs/SKILL.md`，构建时复制到 `dist/skills/pi-im-jobs/SKILL.md`，运行时通过 `DefaultResourceLoader` 的 `additionalSkillPaths` 装入。人格声明 `skills` 列表时按名称过滤，与其他技能一致。skill 描述判断标准与 prompt 写法，参数说明留在工具描述里。

### 控制接口与 CLI

控制服务新增 `/v1/jobs` 下的查询、创建、修改、删除、暂停、恢复、立即执行与运行记录路由。CLI 新增：

```text
pi-im job list | show | add | update | remove | pause | resume | run | history
```

`run` 立即执行一次，不改变 `next_run_at`。`add` 通过 `--bot`、`--chat`、`--thread` 指定目标，`--prompt-file` 或 `--command` 提供内容。CLI 由本机用户执行，视为操作者本人，不做发送者校验。

聊天内新增 `/job list`、`/job pause`、`/job resume`、`/job remove`，仅管理员可用，与 `/preset` 等命令共用命令白名单与卡片渲染。这组命令由网关直接执行，不进入模型，模型后端不可用时仍可停用任务。

### 配置

`runtime.jobs` 作为可选段加入配置 Schema：`enabled`、`maxJobsPerBot`（默认 20）、`minIntervalMinutes`（默认 5）、`defaultTimezone`（默认 `Asia/Shanghai`）、`catchUpMinutes`（默认 15）、`maxConcurrentRuns`（默认 2）。全部字段可选并带默认值，现有配置文件继续合法，`schemaVersion` 保持不变。

## 影响

- 定时任务不再依赖系统 crontab 与一次性子进程，任务定义、调度位置、运行记录与失败原因都进入状态库，`pi-im status` 与 `pi-im doctor` 可以报告，CLI 可以直接管理。
- 任务运行与聊天回合互不阻塞：任务不占聊天的串行队列，用户聊天也不会把任务挤后。
- 任务结果只出现在目标聊天里，不进入聊天会话的历史。任务自身看不到创建它的那段对话，prompt 必须自包含。
- 任务执行的并发与聊天回合的并发分开控制，`maxConcurrentTurns` 只约束入站消息。
- 服务停止期间到期的轮次按补跑窗口处理，窗口外的轮次只留记录。
- 调度依赖进程常驻。systemd 单元使用 `Restart=always`，进程以 0 退出后仍会重新启动。
- 失败会在聊天里出现，模型后端故障时用户能看到明确提示，不再静默。
- 新增第三方依赖 `croner`；发布产物需要包含 `dist/skills/`，构建脚本相应增加复制步骤。
- 现有外部机制在迁移完成后停用：系统 crontab 的两条日报与另一套 harness 的三条 rrule 任务。采集脚本保留，作为 `agent` 任务 prompt 里调用的确定性步骤。
- 任务创建权限以 Bot 管理员为准。CLI 创建不受该限制，与 CLI 其他写操作一致。
