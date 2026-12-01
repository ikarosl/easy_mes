# Easy MES

轻量 MES 项目使用 pnpm 工作区。NestJS 提供 API，Vue 管理端显示服务状态。`packages/config` 负责读取环境变量，数据库包见 [packages/database](packages/database/README.md)。

## 本地启动

使用 Node.js 22.18 或更高版本。在仓库根目录运行。

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

管理端地址为 [http://127.0.0.1:5173](http://127.0.0.1:5173)。API 默认监听 3000，提供 `GET /api/health/live` 和 `GET /api/health/ready`。管理端开发服务器将 `/api` 转发到 API。前者检查 API 进程是否在运行，后者检查 HTTP 服务是否可以接收请求。

需要调整端口时，可将 [.env.example](.env.example) 复制为根目录 `.env`，设置 `APP_PORT` 和 `WEB_PORT`。也可在启动进程中设置环境变量覆盖文件配置。可分别运行 `corepack pnpm dev:api` 和 `corepack pnpm dev:admin` 启动 API 与管理端。

## 怎样初始化数据库？

准备好 MySQL 数据库和连接配置，设置至少 32 字节的随机 `JWT_SECRET`。从仓库根目录运行 `corepack pnpm build`。首次启用账号登录时，设置 `ADMIN_PASSWORD` 并运行 `corepack pnpm db:init`，空库和已有业务表的库都用这个入口。命令执行迁移，并在用户表为空时创建第一个管理员。已有登录账号的环境升级用 `corepack pnpm db:migrate`。操作前的备份和停写要求见[数据库包](packages/database/README.md#怎样执行迁移和降级)。

## 类型检查与构建

```powershell
corepack pnpm typecheck
corepack pnpm build
```

## 镜像与 Coolify

从仓库根目录构建应用镜像。

```powershell
docker build -f infra/docker/api.Dockerfile -t easy-mes-api .
docker build -f infra/docker/web.Dockerfile -t easy-mes-web .
```

[API](infra/compose/coolify/api.yml)、[Web](infra/compose/coolify/web.yml)、[MySQL](infra/compose/coolify/mysql.yml) 和 [MinIO](infra/compose/coolify/minio.yml) 各自使用独立的 Coolify Compose 配置。部署需准备相应镜像、共享变量、`mes-app` 网络及模板中引用的挂载。

## 文档索引

| 要找的问题 | 文档 |
| --- | --- |
| 怎样初始化管理员、登录和管理会话？ | [身份与权限](apps/api/src/modules/identity/README.md) |
| 供应商怎么查询、新增和改名？ | [采购模块](apps/api/src/modules/procurement/README.md) |
| 项目覆盖哪些业务？ | [产品范围](docs/product-scope.md) |
| 哪个模块可以读写数据，代码如何分层？ | [工程结构与模块分工](docs/architecture.md) |
| 类型、命名、依赖和日志怎么写？ | [编码约定](docs/coding-standards.md) |
| 接口、权限和分页有什么约定，前端请求函数怎么更新？ | [业务 HTTP 接口](docs/api-conventions.md) |
| 业务表怎么设计，数据库怎么升级？ | [数据库设计与升级](docs/database-conventions.md) |
| 管理端怎么切换标签、保留草稿、处理错误和连接扫码枪、打印机？ | [管理端页面与交互](apps/admin-web/docs/architecture.md) |
| 哪些检查日常做，什么时候补回归测试？ | [验证与测试](docs/testing-strategy.md) |
| 接手任务时先读什么，文档怎么维护？ | [开发约定](AGENTS.md) |
