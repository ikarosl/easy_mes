# 单机 Coolify 部署

同一台服务器运行 MySQL、MinIO、API 和 Web。Web 容器的 Nginx 处理 HTTPS 和 API 转发，宿主机的 Certbot 管理证书。先[构建并推送镜像](api-image-release.md)，再按 [Coolify 变量对照表](../deploy.env.example)填写环境级共享变量和各资源的变量。

## 资源与持久化

在同一环境中为每个服务分别建立 Compose 资源，填入对应的模板。接入已有 MySQL 时沿用已有实例。

| 资源 | 仓库配置 | 首次部署要核对什么 |
| --- | --- | --- |
| MySQL | [mysql.yml](../compose/coolify/mysql.yml) | MySQL 8.4 将数据写入 `mysql-data` 卷。空卷首次启动时按 `MES_DB_NAME` 创建业务库。 |
| MinIO | [minio.yml](../compose/coolify/minio.yml) | `minio-restore-drill-01` 卷挂到 `/mnt/data`。启动前配置 AIStor 许可文件。 |
| API | [api.yml](../compose/coolify/api.yml) | 指定 `API_IMAGE`、`DB_HOST` 和独立的 `JWT_SECRET`，核对数据库与附件桶的实际连接。 |
| Web | [web.yml](../compose/coolify/web.yml) | 指定 `WEB_IMAGE` 和证书覆盖的 `TLS_SERVER_NAME`，准备证书及 HTTP 验证目录。 |

模板中的 `MES_SHARED_USER` 和 `MES_SHARED_PASSWORD` 供隔离演练使用。正式部署时，按变量对照表分别配置 MySQL 业务账号、MySQL root、MinIO 管理账号和附件桶访问凭据，更新各模板中对应的共享变量引用。

MinIO 资源的“持久化存储”中，将许可内容保存到文件挂载 `./minio-restore-drill-01.license`，目标为 `/run/secrets/minio.license`。重建已有资源时，先核对 MySQL 和 MinIO 的实际数据卷。更换卷名会指向另一份数据，删除数据卷会丢失其中的数据。

Web 启动前，准备 `/etc/letsencrypt/live/easy-mes/fullchain.pem` 和 `privkey.pem`，并建立 `/srv/easy-mes/acme-challenge`。Web 只读挂载整个 `/etc/letsencrypt`，保留 `live/` 到 `archive/` 的软链接。证书路径由 [Nginx 模板](../nginx/default.conf.template)指定。

## 怎样保留 API 日志？

