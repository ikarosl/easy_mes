# 业务 HTTP 接口

## 请求与权限

- 路径以 `/api` 开头。读取用 GET，创建或执行业务动作用 POST，部分更新用 PATCH，完整替换子资源用 PUT。确认、取消、冲销各用独立接口，客户端不能直接指定任意状态。
- JSON 字段用小驼峰命名。数据库 ID 通过 HTTP 传字符串，避免大整数丢失精度。具体时刻带时区，输出使用北京时间 `+08:00`；仅表示日期的字段用 `YYYY-MM-DD`。数量按[数据库约定](database-conventions.md)校验。
- 用 DTO（定义请求字段的类）在运行时校验请求体、查询参数和路径参数，拒绝未知字段和无效值。小数位数或数值超出允许范围时，直接报错。JSON 请求体上限为 20 MiB，文件上传另定类型、数量和大小。
- 允许匿名访问的接口标记 `@Public()`。只要求登录的接口标记 `@RequireAuthentication()`。其余业务接口各自声明所需权限，由后端逐个检查，写入时再次核对当前状态和可操作范围。Access Token 只放内存，Refresh Token 只通过 HttpOnly Cookie 传递。
- 使用 OpenAPI 生成前端类型或请求方法时，生成结果须与接口的分页、空值和实际响应一致。Swagger 声明只放在 HTTP 层。需要访问令牌的接口声明 `@ApiBearerAuth()`，生成的管理端请求据此附上令牌。DTO 负责运行时校验。同一个字段只在一处手工定义。

## 怎样查看接口和生成前端请求函数？

开发时可在根目录的 `.env` 中设置 `API_SWAGGER_ENABLED=true`，重启 API 后打开 [Swagger 文档](http://127.0.0.1:3000/api/docs) 或 [OpenAPI JSON](http://127.0.0.1:3000/api/docs-json)。链接使用默认端口。生产环境关闭这两个入口。

后端导出一份 OpenAPI 文档。Orval 按接口标签（`tags`）分文件，用每个操作的 `operationId` 命名请求函数。例如，供应商页面调用 `listSuppliers` 查询列表、`updateSupplier` 改名。页面负责处理重名、版本冲突等业务结果。

接口变更后，在仓库根目录运行 `corepack pnpm openapi:generate` 更新[管理端请求函数和类型](../apps/admin-web/src/api/generated/)，再运行 `corepack pnpm typecheck` 检查调用。生成时无需启动服务或连接数据库。

## 列表与错误

分页请求使用 `page`（从 1 开始）和 `pageSize`（默认 10，范围 1 至 100）。响应包含 `items`、`total`、`page`、`pageSize`。先筛选，再排序，最后分页。其他排序字段的值都相同时，按唯一 ID 排序。页码超出范围时返回空列表并保留请求页码。大列表在服务端分页；选项较少时，接口要说明返回了全部选项，还是只返回了部分搜索结果。单次搜索未出现某项，不足以判定它已停用。

错误响应包含 `status`、`code`、`message`、`requestId`、`timestamp`、`path`。非法输入用 400 和 `VALIDATION_ERROR`。修改单据时，客户端提交当前版本号 `version`（整数）。服务端只更新 ID 和版本号都匹配的记录。版本已变化时返回 409 和 `CONCURRENT_MODIFICATION`，保留原草稿供用户核对。

## 避免重复办理

支持重复提交保护的接口通过请求头 `Idempotency-Key` 识别同一次提交。用同一标识再次提交相同内容时，返回首次成功的结果。标识相同但内容不同时，返回 409 和 `IDEMPOTENCY_CONFLICT`。业务数据的改动、成功操作的审计记录和重试时要返回的结果，在同一事务中保存。每个业务接口说明哪些输入参与比对，以及多长时间内可以用原请求重试。
