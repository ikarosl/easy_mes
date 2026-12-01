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
