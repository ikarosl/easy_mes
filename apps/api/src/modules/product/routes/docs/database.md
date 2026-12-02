# 工艺路线数据库

产品模块写入路线和路线工序。变更已有路线时锁定路线行，核对状态和 `version`。工序、路线与[附件引用](../../../attachment/README.md#业务模块怎样使用附件)的变更和[成功操作审计](../../../../common/audit/docs/database.md#operation_log)同一事务提交。时间按北京时间保存。办理规则见[工艺路线](../README.md)。

## `process_routes` 怎样识别一条路线？

每行是一条工艺路线档案，包括业务资料、当前状态和办理人。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 工艺路线 ID，主键 |
| `route_code` | `VARCHAR(64)` | 否 | 建档时提供 | 路线编码，草稿可以编辑 |
| `route_name` | `VARCHAR(128)` | 否 | 建档时提供 | 路线名称，可重名 |
| `version_no` | `VARCHAR(64)` | 是 | `NULL` | 数据库预留列 |
| `status` | `VARCHAR(20)` | 否 | `draft` | `draft` 草稿、`enabled` 启用、`disabled` 停用、`archived` 归档 |
| `remark` | `VARCHAR(255)` | 是 | `NULL` | 路线备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 创建人的 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 建档时间 |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人的 `identity_user.id` |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `is_deleted` | `TINYINT` | 否 | `0` | `1` 表示已软删除 |
| `deleted_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 删除人的 `identity_user.id` |
| `deleted_at` | `DATETIME(3)` | 是 | `NULL` | 删除时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 防止并发覆盖，成功修改路线或工序时加一 |

`uk_process_routes_code` 保证路线编码唯一，按 `utf8mb4_0900_ai_ci` 比较，包含已软删除记录。办理人以 ID 关联。状态、删除和并发版本由应用校验。

## `process_route_steps` 保存哪些快照？

每行是某条路线中一个顺序位置上的工序和当时使用的 SOP。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 路线工序 ID，主键 |
| `route_id` | `BIGINT UNSIGNED` | 否 | 配置时提供 | 所属 `process_routes.id` |
| `process_step_id` | `BIGINT UNSIGNED` | 否 | 配置时提供 | 引用 `process_steps.id` |
| `step_order` | `INT UNSIGNED` | 否 | 配置时提供 | 工序顺序，从 1 开始 |
| `step_code_snapshot` | `VARCHAR(100)` | 否 | 保存时复制 | 标准工序编码 |
| `step_name_snapshot` | `VARCHAR(100)` | 否 | 保存时复制 | 标准工序名称 |
| `description_snapshot` | `VARCHAR(255)` | 是 | `NULL` | 标准工序说明 |
| `sop_file_id` | `BIGINT UNSIGNED` | 是 | `NULL` | 使用的 SOP 的 `attachments.id` |
| `sop_file_name_snapshot` | `VARCHAR(255)` | 是 | `NULL` | SOP 文件名 |
| `sop_object_key_snapshot` | `VARCHAR(500)` | 是 | `NULL` | SOP 的对象存储键 |
| `sop_version_no_snapshot` | `VARCHAR(64)` | 是 | `NULL` | SOP 文件的版本 |
| `status` | `TINYINT` | 否 | `1` | `1` 启用、`0` 停用 |
| `remark` | `VARCHAR(255)` | 是 | `NULL` | 此路线工序的备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 创建人的 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时间 |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人的 `identity_user.id` |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `is_deleted` | `TINYINT` | 否 | `0` | `1` 表示已从草稿移除或所属草稿已删除 |
| `deleted_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 删除人的 `identity_user.id` |
| `deleted_at` | `DATETIME(3)` | 是 | `NULL` | 删除时间 |

`uk_process_route_steps_order` 保证同一路线内顺序唯一，也用于按路线查询工序。草稿重新使用原顺序位置时复用该行的 ID。应用校验路线、标准工序与附件引用，记录之间以 ID 关联。

有 SOP 时同时保存三项文件快照，无 SOP 时三项均为空。`product_route_step/sop` 引用保留路线工序使用的文件。移除草稿工序时一起移除引用。停用和归档后的路线保留步骤中的文件引用，供历史资料查看。
