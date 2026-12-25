# 附件管理

附件模块登记文件、读取对象、保存业务引用和办理清理。规格书和 SOP 的通用上传、下载权限见[技术文件](../product/docs/technical-files.md)。要为本次生产单独上传装配图等 SOP，见[生产任务的技术准备](../production/tasks/README.md)。

## 怎样查找和处理附件？

在“系统管理 → 附件管理”按文件名、原始名称或版本搜索，也可按用途、引用状态和生命周期筛选。省略生命周期时显示全部状态。上传人和引用登记人显示账号当前姓名，账号停用后仍可显示。

| 操作 | HTTP 入口 | 权限 |
| --- | --- | --- |
| 查看附件列表 | `GET /api/attachments` | `system:attachments:view` |
| 查看附件引用 | `GET /api/attachments/:id/references` | `system:attachments:view` |
| 预览和下载仍保留的对象 | `GET /api/attachments/:id/content` | `system:attachments:download` |
| 移入回收站 | `POST /api/attachments/:id/trash` | `system:attachments:manage` |
| 清理回收站文件 | `POST /api/attachments/:id/purge` | `system:attachments:manage` |

有下载权限且文件仍可读取时，点「预览」或「预览（试用）」在当前页面查看。[支持的格式和 CAD 预览限制](../product/docs/technical-files.md#怎样预览附件)与技术文件共用。已清理的文件无法预览或下载。

移入回收站和清理都需提交列表上的当前 `version`。附件有引用、版本已变化或当前状态不允许时，服务端拒绝办理。清理失败时，响应包含已保存的失败状态和错误码。批量操作逐项提交和显示结果。

## 业务模块怎样使用附件？

通过 [public.ts](public.ts) 调用 `AttachmentService` 上传和读取文件。单独调用批量元数据查询可以显示历史资料。保存关联时，由业务模块先检查权限、状态和版本并锁定业务记录，再在同一事务中通过 `AttachmentReferenceService` 替换引用。需要单独校验附件可用于写入时，在业务事务中调用 `requireAvailable`。

各状态允许的操作、清理重试和存储配置见[附件生命周期](docs/lifecycle.md)，表及字段见[数据库设计](docs/database.md)。
