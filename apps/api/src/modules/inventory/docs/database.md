# 仓库基础怎样保存单据、批次和库存？

物料和成品共用入库、出库主单和明细表。批次档案独立保存，库存数量按[一张流水表和两张余额缓存](#库存流水与余额缓存)记账。采购入库在明细保存实物来源，在批次保存取价方式。

## 一次送来的物料怎样分批？

采购入库每行默认新建批次，选已有批次的条件见[采购入库怎样选批次](../README.md#送货分两次来仓库怎样收)。更正已入账数量时沿用原批次。

其他入库的每行默认新建独立批次。仓管员认定是同一批货时，可选由其他入库创建的可用批次，也可以把同单中同一物料、同单位的几行放进同一个新批次。成品合批时，产品和单位都须一致。保存草稿只记录选择，确认时才取正式批号。其他出库可选已有的可用批次，包括采购批次。同单多行选同一批时，按合计数量检查余额。

新建批次时由产品模块核对档案当前可用于其他入库。选已有批次时沿用批次的对象和单位，对应档案后来停用也可按上述规则办理其他出入库。其他出入库的物料单可有多种物料，成品单可有多种产品，一张单使用一种对象类型。

## 单据、批次和库存流水怎样关联？

以下 ID 和人员引用均为 `BIGINT UNSIGNED`，独立记录的 `id` 为自增主键。数量用基本单位，填单数量为 1 至 99,999,999 的整数。时间用北京时间的 `DATETIME(3)`。下表中的“可空”字段默认 `NULL`，其余字段必填。除明确列出默认值的字段外，值由办理时提供或生成。

### 入库单与出库单

| 表 | 主要字段与取值 | 一行代表什么 |
| --- | --- | --- |
| `inbound_order` | `id`、`inbound_no VARCHAR(100)`、下列主单共用字段 | 一张入库单。入库单号唯一，由物料和成品共用入库号段。 |
| `outbound_order` | `id`、`outbound_no VARCHAR(100)`、下列主单共用字段 | 一张出库单。出库单号唯一，由物料和成品共用出库号段。 |

| 主单共用字段 | 含义 |
| --- | --- |
| `item_kind VARCHAR(24)`、`source_type VARCHAR(30)` | 对象为 `material` 或 `finished_product`。其他出入库用 `other`，物料采购入库用 `purchase`，生产领料与退料分别用 `production_issue`、`production_return`，成品产出入库用 `production_output`，发货出库用 `shipment`。 |
| `status VARCHAR(24)`、`version INT UNSIGNED` | 新单状态为入库待确认 `pending` 或出库待确认 `pending_picking`，可转为 `completed` 或 `cancelled`。版本默认 1，每次保存、确认、取消或更正加一。已确认的发货出库单补关联时也加一。 |
| `reason TEXT`、`remark TEXT`（均可空） | 其他出入库须填办理原因。采购入库、生产领退、产出入库和发货出库原因可空。管理端新建单据时单据备注留空，编辑草稿时保留原值。 |
| `created_by`、`created_at`、`confirmed_by`、`confirmed_at`、`cancelled_by`、`cancelled_at`、`cancel_reason TEXT` | 制单时记录人和时间。确认和取消的字段分别在对应操作时填写，此前可空。 |

### 入库明细与出库明细

| 表 | 专有字段与取值 | 一行代表什么 |
| --- | --- | --- |
| `inbound_detail` | `inbound_id`、`target_mode VARCHAR(16)`、`new_batch_key VARCHAR(100)`（可空）、`batch_id`（新批草稿可空） | 一项入库数量。已有批次选 `existing` 并保存批次 ID，分组值为空。新批选 `new`，每行默认有独立的非空分组值，指定共批才复用同组值，确认时回填批次 ID。分组值区分大小写。 |
| `outbound_detail` | `outbound_id`、`batch_id` | 一项出库数量，保存草稿时就指定从哪个批次出。 |

两表均有 `id`、`line_no INT UNSIGNED`、`material_id` 和 `product_id`（二选一，其余为空）。`quantity INT UNSIGNED` 保存填单数量，确认后保留首次确认值。`effective_quantity INT UNSIGNED` 保存当前有效数量，首次确认时，未移除行取 `quantity`，此后随更正变化，允许 0 至 99,999,999。待确认、已取消以及草稿中已移除的行，此字段均为空。`item_code_snapshot VARCHAR(122)`、`item_name_snapshot VARCHAR(200)` 和 `unit_snapshot VARCHAR(20)` 保留办理时的编码、名称和单位。另存 `is_removed TINYINT`（默认 0）。

两表的 `remark TEXT`（可空）保存该行的「备注」。采购入库、发货出库和其他出入库均可逐行选填。

入库明细的 `purchase_order_line_id` 和 `procurement_receipt_line_id` 分别引用 `procurement_order_line.id` 和 `procurement_receipt_line.id`。采购入库必填采购行，到货行可空。其他入库和生产退料两项均为空。确认后采购行、到货行和批次固定，入库量更正为 0 仍保留原关联。两个来源字段各与明细 ID 建一个索引，用于追溯历次实收。

`received_at DATETIME(3)`（可空）记录采购入库、其他入库每行的实际入库时间，补录时可以早于制单时间。核对系统确认时间看主单的 `confirmed_at`。新批次草稿用 `draft_storage_location TEXT`、`draft_expires_on DATE`、`draft_batch_parameter VARCHAR(50)` 和 `draft_batch_remark TEXT`（均可空）暂存选填资料。同组各行须一致。确认时写入批次档案并清空该组有效行的暂存值。已有批次直接读批次档案。

入库明细的 `(batch_id, id)` 索引用于按批次核对有效入库数量和实物采购来源。

主单 ID 与行号组合唯一。每次草稿可保存 1 至 50 条有效行，移除的行保留原行号。保存、确认、取消和更正均核对所读的主单版本。普通其他出入库和采购入库草稿可编辑。生产领退单的待确认明细已占用可领或可退数量，取消后释放本单额度。确认按有效行记账。更正数量时更新主单版本、明细数量并登记差额流水。保存、移除、更正的经过记入操作日志。

### 批次档案

`item_batch` 每行是一个可反复出入库的批次。批次对象和单位建批后固定，余额随流水变化。

[库存批次](../README.md#怎样查库存批次)按 `batch_code` 查批号，按 `item_code_snapshot` 和当前物料或产品名称查货品。供应商名称只参与物料批次筛选。统计总数时，只有筛选正可用量或正可分配量才合计余额，只有判断可分配量才需要核对物料、分类的启用状态和批次预留。

| 字段 | 含义 |
| --- | --- |
| `id`、`batch_code VARCHAR(100)` | 批次 ID、唯一库存批号。与出入库单号分别取号。 |
| `material_id`、`product_id` | 二选一，其余为空。分别引用 `materials.id`、`products.id`。 |
| `item_code_snapshot VARCHAR(122)`、`unit_snapshot VARCHAR(20)` | 建批时的编码和基本单位。 |
| `supplier_id BIGINT UNSIGNED`（可空） | 物料批次独立保存的供应商 ID。按物料、供应商、批次状态和 ID 建索引。批次列表按 ID 读取采购供应商的当前名称。成品批次留空。 |
| `storage_location TEXT`、`expires_on DATE`、`batch_parameter VARCHAR(50)`、`batch_remark TEXT`（均可空） | 整批共用的库位、有效期至、参数和批次备注。明细备注单独保存在明细行的 `remark`。只存到期日，按[查询当天日期判断是否临期](purchase-inbound-design.md#哪些批次快到期了)。 |
| `manual_unit_price VARCHAR(100)`（可空）、`price_source VARCHAR(16)`（可空） | 手动单价沿用采购报价的非负十进制输入。默认采用 `manual` 手动价或 `purchase` 采购推算价，未选择时留空。采购推算价按[采购取价公式](../../procurement/docs/purchase-receipt-design.md#库存批次的采购单价怎么算)实时计算，批次修改用版本号核对。 |
| `batch_status VARCHAR(24)`、`version INT UNSIGNED`、`created_by`、`created_at` | 初始 `available`，冻结为 `frozen`，停用为 `disabled`。版本默认 1。保留建批人和建批时间。 |

批次的采购行从已确认的采购入库明细取得。按批次 ID 核对[操作日志](../../../common/audit/docs/database.md)。`inventory.batch.details` 记录有效期至、库位、参数和批次备注，`inventory.batch.supplier` 记录供应商，`inventory.batch-pricing.update` 记录手动单价和默认采用方式。每次修改可对照前后值和批次版本。报价、税率和免收费数的更正查[采购单变更记录](../../procurement/README.md#怎样查这张单或某种物料改过什么)。

### 库位名称保存在哪里？

仓库模块在 `inventory_storage_location` 维护物料和成品共用的[库位列表](../README.md#库位在哪里维护)。每行一个库位，无外键。

| 字段（均非空） | 用途 |
| --- | --- |
| `id BIGINT UNSIGNED` | 自增主键。按此 ID 查[操作日志](../../../common/audit/docs/database.md)中的新增（`inventory.storage-location.create`）和修改（`inventory.storage-location.update`）。 |
| `name VARCHAR(100)` | 去掉首尾空白后的库位名称。唯一索引 `uk_inventory_storage_location_name` 覆盖启用和停用的库位，按 `utf8mb4_0900_ai_ci` 比较，不区分大小写和重音。 |
| `enabled TINYINT UNSIGNED` | 默认 1（启用）。0 表示停用，下拉列表只查启用的名称。 |
| `version INT UNSIGNED` | 从 1 开始。修改时核对版本，名称或状态变更后加 1。 |

入库草稿的 `inbound_detail.draft_storage_location` 和批次的 `item_batch.storage_location` 直接保存名称，允许为空。保存和确认入库时不按库位表校验名称。核对已有记录时直接读对应的文字，不能用当前名称反查库位 ID。

### 库存流水与余额缓存

| 表 | 字段与取值 | 主键、查询与核对依据 |
| --- | --- | --- |
| `inventory_transaction` | `id`、`batch_id`、`stock_status VARCHAR(24)`、`quantity_change INT`、`detail_type VARCHAR(24)`、`detail_id`、`posted_by`、`posted_at` | 每笔是一次已确认的数量增减。库存增加为正，减少为负。明细类型取 `inbound_detail`、`outbound_detail` 或 `quantity_correction`，后者的明细 ID 引用更正记录。类型与明细 ID 组合唯一，防止同一行或同一更正重复入账。按批次和流水 ID 查历史，沿明细和更正记录可找回原单。 |
| `inventory_batch_balance` | `batch_id`、`stock_status VARCHAR(24)`、`current_quantity BIGINT` | 前两列作主键，一行是一个批次在一种库存状态下的余额。物料、成品共用。 |
| `inventory_material_balance` | `material_id`、`stock_status VARCHAR(24)`、`batch_status VARCHAR(24)`、`current_quantity BIGINT` | 物料 ID、库存状态、批次状态作主键。物料 ID 对应 `materials.id`。 |

批次流水按批次 ID 和可选的流水 ID 查询。统计总数和按流水 ID 倒序分页时均核对批次。只有「查看成品库存」时，批次须有关联产品。只为当页流水查更正记录、原明细和原单。更正流水与原流水各计一笔。

库存状态区分可用、待检、冻结和不良。采购入库确认后记入可用库存。其他出入库办理可用批次的可用库存。两个余额字段创建时从 0 起累计，确认后不得为负。更正时追加差额流水，保留原记录。

[物料汇总](../README.md#库存缺口和可分配库存怎么算)按物料统计。余额不能为负，任一状态的余额大于零或有未完成需求即计入总数。按物料 ID 定位时只按物料档案和输入条件计数。按编码和 ID 分页后，再查当页物料的直属分类、库存状态和批次状态都为可用的余额以及各批次的预留量。

仓库在同一事务内追加流水并更新对应缓存。物料记账更新两张缓存，成品记账只更新批次余额。核对或重建时按流水汇总数量，物料余额按批次当前状态归类。查不到对应的余额行时，数量按零计。

冻结物料批次时，批次账面数量不变。库存模块在变更状态的同一事务内，将这批数量从物料余额的可用批次移到冻结批次。页面上可用库存和可领用账面量的区别见[库存余额](../README.md#库存历史和当前余额分别查哪里)。

### 数量更正

`inventory_quantity_correction` 每行是一条已入账的更正记录，由库存模块追加。

| 字段 | 类型和含义 |
| --- | --- |
| `id` | 自增主键，由该笔差额流水引用 |
| `original_detail_type`、`original_detail_id` | 类型 `VARCHAR(24)` 和明细 ID，指向原 `inbound_detail` 或 `outbound_detail` |
| `from_quantity`、`to_quantity` | `INT UNSIGNED`，更正前后两个有效数量，均可为零 |
| `reason` | `TEXT`，办理人填写的原因，不能为空 |
| `corrected_by`、`corrected_at` | 办理人 ID 和办理时间 |

按 `(original_detail_type, original_detail_id, id)` 查询同一行的更正次序。原单和原流水通过原明细查回。每次更正更新该行有效数量，入库行的差额流水为新数量减原有效数量，出库行反向计算。原流水与差额流水都留在同一批次。比如采购实收 60 支、首次确认 65 支，更正后的原行仍显示首次确认量 65 支，有效量为 60 支，批次流水显示 +65 和 −5。

## 怎样从成品批次查到产出和追踪卡？

用 `item_batch.id` 查 `inbound_detail.batch_id`，再按 `inbound_id` 查入库单。[产出入库](../README.md#成品怎样按产出入库)在同一事务中生成单据、批次和库存流水。对外只保留已确认单据。同一单的明细共用一个 `new_batch_key` 和批次 ID，每笔产出各占一行。按明细 ID 查 `inventory_transaction` 中对应的入库流水。

[入库明细新增的字段](../../../../../../packages/database/migrations/0041_output_inbound.up.sql) `production_output_id BIGINT UNSIGNED` 可空，默认 NULL。仅产出入库填写，指向[生产产出](../../production/docs/database.md#每笔产出怎样查来源和入库情况)的主键。唯一索引 `uk_inbound_detail_production_output` 保证一笔产出最多对应一行入库明细。生产模块的[产出汇总](../../production/output/infrastructure/queries/mysql-output-read.repository.ts)只读此字段判断是否入库。

[待入库查询和入库单详情](../output-inbound/infrastructure/queries/output-candidates.ts)按生产模块登记的[字段范围](../../production/docs/database.md#每笔产出怎样查来源和入库情况)读取任务号、产出编号对应的 ID、卡号和手动登记备注等资料。确认入库时通过生产模块的[公开接口](../../production/public.ts)锁定产出，再核对版本和已有入库明细。

## 怎样从发货单查出库批次和流水？

库存模块写入[发货单和出库单的关联](../../../../../../packages/database/migrations/0048_finished_product_shipments.up.sql)。按发货单号取得 `finished_product_shipment.id`，用它查 `shipment_outbound.shipment_id`。查到关联时，按 `outbound_id` 核对 `outbound_order.status`。只有已确认的出库单才有[库存流水](#库存流水与余额缓存)。按 `outbound_detail.outbound_id` 找明细，`batch_id` 指向批次。查流水时限定 `detail_type = 'outbound_detail'` 和 `detail_id = outbound_detail.id`。

两表的 ID、时间、可空和默认值沿用[共用约定](#单据批次和库存流水怎样关联)。引用由应用核对，不建外键。制单时由[生产模块](../../production/docs/database.md#发货出库怎样查任务)核对任务。登记、出库及关联的条件见[发货办理说明](shipments.md)。

### `finished_product_shipment` 怎样保存一次发货？

每行是一张发货单。`shipment_no` 唯一，按 `(task_id, id)` 查询同一任务的多次发货。合并寄送可共用快递单号，查关联用发货单 ID。

| 字段与类型 | 含义 |
| --- | --- |
| `id`、`shipment_no VARCHAR(100)` | 自增主键、发货单号 |
| `task_id`、`task_no VARCHAR(100)` | `production_task.id` 及登记时的任务号 |
| `product_id`、`product_code VARCHAR(100)`、`product_name VARCHAR(200)`、`unit VARCHAR(20)` | 登记时任务的产品 ID、编码、名称和基本单位，更正任务产品后保留原值 |
| `quantity INT UNSIGNED`、`shipped_at DATETIME(3)` | 发货数量、实际发货时间 |
| `carrier VARCHAR(100)`、`tracking_no VARCHAR(100)`、`remark TEXT`（均可空） | 快递公司、快递单号和发货备注 |
| `version INT UNSIGNED` | 默认 1，编辑、关联或随草稿取消解除关联时递增 |
| `created_by`、`updated_by`、`created_at`、`updated_at` | 登记人、最近更新人和对应时间，两个时间默认 `CURRENT_TIMESTAMP(3)` |

### `shipment_outbound` 怎样防止重复关联？

每张发货出库单在保存草稿时写入一行，未关联也可按 `(task_id, outbound_id)` 查到。主键和唯一索引共同限制两张单一一对应。取消草稿保留出库单和任务，清空关联的三个字段。查询待关联的出库单要排除已取消的单据。

| 字段与类型 | 含义 |
| --- | --- |
| `outbound_id` | 主键，引用 `outbound_order.id`，业务类型为发货出库 |
| `task_id`、`task_no VARCHAR(100)`、`product_id` | 制单时的任务 ID、任务号和产品 ID。批次和单位查出库明细 |
| `shipment_id`（可空） | 唯一索引，引用 `finished_product_shipment.id` |
| `linked_by`、`linked_at`（均可空） | 关联人 ID 和关联时间 |

核对[操作日志](../../../common/audit/docs/database.md#operation_log)时，按发货单 ID 查 `inventory.shipment.create`、`inventory.shipment.update`、`inventory.shipment.link`、`inventory.shipment.unlink`。草稿取消前关联过哪张出库单，可查解除关联日志的 `before_data.outboundId`。按出库单 ID 查 `inventory.shipment_outbound.create`、`inventory.shipment_outbound.update`、`inventory.shipment_outbound.confirm`、`inventory.shipment_outbound.cancel`。核对草稿改过哪些批次和数量时，对照更新日志的 `before_data` 与 `after_data`。

## 哪条需求占用了哪批料？

`inventory_material_allocation` 的每行是一次分配。一个需求可分到多批，同一批也可分给多个需求。仓库按需求行和批次分别查占用，因此分别以 `(demand_id, id)`、`(batch_id, id)` 建索引。

| 字段 | 类型和默认值 | 用途 |
| --- | --- | --- |
| `id`、`demand_id`、`batch_id` | ID，必填 | 自增主键、正式任务需求行、实际库存批次 |
| `allocated_quantity` | INT UNSIGNED，必填 | 本笔分配的原数量，也是首次确认领料的数量。实领数量以关联领料行的有效数量为准。 |
| `status` | VARCHAR(16)，必填，默认 `allocated` | `allocated` 整笔占料，`issued` 已确认领料，`released` 已整笔释放。后两种状态均结束本笔占料。 |
| `created_by`、`created_at` | ID、DATETIME(3)，必填，时间默认当前时间 | 谁在何时确认分配 |
| `released_by`、`released_at` | ID、DATETIME(3)，可空，默认 NULL | 释放时写入办理人和时间，原因选填，保存在操作日志 |
| `version` | INT UNSIGNED，默认 1 | 整笔释放或确认领料时递增 |

待确认领料沿 `outbound_detail.material_allocation_id` 查对应主单，期间分配保持 `allocated`。同一时刻一笔分配最多关联一张待确认或已确认的领料单。取消单保留原明细，原分配可以重新制单。确认后在同一事务中记库存流水、更新余额和分配状态。原领料数量更正为零或实物全退后仍可追查原单，分配保持 `issued`。

## 怎样从退料追到当时领用的任务和批次？

生产领料用 `outbound_order.source_type = 'production_issue'`，生产退料用 `inbound_order.source_type = 'production_return'`。领退单允许主单原因留空，数量更正原因记在对应的更正记录。

| 表 | 新增字段 | 为什么要保存 |
| --- | --- | --- |
| `outbound_detail` | `material_allocation_id`、`production_task_id`、`production_work_order_id`、`production_product_id` | 每条原领料明细对应一笔分配。保存领料时的任务、当时所属工单及当时生产的产品。独立任务的工单为空。物料、批次和单位沿用单据明细。 |
| `inbound_detail` | `original_issue_detail_id` | 每条实际退料明细指向一条已确认的原领料出库明细，带回该批次。同一领料行可分次退。 |

这些字段都是可空 ID，默认 NULL。出库明细按分配查待领、实领，按任务和工单查领料历史。入库明细按原领料行查待确认和已确认的退料。查询待确认占用取填单数量，已确认的领退按有效数量累计。数量控制由仓库在同一事务内检查。单据详情按领料行保存的任务、工单 ID 只读 `production_task.task_no`、`production_work_order.work_order_no` 展示单号。

## 物料库存汇总读取哪些资料？

[库存余额查询](../infrastructure/queries/stock-queries.ts)按物料 ID 合并库存余额和[生产提供的未完成需求汇总](../../production/material-demand/infrastructure/task-material-outstanding.ts)，合并后在数据库内分页。生产查询读取 `production_material_demand` 的 `request_id`、`material_id`、`status` 和 `requested_quantity`，以 `production_material_request` 的 `id`、`task_id` 关联 `production_task` 的 `id` 和 `status`。任务和工单明细另读取任务的 `task_no`、`work_order_id` 以及 `production_work_order` 的 `id`、`work_order_no`。

库存余额查询只读 `materials` 的 `id`、`material_code`、`material_name`、`unit`、`category_id` 和 `status`，以及 `item_categories` 的 `id`、`item_kind` 和 `status`。计算口径见[库存缺口](../README.md#库存缺口和可分配库存怎么算)。

[分配候选](../allocation/infrastructure/queries/mysql-material-allocation-queries.ts)通过生产模块公开的正式需求查询取得任务、需求行编号（`production_material_demand.id`）、需求类型（`production_material_request.request_kind`）、物料 ID、物料编码及尚未领取的数量。任务号和工单号分别按[生产模块提供的字段](../../production/docs/database.md#2-独立任务的产品和路线存在哪里)筛选。物料条件匹配需求行的 `material_code` 或当前 `materials.material_name`。

按批号查[库存分配](material-issues.md)时，尚未领齐的有效需求按 `item_batch.material_id` 匹配。已关闭或领齐的需求须有指向该批次的 `inventory_material_allocation.batch_id`，分配记录也只列实际分配的批次。关联领料单和已领量按本页分配 ID 批量核对。

任务总数按任务 ID 去重。勾选「仅看待分配」时，从每笔有效需求的未领量中扣除仍为 `allocated` 的预留量。至少一笔仍有余量的任务才计入总数。

[生产领退候选](../production-stock/infrastructure/queries/production-stock-queries.ts)另读取 `production_task` 的 `id`、`task_no`、`work_order_id`、`product_id`、`product_code`、`product_name` 及 `production_work_order` 的 `id`、`work_order_no`，供仓管员按任务号、工单号或产品选择单据来源。统计任务时仅按工单号筛选才关联工单。可领分配排除待确认领料单占用的记录。可退明细按原领料行汇总未移除的退料记录，已确认取 `effective_quantity`，待确认取 `quantity`，已取消不占用。

## 怎样保证确认和更正后能对上账？

- 入库单使用 `RK`，出库单使用 `CK`，发货单使用 `FH`，物料和成品的库存批号都使用 `KC`。前缀统一在[业务单号取号器](../../../common/numbering/mysql-business-number.ts)中维护。确认时锁定主单、核对状态与版本，按固定顺序锁定涉及的批次及余额，核对整单出库数量。建批、写流水、更新缓存、确认主单、成功审计和请求去重在同一事务内提交。操作失败时整单回滚。
- 更正时锁定原主单和原明细，核对提交时看到的主单版本与有效数量。扣减核对批次余额和生产预留。领退更正同时核对原分配、已退和待确认退料。更正记录、差额流水、有效数量和主单版本更新、缓存、成功审计与去重结果同一事务提交。重复请求返回原更正记录 ID。
- 在事务中按实际 ID 核对主单、明细、批次和产品资料的一致性。按物料或成品查批次、按完整单号查单、按对象类型和主单 ID 分页、按批次查流水、按原明细查更正记录均有对应索引。[查单](../README.md#怎样查出入库单和办理待确认的单据)时，单号和库存批号的前缀可利用编号索引，任意位置的片段需要逐条匹配候选记录。跨模块引用由负责模块核验。[数据库约定](../../../../../../docs/database-conventions.md)
