# 保存一次单据，哪些查询可以省掉？

审查基于 `3cc2a61`。这是[第一轮清单](api-query-checklist.md)之后的专项排查，**本轮尚未改动写接口或页面**。以下结论来自当前 OpenAPI、生成的管理端请求、前后端调用和 SQL 源码。上轮的实测数据单独标明。本轮没有执行写入，也没有测量新方案的请求次数或耗时。

## 有多少项要改？

OpenAPI 与管理端生成文件中的 258 个操作按操作名和方法一一对应。除去 136 个 GET，剩下 89 个 POST、25 个 PATCH、6 个 PUT、2 个 DELETE。检查实物码占用的 POST 只读，在「生产追踪和烤盘」表中标为只读。以下 121 项包含登录和会话操作。

| 结论 | 数量 | 如何看待 |
| --- | ---: | --- |
| 待整改 | 34 | 29 项建议缩减返回范围，其中 7 项主要减少传输。另 5 项已返回简短结果，仍有可避免的内部读取。 |
| 已审查 | 9 | 找到了候选问题，需先验证锁、快照或页面刷新成本，再决定是否改。 |
| 已整改 | 9 | 在 `d39b3fb` 已精简保存结果，本轮复核。 |
| 明确保留 | 69 | 当前响应有用途，或没有为返回详情补查的证据。仅表示本轮不改该结果。 |

