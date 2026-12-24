# 采购数据库

## `procurement_supplier`

每行记录一条供应商资料，由采购模块创建和修改。更名时保留原 ID，更新时同时匹配 ID 和用户载入的版本号，成功后将版本号加一。创建和更名与对应的[成功操作审计](../../../common/audit/docs/database.md#operation_log)使用同一个事务。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 供应商 ID |
| `supplier_name` | `VARCHAR(100)` | 否 | 由创建操作提供 | 供应商名称。录入时去掉首尾空白 |
| `version` | `INT UNSIGNED` | 否 | `1` | 防止多人编辑覆盖的版本号 |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时的北京时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，由数据库在修改时刷新 | 最近修改时的北京时间 |

`id` 是主键，也用于按 ID 查找和更新。唯一索引 `uk_procurement_supplier_name` 禁止同名供应商，名称按 `utf8mb4_0900_ai_ci` 比较，大小写和重音差异计为同名。数据库约束要求名称去除首尾普通空格后非空、版本号大于零。目前该表没有外键。

[库存批次查询](../../inventory/infrastructure/queries/stock-queries.ts)只读 `procurement_supplier` 的 `id` 和 `supplier_name`，供库存页按批次的供应商 ID 显示、搜索当前名称。

## 怎样从采购行查制单时的任务需求？

按 `procurement_order.task_id` 查[同一个生产任务的采购单](../README.md#怎样核对采购单和生产任务)，使用索引 `idx_procurement_order_task (task_id, id)`。独立备料采购单的任务 ID 和任务号都为空。

采购模块生成草稿时，在 `procurement_order_demand` 中按采购行保存每笔需求的来源。以下字段均为 `BIGINT UNSIGNED`，必填，无默认值。

| 字段 | 含义 |
| --- | --- |
| purchase_order_id | 采购单 ID，对应 procurement_order.id |
| material_id | 物料 ID。与采购单 ID 一起定位 procurement_order_line 中的唯一一行 |
| demand_id | 制单时引用的任务需求 ID，对应 production_material_demand.id |
| outstanding_quantity | 该笔需求制单时的未完成数量 |

主键为 `(purchase_order_id, material_id, demand_id)`。按需求行反查采购单用 `idx_procurement_demand_order (demand_id, purchase_order_id)`。分给多家供应商时，各单记录相同的需求来源。向每家采购的数量查采购行，不能把各单的未完成数量相加。

编辑草稿移除物料时，同步移除这行的需求关联。要查最初的来源，用采购单 ID 匹配[操作日志](../../../common/audit/docs/database.md)中 `action = 'purchase-order.create'` 的 `target_id`，在 `after_data.demandSources` 中按 `materialId` 核对。编辑草稿不会改写创建记录。

[采购需求查询](../infrastructure/queries/mysql-purchase-demands.ts)通过生产模块的公开查询按[任务号或产品型号](../../production/docs/database.md#2-独立任务的产品和路线存在哪里)查有未完成需求的任务。选定任务后按物料分页，再通过库存模块查询本页物料的可用库存和入库量。只读 `materials.id/material_code/material_name/unit/status/category_id` 和 `item_categories.id/item_kind/status`，用于按编码汇总和判断资料是否启用。保存草稿时由产品模块再次核对资料。

## 一张采购单向哪家供应商采购？

`procurement_order` 每行是一张单，由采购模块写入。采购编号以 CG 开头，创建时按北京时间从[每日序号](../../../common/numbering/docs/database.md)取号。`purchase_no` 永久唯一。`(supplier_id,id)` 用于按供应商查询历史采购单。

[筛选采购单](../README.md#怎样筛选采购单)时，采购单号查 `purchase_no`，生产任务号查 `task_no_snapshot`，从任务跳转查 `task_id`。供应商名称按 `supplier_id` 关联 `procurement_supplier` 查当前名称。按需求 ID 查询时，核对 `procurement_order_demand` 中是否存在该单的需求来源，同一张采购单只计一次。

| 字段 | 类型 | 空值及默认 | 含义 |
| --- | --- | --- | --- |
| id | BIGINT UNSIGNED | 自增主键 | 采购单 ID |
| purchase_no | VARCHAR(100) | 必填 | 单据号 |
| supplier_id | BIGINT UNSIGNED | 必填 | 现有供应商 ID，下单后固定 |
| task_id | BIGINT UNSIGNED | 可空，默认 NULL | 制单时选择的生产任务 ID，对应 production_task.id |
| task_no_snapshot | VARCHAR(50) | 可空，默认 NULL | 制单时的生产任务号 |
| status | VARCHAR(24) | 默认 draft | draft 草稿、ordered 已下单、completed 已结束、cancelled 已取消 |
| remark | TEXT | 可空 | 整单说明 |
| created_by / created_at | BIGINT UNSIGNED / DATETIME(3) | 办理人必填，时间默认数据库当前时刻 | 创建人和建单时间 |
| ordered_by / ordered_at | BIGINT UNSIGNED / DATETIME(3) | 默认 NULL | 正式下单时填写，取消或结束后仍保留下单事实 |
| version | INT UNSIGNED | 默认 1 | 多人编辑和状态办理的版本 |

## 每种物料订多少，按什么价格计算？

`procurement_order_line` 每行保存一种物料的采购约定。同一采购单内，行号和物料 ID 各自唯一。采购依据及引用由写入事务核验，行状态和主单同步更新。

| 字段 | 类型 | 空值及默认 | 含义 |
| --- | --- | --- | --- |
| id / purchase_order_id | BIGINT UNSIGNED | 自增主键 / 必填 | 明细及所属采购单 |
| line_no | INT UNSIGNED | 必填 | 单内顺序 |
| material_id | BIGINT UNSIGNED | 必填 | 物料的 `materials.id` |
| material_code_snapshot / unit_snapshot | VARCHAR(50) / VARCHAR(20) | 必填 | 物料编码和单位，下单后固定 |
| planned_quantity | INT UNSIGNED | 必填 | 计划量，下单后固定 |
| gift_quantity | BIGINT UNSIGNED | 默认 0 | 已确认的累计免收费件数，含赠送和免费补发 |
| pricing_status | VARCHAR(24) | 默认 standard | 保留列，业务停用 |
| pricing_note | TEXT | 可空 | 登记免收费时填写的备注 |
| tax_exclusive_amount | VARCHAR(100) | 可空 | 无税单价，空值表示尚未报价 |
| tax_inclusive_amount | VARCHAR(100) | 可空 | 当前业务未使用 |
| tax_rate_percent | DECIMAL(7,4) | 默认 13 | 行税率百分数 |
| total_amount / total_amount_source | VARCHAR(128) / VARCHAR(16) | 各自可空 | 当前业务未使用。计划含税总额按计划量、无税单价和税率推算 |
| status | VARCHAR(24) | 默认 draft | draft 草稿、open 进行中、closed 已结束、cancelled 已取消 |
| origin_order_line_id | BIGINT UNSIGNED | 可空 | 当前业务未使用 |
| version | INT UNSIGNED | 默认 1 | 本行计价和状态变更的并发校验版本 |

采购行的免收费数由采购员确认，按整行累计计价。计划价款和按已确认入库明细的有效数量推算的货款分别展示。金额更正原因、免收费备注及变更前后值保存在[操作日志](../../../common/audit/docs/database.md)。
