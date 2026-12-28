# 保存一次单据，哪些查询可以省掉？

[第一轮清单](api-query-checklist.md)之后，以 `3cc2a61` 为起点继续核对写入和窗口刷新。本轮列入待整改的 **34 项已全部处理**。其中 29 项缩减了保存结果，另 5 项只调整事务内的读取。9 项待测量的问题单独列出。模糊查询不在本轮范围内。

## 清单覆盖哪些操作？

OpenAPI 和管理端生成请求共 258 个操作。136 个 GET 以外，逐项核对了 89 个 POST、25 个 PATCH、6 个 PUT、2 个 DELETE。下方[逐项清单](#逐项清单)按操作名列出 122 项，含登录、会话和一个只读的 POST。

| 结论 | 数量 | 核对范围 |
| --- | ---: | --- |
| 已整改 | 43 | 本轮 34 项，加上 `d39b3fb` 已精简的产品、物料和路线 9 项。 |
| 已审查 | 9 | 已查明数据用途，仍需测量并验证锁、审计或刷新成本。保留现有实现。 |
| 明确保留 | 69 | 当前结果有用途，或未发现为回传详情而补查的证据。 |
| 只读 | 1 | 检查实物码是否占用，不写数据。 |

## 调整工序后怎样更新任务窗口？

`POST /api/production/tasks/{id}/actions/configure-steps` 只返回 `id` 和 `version`。[任务页](../apps/admin-web/src/views/production/tasks/ProductionTasksPage.vue)确认已保存后，重读仍打开的这张任务和变更记录。切到其他标签时推迟到返回再读。读取失败时提示刷新详情，不能用旧版本再次提交。列表没有工序、版本或更新时间，单独调整工序不刷新列表。

同一张开发任务有 3 道工序。先换序，再恢复。下表分别列出两次操作，SQL 次数含鉴权，字节数按 HTTP 响应正文计算。

| 范围 | 改动前 | 本轮 |
| --- | --- | --- |
| 只看保存 | 每次 1 个请求，15 次 SQL，1,868 字节 | 每次 1 个请求，11 次 SQL，23 字节 |
| 保存和当前窗口更新 | 保存、历史、列表共 3 个请求，26 次 SQL | 保存、详情、历史共 3 个请求，24 次 SQL |
| 窗口更新合计响应 | 17,062 和 16,547 字节 | 11,136 和 11,537 字节 |
| 本机请求合计耗时 | 373 和 320 毫秒 | 266 和 279 毫秒 |

这些是开发库样本。两次换序之间历史内容会变化，耗时不含浏览器渲染。不能据此推算生产环境的延迟。第一轮从 17 次降到 15 次 SQL 的记录见[此前测量](api-query-verification.md#怎样看这些数字)。

- [x] 核对同名工序换序、随卡切换、SOP 对应和差异历史。无变化时版本不变，不追加历史。
- [x] 旧版本或同一标识改用其他内容提交返回 409。原请求重试取回首次结果，后续改动仍保留。页面另读最新详情。
- [x] 用页面函数模拟读取失败、切换标签和换任务。已保存的提示不会带到另一张任务。未在浏览器逐项点击验收。

## 各批改了什么？

| 范围 | 项数 | 提交 | 实际核对 |
| --- | ---: | --- | --- |
| 调整工序 | 1 | `f7781c2` | 只返回任务 ID 和版本，详情和历史按当前窗口重新读取。 |
| 其他任务操作 | 7 | `f3b01ee` | 新建、编辑和五项状态操作返回任务 ID、任务号、版本、所属工单 ID。核对分派、技术准备、下达、开工、提前结束、重新打开和取消。列表仍刷新。 |
| 追踪卡 | 3 | `37a9a23` | 预制 11 件，按 5、5、1 返回打印资料，重试顺序一致。作废只返回卡 ID。更正报工返回卡 ID、卡版本、到站 ID、操作员 ID、投入量和报废量。未连接实体打印机。 |
| 保存核算 | 1 | `dbc4ee1` | 上一版只读 ID 和版本号。保存第 3 版，复查第 2 版明细和新总额，旧依据重新提交返回 409。 |
| 库存取消、新建发货 | 4 | `dbc4ee1` | 普通入库、生产领料、生产退料取消复用已锁明细并重读单头。新建发货后立即关联复用本事务已锁的发货单。核对过期版本、关联结果和取消发货出库后解绑。 |
| 标准工序 | 3 | `a0bcd28` | 新增和编辑返回 ID、版本、编码、名称。启停只返回 ID 和状态。保存不再为响应补查默认 SOP。 |
| 工单 | 6 | `4d41507` | 只返回 ID、工单号、版本。无任务或仍有任务执行时不能完工，任务结束后可完工再归档。未生产关闭仍核对全部任务状态，已完工归档不再查任务。 |
| 物料清单、路线工序 | 2 | `e08d277` | 保存返回对应 ID 和版本。核对清单修改、恢复、原请求重试、过期版本及同一标准工序在不同位置的顺序。 |
| 现场人员、供应商、分类 | 7 | `06e2896` | 现场人员新增返回 ID，编辑成功为 204。供应商返回 ID 和名称。分类返回标识、版本、编码和名称，启停返回 ID 和状态。保留审计需要的主行读取。 |

以上写操作通过独立开发库的真实接口验收。调整保存结果时同步核对生成请求、管理端调用和适用的原请求重试。未逐一验证所有权限组合和跨窗口并发。

## 哪些查询要先测量再决定？

以下 9 项已做源码核对，暂未完成并发或整次操作的对比测量。

- [ ] **需求与领料，3 项。** [分配](../apps/api/src/modules/inventory/allocation/infrastructure/mysql-material-allocation-write.ts)对同一需求分别统计已领和预留。先测能否一次汇总，保留批次的跨需求核对。[领料更正](../apps/api/src/modules/inventory/production-stock/infrastructure/production-stock-corrections.ts)还要核对原分配的状态和上限。[确认领料](../apps/api/src/modules/inventory/production-stock/infrastructure/production-issue-write.ts)记账后按需求重新核算，不能复用写入前的数量。比较单行、同需求多批次、多需求和同时释放或更正的结果。
- [ ] **采购行，3 项。** [结束、恢复、取价](../apps/api/src/modules/procurement/infrastructure/mysql-purchase-order.repository.ts)的历史比较需要整单前后明细。先验证只重读改过的行、按原顺序合并能否得到相同历史。结束时仍要判断其他未结束行。
- [ ] **批次价格，1 项。** [采购入口](../apps/admin-web/src/views/procurement/PurchaseLineBatchDrawer.vue)改价后批次价和采购行核对都会读取报价和累计入库量。先比较直接关闭与返回原分页两种操作的总请求，核对查看范围和最新合计。
- [ ] **登记到货，1 项。** [登记](../apps/api/src/modules/procurement/receipts/infrastructure/mysql-receipt.repository.ts)时锁定采购单和明细。缩小锁定范围前要验证同时结束、恢复采购行、取消采购单和补发时的结果。管理端入口暂时隐藏。
- [ ] **删除草稿路线，1 项。** [删除前](../apps/api/src/modules/product/routes/infrastructure/mysql-process-route.repository.ts)要清理步骤的 SOP 引用。只取有关步骤 ID 可以缩减字段，仍需一次读取。先核对停用步骤、重复工序和已有引用是否都能正确清理。

## 怎样避免再次回传整张单据？

- [x] `05f2180` 将写操作直接或嵌套引用完整查询结果的检查改为阻止提交。工作台现场建卡、扫码、选操作员、确认报工直接更新当前盘，登录和刷新会话直接使用当前用户。对应调用和复核条件见[架构检查](architecture-checks.md#写接口什么时候能返回详情)。
- [x] 用嵌套对象、重复引用、数组、字典、组合类型和递归引用核对检查结果。已登记的例外即使字段总数不变，替换字段也会被发现。
- [x] 每批独立审阅后端读取和页面刷新。静态检查无法发现短响应背后多查的资料，仍要核对锁、审计和[避免重复办理](api-conventions.md#避免重复办理)所需的读取。

## 逐项清单

每个操作只计一次。点击操作名可查控制器。路径省略共同前缀 `/api`。结果列采用当前成功响应类型名，省略末尾的 `Dto`。无正文表示成功状态为 204。

### 生产任务、用料和核算

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [confirmTaskInitialMaterials](../apps/api/src/modules/production/material-demand/presentation/task-material-demand.controller.ts#L116) | `POST /production/tasks/{id}/material-demands/actions/confirm-initial` | `TaskMaterialRequestResult` | 明确保留 |
| [addTaskMaterialDemands](../apps/api/src/modules/production/material-demand/presentation/task-material-demand.controller.ts#L132) | `POST /production/tasks/{id}/material-demands/actions/add-manual` | `TaskMaterialRequestResult` | 明确保留 |
| [closeTaskMaterialDemand](../apps/api/src/modules/production/material-demand/presentation/task-material-demand.controller.ts#L149) | `POST /production/tasks/{id}/material-demands/{demandId}/actions/close` | `TaskMaterialCloseResult` | 明确保留 |
| [saveTaskCost](../apps/api/src/modules/production/costs/presentation/task-cost.controller.ts#L86) | `POST /production/tasks/{id}/costs` | `WorkOrderIdParam` | 已整改 · 保存核算 |
| [createProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L239) | `POST /production/tasks` | `SavedProductionTask` | 已整改 · 其他任务 |
| [updateProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L256) | `PATCH /production/tasks/{id}` | `SavedProductionTask` | 已整改 · 其他任务 |
| [configureProductionTaskSteps](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L276) | `POST /production/tasks/{id}/actions/configure-steps` | `SavedTaskSteps` | 已整改 · 调整工序 |
| [releaseProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L296) | `POST /production/tasks/{id}/actions/release` | `SavedProductionTask` | 已整改 · 其他任务 |
| [startProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L314) | `POST /production/tasks/{id}/actions/start` | `SavedProductionTask` | 已整改 · 其他任务 |
| [finishProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L332) | `POST /production/tasks/{id}/actions/finish` | `SavedProductionTask` | 已整改 · 其他任务 |
| [cancelProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L350) | `POST /production/tasks/{id}/actions/cancel` | `SavedProductionTask` | 已整改 · 其他任务 |
| [reopenProductionTask](../apps/api/src/modules/production/tasks/presentation/http/production-task.controller.ts#L368) | `POST /production/tasks/{id}/actions/reopen` | `SavedProductionTask` | 已整改 · 其他任务 |

### 工单

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L150) | `POST /production/work-orders` | `SavedWorkOrder` | 已整改 · 工单 |
| [updateWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L186) | `PATCH /production/work-orders/{id}` | `SavedWorkOrder` | 已整改 · 工单 |
| [releaseWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L202) | `POST /production/work-orders/{id}/actions/release` | `SavedWorkOrder` | 已整改 · 工单 |
| [cancelWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L218) | `POST /production/work-orders/{id}/actions/cancel` | `SavedWorkOrder` | 已整改 · 工单 |
| [completeWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L235) | `POST /production/work-orders/{id}/actions/complete` | `SavedWorkOrder` | 已整改 · 工单 |
| [closeWorkOrder](../apps/api/src/modules/production/presentation/http/work-order.controller.ts#L258) | `POST /production/work-orders/{id}/actions/close` | `SavedWorkOrder` | 已整改 · 工单 |

### 生产追踪和烤盘

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createTaskStepReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L172) | `POST /production/tasks/{taskId}/work-reports` | `TrackingVisitParam` | 明确保留 |
| [createAuxiliaryReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L189) | `POST /production/auxiliary-reports` | `TrackingVisitParam` | 明确保留 |
| [correctAuxiliaryReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L205) | `POST /production/auxiliary-reports/{id}/actions/correct` | `TrackingVisitParam` | 明确保留 |
| [createProductionTrackingCard](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L272) | `POST /production/tasks/{taskId}/tracking-cards` | `TrackingCardDetail` | 明确保留 |
| [createProductionTrackingCards](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L290) | `POST /production/tasks/{taskId}/tracking-cards/bulk` | `TrackingCardsCreated` | 已整改 · 追踪卡 |
| [scanProductionTrackingCard](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L305) | `POST /production/tracking-cards/scan` | `TrackingScanResult` | 明确保留 |
| [assignProductionTrackingOperator](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L323) | `POST /production/tracking-visits/{id}/actions/assign-operator` | `TrackingCardDetail` | 明确保留 |
| [completeProductionTrackingVisit](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L338) | `POST /production/tracking-visits/{id}/actions/complete` | `TrackingCardDetail` | 明确保留 |
| [correctProductionTrackingReport](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L354) | `POST /production/tracking-visits/{id}/actions/correct-report` | `CorrectTrackingReportResult` | 已整改 · 追踪卡 |
| [voidProductionTrackingCard](../apps/api/src/modules/production/tracking/core/presentation/http/tracking.controller.ts#L386) | `POST /production/tracking-cards/{cardId}/actions/void` | `VoidedTrackingCard` | 已整改 · 追踪卡 |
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
| [createProductCategory](../apps/api/src/modules/product/presentation/http/product-category.controller.ts#L89) | `POST /product/categories` | `SavedProductCategory` | 已整改 · 单行回传 |
| [updateProductCategory](../apps/api/src/modules/product/presentation/http/product-category.controller.ts#L104) | `PATCH /product/categories/{id}` | `SavedProductCategory` | 已整改 · 单行回传 |
| [setProductCategoryStatus](../apps/api/src/modules/product/presentation/http/product-category.controller.ts#L122) | `PATCH /product/categories/{id}/status` | `CatalogStatusResult` | 已整改 · 单行回传 |
| [createProduct](../apps/api/src/modules/product/presentation/http/product.controller.ts#L139) | `POST /product/products` | `SavedProduct` | 已整改 |
| [updateProduct](../apps/api/src/modules/product/presentation/http/product.controller.ts#L153) | `PATCH /product/products/{id}` | `SavedProduct` | 已整改 |
| [updateProductBom](../apps/api/src/modules/product/presentation/http/product.controller.ts#L103) | `PUT /product/products/{id}/bom` | `SavedProductBom` | 已整改 · 明细回传 |
| [setProductStatus](../apps/api/src/modules/product/presentation/http/product.controller.ts#L171) | `PATCH /product/products/{id}/status` | `CatalogStatusResult` | 已整改 |
| [uploadTechnicalFile](../apps/api/src/modules/product/presentation/http/technical-file.controller.ts#L70) | `POST /product/technical-files` | `TechnicalFileUploadResult` | 明确保留 |
| [createMaterial](../apps/api/src/modules/product/materials/presentation/http/material.controller.ts#L72) | `POST /product/materials` | `SavedMaterial` | 已整改 |
| [updateMaterial](../apps/api/src/modules/product/materials/presentation/http/material.controller.ts#L89) | `PATCH /product/materials/{id}` | `SavedMaterial` | 已整改 |
| [setMaterialStatus](../apps/api/src/modules/product/materials/presentation/http/material.controller.ts#L104) | `PATCH /product/materials/{id}/status` | `CatalogStatusResult` | 已整改 |
| [createProcessStep](../apps/api/src/modules/product/processes/presentation/http/process-step.controller.ts#L102) | `POST /product/process-steps` | `SavedProcessStep` | 已整改 · 标准工序 |
| [updateProcessStep](../apps/api/src/modules/product/processes/presentation/http/process-step.controller.ts#L116) | `PATCH /product/process-steps/{id}` | `SavedProcessStep` | 已整改 · 标准工序 |
| [setProcessStepStatus](../apps/api/src/modules/product/processes/presentation/http/process-step.controller.ts#L134) | `PATCH /product/process-steps/{id}/status` | `CatalogStatusResult` | 已整改 · 标准工序 |
| [createProcessRoute](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L93) | `POST /product/process-routes` | `SavedProcessRoute` | 已整改 |
| [updateProcessRoute](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L107) | `PATCH /product/process-routes/{id}` | `SavedProcessRoute` | 已整改 |
| [deleteProcessRoute](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L136) | `DELETE /product/process-routes/{id}` | 无正文 | 已审查 · 删除草稿路线 |
| [setProcessRouteStatus](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L121) | `PATCH /product/process-routes/{id}/status` | `ProcessRouteStatusResult` | 已整改 |
| [replaceProcessRouteSteps](../apps/api/src/modules/product/routes/presentation/http/process-route.controller.ts#L159) | `PUT /product/process-routes/{id}/steps` | `SavedProcessRouteSteps` | 已整改 · 明细回传 |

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
| [cancelInventoryOrder](../apps/api/src/modules/inventory/presentation/http/inventory.controller.ts#L699) | `POST /inventory/orders/{direction}/{id}/actions/cancel` | `InventoryCommandResult` | 已整改 · 库存取消 |
| [createShipment](../apps/api/src/modules/inventory/shipments/presentation/shipment.controller.ts#L152) | `POST /inventory/shipments` | `InventoryCommandResult` | 已整改 · 新建发货 |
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
| [cancelProductionIssue](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L176) | `POST /inventory/production-issues/{id}/actions/cancel` | `InventoryCommandResult` | 已整改 · 库存取消 |
| [cancelProductionReturn](../apps/api/src/modules/inventory/production-stock/presentation/production-stock.controller.ts#L193) | `POST /inventory/production-returns/{id}/actions/cancel` | `InventoryCommandResult` | 已整改 · 库存取消 |
| [updateInventoryBatchPricing](../apps/api/src/modules/inventory/pricing/presentation/inventory-pricing.controller.ts#L60) | `PATCH /inventory/batches/{batchId}/pricing` | `BatchPricingUpdateResult` | 已审查 · 批次价格 |

### 供应商、采购和到货

| 操作 | 方法与路径 | 当前结果 | 结论 |
| --- | --- | --- | --- |
| [createSupplier](../apps/api/src/modules/procurement/presentation/http/supplier.controller.ts#L49) | `POST /procurement/suppliers` | `SavedSupplier` | 已整改 · 单行回传 |
| [updateSupplier](../apps/api/src/modules/procurement/presentation/http/supplier.controller.ts#L62) | `PATCH /procurement/suppliers/{id}` | `SavedSupplier` | 已整改 · 单行回传 |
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
| [createPersonnel](../apps/api/src/modules/identity/presentation/http/personnel.controller.ts#L65) | `POST /identity/personnel` | `PersonnelCreated` | 已整改 · 单行回传 |
| [updatePersonnel](../apps/api/src/modules/identity/presentation/http/personnel.controller.ts#L75) | `PATCH /identity/personnel/{id}` | 无正文 | 已整改 · 单行回传 |
| [trashAttachment](../apps/api/src/modules/attachment/presentation/http/attachment.controller.ts#L74) | `POST /attachments/{id}/trash` | `AttachmentLifecycleResult` | 明确保留 |
| [purgeAttachment](../apps/api/src/modules/attachment/presentation/http/attachment.controller.ts#L88) | `POST /attachments/{id}/purge` | `AttachmentLifecycleResult` | 明确保留 |
