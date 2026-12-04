# ADR 0022：扫码 onboarding 与聊天工作区

## 状态

已接受。

## 背景

pi-im 需要让用户通过飞书或 Lark 的扫码流程创建应用。应用凭据和 Bot 配置需要写入本地数据目录，运行中的控制服务需要读取新增配置。每个 Bot 需要一个默认工作区，聊天需要能够为单个投递目标设置工作区覆盖。

## 决定

渠道注册表同时保存适配器工厂和 onboarding 实现。飞书 onboarding 直接调用官方 SDK 的 `registerApp`，终端展示 SDK 返回的二维码链接和有效期。扫码用户的 `open_id` 写入 Bot 的管理员和私聊用户列表。

Pi 共享目录由 `agentDir` 表示。pi-im 的配置、凭据、人格、状态库、媒体和会话目录由 `dataDir` 表示。默认 Bot 工作区由 `PI_IM_WORKSPACE` 或 `$HOME/.pi/im` 提供。`target_workspaces` 表保存聊天覆盖。

控制服务提供 `POST /v1/reload`。CLI 写入凭据和配置后调用接口。reload 只加入新增 Bot 和新人格，连接失败写入结果并继续返回。多个 reload 使用同一个 Promise 串行执行。

## 后果

扫码创建应用需要真实的用户授权和平台网络。SDK 只能把权限、事件和回调预填到确认页，长连接订阅和应用发布状态仍由平台确认页和开发者后台决定。
