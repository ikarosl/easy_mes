# 到货数据库

到货记录由采购模块写入。登记在采购主单和所选采购行锁内核对版本。整单作废、追加事项和来料报告保存都先锁对应到货主单，再锁需要办理的到货行。操作成功审计和[请求去重](../../../../common/idempotency/docs/database.md)与核心写入一起提交。查阅和办理见[到货管理](../README.md)。

## `procurement_receipt`

每行是一次交接，归属一张采购单。作废时填写原因、人员和时间，主单版本加一。作废记录与有效记录都计入采购历史。取消采购时依此判断是否曾登记到货。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 到货单 ID |
| `receipt_no` | `VARCHAR(100)` | 否 | 在登记事务内分配 | 到货单号 |
| `purchase_order_id` | `BIGINT UNSIGNED` | 否 | 由登记提供 | 对应的 `procurement_order.id` |
| `received_at` | `DATETIME(3)` | 否 | 由登记提供 | 实际交接的北京时间 |
| `handover_evidence` | `TEXT` | 是 | `NULL` | 交接凭据说明 |
| `remark` | `TEXT` | 是 | `NULL` | 到货备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 由登记提供 | 登记账号 ID |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 登记的北京时间 |
| `is_voided` | `TINYINT` | 否 | `0` | `0` 为有效，`1` 为作废 |
| `void_reason` | `TEXT` | 是 | `NULL` | 整单作废原因 |
| `voided_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 作废账号 ID |
| `voided_at` | `DATETIME(3)` | 是 | `NULL` | 作废的北京时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 作废时核对的主单版本 |

`id` 是主键。`uk_procurement_receipt_no` 保证单号唯一。`idx_procurement_receipt_order` 按采购单定位历次到货及判断登记历史。

## `procurement_receipt_line`

每行是一张到货单中一条采购行的本次到货数量。登记后数量固定。作废时核对全单明细版本并将各行版本加一。采购行累计到货只合计有效主单的 `received_quantity`。每条到货明细按自己的 ID 汇总已确认采购入库行的当前有效数量，包括分批入库和数量更正。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 到货明细 ID，事项和来料报告按该 ID 归属 |
| `receipt_id` | `BIGINT UNSIGNED` | 否 | 由登记提供 | 对应的 `procurement_receipt.id` |
| `line_no` | `INT UNSIGNED` | 否 | 由登记提供 | 在本张到货单中的行号 |
| `purchase_order_line_id` | `BIGINT UNSIGNED` | 否 | 由登记提供 | 对应的 `procurement_order_line.id` |
| `received_quantity` | `INT UNSIGNED` | 否 | 由登记提供 | 本次到货件数，按采购行基本计量单位记录 |
| `version` | `INT UNSIGNED` | 否 | `1` | 整单作废时核对的明细版本 |

`id` 是主键。`uk_procurement_receipt_line_no` 保证同单行号唯一，`uk_procurement_receipt_order_line` 保证同单采购行唯一。`idx_receipt_line_purchase` 支持按采购行找到关联到货明细。

## `procurement_receipt_handling`

每行是某次到货明细的一条事项。有效到货行可追加。到货作废后可查已有事项。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 事项 ID |
| `receipt_line_id` | `BIGINT UNSIGNED` | 否 | 由办理人选择 | 对应的 `procurement_receipt_line.id` |
| `note` | `TEXT` | 否 | 由办理人填写 | 联系经过或商定处理办法 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 由追加操作提供 | 登记账号 ID |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 登记的北京时间 |

`id` 是主键。`idx_receipt_handling_line` 用于按到货行、登记时间和 ID 倒序查事项。

## 到货查询怎样读取物料？

到货行通过 `purchase_order_line_id` 关联采购行，沿用下单时保存的物料编码和单位。展示物料名称及筛选候选所需的字段，见[采购到货能读取哪些物料资料](../../../product/materials/docs/database.md#采购到货能读取哪些物料资料)。
