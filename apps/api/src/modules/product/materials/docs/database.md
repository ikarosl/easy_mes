# 物料数据库

## 一条物料怎样关联规格书和业务单据？

产品模块维护 `materials`。一行对应一个完整物料编码。产品 BOM、任务需求、采购行和物料批次都以 `materials.id` 标识具体物料。建档和停用规则见[物料档案](../README.md)。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 物料 ID，主键 |
| `material_code` | `VARCHAR(50)` | 否 | 建档时提供 | 物料编码，建档后固定 |
| `material_name` | `VARCHAR(50)` | 否 | 建档时提供 | 物料名称，可重名 |
| `category_id` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 直属物料分类的 `item_categories.id` |
| `unit` | `VARCHAR(20)` | 否 | 建档时提供 | 基本单位，建档后固定 |
| `acquire_method` | `VARCHAR(32)` | 否 | 建档时提供 | `self_made` 自制、`outsourced` 委外、`purchased` 外购 |
| `spec_values` | `TEXT` | 否 | 未填时由应用写入空字符串 | [物料规格参数](../../README.md#产品和物料的规格参数怎么填)，保留换行和缩进。物料清单按物料 ID 读取当前内容 |
| `specification_file_ids` | `JSON` | 是 | `NULL` | 规格书的附件 ID 数组，ID 以十进制字符串保存 |
| `compatibility_group_id` | `BIGINT UNSIGNED` | 是 | `NULL` | 预留兼容分组。应用不读写，无分组表、索引或外键 |
| `status` | `TINYINT` | 否 | `1` | `1` 启用，`0` 停用，由应用校验 |
| `remark` | `TEXT` | 是 | `NULL` | 物料备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 建档时提供 | 创建人的 `identity_user.id` |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人的 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 物料编辑与启停的并发校验版本 |

`uk_materials_code` 按 `utf8mb4_0900_ai_ci` 比较编码并保证唯一，大小写不同的相同编码不能重复建档。`idx_materials_category` 用于按分类查询。应用在事务中核对直属物料分类及其启用状态。

变更规格书时，按 `material/specification` 和物料 ID 核对[附件引用](../../../attachment/docs/lifecycle.md)。档案、引用和[成功操作审计](../../../../common/audit/docs/database.md#operation_log)在同一事务提交。

## 库存能读取哪些物料资料？

[库存查询](../../../inventory/infrastructure/queries/stock-queries.ts)按物料 ID 读取编码、名称、单位及分类，用于库存汇总、选批和查批次。各物料单独计算库存和缺口。建批和办理单据时，由产品模块在原事务核对所选档案。

[库存分配](../../../inventory/allocation/infrastructure/queries/mysql-material-allocation-queries.ts)按需求行的物料 ID 只读 `materials.id` 和 `material_name`，用于筛选和显示当前名称。物料编码取需求行的 `material_code`。

## 仓库选择采购行时怎样查物料？

[采购行查询](../../../procurement/infrastructure/queries/mysql-purchase-pricing-quotes.ts)在 `procurement/infrastructure/queries/` 中按采购行的 `material_id` 只读关联 `materials.id`，用 `material_name` 筛选和显示当前名称。物料编码取采购行保存的编码。未填物料条件时，统计采购行数无需关联物料表。

## 采购到货能读取哪些物料资料？

[采购到货查询](../../../procurement/receipts/infrastructure/queries/mysql-purchase-receipts.ts)按原采购行的 `material_id` 查询物料及直属分类。采购与到货的选料条件见[采购管理](../../../procurement/README.md)和[采购到货](../../../procurement/receipts/README.md)。
