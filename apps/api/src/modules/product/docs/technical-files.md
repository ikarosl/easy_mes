# 产品技术文件

产品模块提供规格书和 SOP 的文件入口。文件元数据、内容存储、回收和清理由[附件模块](../../attachment/README.md)负责。关联条件分别见[产品规格书](../README.md#产品怎样关联规格书)、[物料规格书](../materials/README.md#怎样管理物料规格书)和[工序默认 SOP](../processes/README.md#怎样上传或移除默认-sop)。

## 怎样查询、上传或下载技术文件？

| 接口 | 权限 | 办理规则 |
| --- | --- | --- |
| `GET /api/product/technical-files` | `product:files:view` | 仅列未回收的文件，可按文件名、版本号、用途、状态和存储方式组合筛选。省略 `fileType` 时查询 SOP，查规格书时传 `fileType=specification` |
| `POST /api/product/technical-files` | `product:files:upload` | `multipart/form-data` 中的 `file` 每次传一份文件。`fileType` 可选 `sop` 或 `specification`，省略时为 `sop`。成功后返回新文件 `id` |
| `GET /api/product/technical-files/:id/content` | `product:files:download` | 下载当前启用且可读取的文件，以原始文件名保存 |
| 增减产品或物料的规格书关联 | `product:files:attach` | 同时需要对应资料的新增或编辑权限 |

用 `fileName` 查显示文件名或上传时的原名，用 `versionNo` 查 SOP 版本号。两项都可填片段，同时填写时须由同一份文件满足。查规格书时请留空版本号。筛选验收见[附件和技术文件验收清单](../../attachment/docs/list-filters-checklist.md)。

文件名含扩展名最多 255 个字符。单份可上传的文件最大为 20 MiB，支持图片、Office 文档、PDF、DWG 和 DXF。扩展名和 MIME 类型须匹配。每次上传独立登记，SOP 版本由系统按北京时间生成，规格书的版本为空。规格书在保存产品或物料时登记关联。移除关联后的文件由[附件模块](../../attachment/README.md)按保留引用和生命周期规则处理。
