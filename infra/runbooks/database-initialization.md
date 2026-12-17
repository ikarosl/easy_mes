# 数据库首次初始化与演示数据

以下命令在服务器的 Bash 终端执行，使用 Coolify 为 API 资源生成的 Compose 配置。本机开发按[本地启动说明](../../README.md#本地启动)选择初始化方式。

| 场景 | 执行顺序 |
| --- | --- |
| 首次部署 | 准备空库 → 迁移并检查状态 → 创建第一个管理员 → 准备附件桶 → 启动服务 |
| 已有库升级 | 核对待执行迁移 → 停写 → 确认最终恢复点 → 迁移并检查状态 → 启动新版 API |
| 开发或测试库加载样例 | 确认库已迁移、初始管理员已启用，再按[演示数据](#可选演示数据)操作 |

## 镜像内入口

先启动 MySQL 和 MinIO，在 Coolify 保存 [API 配置](../compose/coolify/api.yml)和[运行变量](../deploy.env.example)。在服务器上进入该资源实际生成的 Compose 目录。下面以默认目录为例，将占位符替换为 API 资源的 UUID。确认列出的服务包含 `api`，镜像与[本次发布的版本](api-image-release.md)一致，再拉取镜像。

```bash
cd '/data/coolify/services/替换为API资源UUID'
docker compose config --services
docker compose config --images
docker compose pull api
```

逐条执行下列命令。每条 `docker compose run` 都使用一次性容器。若已在同一版本、同一配置的 API 容器终端内，可直接执行对应的 `node` 命令，并为该进程提供所需变量。升级时使用待部署的镜像。

### 如何准备空库？

核对 `DB_HOST`、`DB_PORT`、`DB_NAME` 和账号授权。[MySQL Compose](../compose/coolify/mysql.yml) 在新数据卷中创建业务库。首次使用自备 MySQL 且尚未建库时，可用具备目标库建库权限的账号运行。

```bash
docker compose run -T --rm --no-deps --pull never api \
  node node_modules/@mes/database/dist/ensure-database.js
```

### 怎样执行迁移并检查结果？

先只读查询迁移状态。空库会列出全部待执行的迁移。有待执行的迁移时，`status` 会返回非零退出码。

```bash
docker compose run -T --rm --no-deps --pull never api \
  node node_modules/@mes/database/dist/migrate.js status
```

核对待执行编号及[逐项迁移限制](../../packages/database/README.md#怎样执行迁移和降级)。发现执行中断、校验失败或实际结构与登记不符时，保持停写，按[中断恢复说明](../../packages/database/README.md#中断后怎样恢复)核对后再继续。

升级已有库时，停止 API 和其他写入进程，确认[数据库和附件的配套备份](coolify-single-server.md#备份与恢复边界)覆盖停写前已完成的全部写入，再执行迁移。首次建表也在 API 启动前完成。迁移成功后再次查询状态。

```bash
docker compose run -T --rm --no-deps --pull never api \
  node node_modules/@mes/database/dist/migrate.js up
docker compose run -T --rm --no-deps --pull never api \
  node node_modules/@mes/database/dist/migrate.js status
```

容器内执行：
node node_modules/@mes/database/dist/migrate.js up
node node_modules/@mes/database/dist/migrate.js status

升级后应全部为 `applied`，且检查退出码为 0。

## 管理员初始化

首次启用登录时，在可信终端中交互输入[初始管理员](../../apps/api/src/modules/identity/README.md#怎样创建第一个管理员)密码。按需修改登录名和显示姓名。以下命令在子 Shell 里执行，退出后自动清除本次设置的变量。

```bash
(
  set -e
  IFS= read -rsp '请输入管理员密码（6 至 128 个字符）' ADMIN_PASSWORD
  echo
  export ADMIN_PASSWORD
  export ADMIN_USERNAME=admin
  export ADMIN_DISPLAY_NAME='系统管理员'
  docker compose run -T --rm --no-deps --pull never \
    -e ADMIN_USERNAME -e ADMIN_PASSWORD -e ADMIN_DISPLAY_NAME api \
    node dist/cli/bootstrap-admin.js
)

容器内直接执行：
ADMIN_USERNAME=xx_admin ADMIN_PASSWORD=xxxx ADMIN_DISPLAY_NAME='系统管理员' node dist/cli/bootstrap-admin.js

```

用户表为空时命令会创建第一个管理员。该命令也会初始化[岗位角色](../../apps/api/src/modules/identity/README.md#怎样使用岗位权限模板)。已有账号的环境可直接运行 `node dist/cli/bootstrap-admin.js` 补齐预设角色，无需再传管理员密码。看到“已有用户，跳过管理员创建。”时，现有账号、密码和授权会保留。需要重置密码时，在管理端的“系统管理 → 用户管理”办理。

## 附件桶

首次部署或更换存储时，核对 `S3_ENDPOINT`、`S3_BUCKET` 和访问凭据。使用 API 当前配置检查附件桶。缺桶时，执行账号需要建桶权限。

为 API 账号配置就绪检查所需的桶级 `s3:ListBucket` 权限，并按[附件存储与清理要求](../../apps/api/src/modules/attachment/docs/lifecycle.md#怎样配置存储和处理清理失败)核对对象操作权限。物理清理要求桶从未启用版本控制。更换存储时保留历史附件登记的桶名和对象键。

```bash
docker compose run -T --rm --no-deps --pull never api \
  node dist/scripts/ensure-technical-file-bucket.js
```

*手动建桶*：在 minio管理后台中填写桶名:technical-file-bucket 这个桶名是 配置的环境变量名，上方脚本创建 也需要在compose 中进行配置，默认：technical-file-bucket

启动 API 和 Web 后，按[部署验收步骤](coolify-single-server.md#部署与换库)检查依赖、登录和附件。

## 可选演示数据

仅在独立的开发或测试环境执行。核对目标库、初始管理员和 [演示数据范围](../../packages/database/README.md#怎样加载演示数据)。常规 API 资源使用 `NODE_ENV=production`，演示命令在该环境会拒绝执行。以下示例在专用测试资源目录运行，仅为本次容器设置测试环境和加载开关。

```bash
docker compose run -T --rm --no-deps --pull never \
  -e NODE_ENV=test -e ALLOW_DEMO_SEED=1 api \
  node dist/cli/seed-demo.js
```

容器内直接初始化示例：
```
ADMIN_USERNAME=xx_admin DEMO_USER_PASSWORD=xxxx ALLOW_DEMO_SEED=1 NODE_ENV=development node dist/cli/seed-demo.js
```

用已创建的账号登录，在“产品资料 → 产品与物料”按编码 `DEMO-PIN` 核对物料，在“生产管理 → 生产任务”核对演示任务。
