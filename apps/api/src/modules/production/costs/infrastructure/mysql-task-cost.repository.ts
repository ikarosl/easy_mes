import { withTransaction } from '@mes/database';
import { beijingWallDateTimeToISOString } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../../common/audit/transactional-audit-writer.js';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import { executeIdempotently } from '../../../../common/idempotency/mysql-idempotency.js';
import { isDatabaseId } from '../../../../common/persistence/database-id.js';
import type { TaskPagination } from '../../tasks/application/production-task.repository.js';
import { requireTaskAccess } from '../../tasks/domain/task-access.js';
import { lockTask } from '../../tasks/infrastructure/mysql-production-task-query.js';
import {
  TaskCostRepository,
  type CostCommandContext,
} from '../application/task-cost.repository.js';
import type {
  LatestTaskCost,
  NewTaskCost,
  SaveTaskCost,
  TaskCostItem,
  TaskCostLine,
  TaskCostVersion,
} from '../domain/task-cost.js';

type CostRow = RowDataPacket & Omit<TaskCostItem, 'outputQuantity'> & { outputQuantity: string };
const itemColumns = `CAST(id AS CHAR) AS id, revision, task_no AS taskNo, CAST(product_id AS CHAR) AS productId,
    product_name AS productName, unit, planned_quantity AS plannedQuantity, output_quantity AS outputQuantity,
    total_amount AS totalAmount, unit_cost AS unitCost, saved_by_name AS savedByName, saved_at AS savedAt`;

function mapItem(row: CostRow): TaskCostItem {
  return {
    ...row,
    outputQuantity: Number(row.outputQuantity),
    savedAt: beijingWallDateTimeToISOString(row.savedAt),
  };
}

async function readRecord(
  db: PoolConnection,
  taskId: string,
  costId?: string,
): Promise<LatestTaskCost> {
  const [[row]] = await db.execute<(CostRow & { basis: string })[]>(
    `SELECT ${itemColumns}, basis FROM production_task_cost
     WHERE task_id = CAST(? AS UNSIGNED) ${costId ? 'AND id = CAST(? AS UNSIGNED)' : ''}
     ORDER BY revision DESC LIMIT 1`,
    costId ? [taskId, costId] : [taskId],
  );
  if (!row) return null;
  const [lines] = await db.execute<(RowDataPacket & TaskCostLine)[]>(
    `SELECT CAST(issue_id AS CHAR) AS issueId, order_no AS orderNo, CAST(material_id AS CHAR) AS materialId,
      material_code AS materialCode, material_name AS materialName, unit, CAST(batch_id AS CHAR) AS batchId,
      batch_code AS batchCode, issued_quantity AS issuedQuantity, returned_quantity AS returnedQuantity,
      price_source AS source, unit_price AS unitPrice, amount
     FROM production_task_cost_line WHERE cost_id = CAST(? AS UNSIGNED) ORDER BY issue_id`,
    [row.id],
  );
  const { basis, ...item } = row;
  return { basis, record: { ...mapItem(item), lines } };
}

function decodeResult(value: unknown) {
  if (value && typeof value === 'object' && 'id' in value && isDatabaseId(value.id))
    return { id: value.id };
  throw new Error('保存核算结果的返回值无效');
}

async function insertCost(
  db: PoolConnection,
  taskId: string,
  cost: NewTaskCost,
  context: CostCommandContext,
) {
  await db.execute(
    `INSERT INTO production_task_cost
     (task_id, revision, basis, task_no, product_id, product_name, unit, planned_quantity,
      output_quantity, total_amount, unit_cost, saved_by, saved_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      taskId,
      cost.revision,
      cost.basis,
      cost.taskNo,
      cost.productId,
      cost.productName,
      cost.unit,
      cost.plannedQuantity,
      cost.outputQuantity,
      cost.totalAmount,
      cost.unitCost,
      context.actorId,
      context.actor.displayName,
    ],
  );
  const [[{ id }]] = await db.execute<(RowDataPacket & { id: string })[]>(
    'SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id',
  );
  if (cost.lines.length) {
    await db.query(
      `INSERT INTO production_task_cost_line
       (cost_id, issue_id, order_no, material_id, material_code, material_name, unit, batch_id,
        batch_code, issued_quantity, returned_quantity, price_source, unit_price, amount) VALUES ?`,
      [
        cost.lines.map((line) => [
          id,
          line.issueId,
          line.orderNo,
          line.materialId,
          line.materialCode,
          line.materialName,
          line.unit,
          line.batchId,
          line.batchCode,
          line.issuedQuantity,
          line.returnedQuantity,
          line.source,
          line.unitPrice,
          line.amount,
        ]),
      ],
    );
  }
  await writeTransactionalAudit(db, {
    actorId: context.actorId,
    action: 'production.task.material-cost.save',
    targetId: id,
    before: null,
    after: {
      taskId,
      revision: cost.revision,
      outputQuantity: cost.outputQuantity,
      lineCount: cost.lines.length,
    },
  });
  return { id };
}

@Injectable()
export class MysqlTaskCostRepository extends TaskCostRepository {
  read<T>(taskId: string, project: (latest: LatestTaskCost) => Promise<T>): Promise<T> {
    return withTransaction(async (db) => project(await readRecord(db, taskId)));
  }

  save(
    taskId: string,
    input: SaveTaskCost,
    context: CostCommandContext,
    prepare: (latest: TaskCostVersion | null) => Promise<NewTaskCost>,
  ) {
    const { actorId, key, requestId } = context;
    return executeIdempotently(
      {
        actorId,
        key,
        requestId,
        scope: 'production.task.material-cost.save.v1',
        input: { taskId, ...input },
        decodeResult,
      },
      () =>
        withTransaction(async (db) => {
          // 同一任务串行分配版本号。锁定后在同一事务读取产出、领退料和批次取价。
          const task = await lockTask(db, taskId);
          requireTaskAccess(task, context.actor);
          const [[latest]] = await db.execute<(RowDataPacket & TaskCostVersion)[]>(
            `SELECT CAST(id AS CHAR) AS id, revision FROM production_task_cost
             WHERE task_id = CAST(? AS UNSIGNED) ORDER BY revision DESC LIMIT 1`,
            [taskId],
          );
          const cost = await prepare(latest ?? null);
          return insertCost(db, taskId, cost, context);
        }),
    );
  }

  list(taskId: string, page: TaskPagination) {
    return withTransaction(async (db) => {
      // 每次保存只追加一版，版本号从 1 连续递增。
      const [[{ total }]] = await db.execute<(RowDataPacket & { total: number })[]>(
        'SELECT COALESCE(MAX(revision),0) AS total FROM production_task_cost WHERE task_id = CAST(? AS UNSIGNED)',
        [taskId],
      );
      const offset = (page.page - 1) * page.pageSize;
      if (offset >= Number(total)) return { ...page, total: Number(total), items: [] };
      const [rows] = await db.query<CostRow[]>(
        `SELECT ${itemColumns} FROM production_task_cost
         WHERE task_id = CAST(? AS UNSIGNED) ORDER BY revision DESC LIMIT ? OFFSET ?`,
        [taskId, page.pageSize, offset],
      );
      return { ...page, total: Number(total), items: rows.map(mapItem) };
    });
  }

  get(taskId: string, costId: string) {
    return withTransaction(async (db) => {
      const result = await readRecord(db, taskId, costId);
      if (!result)
        throw new BusinessRuleError('not-found', 'TASK_COST_NOT_FOUND', '本任务没有这条核算记录。');
      return result.record;
    });
  }
}
