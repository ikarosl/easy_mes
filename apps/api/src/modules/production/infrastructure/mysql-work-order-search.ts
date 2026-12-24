import { businessNumberPrefix } from '../../../common/numbering/mysql-business-number.js';
import { numberFilter, searchText } from '../../../common/persistence/mysql-search.js';
import type { WorkOrderSelectionFilter } from '../application/ports/work-order.repository.js';

/** 工单列表与任务的工单候选共用同一套编号、产品查询条件。 */
export function workOrderFilters(filter: WorkOrderSelectionFilter, values: (string | number)[]) {
  let sql = numberFilter(
    'work_order_no',
    businessNumberPrefix.work_order,
    filter.workOrderNo,
    values,
  );
  sql += searchText(['product_code', 'product_name'], filter.productKeyword, values);
  if (filter.productId) {
    sql += ' AND product_id = CAST(? AS UNSIGNED)';
    values.push(filter.productId);
  }
  return sql;
}
