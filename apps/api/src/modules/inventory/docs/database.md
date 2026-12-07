# 仓库基础怎样保存单据、批次和库存？

物料和成品共用入库、出库主单和明细表。批次档案独立保存，库存数量按[一张流水表和两张余额缓存](../README.md#库存历史和当前余额分别查哪里)记账。采购入库在明细保存实物来源，在批次保存取价方式。

## 一次送来的物料怎样分批？

采购入库按入库明细建批。每一批对应一条采购行。同一采购行分次交货时，分次建批。更正该笔已入账数量时沿用原批次。

其他入库的每行默认新建独立批次。仓管员认定是同一批货时，可选已有的可用批次，也可以把同单中同一精确物料版本、同单位的几行放进同一个新批次。成品按同一成品和单位核对。保存草稿只记录选择，确认时才取正式批号。其他出库只选已有批次。同单多行选同一批时，按合计数量检查余额。

新建批次时由产品模块核对档案当前可用于其他入库。选已有批次时沿用批次的对象和单位，即使对应档案后来停用，仍可办理可用批次的其他出入库。物料单可有多个物料版本，成品单可有多个成品，一张单使用一种对象类型。

## 八张表各保存什么？

以下 ID 和人员引用均为 `BIGINT UNSIGNED`，独立记录的 `id` 为自增主键。数量用基本单位，明细为 1 至 99,999,999 的整数。时间用北京时间的 `DATETIME(3)`。下表中的“可空”字段默认 `NULL`，其余字段必填。除明确列出默认值的字段外，值由办理时提供或生成。

### 入库单与出库单

| 表 | 主要字段与取值 | 一行代表什么 |
| --- | --- | --- |
| `inbound_order` | `id`、`inbound_no VARCHAR(100)`、下列主单共用字段 | 一张入库单。入库单号唯一，由物料和成品共用入库号段。 |
| `outbound_order` | `id`、`outbound_no VARCHAR(100)`、下列主单共用字段 | 一张出库单。出库单号唯一，由物料和成品共用出库号段。 |

| 主单共用字段 | 含义 |
| --- | --- |
| `item_kind VARCHAR(24)`、`source_type VARCHAR(30)` | 对象为 `material` 或 `finished_product`。其他出入库用 `other`，物料采购入库用 `purchase`。补记和冲减沿用原业务类型，单据方向按差额的正负确定。 |
| `status VARCHAR(24)`、`version INT UNSIGNED` | 新单状态为入库待确认 `pending` 或出库待确认 `pending_picking`，可转为 `completed` 或 `cancelled`。版本默认 1，每次保存或办理整单加一。 |
| `reason TEXT`、`remark TEXT` | 其他出入库和差额更正须填原因。采购入库原因可空。备注均可空。 |
| `created_by`、`created_at`、`confirmed_by`、`confirmed_at`、`cancelled_by`、`cancelled_at`、`cancel_reason TEXT` | 制单时记录人和时间。确认和取消的字段分别在对应操作时填写，此前可空。 |

### 入库明细与出库明细

| 表 | 专有字段与取值 | 一行代表什么 |
| --- | --- | --- |
| `inbound_detail` | `inbound_id`、`target_mode VARCHAR(16)`、`new_batch_key VARCHAR(100)`（可空）、`batch_id`（新批草稿可空） | 一项入库数量。已有批次选 `existing` 并保存批次 ID，分组值为空。新批选 `new`，每行默认有独立的非空分组值，指定共批才复用同组值，确认时回填批次 ID。分组值区分大小写。 |
| `outbound_detail` | `outbound_id`、`batch_id` | 一项出库数量，保存草稿时就指定从哪个批次出。 |

两表均有 `id`、`line_no INT UNSIGNED`、`quantity INT UNSIGNED`、`material_variant_id` 和 `product_id`（二选一，其余为空）。`item_code_snapshot VARCHAR(122)`、`item_name_snapshot VARCHAR(200)` 和 `unit_snapshot VARCHAR(20)` 保留办理时的完整编码、名称和单位。另存 `remark TEXT`（可空）、`is_removed TINYINT`（默认 0）、`corrects_transaction_id`（可空，数量更正所对应的原流水）。

入库明细另有两个可空 ID。`purchase_order_line_id` 直接引用 `procurement_order_line.id`，用于累计该采购行实际入库数。`procurement_receipt_line_id` 引用 `procurement_receipt_line.id`，用于追溯本次交接和检验。采购入库填写两项。普通其他入库留空，差额通过原流水追溯。每个来源各与明细 ID 建一个索引，分别供采购行和到货行查询多次实收。

主单 ID 与行号组合唯一。每次草稿可保存 1 至 50 条有效行，移除的行保留原行号。保存、确认和取消均核对所读的主单版本。普通其他出入库和采购入库草稿可编辑。生产领退单的待确认明细已占用可领或可退数量，取消后释放本单额度。确认按有效行记账，已确认或已取消的主单与明细均为只读。保存、移除、更正的经过记入操作日志。

### 批次档案

`item_batch` 每行是一个可反复出入库的批次。批次对象和单位建批后固定，余额随流水变化。

| 字段 | 含义 |
| --- | --- |
| `id`、`batch_code VARCHAR(100)` | 批次 ID、唯一库存批号。与出入库单号分别取号。 |
| `material_variant_id`、`product_id` | 二选一，其余为空。分别引用 `material_variants.id`、`products.id`。基础物料由版本的 `material_id` 确定。 |
| `item_code_snapshot VARCHAR(122)`、`unit_snapshot VARCHAR(20)` | 建批时的完整编码和基本单位。 |
| `price_purchase_order_line_id BIGINT UNSIGNED`（可空） | 物料批次的取价采购行。与批次 ID 建索引，供采购员按采购行核对关联的各批实物。 |
| `manual_unit_price VARCHAR(100)`（可空）、`price_source VARCHAR(16)`（可空） | 手动单价沿用采购报价的非负十进制输入。默认采用 `manual` 手动价或 `purchase` 采购推算价，未选择时留空。采购推算价按[采购取价公式](../../procurement/docs/purchase-receipt-design.md#库存批次的采购单价怎么算)实时计算，批次修改用版本号核对。 |
| `batch_status VARCHAR(24)`、`version INT UNSIGNED`、`created_by`、`created_at` | 初始 `available`，冻结为 `frozen`，停用为 `disabled`。版本默认 1。保留建批人和建批时间。 |

核对谁改了手动价、默认取价方式或关联采购行时，按批次 ID 和动作 `inventory.batch-pricing.update` 查询[操作日志](../../../common/audit/docs/database.md)，对照修改前后的值。报价、税率和免收费数量的更正查[采购单变更记录](../../procurement/README.md#怎样查这张单或某种物料改过什么)。

### 库存流水与余额缓存

| 表 | 字段与取值 | 主键、查询与核对依据 |
| --- | --- | --- |
| `inventory_transaction` | `id`、`batch_id`、`stock_status VARCHAR(24)`、`quantity_change INT`、`detail_type VARCHAR(24)`、`detail_id`、`posted_by`、`posted_at` | 每笔是一次已确认的数量增减。入库为正、出库为负。明细类型取 `inbound_detail` 或 `outbound_detail`，与明细 ID 组合唯一，防止同一行重复入账。按批次和流水 ID 查历史，沿明细可查整张单和更正来源。 |
| `inventory_batch_balance` | `batch_id`、`stock_status VARCHAR(24)`、`current_quantity BIGINT` | 前两列作主键，一行是一个批次在一种库存状态下的余额。物料、成品共用。 |
| `inventory_material_variant_balance` | `material_variant_id`、`material_id`、`stock_status VARCHAR(24)`、`batch_status VARCHAR(24)`、`current_quantity BIGINT` | 版本、库存状态、批次状态作主键。保留基础物料 ID 供跨版本合计。 |

库存状态区分可用、待检、冻结和不良。采购入库确认后记入可用库存。其他出入库办理可用批次的可用库存。两个余额字段创建时从 0 起累计，确认后不得为负。批次与版本余额均可由流水和批次当前状态重建。

## 哪条需求占用了哪批料？

`inventory_material_allocation` 的每行是一次分配。一个需求可分到多批，同一批也可分给多个需求。仓库按需求行和批次分别查占用，因此分别以 `(demand_id, id)`、`(batch_id, id)` 建索引。

| 字段 | 类型和默认值 | 用途 |
| --- | --- | --- |
| `id`、`demand_id`、`batch_id` | ID，必填 | 自增主键、正式任务需求行、实际库存批次 |
| `allocated_quantity`、`released_quantity` | INT UNSIGNED，必填，释放量默认 0 | 原分配数量和累计主动释放量。已领数量由该分配对应的已确认出库及其数量更正计算。 |
| `created_by`、`created_at` | ID、DATETIME(3)，必填，时间默认当前时间 | 谁在何时确认分配 |
| `released_by`、`released_at` | ID、DATETIME(3)，可空，默认 NULL | 最近一次释放的办理人和时间，每次释放经过查操作日志 |
| `version` | INT UNSIGNED，默认 1 | 多人办理释放时核对所看到的分配版本 |

## 怎样从退料追到当时领用的任务和批次？

生产领料用 `outbound_order.source_type = 'production_issue'`，生产退料用 `inbound_order.source_type = 'production_return'`。通过原流水办理数量差额时，沿用原业务类型，方向由差额决定。有来源的生产领退单允许主单原因留空。其他出入库和数量更正仍须写原因。

| 表 | 新增字段 | 为什么要保存 |
| --- | --- | --- |
| `outbound_detail` | `material_allocation_id`、`production_task_id`、`production_work_order_id`、`production_product_id` | 每条原领料明细对应一笔分配。保存领料时的任务、当时所属工单及当时生产的成品。独立任务的工单为空。物料精确版本、批次和单位沿用单据明细。 |
| `inbound_detail` | `original_issue_detail_id` | 每条实际退料明细指向一条已确认的原领料出库明细，带回该批次。同一领料行可分次退。 |

这些字段都是可空 ID，默认 NULL。出库明细按分配查待领、实领，按任务和工单查领料历史。入库明细按原领料行查待确认和已确认的退料。差额单用原有的 `corrects_transaction_id` 追到最初的实际领料或退料。数量控制由仓库在同一事务内检查。单据详情按领料行保存的任务、工单 ID 只读 `production_task.task_no`、`production_work_order.work_order_no` 展示单号。

## 物料库存汇总读取哪些资料？

[库存余额查询](../infrastructure/queries/stock-queries.ts)按版本合并库存余额和[生产提供的未完成需求汇总](../../production/material-demand/infrastructure/task-material-outstanding.ts)，合并后在数据库内分页。生产查询读取 `production_material_demand` 的 `request_id`、`material_variant_id`、`status` 和 `requested_quantity`，以 `production_material_request` 的 `id`、`task_id` 关联 `production_task` 的 `id` 和 `status`。任务和工单明细另读取任务的 `task_no`、`work_order_id` 以及 `production_work_order` 的 `id`、`work_order_no`。

库存余额查询只读 `material_variants` 的 `id`、`material_id`、`variant_code` 和 `status`，`materials` 的 `id`、`material_code`、`material_name`、`unit`、`category_id` 和 `status`，以及 `item_categories` 的 `id`、`item_kind` 和 `status`。计算口径见[库存缺口](../README.md#库存缺口和可分配库存怎么算)。

[分配候选](../allocation/infrastructure/queries/mysql-material-allocation-queries.ts)通过生产模块公开的正式需求查询取得任务、需求行编号（`production_material_demand.id`）、需求类型（`production_material_request.request_kind`）、精确版本及尚未领取的数量。[生产领退候选](../production-stock/infrastructure/queries/production-stock-queries.ts)另读取 `production_task` 的 `id`、`task_no`、`work_order_id`、`product_id`、`product_code`、`product_name` 及 `production_work_order` 的 `id`、`work_order_no`，供仓管员按任务号、工单号或成品选择单据来源。

## 怎样保证确认和更正后能对上账？

- 入库单使用 `RK`，出库单使用 `CK`，物料和成品的库存批号都使用 `KC`。前缀统一在[业务单号取号器](../../../common/numbering/mysql-business-number.ts)中维护。确认时锁定主单、核对状态与版本，按固定顺序锁定涉及的批次及余额，核对整单出库数量。建批、写流水、更新缓存、确认主单、成功审计和请求去重在同一事务内提交。操作失败时整单回滚。
- 从原明细办理差额单，保留原记录。入库多记用出库冲减，入库少记用入库补记。出库多记用入库冲减，出库少记用出库补记。例如采购实收 60 支、误记 65 支，在原采购入库行发起 5 支冲减，沿用原批次并填写原因。确认后可查到 +65 和 −5 两笔流水。每笔更正都引用最初的流水，用本次单据明细去重。确认时按原流水合计本单所有更正行，在原流水锁内计入此前已确认的差额，防止同单或并发累计冲减超过该原笔的净数量。
- 在事务中按实际 ID 核对主单、明细、批次和产品资料的一致性。除上述唯一性和缓存主键外，首阶段索引针对已用查询，包括按物料版本或成品查批次、按单号查单、按对象类型和主单 ID 分页、按批次查流水、按原流水查历次更正。跨模块引用由负责模块核验。[数据库约定](../../../../../../docs/database-conventions.md)
