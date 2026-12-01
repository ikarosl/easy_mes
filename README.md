# Easy MES

轻量 MES 的 pnpm workspace。NestJS 提供 API，Vue 管理端显示 API 就绪状态。共享环境加载器位于 `packages/config`，数据库 workspace 位于 [packages/database](packages/database/README.md)。

## 本地启动

使用 Node.js 22.18 或更高版本。在仓库根目录运行。

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

管理端地址为 [http://127.0.0.1:5173](http://127.0.0.1:5173)。API 默认监听 3000，提供 `GET /api/health/live` 和 `GET /api/health/ready`。管理端开发服务器将 `/api` 转发到 API。两个端点可用于本阶段的进程存活和 HTTP 就绪检查。

需要调整端口时，可将 [.env.example](.env.example) 复制为根目录 `.env`，设置 `APP_PORT` 和 `WEB_PORT`。也可在启动进程中设置环境变量覆盖文件配置。可分别运行 `corepack pnpm dev:api` 和 `corepack pnpm dev:admin` 启动 API 与管理端。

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

[API](infra/compose/coolify/api.yml)、[Web](infra/compose/coolify/web.yml)、[MySQL](infra/compose/coolify/mysql.yml) 和 [MinIO](infra/compose/coolify/minio.yml) 使用原 Coolify 部署配置。部署需准备相应镜像、共享变量、`mes-app` 网络及模板中引用的挂载。
