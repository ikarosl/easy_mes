# @mes/database

这个包负责 MySQL 8.4 的连接、事务和迁移。业务表定义见[身份与权限](../../apps/api/src/modules/identity/docs/database.md)、[采购](../../apps/api/src/modules/procurement/docs/database.md)、[到货与事项](../../apps/api/src/modules/procurement/receipts/docs/database.md)、[来料报告](../../apps/api/src/modules/quality/docs/database.md)、[仓库](../../apps/api/src/modules/inventory/docs/database.md)、[产品资料](../../apps/api/src/modules/product/docs/database.md)、[附件管理](../../apps/api/src/modules/attachment/docs/database.md)和[工单与生产任务](../../apps/api/src/modules/production/docs/database.md)。公共表定义见[操作审计](../../apps/api/src/common/audit/docs/database.md)、[业务编号](../../apps/api/src/common/numbering/docs/database.md)和[请求去重](../../apps/api/src/common/idempotency/docs/database.md)。

## 怎样连接数据库？

连接从仓库根目录的 `.env` 和进程环境读取 `DB_HOST`、`DB_NAME`、`DB_USER` 和 `DB_PASSWORD`。`DB_PORT` 默认为 3306，`DB_CONNECTION_LIMIT` 默认为 10。进程环境优先。MySQL 服务默认时区设置为 `+08:00`，连接会话与驱动也使用 `+08:00`。驱动按字符串返回日期时间与大整数，调用方可以在输出时间时保留北京时间偏移。

本机连接使用 `127.0.0.1`、`localhost` 或 `::1`。API 与 MySQL 同在 Compose 的 `mes-app` 网络时，数据库地址填服务名 `mysql`。连接其他地址时使用 TLS，服务器证书须受 Node.js 信任，并与数据库地址匹配。

基础设施代码通过 `getPool()` 进行单条查询。需要一起成功的写入放在 `withTransaction(work)` 中。同一个连接池里嵌套调用时共用外层事务，由最外层一起提交或回滚。查询要读到本次事务中尚未提交的数据时，用 `withActiveConnection(pool, work)`。提交成功后才需要执行的任务可用 `registerAfterCommit` 登记。同一事务内，相同的键只登记一次。任务由当前进程执行，进程退出可能漏执行；任务失败也不会撤销提交。必须和业务一起保存的记录应在事务内写入。应用关闭时调用 `closePool()` 释放连接池。

## 怎样核对一次 API 请求的 SQL 开销？

