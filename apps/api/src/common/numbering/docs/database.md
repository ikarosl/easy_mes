# 单据怎样分配每日编号？

## `business_number_daily_sequence`

每行记录一种业务编号在一个北京时间自然日已经分配到的最大序号。[公共取号函数](../mysql-business-number.ts)通过复合主键插入或更新对应日期的序号，直到写入业务记录的事务结束才释放行锁。事务失败时回滚本次计数。事务提交后，即使单据取消或关闭，原序号也保留。

| 字段 | 类型 | 可空 | 默认值 | 含义 |
| --- | --- | --- | --- | --- |
| `number_kind` | `VARCHAR(64)` | 否 | 由调用方提供 | 编号类型，由后端登记编号格式和可用类型 |
| `number_date` | `DATE` | 否 | 由取号函数提供 | 指定单号中的日期，系统直接取号时用数据库会话的北京时间日期 |
| `last_sequence` | `BIGINT UNSIGNED` | 否 | 由取号函数提供 | 当日最大已用序号，数据库检查必须大于 0 |
| `created_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 当天第一次分配的时刻 |
| `updated_at` | `DATETIME(3)` | 否 | `CURRENT_TIMESTAMP(3)` | 最大序号最近一次变化的时刻 |

`(number_kind, number_date)` 为复合主键。表无外键，序号按字符串读出以保留大整数精度。工单与任务使用的计数类型见[生产工单表](../../../modules/production/docs/database.md#1-一张工单计划做什么)。入库单、出库单、发货单和批次的编号规则见[仓库表设计](../../../modules/inventory/docs/database.md#怎样保证确认和更正后能对上账)。

## 怎样支持建议单号和历史补录？

任务草稿改号时在同一事务登记新序号。[释放号码](../../../modules/production/docs/numbering-plan.md)不回退当日最大序号。

[工单和任务](../../../modules/production/docs/work-orders.md#工单号和任务号怎样填写)使用建议单号。各自的 `GET number-suggestion` 按创建权限读取数据库当天的最大序号，加 1 后返回，尚无记录时从 1 开始。查询不写表。其他业务直接在创建事务中分配当天的下一个号码。

接入建议单号的模块在创建请求中必传完整单号。前后端共用格式校验，后端按业务类型核对前缀、日期和正整数序号。序号按字符串传递，计算时保留大整数精度。所属模块在创建事务中按单号日期登记序号，首次写入指定值，已有记录取原值和提交值中的较大者。

业务主表的唯一索引判定重号。两个不同请求抢用同一号码，后提交者收到 409 `NUMBER_ALREADY_USED`，整笔回滚。原请求重试遵守[请求去重约定](../../idempotency/docs/database.md)，可取回首次成功结果。
