# HTTP over Unix Socket 控制接口

- 状态：已接受
- 日期：2026-12-03

## 背景

CLI 需要查询和管理后台网关。未来还可能在网关进程内增加 Web 控制界面。

## 决定

控制服务使用 HTTP/JSON，CLI 通过 Unix Domain Socket 访问。

控制应用服务与传输层分离。CLI 传输和未来 Web 传输调用同一组控制应用方法。

请求与响应使用 TypeBox Schema 校验。控制资源使用 `/v1` 路径前缀。

## 影响

- CLI 使用 HTTP 客户端的 `socketPath` 选项。
- 网关不需要为 CLI 开放 TCP 端口。
- 未来 Web 可以复用控制应用服务。
- Socket 只允许当前用户访问。
- 控制接口保持版本化资源路径。
