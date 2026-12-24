# 附件管理

附件模块登记文件、读取对象、保存业务引用和办理清理。产品的文件用途、选取条件和保存权限由[产品资料](../product/docs/technical-files.md)维护。

## 怎样查找和处理附件？

在「系统管理 → 附件管理」，用「文件名」查显示文件名或上传时的原始名称，也可选择类型和状态。展开「更多筛选」可选引用情况、填写版本号。不选状态时显示全部状态。

文件名和版本号可以只填一部分，`%`、`_`、`!` 按普通字符查。版本号只查 SOP 的业务版本号。规格书没有版本号，填写该条件后不会查到规格书。点「查询」或按回车，只列同时符合所有条件的文件。「重置」清空全部条件。

原始名称与显示文件名不同时，列表会同时显示两者。有版本号的文件会在文件名下方显示版本号。上传人和引用登记人显示账号当前姓名，账号停用后仍可显示。

| 操作 | HTTP 入口 | 权限 |
| --- | --- | --- |
| 查看附件列表 | `GET /api/attachments` | `system:attachments:view` |
| 查看附件引用 | `GET /api/attachments/:id/references` | `system:attachments:view` |
| 预览和下载仍保留的对象 | `GET /api/attachments/:id/content` | `system:attachments:download` |
| 移入回收站 | `POST /api/attachments/:id/trash` | `system:attachments:manage` |
| 清理回收站文件 | `POST /api/attachments/:id/purge` | `system:attachments:manage` |

移入回收站和清理都需提交列表上的当前 `version`。附件有引用、版本已变化或当前状态不允许时，服务端拒绝办理。清理失败时，响应包含已保存的失败状态和错误码。批量操作逐项提交和显示结果。

## 业务模块怎样使用附件？

通过 [public.ts](public.ts) 调用 `AttachmentService` 上传和读取文件。单独调用批量元数据查询可以显示历史资料。保存关联时，由业务模块先检查权限、状态和版本并锁定业务记录，再在同一事务中通过 `AttachmentReferenceService` 替换引用。需要单独校验附件可用于写入时，在业务事务中调用 `requireAvailable`。

各状态允许的操作、清理重试和存储配置见[附件生命周期](docs/lifecycle.md)，表及字段见[数据库设计](docs/database.md)。筛选验收见[附件和技术文件验收清单](docs/list-filters-checklist.md)。
