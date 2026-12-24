# 附件数据库设计

附件模块负责写入本页的两张表。表使用 InnoDB 和 `utf8mb4_0900_ai_ci`。创建和撤回由[附件迁移](../../../../../../packages/database/migrations/0010_attachments.up.sql)和[数据库迁移命令](../../../../../../packages/database/README.md#怎样执行迁移和降级)办理。两张表都为空时才能撤回建表。

## `attachments`

一行记录一次成功登记的上传及相应对象位置。实际文件存放在 S3 兼容存储中。移入回收站和清理时更新本行，清理完成后保留文件身份及历史元数据。成功办理的变更和持久化的清理失败结果通过[操作审计](../../../common/audit/docs/database.md#operation_log)同事务记录。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 附件 ID |
| `file_name` | `VARCHAR(255)` | 否 | 上传时填写 | 显示文件名 |
| `original_name` | `VARCHAR(255)` | 否 | 上传时填写 | 上传文件的原名 |
| `storage_provider` | `VARCHAR(32)` | 否 | 上传时设为 `s3` | 对象存储类型 |
| `bucket` | `VARCHAR(128)` | 否 | 上传时填写 | 对象所在的存储桶 |
| `object_key` | `VARCHAR(500)` | 否 | 上传时生成 | 桶内对象键 |
| `mime_type` | `VARCHAR(128)` | 否 | 上传时填写 | 文件的 MIME 类型 |
| `size_bytes` | `BIGINT UNSIGNED` | 否 | 上传时填写 | 文件字节数 |
| `checksum_sha256` | `CHAR(64)` | 否 | 根据上传内容计算 | SHA-256 摘要的十六进制文本 |
| `file_type` | `VARCHAR(64)` | 否 | 上传时填写 | `sop` 为工序 SOP，`specification` 为规格书 |
| `version_no` | `VARCHAR(64)` | 是 | `NULL` | SOP 的业务版本号，规格书为空 |
| `status` | `TINYINT` | 否 | `1` | `1` 表示启用，`0` 表示停用 |
| `remark` | `VARCHAR(255)` | 是 | `NULL` | 文件备注 |
| `version` | `INT UNSIGNED` | 否 | `0` | 生命周期版本。每次状态变化加一，开始清理时的版本用于核对该次结果 |
| `cleanup_status` | `VARCHAR(16)` | 否 | `retained` | 物理清理状态，取值见[回收与清理](lifecycle.md#怎样回收和清理附件) |
| `cleanup_started_at` | `DATETIME(3)` | 是 | `NULL` | 最近一次开始清理的北京时间 |
| `cleanup_completed_at` | `DATETIME(3)` | 是 | `NULL` | 物理清理完成的北京时间 |
| `cleanup_error_code` | `VARCHAR(64)` | 是 | `NULL` | 失败原因的安全编码。取值为 `STORAGE_UNAVAILABLE` 或 `VERSIONED_BUCKET_UNSUPPORTED` |
| `created_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 上传人 ID |
| `updated_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 最后办理人 ID |
| `deleted_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 移入回收站的办理人 ID |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 元数据首次登记的北京时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，更新时自动写入 | 元数据最近修改的北京时间 |
| `is_deleted` | `TINYINT` | 否 | `0` | `1` 表示已移入回收站 |
| `deleted_at` | `DATETIME(3)` | 是 | `NULL` | 移入回收站的北京时间 |

`id` 是主键。唯一索引 `uk_attachments_object` 锁定 `storage_provider`、`bucket`、`object_key` 的组合，每个对象只可登记一次。`idx_attachments_lifecycle` 按 `is_deleted`、`cleanup_status`、`id` 支持生命周期筛选。`idx_attachments_type` 按 `file_type`、`id` 支持用途查询。

[附件管理](../README.md#怎样查找和处理附件)与[产品技术文件](../../product/docs/technical-files.md)的 `fileName` 查 `file_name` 或 `original_name`，`versionNo` 只查 `version_no`。两项同时填写时，须由同一条附件记录满足。回收或清理时核对的 `version` 不参与版本号筛选。

操作者 ID 对应[身份模块](../../identity/docs/database.md#1-identity_user哪些人可以登录)。附件写入时使用已校验请求的操作者 ID。附件模块按用途和版本校验上传，按版本、清理状态和当前引用校验生命周期操作。字段组合与操作者关系由应用保证。

## `attachment_references`

一行记录哪个业务对象在哪个用途中仍需保留某附件。替换当前引用时，删除不再使用的关联，保留未变化的登记数据。引用变更和对应的操作审计与业务保存同事务提交。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `attachment_id` | `BIGINT UNSIGNED` | 否 | 由业务操作提供 | `attachments.id` 中的被保留附件 |
| `owner_type` | `VARCHAR(64)` | 否 | 由业务操作提供 | 业务对象类型 |
| `owner_id` | `BIGINT UNSIGNED` | 否 | 由业务操作提供 | 业务记录在所属模块中的 ID |
| `slot` | `VARCHAR(64)` | 否 | 由业务操作提供 | 附件在该对象中的用途 |
| `created_by` | `BIGINT UNSIGNED` | 是 | `NULL` | 引用登记人 ID，对应[身份模块](../../identity/docs/database.md#1-identity_user哪些人可以登录) |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 引用登记的北京时间 |

主键依次为 `owner_type`、`owner_id`、`slot`、`attachment_id`。同一个业务对象可以为某用途保留多个附件，每个附件只登记一次。`idx_attachment_references_file` 按 `attachment_id` 支持查引用及校验是否还有引用。

按引用情况筛选时，按 `attachment_id` 检查是否存在引用。同一附件有多条引用时，列表和总数仍只计一份附件。展示引用数时，只按当前页附件 ID 分组统计。

业务模块在事务中校验记录和办理资格。附件模块按[引用规则](lifecycle.md#怎样保留业务引用)校验用途和附件资格，锁定相关附件行后写入引用。由于同一 `owner_id` 列指向不同业务表，对象的存在性由所属模块校验，表间使用 ID 关联。
