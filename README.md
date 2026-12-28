# Easy MES

轻量 MES 项目使用 pnpm 工作区。NestJS 提供 API，Vue 提供管理端界面。`packages/config` 负责读取环境变量，数据库包见 [packages/database](packages/database/README.md)。

## 本地启动

使用 Node.js 22.18 或更高版本，在仓库根目录安装依赖。

```powershell
corepack pnpm install --frozen-lockfile
```

首次使用时先配置根目录的 `.env`。使用本机容器，按[本机开发容器](#怎样启动本机开发容器)初始化；连接自己准备的 MySQL，按[数据库初始化](#怎样初始化数据库)准备表和管理员账号。随后启动 API 与管理端。

```powershell
corepack pnpm dev
```

管理端地址为 [http://127.0.0.1:5173](http://127.0.0.1:5173)。管理端开发服务器将 `/api` 转发到 API，API 默认监听 3000。

Coolify 通过 `GET /api/health/live` 判断 API 能否响应 HTTP 请求。要检查依赖，访问 `GET /api/health/ready`。MySQL 查询和附件存储桶检查均成功时返回 200，任一项失败时返回 503，并分别列出两项状态。依赖短暂中断期间，API 继续监听并处理仍可办理的请求。依赖恢复后，再次检查即可看到就绪状态。

API 和管理端的端口可在 `.env` 中通过 `APP_PORT` 和 `WEB_PORT` 调整。也可在启动进程中设置环境变量覆盖文件配置。可分别运行 `corepack pnpm dev:api` 和 `corepack pnpm dev:admin` 启动 API 与管理端。

## 怎样按请求编号查 API 错误？

本机启动 API 后，日志默认写到仓库根目录的 `logs/`。服务端返回 5xx 时，先在 `error.log` 里搜索页面提示的请求编号。要查其他请求或服务运行情况，查看 `app.log`。两份文件里的同一请求只算一次。没有请求编号时，可按北京时间、请求方法和接口查找。

每行是一条 JSON 记录。接口路径使用路由模板，未匹配路由时可能没有路径。遇到异常时，查看 `code` 中的底层错误码和 `stack` 中的调用位置（如果有）。例如，登录失败并出现 `ECONNREFUSED` 时，先核对 MySQL 是否启动、连接地址和端口是否正确。排查依赖可查看 [就绪检查](http://127.0.0.1:3000/api/health/ready)。

两份日志分别在写到 10 MiB 时轮转，各保留当前文件和最多 4 份历史文件。`.1` 最近，`.4` 最早。两组合计约 100 MiB。需要长期保留的记录请在轮转覆盖前另存。控制台提示文件无法写入时，检查目录权限和磁盘空间，修复后重启 API。文件不可写期间从控制台排查。

同一工作目录同时启动多个 API 实例时，将各实例的 `API_LOG_DIR` 设为仓库根目录 `logs/` 下不同子目录的绝对路径，或使用仓库外的独立目录。这样可避免多个实例同时轮转同一份日志，也能防止把历史日志提交到 Git 或打进镜像。服务器的文件位置和卷见 [Coolify 部署](infra/runbooks/coolify-single-server.md#怎样保留-api-日志)。

## 怎样启动本机开发容器？

安装 Docker 并启动 Docker 引擎。将 [.env.example](.env.example) 复制为根目录的 `.env`，填好 MySQL、MinIO 和初始管理员凭据以及 `JWT_SECRET`。使用已有 `.env` 时，先确认 `DB_HOST=127.0.0.1`，`DB_PORT` 是本机 MySQL 容器映射的端口。将 `S3_ENDPOINT` 留空，或设为 `http://127.0.0.1:<MINIO_API_PORT>`，让建桶命令也连接本机。进程环境变量会覆盖文件中的同名设置。将本机使用的 [MinIO AIStor 许可](infra/compose/secrets/README.md)放在 `infra/compose/secrets/minio.license`。

在仓库根目录运行 `corepack pnpm infra:init`。它启动 MySQL 和 MinIO、创建存储桶，再执行数据库迁移并初始化管理员。只启动基础设施和准备存储桶可用 `corepack pnpm infra:up`。重复初始化会保留已有数据和管理员密码。

数据库客户端连接 `127.0.0.1`，端口、库名和账号取自 `.env` 的 `DB_PORT`、`DB_NAME`、`DB_USER`。开发容器使用独立数据卷。四个部署服务的配置见[镜像与 Coolify](#镜像与-coolify)。

## 怎样初始化数据库？

准备好 MySQL 实例和连接配置，设置至少 32 字节的随机 `JWT_SECRET`。从仓库根目录运行 `corepack pnpm build`。首次启用账号登录时，设置 `ADMIN_PASSWORD` 并运行 `corepack pnpm db:init`。它连接 `DB_NAME` 指定的库，缺库时创建该库，再执行迁移，在用户表为空时创建第一个管理员，并初始化[岗位角色](apps/api/src/modules/identity/README.md#怎样使用岗位权限模板)。缺库时账号需要相应的建库权限。

已有登录账号的环境用 `corepack pnpm db:migrate:status` 查看待执行迁移，用 `corepack pnpm db:migrate` 升级。操作前的备份和停写要求见[数据库包](packages/database/README.md#怎样执行迁移和降级)。要补齐新增的岗位角色，另按[岗位权限模板说明](apps/api/src/modules/identity/README.md#怎样使用岗位权限模板)运行初始化脚本。

## 类型检查与构建

```powershell
corepack pnpm typecheck
corepack pnpm build
```

## 镜像与 Coolify

启动 Docker，在 Git 仓库根目录分别构建 API 和管理端的本地镜像。

```powershell
corepack pnpm image:build:api
corepack pnpm image:build:web
```

设置镜像名、核对版本和推送到 Docker Hub 见[镜像交付](infra/runbooks/api-image-release.md)。服务器上的 MySQL、MinIO、API 和 Web 按[单机 Coolify 部署](infra/runbooks/coolify-single-server.md)配置。首次部署时，在启动 API 前完成[数据库和附件桶初始化](infra/runbooks/database-initialization.md)。

## 文档索引

| 要找的问题 | 文档 |
| --- | --- |
| 怎样构建镜像、部署服务、续期证书和恢复数据？ | [镜像构建与部署运维](infra/README.md) |
| 管理端如何保存登录、刷新令牌和退出？ | [登录客户端](packages/auth-client/README.md) |
| 怎样初始化管理员、登录、管理用户和角色？ | [身份与权限](apps/api/src/modules/identity/README.md) |
| 怎样按岗位配置和微调权限？ | [岗位权限模板](apps/api/src/modules/identity/README.md#怎样使用岗位权限模板) |
| 怎样登记来料检查、修订报告或重印历史版？ | [来料质检](apps/api/src/modules/quality/README.md)（管理端暂时隐藏） |
| 怎样登记分批到货、免费补发或作废一次交接？ | [采购到货](apps/api/src/modules/procurement/receipts/README.md)（管理端暂时隐藏） |
| 库存页面怎样查数量、查来源和办单，仓库分几步接入？ | [库存页面与迁移方案](apps/api/src/modules/inventory/README.md) |
| 采购入库和其他入库怎样取价、纠错，哪些批次快到期了？ | [采购与库存共用方案](apps/api/src/modules/inventory/docs/purchase-inbound-design.md) |
| 采购与库存整改做到哪一步，怎样逐项核对？ | [采购与库存验收清单](apps/api/src/modules/inventory/docs/purchase-inbound-checklist.md) |
| 怎样维护供应商、下采购单、确认报价和免收费件数？ | [采购模块](apps/api/src/modules/procurement/README.md) |
| 库存批次怎样取价，每只合格品分摊多少材料费？ | [材料单价核算方案](apps/api/src/modules/procurement/docs/purchase-receipt-design.md#库存批次的采购单价怎么算) |
| 怎样建立产品档案、维护分类，哪些产品能开工单？ | [产品资料](apps/api/src/modules/product/README.md) |
| 怎样给物料建码、复制新增或补规格书？ | [物料档案](apps/api/src/modules/product/materials/README.md) |
| 怎样维护标准工序？默认 SOP 还能改吗？ | [标准工序](apps/api/src/modules/product/processes/README.md) |
| 怎样配置和发布工艺路线？ | [工艺路线](apps/api/src/modules/product/routes/README.md) |
| 怎样查附件被谁使用、下载文件、回收和清理附件？ | [附件管理](apps/api/src/modules/attachment/README.md) |
| 本地怎样加载演示产品、物料和物料清单？ | [演示数据初始化](packages/database/README.md#怎样加载演示数据) |
| 首页怎样看排期、在制、产出和随盘异常？ | [生产看板](apps/api/src/modules/production/docs/dashboard.md) |
| 怎样查已有工单和关联任务或确认工单完工？ | [生产管理](apps/api/src/modules/production/README.md) |
| 领过料的任务还能换工单或解绑吗？ | [先核对领料单](apps/api/src/modules/production/docs/work-orders.md#领过料的任务还能换工单吗) |
| 怎样分料、释放预留和退料，领料单填错了怎么办？ | [库存分配与领退料](apps/api/src/modules/inventory/docs/material-issues.md) |
| 市场部怎样建任务，技术部怎样分派、关联产品和下达，生产管理员怎样开工？ | [生产任务](apps/api/src/modules/production/tasks/README.md) |
| 同一道工序在不同任务中用不同装配图，文件放在哪里？ | [技术准备 → 任务工序 SOP](apps/api/src/modules/production/tasks/README.md#怎样为本次任务的工序上传-sop) |
| 有卡或无卡的成品怎样登记产出、交给仓库或纠错？ | [登记和撤销产出](apps/api/src/modules/production/docs/output.md) · [按产出入库](apps/api/src/modules/inventory/README.md#成品怎样按产出入库) |
| 怎样登记发货、补填快递单号或关联发货出库单？ | [发货记录与发货出库](apps/api/src/modules/inventory/docs/shipments.md) |
| 工单怎样查备料参考，任务怎样提料和关闭剩余？ | [工单备料与任务用料设计](apps/api/src/modules/production/docs/material-demand.md) |
| 怎样登记烤盘、打印盘号和解除占用？ | [烤盘绑定](apps/api/src/modules/production/docs/tracking.md#烤盘怎样登记和周转)（管理端暂时隐藏） |
| 怎样建卡、扫码报工、绑定实物码或登记报废？ | [追踪卡和工作台](apps/api/src/modules/production/docs/tracking.md#一盘实物怎样报工) |
| 怎样按工序或操作员汇总报工量、核对报废率？ | [生产汇总 → 报工汇总](apps/api/src/modules/production/docs/workbench-reporting.md#报工汇总的数量怎么算) |
| 怎样按任务核对领退料、保存材料费和查看核算历史？ | [生产汇总 → 用料与核算](apps/api/src/modules/production/docs/material-demand.md#怎样按任务核算材料费) |
| 组长怎样按卡报工、登记开工前的辅助工作、更正报工的操作员和数量？ | [工作台报工](apps/api/src/modules/production/docs/workbench-reporting.md) |
| 项目覆盖哪些业务？ | [产品范围](docs/product-scope.md) |
| 哪个模块可以读写数据，代码如何分层？ | [工程结构与模块分工](docs/architecture.md) |
| 哪些 TypeScript 类型需要前后端共用，放在哪里？ | [共享业务类型](docs/architecture.md#前后端共用的-typescript-类型放在哪里) |
| 类型、命名、依赖和日志怎么写？ | [编码约定](docs/coding-standards.md) |
| 接口、权限和分页有什么约定，前端请求函数怎么更新？ | [业务 HTTP 接口](docs/api-conventions.md) |
| 怎样在提交前检查模块依赖、接口返回和生成文件？ | [架构检查](docs/architecture-checks.md) |
| 怎样减少接口多查的数据，防止保存后重复读取？ | [接口查询与页面刷新待办清单](docs/api-query-checklist.md) |
| 业务表怎么设计，数据库怎么升级？ | [数据库设计与升级](docs/database-conventions.md) |
| 管理端怎么切换标签、保留草稿、处理错误和连接扫码枪、打印机？ | [管理端页面与交互](apps/admin-web/docs/architecture.md) |
| 哪些检查日常做，什么时候补回归测试？ | [验证与测试](docs/testing-strategy.md) |
| 接手任务时先读什么，文档怎么维护？ | [开发约定](AGENTS.md) |
