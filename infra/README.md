# 镜像构建与部署运维

本机开发只用 Docker 启动 MySQL 和 MinIO，API 与管理端由 pnpm 启动。服务器部署使用预先构建的 API 和 Web 镜像。按要做的事选择入口。

| 要做什么 | 操作说明 | 对应文件 |
| --- | --- | --- |
| 启动本机开发容器 | [本机启动](../README.md#怎样启动本机开发容器)、[准备 AIStor 许可](compose/secrets/README.md) | [开发 Compose](compose/compose.dev.yml)、[本机变量](../.env.example) |
| 构建并推送镜像 | [镜像交付](runbooks/api-image-release.md) | [构建脚本](../scripts/build-image.mjs)、[API Dockerfile](docker/api.Dockerfile)、[Web Dockerfile](docker/web.Dockerfile) |
| 配置服务器和证书 | [单机 Coolify 部署](runbooks/coolify-single-server.md) | [部署变量对照表](deploy.env.example)、[Nginx 模板](nginx/default.conf.template) |
| 初始化数据库、管理员和附件桶 | [镜像内操作](runbooks/database-initialization.md) | [API Compose](compose/coolify/api.yml)、[数据库迁移](../packages/database/README.md#怎样执行迁移和降级) |
| 配置 MySQL 全备、MinIO 增量备份和失败邮件 | [单机备份](runbooks/backup.md) | [数据库脚本](backup/backup-mysql.sh)、[附件脚本](backup/backup-minio.sh) |

升级、换库、证书续期和恢复操作见[运维手册索引](runbooks/README.md)。真实凭据和许可证由对应环境保管。