[API 模板](../compose/coolify/api.yml)将 `api-logs` 卷挂载到容器内的 `/app/logs`。重建容器时沿用原卷，避免丢失历史文件。同一份日志卷只供一个 API 实例写入。文件名称、保留量和查找方法见[按请求编号查 API 错误](../../README.md#怎样按请求编号查-api-错误)。

部署后访问一次 `/api/health/live`，在 API 容器终端用 `tail /app/logs/app.log` 核对请求记录。若控制台提示无法写入，确认容器的 `node` 用户对挂载目录有写权限，并检查磁盘空间。Docker 另行保留控制台输出，使用独立的轮转设置。

## 网络与端口

四份模板共用外部网络 `mes-app`。首次部署且网络尚未创建时，在宿主机执行。

```bash
docker network create mes-app
```

启动资源后，核对接入该网络的容器。

```bash
docker network inspect mes-app --format '{{range .Containers}}{{println .Name}}{{end}}'
```

| 访问方向 | 容器网络地址 | 宿主机默认端口 |
| --- | --- | --- |
| API → MySQL | `mysql:3306` | `13306` 用于维护 |
| API → MinIO | `http://minio:9000` | `19001` 用于控制台 |
| Web → API | `api:${API_PORT}` | 由 Web 转发 |
| 浏览器 → Web | HTTP 80、HTTPS 443 | 80 和 `HTTPS_PORT`（默认 443） |

限制 MySQL 维护端口和 MinIO 控制台的访问范围。修改共享的 `API_PORT` 后重新部署 API 和 Web。Web 使用宿主机 80 端口处理证书验证和 HTTPS 跳转，部署前确认端口可用。

同一网络中只有一个 MySQL Compose 服务时，填 `DB_HOST=mysql`。接入原生 MySQL 或使用其他容器名时，先确认 API 能解析并访问目标主机，数据库证书须受 Node.js 信任并匹配该主机名。详见[数据库连接规则](../../packages/database/README.md#怎样连接数据库)。

## 部署与换库

1. 将[已推送的镜像引用](api-image-release.md#coolify-应该填写哪个镜像)填入 API 和 Web 资源。核对共享变量、挂载和网络。
2. 启动 MySQL 和 MinIO，确认健康检查通过。按[镜像内入口](database-initialization.md#镜像内入口)进入 API 资源目录，核对并拉取镜像。首次部署继续完成建表、管理员初始化和附件桶检查。已有库升级跳过建库，直接[检查状态并执行迁移](database-initialization.md#怎样执行迁移并检查结果)。
3. 先启动 API，再启动 Web。两个容器的健康检查都访问 `/api/health/live`。通过实际 HTTPS 入口访问 `/api/health/ready`，确认 HTTP 200 且 `database.status`、`objectStorage.status` 均为 `up`。返回 503 时按标记为 `down` 的依赖排查。
4. 登录管理端，核对预期账号、业务记录和对应附件。首次部署可用初始管理员核对菜单和授权。

换库前停止相关写入，按下方[恢复要求](#备份与恢复边界)准备并核验目标库。新旧实例并存时，确保 API 所在网络中 `mysql` 只指向目标实例，或使用满足 TLS 要求的唯一主机名。多个 MySQL 资源同时提供维护入口时，分别设置空闲的 `MYSQL_PUBLIC_PORT`。多个环境共用服务器时，为每套环境配置独立网络。

核对 `DB_HOST`、`DB_PORT`、共享库名 `MES_DB_NAME`、账号权限和配套附件桶。修改配置后重新部署受影响的资源，重复就绪检查、登录和业务数据核对，再恢复办理。

## 证书续期

Certbot 使用证书名 `easy-mes` 和 webroot `/srv/easy-mes/acme-challenge`。该目录挂载到 Web 容器的 `/var/www/acme`。确认公网 HTTP 路径 `/.well-known/acme-challenge/` 能读取对应验证文件，普通页面请求会跳转 HTTPS。

先用 `docker ps --format '{{.Names}}'` 核对当前 Web 容器名。将下例中的占位符替换为实际名称，在宿主机保存为 `/etc/letsencrypt/renewal-hooks/deploy/easy-mes-reload`，由 root 管理。重建 Web 资源导致容器名改变时，同步更新该文件。

```bash
#!/usr/bin/env bash
set -euo pipefail
export PATH='/usr/sbin:/usr/bin:/sbin:/bin'
[[ "${RENEWED_LINEAGE:-}" == /etc/letsencrypt/live/easy-mes ]] || exit 0
web_container='替换为当前Web容器名'
docker exec "$web_container" nginx -t
docker exec "$web_container" nginx -s reload
```

由 root 设置权限并使用现有证书验证钩子。配置检查成功后，Nginx 会重新加载证书。通过 HTTPS 入口核对证书有效期。

```bash
chown root:root /etc/letsencrypt/renewal-hooks/deploy/easy-mes-reload
chmod 750 /etc/letsencrypt/renewal-hooks/deploy/easy-mes-reload
RENEWED_LINEAGE=/etc/letsencrypt/live/easy-mes \
  /etc/letsencrypt/renewal-hooks/deploy/easy-mes-reload
```

## 备份与恢复边界

把同一恢复点的 MySQL 数据与附件对象配套备份，并保留对应镜像引用、数据库和存储配置、凭据、许可及证书。在 Coolify 配置[单机定时备份和失败邮件](backup.md)。同盘副本无法防范整块磁盘损坏。

迁移或启动失败时保持停写，按[数据库恢复说明](../../packages/database/README.md#中断后怎样恢复)核对迁移登记、实际结构和备份。先在独立目标恢复，检查迁移状态、登录、业务记录及对应附件，核对通过后再切换。
