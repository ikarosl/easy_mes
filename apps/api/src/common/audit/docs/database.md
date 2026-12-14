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

`id` 是主键。`idx_operation_log_target_action` 支持按 `target_id` 和 `action` 查找。不同表可能有相同的记录 ID，查询一张单的历史时，须同时限定该单的 ID 和属于该类单据的操作编码。

[生产模块的历史查询](../../../modules/production/infrastructure/queries/mysql-production-history.repository.ts)读取本表的 `id`、`actor_id`、`action`、`target_id`、`before_data`、`after_data` 和 `created_at`。单据历史按[共用操作编码](../../../../../../packages/contracts/src/production.ts)限定查询范围。写入这些操作时，须保证单据查看者可以看到快照中的所有字段。

单件刻码的绑定、改号和解绑以绑定 ID 为目标，保留每次使用的号码和办理人。报废更正以原随盘异常 ID 为目标，操作编码为 `production.tracking.abnormality.correct_scrap`。快照字段的含义见[一次报废包括哪些实物码](../../../modules/production/docs/database.md#一次报废包括哪些实物码)。

[追踪卡作废资格查询](../../../modules/production/tracking/core/infrastructure/queries/mysql-tracking-card-void-query.ts)按卡 ID（`target_id`）和单盘建卡操作编码（`action`）读取 `after_data.firstStepId`，用来识别建卡时自动登记的首站。可作废的情况见[追踪卡作废条件](../../../modules/production/docs/tracking.md#哪些误建的追踪卡可以作废)。

[报工操作员更正历史](../../../modules/production/tracking/core/infrastructure/queries/mysql-tracking-operator-corrections-query.ts)以本站作业 ID 为 `target_id`，按 `production.tracking.visit.correct_operator` 查日志。从 `before_data` 和 `after_data` 读取原操作员和新操作员，从 `after_data` 读取办理组长和原因。登录账号和时间取 `actor_id` 与 `created_at`，按时间和日志 `id` 分页。

[批次资料](../../../modules/inventory/docs/database.md#批次档案)的操作日志以库存批次 ID 为目标。查入库行历史时，以入库行 ID 为目标的 `inventory.inbound.purchase_source` 记录可用于核对曾变更的采购行、到货行和原因。[已确认入库行](../../../modules/inventory/docs/purchase-inbound-design.md#选哪种入库确认后还能改什么)不再提供修改来源的操作。

[采购单历史查询](../../../modules/procurement/infrastructure/queries/mysql-purchase-order-history.ts)读取上文列出的七个日志字段，以采购主单 ID 为目标。行操作和主单操作都从同一组采购日志读取。查询一行时，在单内按物料版本匹配变更前后的业务字段，草稿编辑重建行 ID 也能查到该版本的变更。

供应商操作的目标是[采购供应商 ID](../../../modules/procurement/docs/database.md#procurement_supplier)。初始化管理员、修改密码和停用账号时，目标是被操作的用户，见[身份模块表结构](../../../modules/identity/docs/database.md)。角色操作（`identity.role.*`）的目标是角色 ID。工单操作（`work-order.*`）的目标是工单 ID。任务操作（`production-task.*`）及任务演示初始化（`production.task.demo.initialize`）的目标是任务 ID。工单与任务的对应关系见[生产表结构](../../../modules/production/docs/database.md)。已有日志保留写入时的办理人编号。审计表通过保存当时的目标 ID 和快照独立保留历史，因此这些 ID 无外键。

批量和研发工单的演示初始化分别使用 `work-order.demo.mass-production.initialize` 和 `work-order.demo.research.initialize`，`after_data` 保存初始化时的工单 ID 和单号。物料演示初始化使用 `product.demo.material-category.initialize`、`product.demo.material.initialize` 和 `product.demo.material-variant.initialize`，分别记录分类、基础物料和版本的 ID 和编码。相关命令见[演示数据初始化](../../../../../../packages/database/README.md#怎样加载演示数据)。