仅在本机开发时设置 `NODE_ENV=development` 并重启 API。该模式也会开放 [Swagger 文档](../../docs/api-conventions.md#怎样查看接口和生成前端请求函数)。在浏览器中找到响应头 `x-request-id`，用它在 [API 日志](../../README.md#怎样按请求编号查-api-错误)中查找同一 `requestId` 的记录。

- `sqlCount` 统计本次请求到响应结束时已完成的 `query` 和 `execute` 调用，包括读、写及失败的调用。连接池和事务内的调用都计入，连接初始化及开启、提交、回滚事务不计入。
- `sqlDurationMs` 是这些调用在应用端的累计耗时，单位为毫秒。通过连接池直接查询时包含等待连接的时间。并行查询的耗时分别累加，可能超过请求总耗时 `durationMs`。
- `responseBytes` 按响应头 `Content-Length` 记录正文字节数，未提供长度时为 `null`。`HEAD` 请求及状态码为 204、205、304 的响应按 0 计。

统计只增加这三个字段，不记录 SQL、参数或请求和响应正文。

## 怎样执行迁移和降级？

在启动新版 API 前执行迁移。首次迁移使用空库，升级已有库时先按[数据库约定](../../docs/database-conventions.md#文档与迁移)准备备份并暂停 API 与其他写入进程。在仓库根目录构建后执行。

```powershell
corepack pnpm build
corepack pnpm db:migrate
```

在 API 容器内首次连接自备 MySQL 时，可用 `node node_modules/@mes/database/dist/ensure-database.js` 准备目标库。用 `node node_modules/@mes/database/dist/migrate.js up` 升级数据库。首次启用账号登录时，还需[创建第一个管理员](../../apps/api/src/modules/identity/README.md#怎样创建第一个管理员)。

部署前可运行 `corepack pnpm db:migrate:status`，在 API 容器内用 `node node_modules/@mes/database/dist/migrate.js status`。命令只读迁移登记和表信息。全部迁移都已应用且校验通过时退出码为 0。有待执行、已撤回、未完成的迁移，或登记与实际库不符时，退出码为非零。空库会列出全部待执行的迁移。

`up` 按文件编号应用待执行的迁移。已应用的迁移会跳过。经授权可对目标库执行 `corepack pnpm --filter @mes/database db:migrate down`，每次撤回最新的一条迁移。撤回初始建表时会锁定同一编号下的所有表，其中任一张表有记录就终止。已开始写入业务数据的环境需要选择保留数据的升级或恢复方案。

迁移文件放在 [migrations](migrations/)，按 `0001_<描述>.up.sql` 和 `0001_<描述>.down.sql` 成对追加。按一次需要一起发布和撤回的改动分组。同一个模块首次建表可以共用一对文件。已发布的文件保持原样，后续改表追加新编号。首次建表时，在[迁移运行器](src/migrate.ts)的 `initialTables` 中按建表顺序登记各表，降级前会逐表查空。只改数据或字段且保留所有原表的迁移登记在 `migrationsKeepingInitialTables` 中，运行器会继续检查已建的表是否齐全。多条建表语句之间用单独一行 `-- @statement` 分隔。降级须通过迁移命令，涉及数据的变更需要明确无损撤回的方法。无法无损撤回时，在 down 文件首行使用 `-- irreversible` 让命令在登记前拒绝执行，SQL 正文使用 `SIGNAL` 明确拒绝。业务表的完整设计由所属模块维护。

升级到 `0004_identity_users_view` 时，迁移按首次初始化日志里的角色 ID 找到管理员角色。如果该角色仍有重置密码和停用用户两项权限，就补上“查看用户”。其他角色的授权保留原样。升级到 `0005_identity_user_management` 时，同一管理员角色须仍有查看、重置密码和停用三项权限，才会获得新增、编辑、启用和分配角色的权限。已有账号的最近登录时间留空，下次成功登录时记录。这两次权限迁移降级时都需要使用升级前的备份。

`0006_identity_role_management` 增加[角色字段和成员查询索引](../../apps/api/src/modules/identity/docs/database.md#3-identity_role可以分配哪些角色)。升级保留角色 ID、名称、成员和授权。已有角色沿用启用状态，版本从 1 开始，编码、说明和更新时间留空。降级命令拒绝执行，因为移除新字段会丢失角色资料，也可能使已停用或删除的角色重新参与授权。

`0007_identity_administrator_full_access` 按初始化日志的角色 ID 给未删除的内置管理员角色补充全权限。已停用的角色保持停用，其授权只在重新启用后生效。没有初始化记录时跳过，不按角色名称或编码补发。其他角色出现 `*` 或日志指向多个初始角色时，先核对授权来源。降级使用升级前备份。

`0008_production_work_orders` 建立生产工单、业务日编号和请求去重三张空表。已发布的业务表和授权继续使用现有数据。降级前逐表检查存量，任一张表已有记录即终止。

撤回 `0011_product_specification_files` 前，迁移命令会锁定产品表和附件引用表，核对产品规格书及其引用均为空。任一条资料仍有关联时，使用升级前匹配的数据库和文件备份恢复。`0010_attachments` 只可在附件和引用表均为空时撤回。

`0012_materials` 建立物料和版本两张空表。撤回时两张表都须为空。0046 起只保留[物料表](../../apps/api/src/modules/product/materials/docs/database.md)。

`0015_production_tasks` 建立[生产任务和任务工序](../../apps/api/src/modules/production/docs/database.md)两张空表，保留已有工单。任一张新表已有数据时，迁移命令会拒绝撤回。

现场人员名册通过 `0016_identity_personnel` 建立。追踪卡、工序交接、刻码、异常及盘量记录通过 `0017_production_tracking` 一起建立。对应迁移新增的表均为空时才能撤回。字段见[身份与权限](../../apps/api/src/modules/identity/docs/database.md#identity_personnel)和[生产管理](../../apps/api/src/modules/production/docs/database.md)。

`0022_inventory_purchase_pricing` 调整[入库明细和批次](../../apps/api/src/modules/inventory/docs/database.md)，保留原库存流水与余额。升级前备份数据库。降级会丢失批次取价来源和手动价格，需从升级前备份恢复。

`0023_product_and_work_order_bom` 新建[产品 BOM 行](../../apps/api/src/modules/product/docs/database.md#产品-bom-怎样保存物料和单耗)和工单选版行（0046 移除）。降级会删除这两张表及其清单。

`0024_task_material_demands` 新建[任务提料记录和需求行](../../apps/api/src/modules/production/docs/database.md#从哪里查一次初始确认或人工追加)。降级会删除这些需求及其关闭记录。

一次迁移既新建表又修改已有表时，在 `mixedMigrationTables` 登记需要核对的新增表。中断后按该迁移的恢复说明处理。

`0025_inventory_production_material` 建立[物料分配表、领料和退料的明细来源](../../apps/api/src/modules/inventory/docs/database.md#哪条需求占用了哪批料)，允许生产领料单的原因留空。执行中断或需要降级时保持停写，恢复升级前备份，再核对迁移状态。

`0026_inventory_quantity_correction` 建立[库存数量更正表](../../apps/api/src/modules/inventory/docs/database.md#数量更正)并修改出入库明细。目标库已有入账的出入库明细或旧数量更正记录时，使用新的开发库应用迁移。执行中断或需要降级时保持停写，恢复升级前备份，再核对迁移状态。

`0027_production_baking_trays` 建立[烤盘登记与占用表](../../apps/api/src/modules/production/docs/database.md#哪只烤盘正在承载哪张卡)。仅在表为空且从未登记过烤盘时可撤回，以免重建后重复发放旧标签上的盘号。

`0028_identity_personnel_category` 给[现场人员](../../apps/api/src/modules/identity/README.md#现场人员需要登录账号吗)增加类别。已有名册默认为操作员，启用工作台前请在名册中把实际带班人员设为组长。需要退回时，恢复执行 0028 前的备份。

`0029_production_operator_reporting` 增加[本站操作员、完工组长及异常与作业的关联](../../apps/api/src/modules/production/docs/database.md#6-怎样按卡和工序查一次报工)。升级前停止新的现场办理，仍显示“核对建卡”或“核对扫码”的工位先用原版本核对结果，再切换版本。已有记录上的新增字段为空。需要退回时，恢复执行 0029 前的备份。

`0030_inventory_allocation_status` 修改[物料分配表](../../apps/api/src/modules/inventory/docs/database.md#哪条需求占用了哪批料)。目标库已有分配记录时，使用新的开发库执行迁移。需要降级时恢复升级前备份。

`0031_production_report_quantity` 删除[工序作业](../../apps/api/src/modules/production/docs/database.md#6-怎样按卡和工序查一次报工)的报工单位列，保留每笔报工量。升级前先核对工作台待确认的请求，暂停 API 和其他写入进程并备份数据库。需要恢复历史单位或退回旧版时，恢复升级前的备份。

`0032_process_step_type` 为[标准工序](../../apps/api/src/modules/product/processes/README.md)增加工序类型，已有工序默认是常规工序。退回时恢复升级前备份。

`0033_production_auxiliary_reports` 建立辅助报工表。仅在表为空时可以撤回。

`0034_production_work_report` 将辅助报工表改为[统一报工明细表](../../apps/api/src/modules/production/docs/database.md#怎样汇总追踪卡和辅助报工)，保留辅助报工 ID。按来源路线步骤为任务工序登记标准工序 ID，将已完成的追踪卡作业转入明细表，再移除作业表的报工量、报工组长和完工账号列。升级前暂停现场办理，核对待确认的任务和报工请求，停止 API 和其他写入进程并备份。配套发布 API 和管理端，按报工方式核对笔数和数量。恢复办理前，在浏览器中重新加载所有已打开的管理端页面，避免旧页面把报工编号当作作业编号提交更正。执行中断或需要降级时保持停写，恢复升级前备份。

`0035_inventory_batch_supplier` 为物料批次增加可空的供应商 ID。已有确认入库行的采购来源能确定唯一供应商时填入该供应商，其余批次留空。仅用于取价的采购行不参与判定。升级前停写并备份，迁移中断或需要降级时从升级前备份恢复。

`0036_inventory_inbound_batch_details` 新增[实际入库时间、新批次草稿资料及批次资料](../../apps/api/src/modules/inventory/docs/database.md#入库明细与出库明细)，删除批次参考采购行字段和索引。升级前停写并备份。批次原取价采购行与已确认采购入库行的唯一采购归属一致时，可以直接升级。只有取价参考、取价与实际归属不符、同批归属多条采购行、其他入库关联采购或两种入库混用批次时，迁移会停止。遇到不符合[入库规则](../../apps/api/src/modules/inventory/docs/purchase-inbound-design.md)的开发数据时，请换用新开发库。升级后同时更新 API 和管理端。中断或需要降级时保持停写，从升级前备份恢复。

`0037_inventory_batch_remark` 为[新批次草稿和库存批次](../../apps/api/src/modules/inventory/docs/database.md#批次档案)增加可空的批次备注。已有批次的备注留空，单据备注和明细备注保持原样。升级前停写并备份。中断或需要降级时保持停写，从升级前备份恢复。

`0038_task_required_steps` 为[任务工序](../../apps/api/src/modules/production/docs/database.md#3-改用新路线后怎样查看原任务的工序)增加随卡标志和任务内来源步骤唯一索引。已有任务工序默认随卡。升级前停止 API 和现场写入，备份数据库。配套发布管理端和 API，刷新工作台后再建卡。执行中断或需降级时保持停写，恢复升级前备份。

`0039_auxiliary_task_step` 在[报工明细](../../apps/api/src/modules/production/docs/database.md#怎样汇总追踪卡和辅助报工)中记录辅助报工所选的任务工序。已有报工的这项引用留空。升级前停止 API 和现场写入，备份数据库。升级后配套发布 API 和管理端，刷新工作台后再报工。执行中断或需降级时保持停写，恢复升级前备份。

`0040_production_output` 新建[整盘产出表](../../apps/api/src/modules/production/docs/database.md#每笔产出怎样查来源和入库情况)。`0041_output_inbound` 为[入库明细](../../apps/api/src/modules/inventory/docs/database.md#怎样从成品批次查到产出和追踪卡)增加可空的产出 ID 和唯一索引。已有入库明细的产出 ID 留空。升级前暂停 API 和其他写入并备份。两项迁移完成后一起发布 API 和管理端。降级或执行中断时保持停写，恢复升级前备份。

`0042_production_operation_quantities` 将报工明细扩展为[工序作业记录](../../apps/api/src/modules/production/docs/database.md#怎样汇总追踪卡和辅助报工)。升级前核对工作台待确认的请求，暂停 API 和其他写入进程并备份。迁移按到站和完工时间核对随盘报废及复点，结合原报工量或待报工盘量计算投入量。已有辅助报工按原报工量记投入量，报废量为 0。升级后同时发布 API 和管理端，刷新已打开的工作台。执行中断或需要降级时，保持停写并恢复升级前的备份。

`0043_manual_production_output` 允许[手动登记的产出](../../apps/api/src/modules/production/docs/database.md#每笔产出怎样查来源和入库情况)不填追踪卡，并增加备注。已有产出的卡号、入库明细和库存不变。升级前暂停 API 和其他写入并备份，升级后同时发布 API 和管理端。手动登记没有对应的追踪卡，无法无损降级。迁移中断或需要降级时保持停写，恢复升级前的备份。

## 怎样加载演示数据？

[岗位角色](../../apps/api/src/modules/identity/README.md#怎样使用岗位权限模板)随系统初始化创建。`db:init`、`infra:init` 和常规迁移都不会加载演示产品、物料或物料清单。

先构建项目，确认连接的是已迁移的开发库或测试库，且[初始管理员](../../apps/api/src/modules/identity/README.md#怎样创建第一个管理员)已启用。在仓库根目录手动执行以下命令。`NODE_ENV=production` 时禁止加载。

```powershell
$env:ALLOW_DEMO_SEED = '1'
corepack pnpm db:seed:demo
Remove-Item Env:ALLOW_DEMO_SEED
```

命令在一个事务中执行[演示 SQL](../../apps/api/seeds/demo.sql)，创建“演示成品”和“演示物料”两个分类、一个产品和六种物料，并保存物料清单。用有「查看产品」权限的账号，在「产品资料 → 产品与物料 → 产品」查找 `HMCYE50T130G-MB`，点「物料清单」核对六行用料，每行单耗为 1。

重复运行时按[初始化日志](../../apps/api/src/common/audit/docs/database.md#operation_log)跳过已加载的资料，保留手工修改。首次加载时若有编码冲突，整批回滚。请核对目标库和已有编码。发现重复的初始化日志或原产品缺失时，请核对操作日志和产品档案。

## 升级到 0044 前要检查什么？

核对产品编码、产品名称、物料基础编码、物料名称和物料完整编码，每项都不能超过 50 个字符。完整编码包含大小版本号和两个连字符。有超长记录时先停止升级，避免截断编码或只改完部分表。

## 升级到 0045 前要检查什么？

停写并备份。检查生产任务号以及任务、工单、生产产出保存的产品编码和名称，每项都不能超过 50 个字符。遇到超长记录先停止升级。0045 允许任务先保存市场资料，也允许重用已取消草稿的任务号，不能直接降级。需要回退时恢复升级前的备份。

升级后按[任务办理权限](../../apps/api/src/modules/production/tasks/README.md#谁可以查看和办理)核对角色。原任务负责人作为技术负责人，原任务不补填市场负责人和产品型号。

## 升级到 0046 前要检查什么？

暂停 API 和其他写入，备份数据库。0046 面向开发库。已有 BOM 行、采购行、任务物料需求、物料出入库明细、批次、余额或物料版本的附件引用时，换用新的开发库。物料版本中有非 `0-0` 的版次、已停用的记录、非空规格书字段或备注时，也应换库。迁移在执行前检查这些情况。

迁移保留 `materials` 中的编码和 ID，删除旧版本表及工单选版表，移除新增和启停物料版本的授权。旧版本编码不转入新表。物料编码、规格书及预留字段见[物料数据库](../../apps/api/src/modules/product/materials/docs/database.md)。同时更新 API 和管理端，核对新增、编辑和启停物料的授权。迁移中断或需退回时保持停写，恢复升级前的备份。

## 升级到 0047 前要检查什么？

暂停 API 和其他写入，备份数据库。0047 在[采购单](../../apps/api/src/modules/procurement/docs/database.md#怎样从采购行查制单时的任务需求)上记录单个生产任务，并保存各物料的需求来源。旧的按需求采购单可能涉及多个任务。迁移前会检查采购单创建日志，已有按需求采购单时停止，请换用新的开发库。独立备料采购单的任务留空。同时更新 API 和管理端。迁移中断或需要降级时保持停写，恢复升级前的备份。

## 升级到 0048 后要核对什么？

`0048_finished_product_shipments` 新建[发货单和发货出库关联表](../../apps/api/src/modules/inventory/docs/database.md#怎样从发货单查出库批次和流水)。已有出库单和角色授权保留。更新 API 和管理端后，按[办理分工](../../apps/api/src/modules/inventory/docs/shipments.md#怎样分配办理权限)给已有角色补选权限。两张新表都为空时才可通过迁移命令撤回。

## 升级到 0049 时，待报工的投入量怎么办？

核对工作台待确认的请求，暂停 API 和其他写入进程并备份。迁移将待报工的追踪卡[报工明细](../../apps/api/src/modules/production/docs/database.md#怎样汇总追踪卡和辅助报工)的投入量置空，已完成的报工和辅助报工保留原值。升级后更新 API 和管理端并刷新工作台。迁移中断或需要回退时，保持停写并恢复升级前的备份。

## 升级到 0050 前要检查什么？

升级前，组长先在原版本核对结果待确认的随盘异常。随后暂停 API 和其他写入进程并备份。0050 删除随盘异常的关联工序，保留发现工序、操作员和已有异常描述。所有任务和工序共用[异常描述](../../apps/api/src/modules/production/docs/database.md#不同任务怎样复用异常描述)。不同工序或通用描述中有相同的标签摘要时，迁移会在改表前停止，并提示一组重复的标签 ID。核对后换用独立的空开发库执行迁移。

升级后同时更新 API 和管理端，刷新已打开的页面。若仍不确定异常是否登记成功，先到「追踪卡管理 → 卡详情 → 异常与处理记录」核对，避免重复报废。迁移中断或需要回退时，保持停写并恢复升级前的备份。

## 升级到 0051 时，怎样核对报工数量？

先在原版本核对工作台和更正报工中结果待确认的请求，暂停 API 和其他写入进程并备份。0051 从报工明细移除复点增减，保留盘量变动记录和操作日志。已完成的追踪卡报工按原报工量加报废量确定投入量，原报工量、报废量和辅助报工保持不变。待报工的投入量继续留空，按[当前盘量加本站报废量](../../apps/api/src/modules/production/docs/workbench-reporting.md#投入量报废量和报工量怎么算)推算。投入量超出 1 至 99,999,999 时，迁移在改表前停止，按提示的报工明细 ID 核对。

升级后同时更新 API 和管理端，刷新已打开的页面。按报工方式核对笔数、报废量和报工量。复点过的追踪卡可能影响投入量合计和报废率。迁移中断或需要回退时，保持停写并恢复升级前的备份。

## 升级到 0052 后怎样准备库位？

`0052_inventory_storage_location` 新建空的[库位表](../../apps/api/src/modules/inventory/docs/database.md#库位名称保存在哪里)。已有入库单和批次的库位文字保留，不自动导入列表。管理员可在[库位管理](../../apps/api/src/modules/inventory/README.md#库位在哪里维护)录入常用库位，或给负责维护的角色分配「维护库位」权限。仅当库位表为空时可以降级。

## 升级到 0053 时，已有规格参数怎么保留？

`0053_catalog_spec_text` 将产品和物料的 `spec_values` 改为 `TEXT`。空规格表改为空字符串。迁移在改表前检查两张表，发现已有列或行就停止并提示一条记录的编码。

1. 暂停其他人员和进程写入，在修改任何规格前备份数据库。按产品编码和物料编码逐条核对非空规格表，整理并另存[要保留的文字](../../apps/api/src/modules/product/README.md#产品和物料的规格参数怎么填)。确认每条待处理档案的直属分类已启用，办理人具备对应的「编辑产品」或「编辑物料」权限。无法编辑、内容不明确或超长时先停止升级。
2. 确认备份和文字都已保存后，用原版管理端编辑对应档案，点「清除表格」，确认后保存。也可通过原版编辑接口提交当前版本号和 `specValues: { columns: [], rows: [] }`。不改规格书或备注。
3. 停止 API，执行迁移，同时更新 API 和管理端。按编码将保存的文字填回「规格参数」，重新打开档案逐条核对，再恢复其他写入。

自由文本无法还原成原表格，不支持直接降级。迁移中断或需要回退时，保持停写并恢复修改规格前的备份和原版应用。

## 升级到 0054 后谁能保存核算结果？

`0054_production_task_costs` 新建[任务核算记录和领料明细](../../apps/api/src/modules/production/docs/database.md#怎样从核算历史查到每笔领退料)两张空表。已有任务、库存单据和角色授权保持不变。更新 API 和管理端后，按[核算权限](../../apps/api/src/modules/production/docs/material-demand.md#怎样按任务核算材料费)给需要保存结果的角色补选「保存核算结果」。只有两张新表都为空时，迁移命令才允许降级。

`0055_production_task_step_sops` 给 `production_task_step` 增加可空的 `sop_file_ids`，用于[本次任务各工序的 SOP](../../apps/api/src/modules/production/tasks/README.md#怎样为本次任务的工序上传-sop)。已有任务工序留空，既有附件引用保持不变。升级前停止任务写入，核对结果待确认的任务请求并备份数据库。此次更新改变了任务操作的回执格式，升级后无法用原请求取回升级前的结果，请按任务号和变更记录核对后再办理。仍有任务工序文件或对应引用时，迁移命令拒绝降级。需要恢复时使用升级前的配套备份。

## 中断后怎样恢复？

同一目标库的迁移进程通过 MySQL 会话锁串行执行。运行器检查已登记的文件名、编号、两份 SQL 的 SHA-256 校验和，并校验初始建表的存在状态。迁移会先登记 `applying` 或 `reverting`，等 MySQL 完成 DDL 后再登记 `applied` 或 `reverted`。降级之后仍保留文件校验和。

连接中断后保持停写并核对目标库及备份。已登记的初始建表中断后可按原方向重试。一次新建多张表时，运行器按建表顺序核对已创建的表及其结构，再继续执行剩余语句。保留原表的变更迁移留在中间状态时，先核对 SQL、实际库结构和迁移前备份，确定恢复来源后再执行。文件校验失败或迁移登记与目标库不符时也按此流程处理。参见[验证与测试](../../docs/testing-strategy.md#数据库迁移)。

### `_schema_migrations`

迁移程序独占写入。每行保存一对迁移文件的校验和和当前执行状态。字段均为必填，登记表不引用业务表。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `name` | `VARCHAR(80)` | 文件编号和描述组成的标识，使用二进制比较的 ASCII 主键 |
| `checksum` | `CHAR(64)` | up 和 down 内容之间用零字节分隔后计算的 SHA-256 十六进制值 |
| `state` | `ENUM` | `applying`、`applied`、`reverting`、`reverted` |
| `updated_at` | `DATETIME(3)` | 状态最后更新时间，默认当前时刻，由数据库在状态更新时刷新 |
