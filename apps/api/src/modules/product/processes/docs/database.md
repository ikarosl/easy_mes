# 工序数据库

## `process_steps` 保存哪些工序资料？

每行是一道标准工序。产品模块写入工序资料，其他业务按工序 ID 建立引用。工序停用后保留原行及其 ID。办理权限和默认 SOP 的开放范围见[标准工序](../README.md)。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 工序 ID，主键 |
| `step_code` | `VARCHAR(100)` | 否 | 建档时提供 | 唯一工序编码，可以编辑 |
| `step_name` | `VARCHAR(100)` | 否 | 建档时提供 | 工序名称，可以重复 |
| `step_type` | `VARCHAR(20)` | 否 | `regular` | `regular` 常规工序，`auxiliary` 辅助工序。按标准工序登记辅助报工的接口使用此分类，工艺路线可选两类工序 |
| `description` | `VARCHAR(255)` | 是 | `NULL` | 工序说明 |
| `default_sop_file_id` | `BIGINT UNSIGNED` | 是 | `NULL` | 当前默认 SOP 的 `attachments.id` |
| `status` | `TINYINT` | 否 | `1` | `1` 启用，`0` 停用，由应用校验 |
| `remark` | `TEXT` | 是 | `NULL` | 工序备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 创建人的 `identity_user.id` |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人的 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 北京时间，创建时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 北京时间，最近修改时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 编辑、启停和默认 SOP 写入的并发校验版本 |

`uk_process_steps_code` 按 `utf8mb4_0900_ai_ci` 比较工序编码。附件和办理人以 ID 关联。更新时先锁定工序并核对版本，写入成功后版本加一。标准工序供其他业务选用时，产品模块在办理事务中加共享锁并核对工序已启用。

默认 SOP 的专用接口暂时关闭。在 [attachment_references](../../../attachment/docs/database.md#attachment_references) 中按 `owner_type = 'product_process_step'`、`owner_id` 为工序 ID 和 `slot = 'default_sop'` 查询。用 `attachment_id` 核对 `process_steps.default_sop_file_id`，按工序 ID 在[操作审计](../../../../common/audit/docs/database.md#operation_log)核对变更。停用工序时保留当前默认 SOP 引用。
