# 物料数据库

产品模块同时创建基础物料及首个版本。两条记录、规格书保留引用和[成功操作审计](../../../../common/audit/docs/database.md#operation_log)在同一事务提交。新增后按各自记录的 `version` 办理变更。版次和操作规则见[物料和版本](../README.md)。

## `materials` 保存哪些共用资料？

每行是一条基础物料。它的名称、分类、单位、获取方式和规格参数供同一基础编码的所有版本共用。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 基础物料 ID，主键 |
| `material_code` | `VARCHAR(100)` | 否 | 建档时提供 | 基础编码，建档后固定 |
| `material_name` | `VARCHAR(200)` | 否 | 建档时提供 | 物料名称，可重名 |
| `category_id` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 直属物料分类的 `item_categories.id` |
| `unit` | `VARCHAR(20)` | 否 | 建档时提供 | 基本单位，建档后固定 |
| `acquire_method` | `VARCHAR(32)` | 否 | 建档时提供 | `self_made` 自制、`outsourced` 委外、`purchased` 外购 |
| `spec_values` | `JSON` | 否 | 建档时由应用写入规格表或 `{"columns":[],"rows":[]}` | `columns` 和 `rows` 分别保存同一基础物料共用的规格参数列与行 |
| `status` | `TINYINT` | 否 | `1` | `1` 启用，`0` 停用，由应用校验 |
| `remark` | `TEXT` | 是 | `NULL` | 基础物料备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 创建人的 `identity_user.id` |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人的 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 物料编辑与启停的并发校验版本 |

`uk_materials_code` 保证基础编码唯一，按 `utf8mb4_0900_ai_ci` 比较。`idx_materials_category` 用于按分类查询。建档和编辑时，应用锁定并核对直属分类的类型和状态。新增版本时，应用锁定并核对基础物料仍启用。分类和办理人以 ID 关联，由应用核对。

## `material_variants` 怎样区分物料版本？

每行是一个完整编码。大小版本、归属和完整编码建档后固定。每个版本独立保存启停状态、备注和规格书关联。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 物料版本 ID，主键 |
| `material_id` | `BIGINT UNSIGNED` | 否 | 建档时写入 | 所属 `materials.id` |
| `major_version` | `INT UNSIGNED` | 否 | 建档时提供 | 大版本，范围 0 至 4,294,967,295 |
| `minor_version` | `INT UNSIGNED` | 否 | 建档时提供 | 小版本，范围同大版本 |
| `variant_code` | `VARCHAR(122)` | 否 | 由应用按基础编码和大小版本生成 | 完整编码，形如 `m721.022.312-1-2` |
| `specification_file_ids` | `JSON` | 是 | `NULL` | 当前规格书附件的 ID 数组，ID 保存为十进制字符串，`NULL` 和空数组均表示无关联 |
| `status` | `TINYINT` | 否 | `1` | `1` 启用，`0` 停用，由应用校验 |
| `remark` | `TEXT` | 是 | `NULL` | 此版本的备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 创建人的 `identity_user.id` |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人的 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 启停版本和保存规格书时的并发校验版本 |

`uk_material_variants_code` 保证完整编码唯一，按 `utf8mb4_0900_ai_ci` 比较。`uk_material_variants_version` 保证同一基础物料的大小版本组合唯一，也用于按基础物料查询版本数量和明细。归属和办理人以 ID 关联，由应用核对。

应用锁定版本行后校验 `version`，并通过[附件模块](../../../attachment/README.md)核验每份规格书的绑定资格。规格书增减与 `material_variant/specification` 保留引用和成功审计一起提交。停用版本保留文件 ID 和引用。

## 库存能读取哪些物料资料？

[库存查询](../../../inventory/infrastructure/queries/stock-queries.ts)可按版本和基础物料 ID 读取完整编码、基础编码、名称和单位，用于汇总、选批及查批次。新批候选检查 material_variants.status、materials.status、materials.category_id 及 item_categories 的 id、item_kind、status，只列启用的版本、基础档案和直属物料分类。确认单据时由产品模块在原事务核对对象。

## 采购到货能读取哪些物料资料？

[采购到货查询](../../../procurement/receipts/infrastructure/queries/mysql-purchase-receipts.ts)按 `material_variants.id`、`material_id` 和 `materials.id` 读取物料名称 `material_name`。筛选可登记的采购行时，可读取 `materials.category_id`、`materials.status` 和 `item_categories` 的 `id`、`item_kind`、`status`。这些查询只读。正式登记时由产品模块在事务内核验所选物料。
