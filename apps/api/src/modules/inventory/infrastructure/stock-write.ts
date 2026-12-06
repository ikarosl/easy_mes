import type { InventoryDirection } from '@mes/contracts/inventory';
import { withTransaction } from '@mes/database';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { executeIdempotently } from '../../../common/idempotency/mysql-idempotency.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type {
  StockCancelInput,
  StockCreateInput,
  StockUpdateInput,
  StockVersionInput,
  StockWriteContext,
  StockWriteResult,
} from '../application/inventory.repository.js';
import {
  readStockOrder,
  invalidStockDraft,
  lastStockInsertId,
  lockStockDraft,
  requireStockVersion,
  stockTables,
  type StockOrderSnapshot,
} from './stock-write-shared.js';
import { cleanStockText, prepareStockLines, saveStockLines } from './stock-write-draft.js';
import { confirmStockLines, validateStockCorrections } from './stock-write-ledger.js';

export function createStockDraft(
  direction: InventoryDirection,
  input: StockCreateInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(direction, 'create', input, context, null, async (db) => {
    const tables = stockTables[direction];
    const reason = cleanStockText(input.reason, '办理原因', true);
    const remark = cleanStockText(input.remark, '单据备注');
    const lines = await prepareStockLines(db, direction, input.kind, input.lines);
    if (lines.some((line) => line.id)) invalidStockDraft('新建单据的明细不能指定已有 ID');
    await validateStockCorrections(db, lines, {
      mode: 'draft',
      permissions: context.permissions,
      previousLines: [],
    });
    const orderNo = await allocateBusinessNumber(db, tables.order);
    await db.execute(
      `INSERT INTO ${tables.order}
       (${tables.number}, item_kind, source_type, status, reason, remark, created_by, created_at)
       VALUES (?, ?, 'other', ?, ?, ?, CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
      [orderNo, input.kind, tables.pending, reason, remark, context.actorId],
    );
    const id = await lastStockInsertId(db);
    await saveStockLines(db, direction, id, [], lines);
    await auditStockWrite(db, direction, 'create', id, context.actorId, null);
    return id;
  });
}

export function updateStockDraft(
  direction: InventoryDirection,
  id: string,
  input: StockUpdateInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(direction, 'update', input, context, id, async (db) => {
    const tables = stockTables[direction];
    const before = await lockStockDraft(db, direction, id, input.version);
    const reason = cleanStockText(input.reason, '办理原因', true);
    const remark = cleanStockText(input.remark, '单据备注');
    const lines = await prepareStockLines(
      db,
      direction,
      before.order.kind,
      input.lines,
      before.lines,
    );
    await validateStockCorrections(db, lines, {
      mode: 'draft',
      permissions: context.permissions,
      previousLines: before.lines,
    });
    await saveStockLines(db, direction, id, before.lines, lines);
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE ${tables.order} SET reason = ?, remark = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [reason, remark, id, input.version],
    );
    requireStockVersion(saved.affectedRows, 1);
    await auditStockWrite(db, direction, 'update', id, context.actorId, before);
    return id;
  });
}

export function confirmStockOrder(
  direction: InventoryDirection,
  id: string,
  input: StockVersionInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(direction, 'confirm', input, context, id, async (db) => {
    const tables = stockTables[direction];
    const before = await lockStockDraft(db, direction, id, input.version);
    const postings = await confirmStockLines(db, direction, before, context.actorId);
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE ${tables.order}
       SET status = 'completed', confirmed_by = CAST(? AS UNSIGNED),
           confirmed_at = CURRENT_TIMESTAMP(3), version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [context.actorId, id, input.version],
    );
    requireStockVersion(saved.affectedRows, 1);
    await auditStockWrite(db, direction, 'confirm', id, context.actorId, before, postings);
    return id;
  });
}

export function cancelStockOrder(
  direction: InventoryDirection,
  id: string,
  input: StockCancelInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return executeStockWrite(direction, 'cancel', input, context, id, async (db) => {
    const tables = stockTables[direction];
    const reason = cleanStockText(input.reason, '取消原因', true);
    const before = await lockStockDraft(db, direction, id, input.version);
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE ${tables.order}
       SET status = 'cancelled', cancelled_by = CAST(? AS UNSIGNED),
           cancelled_at = CURRENT_TIMESTAMP(3), cancel_reason = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [context.actorId, reason, id, input.version],
    );
    requireStockVersion(saved.affectedRows, 1);
    await auditStockWrite(db, direction, 'cancel', id, context.actorId, before);
    return id;
  });
}

type StockAction = 'create' | 'update' | 'confirm' | 'cancel';

function executeStockWrite(
  direction: InventoryDirection,
  action: StockAction,
  input: StockCreateInput | StockUpdateInput | StockVersionInput | StockCancelInput,
  context: StockWriteContext,
  id: string | null,
  work: (db: PoolConnection) => Promise<string>,
): Promise<StockWriteResult> {
  // DTO 实例转换成普通 JSON 对象后再生成请求指纹。
  const body: unknown = JSON.parse(JSON.stringify(input));
  return executeIdempotently(
    {
      actorId: context.actorId,
      requestId: context.requestId,
      key: context.key,
      scope: `inventory.other_${direction}.${action}.v1`,
      input: { id, body },
      decodeResult(value): StockWriteResult {
        if (
          typeof value !== 'object' ||
          value === null ||
          !('id' in value) ||
          !isDatabaseId(value.id)
        ) {
          throw new Error('库存单据办理结果无效');
        }
        return { id: value.id };
      },
    },
    () => withTransaction(async (db) => ({ id: await work(db) })),
  );
}

async function auditStockWrite(
  db: PoolConnection,
  direction: InventoryDirection,
  action: StockAction,
  id: string,
  actorId: string,
  before: StockOrderSnapshot | null,
  postings?: object,
): Promise<void> {
  const after = await readStockOrder(db, direction, id);
  await writeTransactionalAudit(db, {
    actorId,
    action: `inventory.other_${direction}.${action}`,
    targetId: id,
    before,
    after: { ...after, postings },
  });
}
