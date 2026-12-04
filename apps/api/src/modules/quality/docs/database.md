# 怎样追溯来料检验报告？

## `quality_incoming_inspection_report`

一行是一条到货明细的一版完整报告。质量模块追加报告，采购在原事务中核对到货单及到货行有效后提供来源资料。办理规则见[来料质检](../README.md)。字段标为可空时默认 `NULL`。其他字段均必填，除注明外由写入程序提供。业务数量和北京时间遵守[数据库约定](../../../../../../docs/database-conventions.md)。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `id` | `BIGINT UNSIGNED`，自增 | 本版报告的主键，用于精确查看和重印 |
| `report_no` | `VARCHAR(100)` | 本版报告显示编号，由事务分配且唯一 |
| `receipt_line_id` | `BIGINT UNSIGNED` | 来源明细，对应 `procurement_receipt_line.id` |
| `previous_record_id` | `BIGINT UNSIGNED`，可空 | 修订前的报告 ID，指向本表同一来源的原当前版。首版为空 |
| `correction_reason` | `TEXT`，可空 | 修订理由，与原报告 ID 同时填写 |
| `inspection_method` | `VARCHAR(16)` | `full` 为全检，`sampling` 为抽检 |
| `qualified_quantity` | `INT UNSIGNED` | 该版实际检查所得的合格数量 |
| `unqualified_quantity` | `INT UNSIGNED` | 该版实际检查所得的不合格数量 |
| `inspected_at` | `DATETIME(3)` | 填写的实际检验时间 |
| `expires_on` | `DATE`，可空 | 报告填写的有效期 |
| `result_note` | `TEXT`，可空 | 本版报告的备注 |
| `evidence_reference` | `TEXT`，可空 | 检验凭据，后端未使用 |
| `inspection_details` | `JSON` | `columns` 按顺序保存列标识和列名，`rows` 按顺序保存以列标识为键的单元格文本 |
| `header_snapshot` | `JSON` | 保存 `supplierName`、`purchaseNo`、`receiptNo`、`materialName`、`materialCode`、`variantCode` 和 `unit`，用于按该版内容打印 |
| `created_by` | `BIGINT UNSIGNED` | 登记本版的登录用户，对应 `identity_user.id` |
| `created_at` | `DATETIME(3)`，默认 `CURRENT_TIMESTAMP(3)` | 登记本版的北京时间 |

唯一键 `uk_incoming_report_no` 保护报告编号。唯一键 `uk_incoming_report_previous` 限制同一版报告只能接续一次。首版的前驱为空，由采购场景锁定同一到货单及明细后，质量在原事务内确认当前版。索引 `idx_incoming_report_line` 按到货行、登记时间倒序、ID 倒序定位历史和当前版。来源和修订关系由业务事务核对；到货作废后仍能按报告 ID 读取已保存的内容。

迁移 `0020_quality_incoming_reports` 新建空表。撤回时迁移程序检查报告表为空。已有报告时，按[数据库包的迁移说明](../../../../../../packages/database/README.md#怎样执行迁移和降级)处理。
