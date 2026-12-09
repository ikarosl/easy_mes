# 怎样准备本机 AIStor 许可？

1. 从 MinIO SUBNET 下载本机使用的许可，保存为普通文件 `infra/compose/secrets/minio.license`。在仓库根目录运行 `corepack pnpm infra:license:check`，确认文件路径正确。[AIStor 许可获取说明](https://docs.min.io/aistor/operations/licenses/#accessing-your-license)
2. 按[本机开发容器](../../../README.md#怎样启动本机开发容器)填好根目录的 `.env`，运行 `corepack pnpm infra:up` 启动 MySQL 和 MinIO 并准备附件桶。首次需要同时建表和创建管理员时运行 `corepack pnpm infra:init`。

[开发 Compose](../compose.dev.yml) 将该文件只读挂载到 `/run/secrets/minio.license`。许可检查只确认文件存在且类型正确。若 MinIO 启动失败，在仓库根目录运行 `corepack pnpm infra:logs` 查看服务日志。

真实许可留在本机，Git 和 Docker 构建上下文已排除许可文件。服务器使用 [Coolify 资源的文件挂载](../../runbooks/coolify-single-server.md#资源与持久化)。
