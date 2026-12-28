# 运维手册

- [怎样构建并发布 API 和 Web 镜像？](api-image-release.md) 核对 Git 版本、推送镜像并填写 Coolify 镜像引用。
- [怎样在单台服务器部署？](coolify-single-server.md) 准备资源、网络、数据卷和证书，按顺序启动服务并验收。
- [怎样初始化或升级数据库？](database-initialization.md) 在 API 镜像里运行迁移、创建首个管理员并准备附件桶。
- [怎样配置定时备份和失败邮件？](backup.md) 在 Coolify 填写脚本，分别设置 MySQL、MinIO 定时任务并核对副本。
- [怎样换库？](coolify-single-server.md#部署与换库) 核对目标实例、连接和业务数据。
- [证书续期后怎样生效？](coolify-single-server.md#证书续期) 校验并重载 Web 容器的 Nginx。
- [部署中断后怎样恢复？](coolify-single-server.md#备份与恢复边界) 核对数据库、附件和镜像版本，按[数据库恢复说明](../../packages/database/README.md#中断后怎样恢复)处理未完成的迁移。

填写各资源的环境变量时，对照 [Coolify 变量表](../deploy.env.example)。本机开发从[项目根目录](../../README.md#怎样启动本机开发容器)开始。
