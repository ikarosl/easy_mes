# 产品技术文件

产品模块提供规格书和 SOP 的通用文件接口。文件元数据、内容存储、回收和清理由[附件模块](../../attachment/README.md)负责。规格书的关联条件见[产品规格书](../README.md#产品怎样关联规格书)和[物料规格书](../materials/README.md#怎样管理物料规格书)。通过通用接口上传 SOP 不会将文件关联到[标准工序](../processes/README.md#工序管理可以上传技术文件吗)。

## 怎样查询、上传或下载技术文件？

| 接口 | 权限 | 办理规则 |
| --- | --- | --- |
| `GET /api/product/technical-files` | `product:files:view` | 分页查询，可按名称或版本搜索，并按用途、状态和存储方式筛选。省略 `fileType` 时查询 SOP，查规格书时传 `fileType=specification` |
| `POST /api/product/technical-files` | `product:files:upload` | `multipart/form-data` 中的 `file` 每次传一份文件。`fileType` 可选 `sop` 或 `specification`，省略时为 `sop`。成功后返回新文件 `id` |
| `GET /api/product/technical-files/:id/content` | `product:files:download` | 下载当前启用且可读取的文件，以原始文件名保存 |
| 增减产品或物料的规格书关联 | `product:files:attach` | 同时需要对应资料的新增或编辑权限 |

文件名含扩展名最多 255 个字符。单份可上传的文件最大为 20 MiB，支持图片、Office 文档、PDF、DWG 和 DXF。扩展名和 MIME 类型须匹配。每次上传独立登记，SOP 版本由系统按北京时间生成，规格书的版本为空。规格书在保存产品或物料时登记关联。移除关联后的文件由[附件模块](../../attachment/README.md)按保留引用和生命周期规则处理。
