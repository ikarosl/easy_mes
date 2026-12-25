# 工单、任务和追踪卡怎样建表？

生产模块写入工单、任务、任务工序、追踪卡、报工、实物码绑定、随盘异常及盘量变动。工单办理和任务关联规则见[工单和任务](work-orders.md)。

| 从哪里查 | 查到什么 | 这样存的原因 |
| --- | --- | --- |
| 工单 → 任务 | 用任务上的 `work_order_id` 查所属任务和已分配量 | 首次补挂和改挂都只改同一处归属 |
| 卡 → 任务 | 任务当前选定的产品及单位 | 同一任务可以集中更正产品，现场不用更新每张卡 |
| 卡 → 到站记录 → 任务工序 | 按到站时间和作业 ID 查到站组长和操作员，按作业 ID 关联报工明细 | 后续任务改用其他路线，仍能查到这张卡走过的工序 |
| 实物码 → 有效绑定 → 卡 | 当前归属的卡，以及曾经发生的解绑和改号 | 正常编码释放后可重新绑定，仍能查到原办理记录 |
| 任务 → [核算历史](#怎样从核算历史查到每笔领退料) → 领料明细 | 每次核算时的产出、领退料、采用单价和材料费 | 退料或改价后，仍能复查当时的结果 |

## 怎样汇总追踪卡和辅助报工？

生产模块在 `production_work_report` 中为每次[工序作业](workbench-reporting.md#投入量报废量和报工量怎么算)保存一行。追踪卡到站时建行，报工时更新同一行。只有 `completed_at` 有值才计入报工。辅助报工直接关联任务，同一任务和工序可登记多次。任务改挂、取消或结束后仍按原任务 ID 查询。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED | 报工明细自增主键 |
| `report_type` | VARCHAR(20) | `tracking` 追踪卡报工，`auxiliary` 辅助报工 |
| `task_id` / `process_step_id` | ID | 生产任务和标准工序 ID |
| `visit_id` | ID，可空 | 追踪卡到站作业 ID，辅助报工留空 |
| `auxiliary_task_step_id` | BIGINT UNSIGNED，可空，默认 NULL | 按任务工序登记辅助报工时所选的 `production_task_step.id`，可区分同一标准工序在路线中的不同位置。追踪卡报工和按标准工序单独登记的辅助报工留空 |
| `step_code` / `step_name` | VARCHAR(100) | 选任务工序时取任务下达时的工序编码和名称，按标准工序单独登记时取登记或最近一次更换工序时的编码和名称 |
| `operator_id` / `operator_code` / `operator_name` | ID / VARCHAR(100) / VARCHAR(100)，可空 | 实际操作员的名册 ID、编号和姓名，更正时同步更新 |
| `report_leader_id` / `report_leader_code` / `report_leader_name` | ID / VARCHAR(100) / VARCHAR(100)，可空 | 确认报工或办理整盘报废的组长及当时编号、姓名 |
| `input_quantity` | INT UNSIGNED，可空，默认 NULL | 辅助报工手填。追踪卡待报工时留空，按[最新盘量推算投入量](workbench-reporting.md#投入量报废量和报工量怎么算)，完成本站时保存。整盘报废后恢复待报工时重新置空 |
| `scrap_quantity` | INT UNSIGNED，默认 0 | 报工记录中的报废量。追踪卡首次报工时按异常的 `work_report_id` 核对，单独更正后可与异常合计不同。辅助报工直接填报 |
| `reported_quantity` | INT UNSIGNED，可空，存储生成列 | 数据库按投入量减报废量计算。待报工时为 NULL，工作台显示当前盘量作为预计报工量。见[报工量计算公式](../../../../../../packages/database/migrations/0051_work_report_quantities.up.sql) |
| `completed_by` | ID，可空，默认 NULL | 提交报工的登录账号 ID |
| `completed_at` | DATETIME(3)，可空，默认 NULL | 本站完成时间或辅助报工登记时间。待报工时和提交账号一同留空 |

报工列表的 `id` 对应明细主键。追踪卡报工的 `visitId` 对应到站作业主键，更正报工和查询更正历史都使用 `visitId`。按任务工序查报工时，追踪卡取到站作业的 `task_step_id`，辅助报工取 `auxiliary_task_step_id`。按标准工序单独登记的报工按标准工序 ID（`process_step_id`）归集。工序编码和名称供查找，无法定位到路线中的某一步。

新报工必填操作员和组长，早期未登记的人员资料留空。唯一索引 `uk_work_report_visit (visit_id)` 保证同一次到站最多报工一次。按任务查最近记录用 `idx_work_report_task (task_id, completed_at, id)`，跨任务查询用 `idx_work_report_completed (completed_at, id)`。见[工序作业迁移](../../../../../../packages/database/migrations/0042_production_operation_quantities.up.sql)。

更正辅助报工时，生产模块锁定原明细并核对最近一次更正日志编号（首次为空），在同一事务内更新明细和追加[操作日志](../../../common/audit/docs/database.md)。按 `production.auxiliary.correct` 和报工明细 ID 查每次更正前后的工序、操作员和数量，以及更正组长、原因、登录账号和时间。

排除 `completed_at` 为空的作业后，按员工和标准工序汇总时按 `operator_id, process_step_id` 分组求和 `reported_quantity`。查路线进度时只取追踪卡报工，按 `visit_id` 关联[到站作业](#6-怎样按卡和工序查一次报工)，按 `task_step_id` 分组，同一工序在不同站点分别计量。

## 字段表怎么看？

除逐项注明外，字段均必填、无数据库默认值，由写入命令提供。标为“可空”的字段默认 `NULL`。所有 ID 和引用 ID 均为 `BIGINT UNSIGNED`；各表 `id` 均为自增主键。业务数量、北京时间和事务遵守[数据库约定](../../../../../../docs/database-conventions.md)。时间点为 `DATETIME(3)`，计划日期为 `DATE`。各表单独列出写入和追溯需要的键，状态转换由后端检查。

## 哪些字段在工单和任务上各存一份？

下表字段分别属于工单表 `production_work_order` 和任务表 `production_task`。两张单据通过 `product_id` 核对是否选了同一份产品档案，各自保留办理时使用的编码、名称和单位。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `id` | ID，自增 | 本单主键 |
| `product_id` | ID，历史工单和未选产品的任务可空 | 对应 `products.id`，新建工单必须选定 |
| `product_code` | VARCHAR(50)，历史工单和未选产品的任务可空 | 选择产品时带入的产品编码 |
| `product_name` / `unit` | VARCHAR(50) / VARCHAR(20)，未选产品的任务可空 | 本单使用的产品名称和计量单位 |
| `product_spec` | VARCHAR(255)，可空 | 保留历史工单的手填规格，工单和任务页面均不录入 |
| `planned_quantity` | INT UNSIGNED | 工单的计划数量或任务的订单数量，正整数 |
| `plan_start_date` / `plan_end_date` | DATE，工单必填，任务可空 | 工单保存草稿时填齐两项，计划结束日期不能早于开始日期 |
| `remark` | TEXT，可空 | 计划备注 |
| `version` | INT UNSIGNED，默认 1 | 保存编辑、转状态或改挂时核对，成功后递增 |
| `created_by` / `created_at` | ID / 时间点，时间默认当前时间 | 建单账号和时间 |
| `updated_at` | 时间点，默认当前时间，更新时刷新 | 最近一次修改时间 |

### 1. 一张工单计划做什么？

`production_work_order` 每行一张工单。每张研发工单独立创建。在上表基础上保存以下字段。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `work_order_no` | VARCHAR(100) | 唯一工单号 |
| `owner_id` | ID，可空 | 工单负责人的管理账号。草稿可空。从全部用户中选择，停用账号仍显示。仅启用账号可新指派。下达时必须已有负责人且账号仍启用。历史单据按账号 ID 显示原负责人 |
| `order_type` | VARCHAR(30) | 批量生产为 `mass_production`，研发为 `research` |
| `customer_name` / `external_order_no` / `quality_level` | VARCHAR(255) / VARCHAR(100) / VARCHAR(50)，可空 | 原工单表单的客户、外部订单号和质量等级 |
| `status` | VARCHAR(30)，默认 `draft` | 草稿、已下达、已完工、已取消、已关闭，对应 `draft/released/completed/cancelled/closed`。历史值 `doing` 按已下达读取 |
| `released_at` / `cancelled_at` / `closed_at` | 时间点，可空 | 详情中显示的下达、取消和关闭时间 |
| `cancelled_by` / `closed_by` | ID，可空 | 取消或关闭工单的账号，供历史详情显示当次办理人 |
| `cancel_reason` / `close_reason` | TEXT，可空 | 取消或关闭的原因 |
| `close_type` | VARCHAR(30)，可空 | 未生产关闭、短产关闭或完工归档 |

工单号建唯一索引。批量和研发工单共用 `work_order` 日序号。创建时在同一事务中[登记提交的单号](../../../common/numbering/docs/database.md)、写入工单、成功操作日志及[幂等表](../../../common/idempotency/docs/database.md)的首次成功结果。工单号和任务号分别参与各自创建请求的内容比对。同一办理人用同一请求标识和相同内容重试，返回首次成功结果。按任务的工单 ID 汇总未取消任务的订单数量。已报工数量查[报工明细](#怎样汇总追踪卡和辅助报工)。办理人和更改经过写[操作日志](../../../common/audit/docs/database.md)。

### 2. 独立任务的产品和路线存在哪里？

`production_task` 每行一张任务。在共用字段基础上保存以下字段。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `task_no` | VARCHAR(50) | 任务号，格式为 `SCYYYYMMDD-n`。批量与研发任务共用公共日序号 `production_batch`，工单单独取号 |
| `occupied_task_no` | VARCHAR(50)，可空，生成列 | 未下达就取消时为空，其余等于 `task_no`，见[号码释放规则](numbering-plan.md) |
| `product_model` | VARCHAR(50)，历史记录可空 | 市场部填写的产品型号，选择产品后仍保留 |
| `market_owner_id` | ID，历史记录可空 | 市场负责人账号，记录归属 |
| `owner_id` | ID，可空 | 技术负责人账号，未分派时为空。见[分派和技术准备](../tasks/README.md#怎样新建下达和开工) |
| `work_order_id` | ID，可空 | 当前所属工单 |
| `task_type` | VARCHAR(30) | 批量生产或研发；独立任务也能确定办理方式 |
| `route_id` | ID，可空 | 任务自行选择的路线；批量任务下达时须有可用路线 |
| `route_code` | VARCHAR(64)，可空 | 下达时使用的[工艺路线](../../product/routes/README.md)编码 |
| `status` | VARCHAR(30)，默认 `draft` | `draft/pending/doing/completed/cancelled`，分别表示草稿、已下达、执行中、已结束、已取消 |
| `started_at` / `started_by` | 时间点 / ID，可空 | 首次明确开工的时间和账号 |
| `released_at` / `released_by` | 时间点 / ID，可空 | 任务下达时间和办理账号 |
| `completed_at` / `completed_by` | 时间点 / ID，可空 | 本次结束时间和账号 |
| `finish_mode` / `finish_reason` | VARCHAR(20) / TEXT，可空 | 正常或提前结束，以及办理原因 |
| `cancelled_at` / `cancelled_by` / `cancel_reason` | 时间点 / ID / TEXT，可空 | 取消时间、办理账号和原因 |

`occupied_task_no` 上有唯一索引。要区分取消的草稿与重用原号的任务，按 `id` 查明细和历史。`(owner_id, status)` 用于按技术负责人和状态查任务。`(work_order_id, status)` 用于查所属任务、汇总订单数量和核对工单能否完工。归属记录在任务的 `work_order_id` 字段。改挂时在同一事务核对任务版本、按工单 ID 顺序锁定相关工单、复核工单状态，再更新归属和操作日志。后续模块写入明确归属原工单的单据时，须与改挂或解绑按同一任务串行办理，并提供有效单据检查。

任务的 `status` 记录生产办理状态。用料状态从需求记录读取。有待领需求时显示「有待领用料」，当前产品的需求均已关闭时显示「需求已关闭」，尚未提需时显示「尚未配置用料」。

### 3. 改用新路线后怎样查看原任务的工序？

`production_task_step` 每行是一张批量任务的一道工序。[技术准备](../tasks/README.md#怎样设置随卡工序和顺序)保存路线时，同一事务写入路线中的全部可用工序。草稿换路线时替换这些行，清空路线时移除。下达只核对并沿用已保存的工序，扫码和报工使用本表的 `id`。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `id` / `task_id` / `route_step_id` | ID | 本行、所属任务和来源路线步骤 |
| `process_step_id` | ID | 技术准备时路线步骤对应的标准工序，报工按此 ID 跨任务汇总 |
| `sop_file_ids` | JSON，可空，默认 NULL | [任务工序 SOP](../tasks/README.md#怎样为本次任务的工序上传-sop) 的附件 ID 数组。每个 ID 是十进制字符串，如 `["101"]`。无文件时为 NULL |
| `step_order` | INT UNSIGNED | 任务内顺序，从 1 开始按保存的排列连续编号 |
| `enabled` | TINYINT，默认 1 | 1 表示随卡，0 表示不随卡。调整随卡设置和顺序均保留任务工序 ID |
| `step_code` / `step_name` | VARCHAR(100) | 技术准备时的工序编码和名称 |
| `description` | VARCHAR(255)，可空 | 历史工序说明，新保存的工序留空 |
| `default_sop_file_id` / `override_sop_file_id` | ID，可空 | 历史默认和指定文件 ID，新保存的工序留空 |
| `default_sop_name` / `override_sop_name` | VARCHAR(255)，可空 | 历史文件名，新保存的工序留空 |
| `default_sop_object_key` / `override_sop_object_key` | VARCHAR(500)，可空 | 历史文件存储键，新保存的工序留空 |
| `remark` | TEXT，可空 | 在路线中为该步骤填写的备注 |

按 `task_id` 和 `route_step_id` 找到任务工序，再用该行 `id` 在 [attachment_references](../../attachment/docs/database.md#attachment_references) 中查 `owner_type = 'production_task_step'`、`owner_id` 为该行 ID、`slot = 'sop'` 的引用。每份附件一行，按 `attachment_id` 核对文件。首次保存或换路线后先取得新任务工序 ID 再关联。技术准备按路线步骤提交变动，每道工序的接口可接收最多 5 个不同附件 ID。同一路线中未提交的工序保留原关联，提交空数组解除该工序的关联。

任务工序、附件引用和操作审计在同一事务中保存。按任务 ID 在 `production-task.update` 的 `preparedSteps` 中核对保存前后的 SOP 附件 ID。换路线或清空工序时，移除原任务工序的当前引用，保留 `production_batch_step` 的历史引用。新保存的任务工序只使用 `sop_file_ids`，历史默认和指定文件字段留空。

`(task_id, step_order)` 和 `(task_id, route_step_id)` 分别唯一。同一标准工序可以出现多次。技术准备选定路线或调整工序时，用 `routeStepIds` 指定随卡工序，`orderedRouteStepIds` 指定全部来源步骤的顺序。按任务 ID 和 `production-task.update` 查 `preparedSteps`，可对照保存前后的排列和随卡设置。下达后调整随卡设置可省略顺序。锁定任务并核对版本后，只更新随卡设置或序号变化的工序。下达后调整没有变化时，保留任务版本，不新增变更记录。查历史作业和报工时包含已取消随卡的工序。

按任务 ID 和 `production-task.configure-steps` 查[操作日志](../../../common/audit/docs/database.md)。`before_data` 和 `after_data` 分别保留调整前后的任务 ID、版本和受影响的工序（`steps`）。按任务工序 ID（`steps[].id`）对照当时的工序名称、编码、序号和是否随卡。同一工序在路线里出现多次时，按 ID 区分。拖动时连带改变序号的行也会记录，包括不随卡的工序。[任务详情](../tasks/README.md#怎样设置随卡工序和顺序)会合并展示一次拖动引起的连续移位。

### 4. 一盘实物现在走到哪一站？

`production_tracking_card` 每行一张卡，属于一张批量任务。当前卡位置供工作台定位，各站的实际登记见到站表。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `id` / `task_id` | ID | 卡和所属任务 |
| `card_no` | VARCHAR(150) | 永久唯一的可打印卡号，格式为“任务号-k-序号” |
| `quantity` | INT UNSIGNED | 当前剩余盘量，整盘报废可为零 |
| `status` | VARCHAR(20)，默认 `unused` | `unused/in_progress/voided/scrapped/completed`，区分预制、流转、作废、整盘报废及完成 |
| `current_task_step_id` | ID，可空 | 当前到站的任务工序，未到站为空 |
| `personnel_id` / `personnel_code` / `personnel_name` | ID / VARCHAR(100) / VARCHAR(100) | 建卡组长及当时编号、姓名 |
| `created_by` / `created_at` | ID / 时间点，时间默认当前时间 | 建卡的登录账号和时间 |
| `remark` / `void_reason` | TEXT，可空 | 建卡备注及另行填写的作废原因 |
| `voided_at` / `voided_by` | 时间点 / ID，可空 | 作废时间和办理账号 |
| `version` | INT UNSIGNED，默认 1 | 防止并发办理同一张卡时覆盖盘量、位置或状态 |

卡号唯一，以 `(task_id, id)` 列出任务的卡。生产接口负责核对目标工序与卡属同一任务。打印和补打读取已有卡。作废误建卡与释放正常单件实物码绑定在同一事务提交。烤盘占用按[烤盘解绑规则](tracking.md#烤盘怎样登记和周转)处理。

### 哪只烤盘正在承载哪张卡？

批量登记的请求回执在 `ids` 中按顺序保存本批实际分配的烤盘 ID。每只盘各有一条 `production.baking_tray.register` 操作日志，可按回执中的 ID 核对日志的 `target_id`。

`production_baking_tray` 由生产追踪模块维护，每行一只已登记的烤盘。在首道随卡工序[扫空盘自动建卡](tracking.md#烤盘怎样登记和周转)时，建卡、首次到站、绑定和审计共用同一事务。解绑时将 `card_id` 置空。确认本工序报工时若满足[自动解绑条件](tracking.md#什么时候自动解绑烤盘)，报工、解绑和审计在同一事务内提交。

要查以前的占用，按烤盘 ID 在操作日志查 `production.baking_tray.bind` 和 `production.baking_tray.unbind`，分别读取绑定后的卡 ID 和解绑前的卡 ID。解绑日志的 `after_data.reason` 区分 `required_steps_completed`（随卡工序报工齐全）、`manual`（手动解绑）和 `voided`（作废追踪卡）。历史日志中的 `final_inspection` 表示终检完成后解绑，`scrapped` 表示整盘报废并清空后解绑。

| 字段 | 类型和默认值 | 用途 |
| --- | --- | --- |
| `id` | BIGINT UNSIGNED，自增主键，必填 | 在其十进制值前加 `p-` 即为永久盘号，编辑备注或补打沿用原号 |
| `card_id` | BIGINT UNSIGNED，可空，默认 NULL | 占用此盘的 `production_tracking_card.id`。唯一索引允许多个空盘，阻止一张卡同时绑定多盘 |
| `remark` | VARCHAR(255)，必填，默认空串 | 盘的登记备注 |
| `version` | INT UNSIGNED，必填，默认 1 | 编辑、绑定和解绑后递增，人工修改和删除须核对当前版本 |

### 5. 同一任务同时建卡怎样取号？

`production_tracking_card_sequence` 每张已取过卡号的任务一行。主键 `task_id`（ID，必填，由任务提供），`last_sequence`（BIGINT UNSIGNED，必填，默认 0）表示最后已分配的序号。首次建卡时创建计数，锁定这一行后给单盘或整批分配连续序号，和建卡一起提交。作废、补打都保留计数。

建卡复用工单阶段接入的公共表 `http_idempotency_records`。在建卡事务内保存操作范围、请求标识、请求内容的摘要和成功返回的卡号清单，操作范围内请求标识唯一。相同请求重试返回原批卡号，内容不同时拒绝重用该标识。卡号计数只负责分配序号。请求重试见[避免重复办理](../../../../../../docs/api-conventions.md#避免重复办理)。

### 6. 怎样按卡和工序查一次报工？

`production_tracking_visit` 每行对应一张卡在一道任务工序的作业。首次到站时建记录，之后选定操作员、确认本站报工都更新同一行。读者可按[工作台报工](workbench-reporting.md)区分到站、完工和产出。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `id` / `card_id` / `task_step_id` | ID | 本次到站、卡、下达时冻结的工序 |
| `personnel_id` / `personnel_code` / `personnel_name` | ID / VARCHAR(100) / VARCHAR(100) | 本次到站的登记组长及当时编号、姓名 |
| `operator_id` / `operator_code` / `operator_name` | ID / VARCHAR(100) / VARCHAR(100)，可空 | 本站操作员及选定时的编号、姓名，到站时可待选。报工和本站异常共用这份归属 |
| `arrived_at` / `arrived_by` | 时间点 / ID，时间默认当前时间 | 首次到站时间和登录账号 |
| `completed_at` | 时间点，可空 | 本站完成时间，报工更正期限以此为准。整盘报废更正后若回到待报工，则清空完成时间和完成方式 |
| `completion_kind` | VARCHAR(20)，可空 | `reported` 表示组长确认报工，`scrapped` 表示待报工时整盘报废结束本站 |

拿到追踪卡号后，先按 `production_tracking_card.card_no` 查卡的 `id`。查询本盘实际第几次到站时，按 `arrived_at, id` 排序。知道任务工序的当前序号时，用卡的 `task_id` 和 `step_order` 查 `production_task_step.id`，对应[任务工序唯一索引](../../../../../../packages/database/migrations/0015_production_tasks.up.sql) `uk_production_task_step_order (task_id, step_order)`。

同卡同工序只存一条到站记录。用卡 ID 和任务工序 ID 查唯一索引 `uk_tracking_visit_card_step (card_id, task_step_id)`，即可得到这次作业的记录主键 `production_tracking_visit.id`。按作业完成时间查询用 `idx_tracking_visit_completed (completed_at, id)`，按任务工序和完成时间查询用 `idx_tracking_visit_step (task_step_id, completed_at)`。字段与索引见[追踪表建表迁移](../../../../../../packages/database/migrations/0017_production_tracking.up.sql)、[本站人员和完工字段](../../../../../../packages/database/migrations/0029_production_operator_reporting.up.sql)、[移除报工单位](../../../../../../packages/database/migrations/0031_production_report_quantity.up.sql)及[统一报工明细](../../../../../../packages/database/migrations/0034_production_work_report.up.sql)。

按本站作业 ID 查[报工明细](#怎样汇总追踪卡和辅助报工)中的数量、办理组长和登录账号。[更正报工](workbench-reporting.md#追踪卡报工的操作员或数量错了怎样更正)时，数量只更新报工明细，操作员同步更新到站记录和报工明细。按本站作业 ID 查[操作日志](../../../common/audit/docs/database.md)中的更正前后值。每道工序的报工量只表示该工序的完成量，不能用来推算[成品产出](output.md)。

查 0029 以前的建卡、到站和报工记录时，`personnel_*` 只表明当时登记了谁。旧记录没有单独登记组长或操作员。

### 7. 怎样解绑误绑号码，又能查到历史？

`production_tracking_item_mark` 每行表示某件实物在一张卡上的一次绑定。重新绑到别的卡时新增一行。单件改号沿用原绑定 ID。改号或多卡换号时，以各绑定 ID 为操作日志的目标，逐件记录原码、新码、原因、办理人和时间，供工作台查询单件改号历史。

| 字段 | 类型和默认值 | 含义 |
| --- | --- | --- |
| `id` / `card_id` | ID | 绑定记录和原卡 |
| `mark_code` | VARCHAR(32) | 这次绑定的实物码，解除后仍保留最后一次有效值 |
| `active_code` | VARCHAR(32)，可空 | 正在占用的实物码，解绑时清空 |
| `personnel_id` / `personnel_code` / `personnel_name` | ID / VARCHAR(100) / VARCHAR(100) | 登记绑定的现场人员及当时编码、姓名 |
| `bound_at` / `bound_by` | 时间点 / ID，时间默认当前时间 | 绑定时间和登录账号 |
| `unbound_at` / `unbound_by` / `unbind_reason` | 时间点 / ID / TEXT，可空 | 解绑时间、账号和原因 |

`active_code` 唯一，允许多行 NULL，使同一个号码同一时间只能被一件实物占用。`(card_id, id)` 用于查询和锁定一张卡的绑定。有效绑定的两个编码相同，改号和多卡互换按最终分配在一个事务中保存。编码按数字字符串规范化，保留长码精度。实物报废关联绑定 ID，报废件继续占号。作废卡时只释放正常绑定。绑定的 `version`（INT UNSIGNED，默认 1）用于并发校验。

### 一张卡的异常怎样登记？

`production_tracking_abnormality` 一行记录一次发现和当次处理。返修和报废分开登记。按 `(card_id,id)` 查看一张卡的异常。

查 0029 以前的异常时，作业引用均为空。可按 `task_step_id` 判断登记时卡是否已到站，非空时可查当时所在的任务工序。

| 字段 | 类型及默认值 | 用途 |
| --- | --- | --- |
| `id` / `card_id` | ID | 异常及所属卡 |
| `visit_id` | ID，可空 | 发现异常时的本站作业，供查询操作员。未到站的预制卡留空，后来到站也保留原样 |
| `work_report_id` | ID，可空，默认 NULL | 发现异常时待报工的工序作业 ID。首道到站前或本站完成后发现的异常留空。按 `idx_tracking_abnormality_work_report (work_report_id)` 查本站各笔异常 |
| `task_step_id` | ID，可空 | 发现工序，即登记时卡所在的任务工序。预制卡尚未到站时留空 |
| `resolution` / `quantity` | VARCHAR(20) / INT UNSIGNED | `repair` 返修或 `scrap` 报废，当前有效件数。报废量更正为 0 表示本次报废已撤销 |
| `personnel_id` / `personnel_code` / `personnel_name` | ID / VARCHAR(100) / VARCHAR(100) | 本次异常登记组长及当时编号、姓名 |
| `created_by` / `created_at` | ID / 时间点，默认当前时间 | 登录办理人及登记时间 |

### 不同任务怎样复用异常描述？

`production_tracking_abnormality_label` 一行保存一条异常描述，所有任务和工序共用。`id` 为主键，`label`（TEXT）保留原文，`label_hash`（BINARY(32)）保存原文摘要。唯一索引 `uk_tracking_label_hash (label_hash)` 防止两张卡同时登记相同描述时重复建档。按 `id` 从大到小列出候选。`created_by`（ID）和 `created_at`（时间点，默认当前时间）记录首次建立人和时间。

`production_tracking_abnormality_label_assignment` 每行把一枚标签用于一条异常。`abnormality_id` 和 `label_id`（均为 ID）共同作主键。`label_order`（INT UNSIGNED）记录显示顺序，同一异常内顺序唯一。多个标签共用异常登记的那一次处理数量。

### 一次报废包括哪些实物码？

`production_tracking_scrap_item_mark` 每行是一件已绑定实物当前归属的报废记录。`abnormality_id` 和 `item_mark_id`（均为 ID）共同作主键，`mark_code_snapshot`（VARCHAR(32)）保留该件被选入时的刻码。绑定 ID 唯一，同一件实物同时只能归入一笔报废。各工序报废均可含未绑定件，总件数以异常登记为准。

[更正报废](tracking.md#报废量填错了怎么办)时，在原报废记录下移除误选的绑定、补入实际报废的绑定。同一事务按异常 ID 写入[操作日志](../../../common/audit/docs/database.md)，保存更正前后数量、全部绑定 ID 和对应刻码。首次更正的变更前快照保留原登记选码。只改实物码时不产生盘量变动。

### 哪次操作改变了盘量？

`production_tracking_quantity_change` 每行记录一张卡的一次变动，与卡的当前盘量同事务写入。按 `(card_id,id)` 查卡的变动历史。返修保持盘量。

| 字段 | 类型及默认值 | 用途 |
| --- | --- | --- |
| `id` / `card_id` | ID | 变动及所属卡 |
| `scenario` / `abnormality_id` | VARCHAR(24) / ID，可空 | `scrap` 为登记报废，`scrap_correction` 按更正差额增减。按 `(abnormality_id,id)` 查询同一次报废的历次变动。`quantity_adjustment` 为人工复点，可增减，异常 ID 留空 |
| `previous_quantity` / `quantity` | INT UNSIGNED | 变动前后的整盘件数。报废可扣到零 |
| `reason` | TEXT，可空 | 人工调量和更正报废须填原因。报废原因通过关联的异常和标签查看 |
| `personnel_id` / `personnel_code` / `personnel_name` | ID / VARCHAR(100) / VARCHAR(100) | 登记时的现场人员、编号、姓名 |
| `created_by` / `created_at` | ID / 时间点，默认当前时间 | 办理账号和记录时间 |

一次更正涉及的异常、实物码、盘量、工序作业和操作日志在同一事务中更新。选择同时更正已确认的报工时，按 `work_report_id` 汇总该明细关联的报废量，并按到站作业 ID 追加报工更正日志。用异常 ID 和 `production.tracking.abnormality.correct_scrap` 查操作日志。

## 每笔产出怎样查来源和入库情况？

生产模块在 [`production_output`](../../../../../../packages/database/migrations/0040_production_output.up.sql) 为[每盘或每笔手动登记](output.md)保存一行。产出编号由 `CC` 加主键组成，如 `CC14` 对应 `id = 14`。用 `card_id` 查一张卡历次登记和撤销。手动登记时两项追踪卡字段都留空，按任务、产出编号和备注核对。按下表和[通用字段约定](#字段表怎么看)读数。

| 字段 | 类型和默认值 | 怎样核对 |
| --- | --- | --- |
| `id`、`task_id`、`product_id` | ID | 产出主键、所属任务、登记时的产品档案。工单按任务当前的 `work_order_id` 汇总。 |
| `card_id`、`card_no` | BIGINT UNSIGNED、VARCHAR(150)，均可空，默认 NULL | 追踪卡 ID 和登记时的卡号。[0043](../../../../../../packages/database/migrations/0043_manual_production_output.up.sql) 的 `chk_production_output_card` 要求两项同填或同空。 |
| `remark` | VARCHAR(500)，可空，默认 NULL | 手动登记时填写的备注。 |
| `product_code`、`product_name`、`product_spec` | VARCHAR(50)、VARCHAR(50)、VARCHAR(255)（仅规格可空） | 登记时的产品编码、名称和规格。 |
| `unit`、`quantity` | VARCHAR(20)、INT UNSIGNED | 单位和本次产出量。按卡取整盘剩余量，手动取本次填写的合格品数量。数量必须大于零。 |
| `status`、`version` | VARCHAR(20) 默认 `confirmed`、INT UNSIGNED 默认 1 | 状态只允许已确认 `confirmed` 和已撤销 `revoked`。撤销时版本加一。 |
| `confirmed_by`、`confirmed_at` | ID、时间点默认 CURRENT_TIMESTAMP(3) | 登记账号和时间。 |
| `revoked_by`、`revoked_at`、`revoke_reason` | ID、时间点、TEXT，均可空 | 撤销时写入账号、时间和原因。 |
| `active_card_id` | BIGINT UNSIGNED，可空，数据库生成 | 按卡登记且已确认时取卡 ID，手动登记或已撤销时为 NULL。唯一索引 `uk_production_output_active_card` 限制每张卡只能有一笔有效产出。 |

每次登记或撤销都在同一事务内保存产出和对应的追踪卡状态（仅按卡登记时），并写[操作日志](../../../common/audit/docs/database.md)。按任务或状态查产出分别用 `idx_production_output_task (task_id, id)`、`idx_production_output_status (status, id)`。按产出 ID 查[入库明细](../../inventory/docs/database.md#怎样从成品批次查到产出和追踪卡)，可追到入库单、批次和流水。

库存模块的[待入库查询和入库单详情](../../inventory/output-inbound/infrastructure/queries/output-candidates.ts)只读 `production_output` 的 `id`、`task_id`、`card_id`、`card_no`、`remark`、`product_id`、`product_code`、`product_name`、`unit`、`quantity`、`status`、`confirmed_at`、`version` 及 `production_task` 的 `id`、`task_no`。

## 发货出库怎样查任务？

库存模块的[发货出库任务候选和发货汇总](../../inventory/shipments/infrastructure/queries/shipment-queries.ts)只读 `production_task` 的 `id`、`task_no`、`product_id`、`product_code`、`product_name`、`unit`、`planned_quantity`、`released_at` 和 `status`。登记发货和新建发货出库单时，通过[生产模块的公开接口](../public.ts)在同一事务内锁定任务并核对产品。生产任务页的发货记录还按[任务可见范围](../tasks/README.md#谁可以查看和办理)检查访问权限。

两张单据和关联记录均由库存模块保存。按任务查发货单、出库单和批次见[从发货单查出库流水](../../inventory/docs/database.md#怎样从发货单查出库批次和流水)。

## 工单怎样查备料参考？

根据 `production_work_order` 的 `product_id` 读取当前产品 BOM 的 `product_bom_line`，按 `material_id` 查物料和可用库存。参考用量取工单的 `planned_quantity` 乘以每行的 `quantity_per_unit`，只在查询时计算。更正产品后保留给原工单的数量从下文的需求明细查。办理条件见[工单备料与任务用料](material-demand.md#工单下达后研发和采购各做什么)。

## 从哪里查一次初始确认或人工追加？

`production_material_request` 记录一次任务提料操作，多种物料可以一次确认。任务改挂时，提料当时的工单仍可追溯。

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `id` / `task_id` | ID / ID | 自增主键、提料任务 |
| `product_id` / `work_order_id` | ID / 可空 ID | 确认时的产品和工单，独立任务的工单为空 |
| `request_kind` | VARCHAR(20) | `initial` 初始确认、`manual_addition` 人工追加 |
| `planned_quantity` | 可空 INT UNSIGNED | 初始确认时的任务订单数量，人工追加为空 |
| `reason` | 可空 TEXT | 人工追加原因 |
| `created_by` / `created_at` | ID / 时间点 | 办理人和确认时间，时间默认当前时间 |

按任务和提料类别建索引，便于查已确认的初配和历次追加。初始确认时锁定任务和当前产品 BOM，复核版本、是否已确认过初配、物料是否齐全且可用。各行计划数量参与幂等比对。整份确认、需求明细、操作日志及幂等回执在同一事务提交。计算和调整规则见[任务初始需求](material-demand.md#有工单和独立任务怎样建立初始需求)。

## 怎样按一行需求追到物料和关闭量？

`production_material_demand` 每行记录一次提料中一种物料的需求。按 `material_id` 查 `materials` 中的物料名称。初始需求行的计划数量可用 `requested_quantity` 除以 `quantity_per_unit` 查得。人工追加保留独立记录。

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `id` / `request_id` | ID / ID | 自增主键、所属提料记录 |
| `material_id` / `material_code` / `unit` | ID / VARCHAR(50) / VARCHAR(20) | 确认时的物料 ID、物料编码和计量单位 |
| `quantity_per_unit` | 可空 INT UNSIGNED | 初始需求采用的单耗，人工追加为空 |
| `requested_quantity` | INT UNSIGNED | 当次确认的正整数需求量，后续仍保留原数 |
| `status` | VARCHAR(20)，默认 `open` | `open` 待领、`fulfilled` 已领齐、`closed` 已关闭剩余 |
| `closed_quantity` | INT UNSIGNED，默认 0 | 办理关闭时剩下的未领量 |
| `retained_for_work_order_id` | 可空 ID | 更正产品时选择「保留给原工单备料」才填写变更前工单的 ID。该工单单列本行物料与关闭量给采购参考 |
| `version` | INT UNSIGNED，默认 1 | 关闭、分配和领料时复查本行，避免并发覆盖 |

按提料记录和物料设唯一键，按物料和状态索引查活动需求。按保留备料的工单 ID 可查指定给采购查看的已关闭行。先从提料记录查原任务，再按任务的当前归属展示活动需求。已领数量取[该需求的分配和已确认领料明细](../../inventory/docs/database.md#哪条需求占用了哪批料)，计入领料数量更正。关闭时锁定本行，复查待领料单和未释放的分配。操作日志记录关闭的办理人、时间和原因。

## 怎样从核算历史查到每笔领退料？

在 `production_task_cost` 按 `task_id` 查任务的核算记录，按 `revision` 倒序查看历次保存结果。每次保存只新增一版。生产模块在同一事务中核对任务和核算依据，写入核算记录、明细、操作日志和请求去重回执。办理权限、保存条件和待复核的判断见[用料与核算](material-demand.md#怎样按任务核算材料费)。

### 核算时的任务、产出和材料费保存在哪里？

`production_task_cost` 一行记录一次保存的核算结果。唯一索引 `uk_production_task_cost_revision` 保证同一任务的核算版本号不重复。查[操作日志](../../../common/audit/docs/database.md#operation_log)时，按 `action = 'production.task.material-cost.save'` 和 `target_id = production_task_cost.id` 找到本次保存。

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `id` / `task_id` | ID / ID | 自增主键、所属生产任务 `production_task.id` |
| `revision` | INT UNSIGNED | 本任务的核算版本号，从 1 开始 |
| `basis` | CHAR(64) | 保存时的核算依据摘要，不含上一版记录 ID，供复核时比较 |
| `task_no` / `product_id` / `product_name` | VARCHAR(50) / ID / VARCHAR(50) | 保存时的任务号、产品 ID 和名称 |
| `unit` / `planned_quantity` | VARCHAR(20) / INT UNSIGNED | 产品计量单位和订单数量 |
| `output_quantity` | BIGINT UNSIGNED | 当时的已确认产出合计，含待入库数量。当前数量可按[产出记录](#每笔产出怎样查来源和入库情况)核对 |
| `total_amount` / `unit_cost` | 各 VARCHAR(384) | 材料费合计（元）、单件材料费（元/产品计量单位） |
| `saved_by` / `saved_by_name` | ID / VARCHAR(64) | 保存人的登录账号 ID 和当时的显示名称 |
| `saved_at` | 时间点，默认当前时间 | 保存时间 |

### 同一批次分次领料，怎样核对单价？

`production_task_cost_line` 每行对应一版核算中的一笔领料明细。唯一索引 `uk_production_task_cost_line_issue` 保证同一版只计入每笔领料一次。用 `issue_id` 查[原领料明细](../../inventory/docs/database.md#哪条需求占用了哪批料) `outbound_detail.id`，再用 `inbound_detail.original_issue_detail_id` 查对应退料。后续退料或数量更正会改变当前单据，核对历史金额时应使用该版保存的数量和单价。

| 字段 | 类型 | 用途 |
| --- | --- | --- |
| `id` / `cost_id` | ID / ID | 自增主键、核算记录 `production_task_cost.id` |
| `issue_id` / `order_no` | ID / VARCHAR(100) | 领料出库明细 ID 和领料单号 |
| `material_id` / `material_code` / `material_name` | ID / VARCHAR(50) / VARCHAR(50) | 物料 ID、编码和名称 |
| `unit` | VARCHAR(20) | 物料计量单位 |
| `batch_id` / `batch_code` | ID / VARCHAR(100) | 库存批次 `item_batch.id` 和批号 |
| `issued_quantity` / `returned_quantity` | 各 INT UNSIGNED | 本笔领料量和对应的已确认退料量合计，均含保存前的数量更正 |
| `price_source` / `unit_price` | 可空 VARCHAR(16) / 可空 VARCHAR(384) | 采用的来源（`manual` 手动单价、`purchase` 采购单价）和单价。净领量为零时两项均为空 |
| `amount` | VARCHAR(384) | 本笔净领量乘以采用单价所得金额（元）。净领量为零时记 0 |

两表的 ID 关联由生产模块核对，不设跨表外键。单价和金额以十进制文本保存，保留计算精度，避免将采购推算价先按显示位数舍入后再乘以净领量。