[逐项清单](#逐项清单)可按路径或操作名查找。优先处理调整工序，再统一其他生产任务操作。随后处理追踪卡和独立的重复查询。工单菜单当前隐藏，旧工单仍有查询入口，工单和仅减少传输的改动排在后面。

## 为什么调整工序还会返回整张任务？

`POST /api/production/tasks/{id}/actions/configure-steps` 在[控制器](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L274)上仍声明返回 `ProductionTaskDetailDto`。上轮 `e0e261c` 只精简了预读和 SOP 文件名查询。[3 道工序换序样本](api-query-verification.md#怎样看这些数字)从 17 次 SQL 降至 15 次，**完整响应仍在**。

1. [仓库](../apps/api/src/modules/production/tasks/infrastructure/mysql-production-task.repository.ts#L225)先按版本和权限核对任务、所属工单和工序。有改动时保存顺序和随卡设置，递增任务版本。没有改动也会读取任务详情。
2. 保存后，[详情查询](../apps/api/src/modules/production/tasks/infrastructure/mysql-production-task-query.ts#L282)读取主单、用料状态和工序，符合条件时还计算所属工单已分派数量。[详情组装](../apps/api/src/modules/production/tasks/application/production-task.service.ts#L474)再补人员、产出和 SOP。工序变更审计只用任务 ID、前后版本及有变化的工序。仍需要[同名工序和 SOP 的记录](../apps/api/src/modules/production/tasks/application/task-step-history.ts#L6)。
3. [详情弹窗](../apps/admin-web/src/views/production/tasks/TaskDetailDialog.vue#L445)提交后交给[任务页](../apps/admin-web/src/views/production/tasks/ProductionTasksPage.vue#L760)，后者直接替换打开的任务、刷新变更记录和列表、通知其他窗口。调整工序仅改变工序、任务版本和更新时间。[当前列表](../apps/api/src/modules/production/tasks/infrastructure/mysql-production-task-query.ts#L180)按创建时间和 ID 排序，行数据不含工序、版本和更新时间。这里有一次可避免的列表刷新。当前正常成功路径没有再 GET 同一份详情。原请求重试也沿用这条回填路径，若其他人已经再次编辑，首次成功结果可能早于当前详情。

### 第一批怎样验收？

- [ ] 保存只回 `id` 和 `version`。无需变更时返回原版本，不新增历史。真实变更使用新版本，仍在事务内按任务工序 ID 记录差异。按需取得文件名，不能用同名标准工序互相替代。
- [ ] 只为调整工序拆分[重试结果校验](../apps/api/src/modules/production/tasks/infrastructure/production-task-result.ts#L111)和[前端提交校验](../apps/admin-web/src/views/production/tasks/use-task-submission.ts#L83)。当前[详情校验](../apps/admin-web/src/views/production/tasks/task-requests.ts#L23)强制要求任务号及工序数组，直接缩短响应会让前端误报结果未确认。保持[原请求的识别范围和内容比对](../apps/api/src/modules/production/tasks/infrastructure/mysql-production-task.repository.ts#L90)。其他 7 个任务操作的重试和任务详情 GET 仍用原校验。
- [ ] 保存成功后先确认草稿已提交。当前标签仍显示这张任务时，复用[刷新详情及历史](../apps/admin-web/src/views/production/tasks/ProductionTasksPage.vue#L618)读取最新状态。若已切走但详情仍开着，标记待刷新，[回到标签时](../apps/admin-web/src/views/production/tasks/ProductionTasksPage.vue#L819)再读。读回前不能拿旧版本再次提交。工单通知使用当前任务已知的工单 ID。调整工序不改变归属。单独调整工序时不再自动刷整个列表。保留其他操作触发的列表刷新。
- [ ] 复查同名工序换序、随卡切换、无变更、版本冲突、SOP 对应和历史。另验首次成功后他人修改再重试，不能把第一次提交结果当作最新详情。若读取失败，只能重试读取，明确提示已保存。
- [ ] 分别记录保存请求和整个窗口更新的 HTTP 次数、SQL 次数、响应字节与总耗时。拆开后留在详情页可能多一次 GET。不能只用保存接口变小来判断整次操作更快。

## 还有哪些结果应缩减？

| 范围 | 数量 | 查询、使用位置与建议 |
| --- | ---: | --- |
| 其他生产任务 | 7 | [新建、编辑](../apps/api/src/modules/production/tasks/application/production-task.service.ts#L176)和[五个状态操作](../apps/api/src/modules/production/tasks/application/production-task.service.ts#L331)都组装整份详情。[表单](../apps/admin-web/src/views/production/tasks/TaskFormDialog.vue#L990)和[状态弹窗](../apps/admin-web/src/views/production/tasks/TaskLifecycleDialog.vue#L351)用任务号提示，列表入口通常不需要整单。保留提示和通知所需的 ID、任务号、新旧工单归属和版本，详情打开时才重新加载。另查[批量任务下达](../apps/api/src/modules/production/tasks/application/production-task.service.ts#L409)，核对路线只用工序，却调用了整单查询。仍需保存下达时的随卡工序记录。 |
| 追踪卡 | 3 | [批量预制](../apps/api/src/modules/production/tracking/core/infrastructure/mysql-tracking.repository.ts#L398)后读取整批卡和关联资料，[打印与补打](../apps/admin-web/src/views/production/tracking/WorkbenchBulkCreateDialog.vue#L238)只需按原顺序返回 ID、卡号、盘量、单位。[作废](../apps/api/src/modules/production/tracking/core/infrastructure/mysql-tracking.repository.ts#L635)前保留限制校验及解绑，成功后核对卡 ID 再通知刷新。[更正报工](../apps/api/src/modules/production/tracking/core/infrastructure/mysql-tracking-visit.ts#L133)按[弹窗校验](../apps/admin-web/src/views/production/tracking/ReportCorrectionDialog.vue#L336)保留卡 ID、新版本、到站 ID、操作员 ID、投入量和报废量。三者均有机会省掉[保存后的整卡读取](../apps/api/src/modules/production/tracking/core/infrastructure/mysql-tracking-query.ts#L471)。预制时这组查询每批执行一次。 |
| 标准工序 | 3 | [新增、编辑、启停](../apps/api/src/modules/product/processes/infrastructure/mysql-process-step.repository.ts#L245)保留审计，按[页面](../apps/admin-web/src/views/product/ProcessesPage.vue#L421)实际校验返回保存摘要或状态。编辑和启停已有默认 SOP 的工序时，还可省去为响应补查的文件资料。新建无附件时本就没有这次 SQL。 |
| 工单 | 6 | [新建、编辑、下达、取消、完工、关闭](../apps/api/src/modules/production/application/work-order.service.ts#L101)均补人员和产出。[管理页](../apps/admin-web/src/views/production/work-orders/ProductionOrdersPage.vue#L567)仅在对应详情打开时使用整单。精简前区分[关联任务的用途](../apps/api/src/modules/production/infrastructure/mysql-work-order.repository.ts#L203)，完工及关闭仍须核对关联任务，不能用当前页代替。 |
| 明细回传 | 2 | [保存产品物料清单](../apps/api/src/modules/product/infrastructure/mysql-product-bom.repository.ts#L70)和[保存路线步骤](../apps/api/src/modules/product/routes/infrastructure/mysql-process-route.repository.ts#L277)后，页面校验版本和数组再关窗刷列表。调整[物料清单弹窗](../apps/admin-web/src/views/product/components/ProductBomDialog.vue#L245)和[路线编辑](../apps/admin-web/src/views/product/use-process-route-editor.ts#L103)，保留审计、附件引用、重试校验和版本。同步核对[路线说明](../apps/api/src/modules/product/routes/README.md)。 |
| 单行回传 | 7 | [现场人员](../apps/admin-web/src/views/system/PersonnelPage.vue#L360)两项、[供应商](../apps/admin-web/src/views/procurement/SuppliersPage.vue#L325)两项和[分类](../apps/admin-web/src/views/product/ProductCategoriesPage.vue#L405)三项。按提示与结果校验保留所需字段。部分主行读取也用于审计，不预计仅靠缩减响应就能少查一次。 |

## 哪些接口只返回 ID，仍要减少读取？

| 范围 | 数量 | 可以省掉什么 | 必须保留什么 |
| --- | ---: | --- | --- |
| 保存核算 | 1 | [保存时](../apps/api/src/modules/production/costs/infrastructure/mysql-task-cost.repository.ts#L164)读取上一版全部明细。[试算依据及新版本号](../apps/api/src/modules/production/costs/domain/task-cost.ts#L92)只需上一版 ID 和版本号。 | 任务锁、权限、本次领退料和取价、已确认产出、核算依据及新版本明细。查看汇总与历史仍要读取明细。 |
| 库存取消 | 3 | [普通出入库取消](../apps/api/src/modules/inventory/infrastructure/stock-write.ts#L264)和生产[领料](../apps/api/src/modules/inventory/production-stock/infrastructure/production-issue-write.ts#L179)、[退料](../apps/api/src/modules/inventory/production-stock/infrastructure/production-return-write.ts#L164)取消已锁定整单。取消没有改明细，[审计](../apps/api/src/modules/inventory/infrastructure/stock-write.ts#L330)可复用原明细。 | 重新核对取消后单头的版本、时间及发货解绑结果。不得套用到改变明细的记账和编辑。 |
| 新建发货 | 1 | [新建后立即关联出库](../apps/api/src/modules/inventory/shipments/infrastructure/shipment-write.ts#L73)时，审计已读回并锁定该发货单。[同一事务内关联](../apps/api/src/modules/inventory/shipments/infrastructure/shipment-link.ts#L95)可复用这行。 | 独立关联仍须锁定发货单。两种入口都应核对出库单、版本、发货数量和当前关联。 |

## 哪些查询要先测量再决定？

下列 9 项暂列已审查。实际执行前要先量出重复次数，并验证减少读取后业务结果不变。

- **需求与领料，3 项。** [分配](../apps/api/src/modules/inventory/allocation/infrastructure/mysql-material-allocation-write.ts#L96)、[领料更正](../apps/api/src/modules/inventory/production-stock/infrastructure/production-stock-corrections.ts#L72)可能对同组需求先算已领再算预留。[确认领料](../apps/api/src/modules/inventory/production-stock/infrastructure/production-issue-write.ts#L119)记账后会[逐项重新核对需求](../apps/api/src/modules/production/material-demand/infrastructure/task-material-execution.ts#L80)。分别比较 1 行和多行，区分写入前后的数量。保留任务、需求和批次的加锁顺序及逐项审计。
- **采购行，3 项。** [结束、恢复、取价](../apps/api/src/modules/procurement/infrastructure/mysql-purchase-order.repository.ts#L153)需要整单前后快照供历史比较。先看能否用已锁的其他行和改后的目标行重建同样的快照。结束时还要判断其他未结束行。
- **批次价格，1 项。** [采购入口](../apps/admin-web/src/views/procurement/PurchaseLineBatchDrawer.vue#L217)改价后会刷新批次价格及采购行对账。核对同时可见的内容、翻页和权限，记录两次读取是否都需要采购行合计。
- **登记到货，1 项。** [登记](../apps/api/src/modules/procurement/receipts/infrastructure/mysql-receipt.repository.ts#L91)少数行也可能锁整张采购单的明细。核对只锁选中行能否维持并发校验。管理端入口暂时隐藏。
- **删除草稿路线，1 项。** [删除前](../apps/api/src/modules/product/routes/infrastructure/mysql-process-route.repository.ts#L245)读取路线步骤以清理引用。核对能否只取有关步骤 ID，不能遗漏原 SOP 引用。

## 哪些结果要保留？

- **工作台当前盘。** [现场建卡、扫码、选操作员、确认报工](../apps/admin-web/src/views/production/tracking/ProductionWorkbenchOperationsPanel.vue#L950)直接使用整卡更新到站、操作员与版本。正常成功不用再查当前卡。仍要允许其他窗口、未确认结果和原请求重试核对最新数据。
- **短结果和必要凭据。** 账号、角色和会话有各自的身份与授权处理。采购、库存、产出、用料、刻码、异常和烤盘等操作使用单据 ID、ID 列表、版本、状态或变更数定位记录、刷新、核对或补打。返回短不代表可以省略核账、锁定、附件引用或事务审计。
- **第一轮已经精简。** 产品、物料的新增、编辑、启停共 6 项，工艺路线的新增、编辑、状态变更共 3 项。仍应保留独立的规格书读取权限，不要为确认保存重新查询所有附件。

## 提交检查还能发现哪些问题？

[现有检查](../scripts/architecture/openapi.mjs#L105)在本次快照中标出了 23 个直接复用查询结果类型或以 `DetailDto` 结尾的写操作。20 个列入待整改，3 个用于工作台当前盘。它们已在[基线](../scripts/architecture/baseline.json)中，因此“新增提示 0 项”不能用于判断存量问题是否解决。包在数组里的完整卡、短响应背后的多余查询都可能漏掉。

下一轮建议先在调整工序验证以下做法，再决定是否收紧[接口约定](api-conventions.md#一个接口需要查哪些数据)。计划新增第一项自动检查，后两项沿用现有审阅和验收要求。

- [ ] 对新增或扩大返回完整详情的普通写操作，连同嵌套对象和数组一起检查。例外按具体操作记录页面使用位置、避免的请求和复核条件。核实问题解决后再移除对应的基线记录，避免同一问题再次出现时被忽略。
- [ ] 独立审阅核对事务里每次读取的用途。必要时对照开发日志，拆开计算保存、详情、历史、列表和其他窗口的刷新。静态规则不能判断数据库锁、审计和重试是否需要某次查询。
- [ ] 同步检查 HTTP 响应、OpenAPI、生成请求、弹窗、首次成功和[原请求重试](api-conventions.md#避免重复办理)。同一个标识不得因结果格式调整再次执行业务写入。保存成功但刷新失败时只提示重新读取。

## 逐项清单

每个操作只计一次。点击操作名可查控制器。路径省略共同前缀 `/api`。结果列采用当前成功响应类型名，省略末尾的 `Dto`。分组对应上面的处理建议。

### 生产任务、用料和核算

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [confirmTaskInitialMaterials](../apps/api/src/modules/production/material-demand/presentation/task-material-demand.controller.ts#L116) | `POST /production/tasks/{id}/material-demands/actions/confirm-initial` | `TaskMaterialRequestResult` | 明确保留 |
| [addTaskMaterialDemands](../apps/api/src/modules/production/material-demand/presentation/task-material-demand.controller.ts#L132) | `POST /production/tasks/{id}/material-demands/actions/add-manual` | `TaskMaterialRequestResult` | 明确保留 |
| [closeTaskMaterialDemand](../apps/api/src/modules/production/material-demand/presentation/task-material-demand.controller.ts#L149) | `POST /production/tasks/{id}/material-demands/{demandId}/actions/close` | `TaskMaterialCloseResult` | 明确保留 |
| [saveTaskCost](../apps/api/src/modules/production/costs/presentation/task-cost.controller.ts#L86) | `POST /production/tasks/{id}/costs` | `WorkOrderIdParam` | 待整改 · 保存核算 |
| [createProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L237) | `POST /production/tasks` | `ProductionTaskDetail` | 待整改 · 其他任务 |
| [updateProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L254) | `PATCH /production/tasks/{id}` | `ProductionTaskDetail` | 待整改 · 其他任务 |
| [configureProductionTaskSteps](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L274) | `POST /production/tasks/{id}/actions/configure-steps` | `ProductionTaskDetail` | 待整改 · 调整工序 |
| [releaseProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L294) | `POST /production/tasks/{id}/actions/release` | `ProductionTaskDetail` | 待整改 · 其他任务 |
| [startProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L312) | `POST /production/tasks/{id}/actions/start` | `ProductionTaskDetail` | 待整改 · 其他任务 |
| [finishProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L330) | `POST /production/tasks/{id}/actions/finish` | `ProductionTaskDetail` | 待整改 · 其他任务 |
| [cancelProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L348) | `POST /production/tasks/{id}/actions/cancel` | `ProductionTaskDetail` | 待整改 · 其他任务 |
| [reopenProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L366) | `POST /production/tasks/{id}/actions/reopen` | `ProductionTaskDetail` | 待整改 · 其他任务 |

### 工单

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L149) | `POST /production/work-orders` | `WorkOrderDetail` | 待整改 · 工单 |
| [updateWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L185) | `PATCH /production/work-orders/{id}` | `WorkOrderDetail` | 待整改 · 工单 |
| [releaseWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L201) | `POST /production/work-orders/{id}/actions/release` | `WorkOrderDetail` | 待整改 · 工单 |
| [cancelWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L217) | `POST /production/work-orders/{id}/actions/cancel` | `WorkOrderDetail` | 待整改 · 工单 |
| [completeWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L234) | `POST /production/work-orders/{id}/actions/complete` | `WorkOrderDetail` | 待整改 · 工单 |
| [closeWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L257) | `POST /production/work-orders/{id}/actions/close` | `WorkOrderDetail` | 待整改 · 工单 |

### 生产追踪和烤盘

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createTaskStepReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L170) | `POST /production/tasks/{taskId}/work-reports` | `TrackingVisitParam` | 明确保留 |
| [createAuxiliaryReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L187) | `POST /production/auxiliary-reports` | `TrackingVisitParam` | 明确保留 |
| [correctAuxiliaryReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L203) | `POST /production/auxiliary-reports/{id}/actions/correct` | `TrackingVisitParam` | 明确保留 |
| [createProductionTrackingCard](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L270) | `POST /production/tasks/{taskId}/tracking-cards` | `TrackingCardDetail` | 明确保留 |
| [createProductionTrackingCards](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L288) | `POST /production/tasks/{taskId}/tracking-cards/bulk` | `TrackingCardsCreated` | 待整改 · 追踪卡 |
| [scanProductionTrackingCard](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L303) | `POST /production/tracking-cards/scan` | `TrackingScanResult` | 明确保留 |
| [assignProductionTrackingOperator](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L321) | `POST /production/tracking-visits/{id}/actions/assign-operator` | `TrackingCardDetail` | 明确保留 |
| [completeProductionTrackingVisit](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L336) | `POST /production/tracking-visits/{id}/actions/complete` | `TrackingCardDetail` | 明确保留 |
| [correctProductionTrackingReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L352) | `POST /production/tracking-visits/{id}/actions/correct-report` | `TrackingCardDetail` | 待整改 · 追踪卡 |
| [voidProductionTrackingCard](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L384) | `POST /production/tracking-cards/{cardId}/actions/void` | `TrackingCardDetail` | 待整改 · 追踪卡 |
| [registerBakingTray](../apps/api/src/modules/production/tracking/trays/presentation/baking-trays.controller.ts#L45) | `POST /production/baking-trays` | `BakingTrayResult` | 明确保留 |
| [registerBakingTrayBatch](../apps/api/src/modules/production/tracking/trays/presentation/baking-trays.controller.ts#L60) | `POST /production/baking-trays/batch` | `BakingTrayBatchResult` | 明确保留 |
| [editBakingTray](../apps/api/src/modules/production/tracking/trays/presentation/baking-trays.controller.ts#L77) | `PATCH /production/baking-trays/{id}` | `BakingTrayResult` | 明确保留 |
| [bindBakingTray](../apps/api/src/modules/production/tracking/trays/presentation/baking-trays.controller.ts#L92) | `POST /production/baking-trays/{id}/bind` | `BakingTrayResult` | 明确保留 |
| [unbindBakingTray](../apps/api/src/modules/production/tracking/trays/presentation/baking-trays.controller.ts#L107) | `POST /production/baking-trays/{id}/unbind` | `BakingTrayResult` | 明确保留 |
| [removeBakingTray](../apps/api/src/modules/production/tracking/trays/presentation/baking-trays.controller.ts#L122) | `POST /production/baking-trays/{id}/remove` | `BakingTrayResult` | 明确保留 |
| [checkProductionTrackingItemMarkAvailability](../apps/api/src/modules/production/tracking/events/presentation/http/tracking-events.controller.ts#L91) | `POST /production/tracking/item-marks/availability` | `TrackingItemMarkAvailabilityResult` | 只读 |
| [saveProductionTrackingItemMarks](../apps/api/src/modules/production/tracking/events/presentation/http/tracking-events.controller.ts#L121) | `POST /production/tracking/tasks/{taskId}/item-marks` | `SaveTrackingItemMarksResult` | 明确保留 |
| [createProductionTrackingAbnormality](../apps/api/src/modules/production/tracking/events/presentation/http/tracking-events.controller.ts#L196) | `POST /production/tracking/cards/{cardId}/abnormalities` | `TrackingCardEventResult` | 明确保留 |
| [correctProductionTrackingScrap](../apps/api/src/modules/production/tracking/events/presentation/http/tracking-events.controller.ts#L215) | `POST /production/tracking/cards/{cardId}/abnormalities/{abnormalityId}/actions/correct-scrap` | `TrackingCardEventResult` | 明确保留 |
| [adjustProductionTrackingQuantity](../apps/api/src/modules/production/tracking/events/presentation/http/tracking-events.controller.ts#L255) | `POST /production/tracking/cards/{cardId}/actions/adjust-quantity` | `TrackingCardEventResult` | 明确保留 |

### 确认和撤销产出

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [confirmProductionOutputs](../apps/api/src/modules/production/output/presentation/production-output.controller.ts#L53) | `POST /production/tasks/{id}/outputs` | `ConfirmProductionOutputsResult` | 明确保留 |
| [revokeProductionOutput](../apps/api/src/modules/production/output/presentation/production-output.controller.ts#L72) | `POST /production/outputs/{outputId}/actions/revoke` | `WorkOrderIdParam` | 明确保留 |

### 产品资料、物料和路线

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createProductCategory](../apps/api/src/modules/product/presentation/http/product-category.controller.ts#L85) | `POST /product/categories` | `ProductCategory` | 待整改 · 单行回传 |
| [updateProductCategory](../apps/api/src/modules/product/presentation/http/product-category.controller.ts#L100) | `PATCH /product/categories/{id}` | `ProductCategory` | 待整改 · 单行回传 |
| [setProductCategoryStatus](../apps/api/src/modules/product/presentation/http/product-category.controller.ts#L118) | `PATCH /product/categories/{id}/status` | `ProductCategory` | 待整改 · 单行回传 |
| [createProduct](../apps/api/src/modules/product/presentation/http/product.controller.ts#L138) | `POST /product/products` | `SavedProduct` | 已整改 |
| [updateProduct](../apps/api/src/modules/product/presentation/http/product.controller.ts#L152) | `PATCH /product/products/{id}` | `SavedProduct` | 已整改 |
| [updateProductBom](../apps/api/src/modules/product/presentation/http/product.controller.ts#L102) | `PUT /product/products/{id}/bom` | `ProductBom` | 待整改 · 明细回传 |
| [setProductStatus](../apps/api/src/modules/product/presentation/http/product.controller.ts#L170) | `PATCH /product/products/{id}/status` | `CatalogStatusResult` | 已整改 |
| [uploadTechnicalFile](../apps/api/src/modules/product/presentation/http/technical-file.controller.ts#L70) | `POST /product/technical-files` | `TechnicalFileUploadResult` | 明确保留 |
| [createMaterial](../apps/api/src/modules/product/materials/presentation/http/material.controller.ts#L72) | `POST /product/materials` | `SavedMaterial` | 已整改 |
| [updateMaterial](../apps/api/src/modules/product/materials/presentation/http/material.controller.ts#L89) | `PATCH /product/materials/{id}` | `SavedMaterial` | 已整改 |
| [setMaterialStatus](../apps/api/src/modules/product/materials/presentation/http/material.controller.ts#L104) | `PATCH /product/materials/{id}/status` | `CatalogStatusResult` | 已整改 |
| [createProcessStep](../apps/api/src/modules/product/processes/presentation/http/process-step.controller.ts#L100) | `POST /product/process-steps` | `ProcessStep` | 待整改 · 标准工序 |
| [updateProcessStep](../apps/api/src/modules/product/processes/presentation/http/process-step.controller.ts#L114) | `PATCH /product/process-steps/{id}` | `ProcessStep` | 待整改 · 标准工序 |
| [setProcessStepStatus](../apps/api/src/modules/product/processes/presentation/http/process-step.controller.ts#L132) | `PATCH /product/process-steps/{id}/status` | `ProcessStep` | 待整改 · 标准工序 |
| [createProcessRoute](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L92) | `POST /product/process-routes` | `SavedProcessRoute` | 已整改 |
| [updateProcessRoute](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L106) | `PATCH /product/process-routes/{id}` | `SavedProcessRoute` | 已整改 |
| [deleteProcessRoute](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L135) | `DELETE /product/process-routes/{id}` | 无正文 | 已审查 · 删除草稿路线 |
| [setProcessRouteStatus](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L120) | `PATCH /product/process-routes/{id}/status` | `ProcessRouteStatusResult` | 已整改 |
| [replaceProcessRouteSteps](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L158) | `PUT /product/process-routes/{id}/steps` | `ProcessRouteSteps` | 待整改 · 明细回传 |

### 库存、分配、定价和发货

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createInventoryOrder](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L615) | `POST /inventory/orders/{direction}` | `InventoryCommandResult` | 明确保留 |
| [updateInventoryOrder](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L637) | `PATCH /inventory/orders/{direction}/{id}` | `InventoryCommandResult` | 明确保留 |
| [correctInventoryLine](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L379) | `POST /inventory/orders/{direction}/{id}/lines/{lineId}/corrections` | `InventoryCommandResult` | 已审查 · 需求与领料 |
| [confirmOutputInbound](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L410) | `POST /inventory/output-inbounds/actions/confirm` | `InventoryCommandResult` | 明确保留 |
| [updateInventoryBatchDetails](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L476) | `PATCH /inventory/batches/{id}/details` | `InventoryCommandResult` | 明确保留 |
| [updateInventoryBatchStatus](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L492) | `PATCH /inventory/batches/{id}/status` | `InventoryCommandResult` | 明确保留 |
| [updateInventoryBatchSupplier](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L506) | `PATCH /inventory/batches/{id}/supplier` | `InventoryCommandResult` | 明确保留 |
| [createShipmentOutbound](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L531) | `POST /inventory/shipment-outbounds` | `InventoryCommandResult` | 明确保留 |
| [updateShipmentOutbound](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L553) | `PUT /inventory/shipment-outbounds/{id}` | `InventoryCommandResult` | 明确保留 |
| [createPurchaseInbound](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L575) | `POST /inventory/purchase-inbounds` | `InventoryCommandResult` | 明确保留 |
| [updatePurchaseInbound](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L589) | `PATCH /inventory/purchase-inbounds/{id}` | `InventoryCommandResult` | 明确保留 |
| [confirmInventoryOrder](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L668) | `POST /inventory/orders/{direction}/{id}/actions/confirm` | `InventoryCommandResult` | 明确保留 |
| [cancelInventoryOrder](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L699) | `POST /inventory/orders/{direction}/{id}/actions/cancel` | `InventoryCommandResult` | 待整改 · 库存取消 |
| [createShipment](../apps/api/src/modules/inventory/shipments/presentation/shipment.controller.ts#L152) | `POST /inventory/shipments` | `InventoryCommandResult` | 待整改 · 新建发货 |
| [updateShipment](../apps/api/src/modules/inventory/shipments/presentation/shipment.controller.ts#L169) | `PUT /inventory/shipments/{id}` | `InventoryCommandResult` | 明确保留 |
| [linkShipment](../apps/api/src/modules/inventory/shipments/presentation/shipment.controller.ts#L188) | `POST /inventory/shipments/{id}/link` | `InventoryCommandResult` | 明确保留 |
| [createStorageLocation](../apps/api/src/modules/inventory/storage-locations/presentation/storage-location.controller.ts#L65) | `POST /inventory/storage-locations` | `InventoryCommandResult` | 明确保留 |
| [updateStorageLocation](../apps/api/src/modules/inventory/storage-locations/presentation/storage-location.controller.ts#L78) | `PATCH /inventory/storage-locations/{id}` | 无正文 | 明确保留 |
| [allocateInventoryMaterial](../apps/api/src/modules/inventory/allocation/presentation/material-allocation.controller.ts#L106) | `POST /inventory/material-allocations` | `AllocateMaterialResult` | 已审查 · 需求与领料 |
| [releaseInventoryMaterialAllocation](../apps/api/src/modules/inventory/allocation/presentation/material-allocation.controller.ts#L125) | `POST /inventory/material-allocations/{id}/release` | `InventoryCommandResult` | 明确保留 |
| [createProductionIssue](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L119) | `POST /inventory/production-issues` | `InventoryCommandResult` | 明确保留 |
| [createProductionReturn](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L130) | `POST /inventory/production-returns` | `InventoryCommandResult` | 明确保留 |
| [confirmProductionIssue](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L142) | `POST /inventory/production-issues/{id}/actions/confirm` | `InventoryCommandResult` | 已审查 · 需求与领料 |
| [confirmProductionReturn](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L159) | `POST /inventory/production-returns/{id}/actions/confirm` | `InventoryCommandResult` | 明确保留 |
| [cancelProductionIssue](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L176) | `POST /inventory/production-issues/{id}/actions/cancel` | `InventoryCommandResult` | 待整改 · 库存取消 |
| [cancelProductionReturn](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L193) | `POST /inventory/production-returns/{id}/actions/cancel` | `InventoryCommandResult` | 待整改 · 库存取消 |
| [updateInventoryBatchPricing](../apps/api/src/modules/inventory/pricing/presentation/inventory-pricing.controller.ts#L60) | `PATCH /inventory/batches/{batchId}/pricing` | `BatchPricingUpdateResult` | 已审查 · 批次价格 |

### 供应商、采购和到货

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createSupplier](../apps/api/src/modules/procurement/presentation/http/supplier.controller.ts#L49) | `POST /procurement/suppliers` | `SupplierItem` | 待整改 · 单行回传 |
| [updateSupplier](../apps/api/src/modules/procurement/presentation/http/supplier.controller.ts#L59) | `PATCH /procurement/suppliers/{id}` | `SupplierItem` | 待整改 · 单行回传 |
| [createPurchaseOrder](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L227) | `POST /procurement/purchase-orders` | `DocumentResult` | 明确保留 |
| [createDemandPurchaseOrders](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L183) | `POST /procurement/purchase-orders/from-demands` | `DemandPurchaseResult` | 明确保留 |
| [updatePurchaseOrder](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L240) | `PATCH /procurement/purchase-orders/{id}` | `DocumentResult` | 明确保留 |
| [placePurchaseOrder](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L255) | `POST /procurement/purchase-orders/{id}/actions/place` | `DocumentResult` | 明确保留 |
| [cancelPurchaseOrder](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L270) | `POST /procurement/purchase-orders/{id}/actions/cancel` | `DocumentResult` | 明确保留 |
| [closePurchaseOrder](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L285) | `POST /procurement/purchase-orders/{id}/actions/close` | `DocumentResult` | 明确保留 |
| [closePurchaseOrderLine](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L300) | `POST /procurement/purchase-order-lines/{id}/actions/close` | `DocumentResult` | 已审查 · 采购行 |
| [reopenPurchaseOrderLine](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L315) | `POST /procurement/purchase-order-lines/{id}/actions/reopen` | `DocumentResult` | 已审查 · 采购行 |
| [correctPurchaseOrderAmounts](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L333) | `POST /procurement/purchase-orders/{id}/actions/correct-amounts` | `DocumentResult` | 明确保留 |
| [updatePurchaseOrderLinePricing](../apps/api/src/modules/procurement/presentation/http/purchase-order.controller.ts#L352) | `POST /procurement/purchase-order-lines/{id}/actions/pricing` | `DocumentResult` | 已审查 · 采购行 |
| [recordReceiptHandling](../apps/api/src/modules/procurement/receipts/presentation/http/receipt.controller.ts#L173) | `POST /procurement/receipt-lines/{id}/handlings` | `ReceiptCommandResult` | 明确保留 |
| [confirmPurchaseReceipt](../apps/api/src/modules/procurement/receipts/presentation/http/receipt.controller.ts#L139) | `POST /procurement/receipts/actions/confirm` | `ReceiptCommandResult` | 已审查 · 登记到货 |
| [voidPurchaseReceipt](../apps/api/src/modules/procurement/receipts/presentation/http/receipt.controller.ts#L156) | `POST /procurement/receipts/{id}/actions/void` | `ReceiptCommandResult` | 明确保留 |

### 进料检验

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [saveIncomingInspectionReport](../apps/api/src/modules/procurement/inspection/presentation/purchase-inspection.controller.ts#L100) | `POST /quality/inbound-inspections/receipt-lines/{id}/reports` | `DocumentResult` | 明确保留 |

### 认证、账号、角色、现场人员和附件

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [login](../apps/api/src/modules/identity/presentation/http/auth.controller.ts#L57) | `POST /auth/login` | `AuthSession` | 明确保留 |
| [refreshSession](../apps/api/src/modules/identity/presentation/http/auth.controller.ts#L83) | `POST /auth/refresh` | `AuthSession` | 明确保留 |
| [logout](../apps/api/src/modules/identity/presentation/http/auth.controller.ts#L101) | `POST /auth/logout` | 无正文 | 明确保留 |
| [changeCurrentPassword](../apps/api/src/modules/identity/presentation/http/auth.controller.ts#L152) | `POST /auth/change-password` | 无正文 | 明确保留 |
| [createIdentityUser](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L95) | `POST /identity/users` | `IdentityUserCreated` | 明确保留 |
| [updateIdentityUser](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L109) | `PATCH /identity/users/{id}` | 无正文 | 明确保留 |
| [assignIdentityUserRoles](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L131) | `PUT /identity/users/{id}/roles` | 无正文 | 明确保留 |
| [batchResetIdentityUserPasswords](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L154) | `POST /identity/users/batch-reset-password` | 无正文 | 明确保留 |
| [resetIdentityUserPassword](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L172) | `POST /identity/users/{id}/reset-password` | 无正文 | 明确保留 |
| [enableIdentityUser](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L190) | `POST /identity/users/{id}/enable` | 无正文 | 明确保留 |
| [disableIdentityUser](../apps/api/src/modules/identity/presentation/http/identity-account.controller.ts#L204) | `POST /identity/users/{id}/disable` | 无正文 | 明确保留 |
| [createIdentityRole](../apps/api/src/modules/identity/presentation/http/identity-role.controller.ts#L65) | `POST /identity/roles` | `IdentityRoleCreated` | 明确保留 |
| [updateIdentityRole](../apps/api/src/modules/identity/presentation/http/identity-role.controller.ts#L75) | `PATCH /identity/roles/{id}` | 无正文 | 明确保留 |
| [deleteIdentityRole](../apps/api/src/modules/identity/presentation/http/identity-role.controller.ts#L90) | `DELETE /identity/roles/{id}` | 无正文 | 明确保留 |
| [setIdentityRolePermissions](../apps/api/src/modules/identity/presentation/http/identity-role.controller.ts#L114) | `PUT /identity/roles/{id}/permissions` | 无正文 | 明确保留 |
| [createPersonnel](../apps/api/src/modules/identity/presentation/http/personnel.controller.ts#L54) | `POST /identity/personnel` | `PersonnelItem` | 待整改 · 单行回传 |
| [updatePersonnel](../apps/api/src/modules/identity/presentation/http/personnel.controller.ts#L61) | `PATCH /identity/personnel/{id}` | `PersonnelItem` | 待整改 · 单行回传 |
| [trashAttachment](../apps/api/src/modules/attachment/presentation/http/attachment.controller.ts#L74) | `POST /attachments/{id}/trash` | `AttachmentLifecycleResult` | 明确保留 |
| [purgeAttachment](../apps/api/src/modules/attachment/presentation/http/attachment.controller.ts#L88) | `POST /attachments/{id}/purge` | `AttachmentLifecycleResult` | 明确保留 |
