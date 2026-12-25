# 工程结构与模块分工

各应用和包放在同一个仓库，用 pnpm 管理。后端业务由一个 NestJS API 服务处理，管理界面用 Vue 开发。新功能先放在负责这项业务的模块中；同一项现场操作可以调用多个模块，无须为它新增部署服务。当前包与启动入口见[根 README](../README.md)。

## 后端

业务模块放在 `apps/api/src/modules/`。按实际需要建立各层。

| 层 | 职责 |
| --- | --- |
| presentation | 接收 HTTP 请求，校验输入，声明权限，返回响应。Controller 不写 SQL、管理密钥或开启事务 |
| application | 按业务顺序调用各项操作，定义所需的查询、写入和外部服务接口。这些接口不暴露数据库连接、数据库行或 SDK 类型 |
| domain | 定义业务规则，例如什么情况下算已入库、单据可以转到哪些状态、数量有哪些限制。领域代码不依赖 NestJS、数据库或 HTTP |
| infrastructure | 实现 application 定义的接口，执行 SQL、数据库事务或调用外部服务 |

依赖方向为 `presentation → application → domain`。跨模块调用使用该模块的 `public.ts`。权限目录只需读取权限码。如果从 `public.ts` 导入会连带加载依赖身份模块的服务，模块用 `public-permissions.ts` 单独导出权限码，避免循环加载。每张表只由一个模块写入，其他模块要修改数据，须调用该模块提供的接口。若列表、搜索或分页确实需要读另一模块的表，先由该模块同意并登记目录、表和字段，再在 `infrastructure/queries/` 中只读查询。读取其他模块的表时，不得锁定或修改数据。能否办理业务，仍由负责模块判断。

核心操作和对应的审计记录在同一事务中提交，一项失败就一起回滚。业务模块可在原事务中调用平台统一的审计接口。普通请求、被拒绝的请求和失败操作都要尝试写日志。日志写入失败时，仍返回原操作的结果。一次业务涉及多个模块且必须同时成功时，各模块共用同一事务。

## 共享代码

`@mes/config` 供 Node 环境读取工作区配置。`@mes/database` 的职责见[数据库包](../packages/database/README.md)。业务表、业务判断和页面操作由相应模块负责。移植现有代码遵守[开发约定](../AGENTS.md#实现与交付)。新写的工具先放在使用它的应用内，多个应用或包需要时再共用。

### 前后端共用的 TypeScript 类型放在哪里？

两端都要使用的业务类型和取值放在 `@mes/contracts`，按模块导入。例如，[工单和任务](../packages/contracts/src/production.ts)从 `@mes/contracts/production` 提供状态码、中文名称、办理动作、权限码和表单限值。API 用这些取值校验输入，页面用它们显示状态和检查表单。能否办理仍由后端核对。

普通文本的字数按 Unicode 码位计算，页面和接口共用[计数函数](../packages/contracts/src/text.ts)。管理端的文本输入框可用 [textLimit](../apps/admin-web/src/text-limit.ts) 限制输入，粘贴超长时提示用户缩短原文。接口用 [MaxTextLength](../apps/api/src/common/http/max-text-length.ts) 校验，并在 OpenAPI 标明相同的上限。扫码和编号按完整内容校验，避免截短后查到其他记录。

页面发送和接收的 HTTP 字段类型由 [OpenAPI 生成](api-conventions.md#怎样查看接口和生成前端请求函数)。数据库行留在后端，表单草稿和按钮样式留在页面。读取数据库里的历史 JSON 时，先校验实际字段，再按对应的业务类型使用。
