# 单据怎样分配每日编号？

## `business_number_daily_sequence`

每行记录一种业务编号在一个北京时间自然日已经分配到的最大序号。[公共取号函数](../mysql-business-number.ts)读取数据库连接的当前日期，再通过复合主键原子插入或增加序号，直到写入业务记录的事务结束才释放对应行锁。事务失败时回滚本次计数。事务提交后，即使单据取消或关闭，原序号也保留。

| 字段 | 类型 | 可空 | 默认值 | 含义 |
| --- | --- | --- | --- | --- |
| `number_kind` | `VARCHAR(64)` | 否 | 由调用方提供 | 编号类型，由后端登记编号格式和可用类型 |
| `number_date` | `DATE` | 否 | 由取号函数提供 | 数据库会话的北京时间日期 |
| `last_sequence` | `BIGINT UNSIGNED` | 否 | 由取号函数提供 | 首次分配为 1，后续每次加 1，数据库检查必须大于 0 |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 当天第一次分配的时刻 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 最近一次分配的时刻，更新序号时由数据库刷新 |

`(number_kind, number_date)` 为复合主键。表无外键，序号按字符串读出以保留大整数精度。工单编号格式及两种工单共享计数的规则见[生产工单表](../../../modules/production/docs/database.md#1-一张工单计划做什么)。入库单、出库单和批次的编号规则见[仓库表设计](../../../modules/inventory/docs/database.md#怎样保证确认和更正后能对上账)。
