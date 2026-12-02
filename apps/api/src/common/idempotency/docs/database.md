# 重试创建时怎样找到首次保存结果？

## `http_idempotency_records`

每行记录一个业务操作范围内的一次请求。由[请求去重实现](../mysql-idempotency.ts)登记，首次请求在同一事务中完成登记、业务写入、成功审计和结果保存。两个请求同时使用同一标识时，唯一键使后到的请求等待前一次提交或回滚。前一次提交后，后到的请求读取原结果。前一次回滚后，同标识还有机会执行。

后端根据业务操作名、办理人 ID 和规范化业务内容计算指纹（内容的 SHA-256 摘要）。同一办理人使用同一标识和内容时，读回首次成功的响应。与原办理人或业务内容不同的请求返回 409 `IDEMPOTENCY_CONFLICT`。请求头和错误的通用约定见[业务 HTTP 接口](../../../../../../docs/api-conventions.md#避免重复办理)。

成功结果保留至少 12 小时。到期结果由 API 定时分批清除，实际清除前仍可重放。部署时可用 `IDEMPOTENCY_SWEEP_INTERVAL_MS` 调整清理间隔，设为 0 可暂停自动清理。清除后同一标识可能再次执行业务，超过 12 小时应先核对原业务记录。锁等待、死锁等暂时的存储失败返回 503 `IDEMPOTENCY_STORAGE_RETRYABLE`，可用原标识重试。已保存的响应形状无法解析时返回 500 `IDEMPOTENCY_RESULT_CORRUPT`，可通过请求编号排查。

| 字段 | 类型 | 可空 | 默认值 | 含义 |
| --- | --- | --- | --- | --- |
| `id` | `BIGINT UNSIGNED` | 否 | 自增 | 去重记录主键 |
| `scope` | `VARCHAR(128)` | 否 | 由调用方提供 | 带契约版本的业务操作名，区分大小写 |
| `idempotency_key` | `VARCHAR(150)` | 否 | 由调用方提供 | 客户端提交标识，区分大小写 |
| `request_fingerprint` | `CHAR(64)` | 否 | 由去重实现计算 | SHA-256 的小写十六进制字符串 |
| `actor_id` | `BIGINT UNSIGNED` | 否 | 由调用方提供 | 已认证的办理人 |
| `initial_request_id` | `VARCHAR(128)` | 否 | 由调用方提供 | 首次登记时的服务端请求编号，用于查请求日志 |
| `status` | `VARCHAR(16)` | 否 | 由去重实现提供 | `processing` 表示事务内进行中，`completed` 表示业务成功且响应已保存 |
| `result_json` | `JSON` | 是 | `NULL` | 首次成功响应的快照 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | 首次登记的北京时间 |
| `completed_at` | `DATETIME` | 是 | `NULL` | 保存成功响应的北京时间 |
| `expires_at` | `DATETIME` | 是 | `NULL` | 允许清理记录的最早时间 |

唯一键 `(scope, idempotency_key)` 用来协调并发请求，`expires_at` 和 `initial_request_id` 分别有清理和排查索引。`actor_id` 有索引及外键，引用[身份用户](../../../modules/identity/docs/database.md)，保证记录中的办理人对应真实账号。数据库检查 `status` 的两个取值，且 `completed` 的三个结果与时间字段都必须齐全，`processing` 时三者都必须为空。正常提交后仅能读到 `completed` 记录。发现已提交的 `processing` 记录时，应核对数据库与业务操作经过。
