# 操作审计数据库

## `operation_log`

每行记录一次已成功的业务操作，由[共用审计写入器](../transactional-audit-writer.ts)在业务事务中追加。供应商创建使用 `supplier.create`，编辑使用 `supplier.update`。变更前后的快照供事后追溯。供应商快照保存当时的 `id`、`supplierName`、`version`、`createdAt` 和 `updatedAt`，日期时间带 `+08:00` 偏移。供应商操作的人员 ID 来自已验证的令牌主体。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 审计记录 ID |
| `actor_id` | `BIGINT UNSIGNED` | 否 | 由写入器提供 | 执行操作的用户 ID。命令行首次初始化管理员、登记演示资料时使用系统操作人 0 |
| `action` | `VARCHAR(64)` | 否 | 由写入器提供 | 操作编码 |
| `target_id` | `BIGINT UNSIGNED` | 否 | 由写入器提供 | 此操作涉及的业务记录 ID |
| `before_data` | `JSON` | 是 | `NULL` | 变更前的业务记录快照，创建时为空 |
| `after_data` | `JSON` | 否 | 由写入器提供 | 变更后的业务记录快照 |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 审计记录写入时的北京时间 |

`id` 是主键。`idx_operation_log_target_action` 支持按业务记录 ID 和操作编码查找。操作编码决定目标记录所属的业务。供应商操作的 `target_id` 对应[采购供应商 ID](../../../modules/procurement/docs/database.md#procurement_supplier)。初始化管理员、修改密码和停用账号时，目标是被操作的用户，见[身份模块表结构](../../../modules/identity/docs/database.md)。角色操作（`identity.role.*`）的目标是角色 ID。工单操作（`work-order.*`）和演示工单的初始化记录均指向[生产工单 ID](../../../modules/production/docs/database.md#1-一张工单计划做什么)。已有日志保留写入时的办理人编号。审计表通过保存当时的目标 ID 和快照独立保留历史，因此这些 ID 无外键。

批量和研发工单的演示初始化分别使用 `work-order.demo.mass-production.initialize` 和 `work-order.demo.research.initialize`，`after_data` 保存初始化时的工单 ID 和单号。物料演示初始化使用 `product.demo.material-category.initialize`、`product.demo.material.initialize` 和 `product.demo.material-variant.initialize`，分别记录分类、基础物料和版本的 ID 和编码。相关命令见[演示数据初始化](../../../../../../packages/database/README.md#怎样加载演示数据)。
