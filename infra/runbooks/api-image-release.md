# 怎样构建并发布 API 和 Web 镜像？

## 本地构建

启动 Docker，在 Git 仓库根目录运行。发布指定提交前，先用 `git status --short` 确认工作区干净。默认镜像名为 `ikarosl/easy-mes-api` 和 `ikarosl/easy-mes-web`。使用自己的 Docker Hub 命名空间时，先在当前终端设置 `DOCKER_HUB_USERNAME`。

```powershell
corepack pnpm image:build:api
corepack pnpm image:build:web
```

两条命令可单独运行。[构建脚本](../../scripts/build-image.mjs) 分别调用 [API Dockerfile](../docker/api.Dockerfile) 和 [Web Dockerfile](../docker/web.Dockerfile)。Web 镜像包含 [Nginx 模板](../nginx/default.conf.template)。

一次构建给同一镜像添加两个本地标签，并输出完整镜像名。

- 版本标签格式为 `YYYYMMDD-HHMMSSZ-<8位哈希>`，使用 Git 提交时间（UTC）和提交哈希前 8 位。工作区干净时，同一提交的两个镜像版本号相同。有未提交改动时，脚本改用构建时间并追加 `-dirty`，两次构建的时间可能不同。
- `latest` 指向该组件最近一次成功构建的本地镜像。

## 怎样手动发布到 Docker Hub？

使用有推送权限的账号执行 `docker login`。将以下示例中的镜像名和标签替换为本次构建输出，按需推送。要同步远端的 `latest`，分别推送对应的 `latest` 标签。

```powershell
docker push ikarosl/easy-mes-api:20261130-012345Z-a1b2c3d4
docker push ikarosl/easy-mes-web:20261130-012345Z-a1b2c3d4
docker push ikarosl/easy-mes-api:latest
docker push ikarosl/easy-mes-web:latest
```

## Coolify 应该填写哪个镜像？

把已推送的完整版本引用分别填入 [API 资源](../compose/coolify/api.yml)的 `API_IMAGE` 和 [Web 资源](../compose/coolify/web.yml)的 `WEB_IMAGE`。也可以用推送结果中的摘要固定镜像，格式为 `仓库名@sha256:摘要`。

涉及数据库迁移时，用同一份 API 镜像摘要执行[数据库迁移](database-initialization.md)和启动服务。保留前一版镜像引用，按[单机部署手册](coolify-single-server.md#部署与换库)完成验收。
