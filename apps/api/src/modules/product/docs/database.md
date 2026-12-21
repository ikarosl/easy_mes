# 产品资料数据库

本页说明分类和产品。其他表见[物料和版本](../materials/docs/database.md)、[标准工序](../processes/docs/database.md)和[工艺路线](../routes/docs/database.md)。新增、编辑和启停与对应的[成功操作审计](../../../common/audit/docs/database.md#operation_log)同事务提交。编辑和启停按 ID 和提交的版本更新，写入成功时版本加一。时间按北京时间保存。

## `item_categories` 怎样区分产品和物料分类？

每行是一条分类资料。产品和物料通过分类 ID 归类，可按该 ID 查询分类当前的名称和编码。停用保留原行及其 ID。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 分类 ID，主键 |
| `parent_id` | `BIGINT UNSIGNED` | 是 | `NULL` | 上一级分类的 `id`，顶级分类为空 |
| `category_code` | `VARCHAR(64)` | 否 | 创建时提供 | 分类编码，允许编辑 |
| `category_name` | `VARCHAR(100)` | 否 | 创建时提供 | 分类名称 |
| `item_kind` | `VARCHAR(30)` | 否 | `finished_product` | `finished_product` 表示产品分类，`material` 表示物料分类。新增时必须指定，见[修改对象类型的条件](../README.md#分类的对象类型选错了怎么办) |
| `status` | `TINYINT` | 否 | `1` | `1` 启用，`0` 停用，受检查约束保护 |
| `remark` | `TEXT` | 是 | `NULL` | 分类备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 创建时提供 | 创建人 ID，引用 `identity_user.id` |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人 ID，引用 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 编辑与启停的并发校验版本 |

唯一索引 `uk_item_categories_code` 按 `utf8mb4_0900_ai_ci` 比较分类编码。建立父子关系时，直属父分类须已启用，且与子分类的对象类型相同。应用在事务内锁定涉及的上级链，保证并发编辑也不能形成循环。父分类与办理人使用 ID 关联，由应用核对。修改对象类型时，先锁定分类，再查 `products.category_id`、`materials.category_id` 和 `item_categories.parent_id`。不能在同一次修改中换类型并设置或移除上级分类。

## `products` 怎样记录产品？

[库存查询](../../inventory/infrastructure/queries/stock-queries.ts)按产品 ID 读取当前名称、编码和单位。新建批次的候选可读 products.status、products.category_id 和 item_categories 的 id、item_kind、status，以核对产品及其直属分类。产品模块负责在单据事务中核对使用资格。

每行是一条产品资料。同名产品各用自己的 ID、编码和分类。业务在创建引用时通过产品模块校验资格。工单如何保存引用及历史产品信息见[生产数据库](../../production/docs/database.md)。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 产品 ID，主键 |
| `item_code` | `VARCHAR(50)` | 否 | 创建时提供 | 产品编码，创建后固定 |
| `product_name` | `VARCHAR(50)` | 否 | 创建时提供 | 产品名称，可重名 |
| `category_id` | `BIGINT UNSIGNED` | 否 | 创建时提供 | 直属分类的 `item_categories.id` |
| `unit` | `VARCHAR(20)` | 否 | 创建时提供 | 基本单位，创建后固定 |
| `acquire_method` | `VARCHAR(32)` | 否 | 创建时提供 | `self_made` 自制、`outsourced` 委外、`purchased` 外购 |
| `spec_values` | `JSON` | 否 | 创建时由应用写入规格表或 `{"columns":[],"rows":[]}` | `columns` 保存有序的列标识和标题，`rows` 保存有序的行，行内按列标识保存文本 |
| `specification_file_ids` | `JSON` | 是 | `NULL` | 当前规格书附件的 ID 数组，ID 保存为十进制字符串，`NULL` 和空数组均表示无关联 |
| `status` | `TINYINT` | 否 | `1` | `1` 启用，`0` 停用，受检查约束保护 |
| `remark` | `TEXT` | 是 | `NULL` | 产品备注 |
| `created_by` | `BIGINT UNSIGNED` | 否 | 创建时提供 | 创建人 ID，引用 `identity_user.id` |
| `updated_by` | `BIGINT UNSIGNED` | 否 | 写入时提供 | 最近办理人 ID，引用 `identity_user.id` |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 创建时间 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)`，修改时由数据库刷新 | 最近修改时间 |
| `version` | `INT UNSIGNED` | 否 | `1` | 编辑与启停的并发校验版本 |

唯一索引 `uk_products_item_code` 按 `utf8mb4_0900_ai_ci` 比较产品编码。`idx_products_category` 用于按分类筛选产品。新增和编辑产品时，应用锁定并校验直属分类。工单选择产品时，产品模块在工单事务内加共享锁，并核对产品及其直属分类的资格。分类与办理人使用 ID 关联，由应用核对。

规格书 ID 保存在产品记录中，每个 ID 由[附件模块](../../attachment/README.md)检查绑定资格。产品记录、对应的 `product/specification` 保留引用和新增或编辑审计在同一事务内保存。启停产品时保留当前规格书关联。关联规则见[怎样关联规格书](../README.md#产品怎样关联规格书)。

## 产品 BOM 怎样保存物料和单耗？

产品模块维护每个产品的 BOM。`product_bom_line` 的一行表示该产品采用的一种物料。

| 字段 | 类型 | 可空 | 默认值或生成规则 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 主键 |
| `product_id` | `BIGINT UNSIGNED` | 否 | 保存时提供 | 所属 `products.id` |
| `material_id` | `BIGINT UNSIGNED` | 否 | 保存时提供 | 物料的 `materials.id`，单位取建档后固定的基本单位 |
| `quantity_per_unit` | `INT UNSIGNED` | 否 | 保存时提供 | 每生产一件产品所需的物料数量 |

`uk_product_bom_material` 由产品和物料组成，支持按产品读取整份清单并保证同一物料只占一行。产品和物料使用 ID 关联，由应用在保存事务中锁定并核对。保存时校验 `products.version`，递增该版本并一起保存明细和操作日志。同一账号使用原 `Idempotency-Key`、产品 ID 和完整请求体重试，12 小时内可重获首次保存结果。

工单按当前产品 BOM 查看备料参考，见[生产表设计](../../production/docs/database.md#工单怎样查备料参考)。
