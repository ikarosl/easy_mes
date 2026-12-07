import {
  isProductionStockSource,
  type InventoryDirection,
  type InventoryItemKind,
  type InventorySourceType,
} from '@mes/contracts/inventory';
import { withTransaction } from '@mes/database';
import type { PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { writeTransactionalAudit } from '../../../common/audit/transactional-audit-writer.js';
import { executeIdempotently } from '../../../common/idempotency/mysql-idempotency.js';
import { allocateBusinessNumber } from '../../../common/numbering/mysql-business-number.js';
import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type {
  PurchaseInboundDraftInput,
  PurchaseInboundUpdateInput,
  StockCancelInput,
  StockCreateInput,
  StockDraftInput,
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
  type StockLineRow,
  type StockOrderSnapshot,
} from './stock-write-shared.js';
import {
  cleanStockText,
  preparePurchaseInboundLines,
  prepareStockLines,
  saveStockLines,
  type StockPreparedLine,
} from './stock-write-draft.js';
import { confirmStockLines, validateStockCorrections } from './stock-write-ledger.js';
import { validateProductionStockCorrections } from '../production-stock/infrastructure/production-stock-corrections.js';

type DraftRequest =
  | { sourceType: InventorySourceType; purchaseInbound: false; input: StockDraftInput }
  | { sourceType: 'purchase'; purchaseInbound: true; input: PurchaseInboundDraftInput };

export function createStockDraft(
  direction: InventoryDirection,
  input: StockCreateInput,
  context: StockWriteContext,
  sourceType: InventorySourceType,
): Promise<StockWriteResult> {
  return createDraft(direction, input.kind, { sourceType, purchaseInbound: false, input }, context);
}

export function createPurchaseInboundDraft(
  input: PurchaseInboundDraftInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return createDraft(
    'inbound',
    'material',
    { sourceType: 'purchase', purchaseInbound: true, input },
    context,
  );
}

function createDraft(
  direction: InventoryDirection,
  kind: InventoryItemKind,
  draft: DraftRequest,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  const { input, sourceType } = draft;
  const scope = stockWriteScope(direction, sourceType, 'create', draft.purchaseInbound);
  return executeStockWrite(scope, { kind, ...input }, context, null, async (db) => {
    const remark = cleanStockText(input.remark, '单据备注');
    const { reason, lines } = await prepareDraft(
      db,
      direction,
      kind,
      draft,
      [],
      context.permissions,
    );
    if (lines.some((line) => line.id)) invalidStockDraft('新建单据的明细不能指定已有 ID');
    const id = await insertStockDraft(
      db,
      direction,
      kind,
      sourceType,
      reason,
      remark,
      context.actorId,
      lines,
    );
    await auditStockWrite(db, direction, sourceType, 'create', id, context.actorId, null);
    return id;
  });
}

export async function insertStockDraft(
  db: PoolConnection,
  direction: InventoryDirection,
  kind: InventoryItemKind,
  sourceType: InventorySourceType,
  reason: string | null,
  remark: string | null,
  actorId: string,
  lines: StockPreparedLine[],
): Promise<string> {
  const tables = stockTables[direction];
  const orderNo = await allocateBusinessNumber(db, tables.order);
  await db.execute(
    `INSERT INTO ${tables.order}
       (${tables.number}, item_kind, source_type, status, reason, remark, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), CURRENT_TIMESTAMP(3))`,
    [orderNo, kind, sourceType, tables.pending, reason, remark, actorId],
  );
  const id = await lastStockInsertId(db);
  await saveStockLines(db, direction, id, [], lines);
  return id;
}

export function updateStockDraft(
  direction: InventoryDirection,
  id: string,
  input: StockUpdateInput,
  context: StockWriteContext,
  sourceType: InventorySourceType,
): Promise<StockWriteResult> {
  return updateDraft(
    direction,
    id,
    input.version,
    { sourceType, purchaseInbound: false, input },
    context,
  );
}

export function updatePurchaseInboundDraft(
  id: string,
  input: PurchaseInboundUpdateInput,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  return updateDraft(
    'inbound',
    id,
    input.version,
    { sourceType: 'purchase', purchaseInbound: true, input },
    context,
  );
}

function updateDraft(
  direction: InventoryDirection,
  id: string,
  version: number,
  draft: DraftRequest,
  context: StockWriteContext,
): Promise<StockWriteResult> {
  const { input, sourceType } = draft;
  const scope = stockWriteScope(direction, sourceType, 'update', draft.purchaseInbound);
  return executeStockWrite(scope, { ...input, version }, context, id, async (db) => {
    const tables = stockTables[direction];
    const before = await lockStockDraft(db, direction, id, version, sourceType);
    const remark = cleanStockText(input.remark, '单据备注');
    const { reason, lines } = await prepareDraft(
      db,
      direction,
      before.order.kind,
      draft,
      before.lines,
      context.permissions,
    );
    await saveStockLines(db, direction, id, before.lines, lines);
    const [saved] = await db.execute<ResultSetHeader>(
      `UPDATE ${tables.order} SET reason = ?, remark = ?, version = version + 1
       WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
      [reason, remark, id, version],
    );
    requireStockVersion(saved.affectedRows, 1);
    await auditStockWrite(db, direction, sourceType, 'update', id, context.actorId, before);
    return id;
  });
}

async function prepareDraft(
  db: PoolConnection,
  direction: InventoryDirection,
  kind: InventoryItemKind,
  draft: DraftRequest,
  previousLines: StockLineRow[],
  permissions: readonly string[],
) {
  if (draft.purchaseInbound) {
    if (previousLines.some((line) => line.isRemoved === 0 && line.correctsTransactionId !== null)) {
      invalidStockDraft('请从数量更正单编辑更正明细');
    }
    const lines = await preparePurchaseInboundLines(db, draft.input.lines, previousLines);
    return { reason: null, lines };
  }
  const reason = cleanStockText(draft.input.reason, '办理原因', true);
  const lines = await prepareStockLines(
    db,
    direction,
    kind,
    draft.input.lines,
    previousLines,
    draft.sourceType,
  );
  if (
    draft.sourceType === 'purchase' &&
    (kind !== 'material' ||
      lines.some((line) => line.correctsTransactionId === null) ||
      previousLines.some((line) => line.isRemoved === 0 && line.correctsTransactionId === null))
  ) {
    invalidStockDraft('采购入库更正须关联原采购入库流水，请在原单发起更正');
  }
  if (
    isProductionStockSource(draft.sourceType) &&
    (kind !== 'material' || lines.some((line) => line.correctsTransactionId === null))
  ) {
    invalidStockDraft('生产单据更正须逐行选择原流水，领料或退料请从对应入口办理');
  }
  await validateStockCorrections(db, lines, draft.sourceType, {
    mode: 'draft',
    permissions,
    previousLines,
  });
  return { reason, lines };
}

export function confirmStockOrder(
  direction: InventoryDirection,
  id: string,
  input: StockVersionInput,
  context: StockWriteContext,
  sourceType: InventorySourceType,
): Promise<StockWriteResult> {
  const scope = stockWriteScope(direction, sourceType, 'confirm');
  return executeStockWrite(scope, input, context, id, async (db) => {
    const before = await lockStockDraft(db, direction, id, input.version, sourceType);
    requireCorrectionForProduction(before);
    const afterPosting = isProductionStockSource(sourceType)
      ? await validateProductionStockCorrections(db, direction, before)
      : undefined;
    const postings = await postStockDraft(db, direction, before, context.actorId);
    await afterPosting?.(context.actorId);
    await auditStockWrite(
      db,
      direction,
      sourceType,
      'confirm',
      id,
      context.actorId,
      before,
      postings,
    );
    return id;
  });
}

function requireCorrectionForProduction(before: StockOrderSnapshot): void {
  if (
    isProductionStockSource(before.order.sourceType) &&
    before.lines.some((line) => !line.isRemoved && line.correctsTransactionId === null)
  ) {
    invalidStockDraft('请从对应的生产领料或退料单办理');
  }
}

export async function postStockDraft(
  db: PoolConnection,
  direction: InventoryDirection,
  before: StockOrderSnapshot,
  actorId: string,
) {
  const postings = await confirmStockLines(db, direction, before, actorId);
  const [saved] = await db.execute<ResultSetHeader>(
    `UPDATE ${stockTables[direction].order} SET status = 'completed', confirmed_by = CAST(? AS UNSIGNED),
       confirmed_at = CURRENT_TIMESTAMP(3), version = version + 1
     WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
    [actorId, before.order.id, before.order.version],
  );
  requireStockVersion(saved.affectedRows, 1);
  return postings;
}

export function cancelStockOrder(
  direction: InventoryDirection,
  id: string,
  input: StockCancelInput,
  context: StockWriteContext,
  sourceType: InventorySourceType,
): Promise<StockWriteResult> {
  const scope = stockWriteScope(direction, sourceType, 'cancel');
  return executeStockWrite(scope, input, context, id, async (db) => {
    const reason = cleanStockText(input.reason, '取消原因', true);
    const before = await lockStockDraft(db, direction, id, input.version, sourceType);
    requireCorrectionForProduction(before);
    await cancelStockDraft(db, direction, before, reason, context.actorId);
    await auditStockWrite(db, direction, sourceType, 'cancel', id, context.actorId, before);
    return id;
  });
}

export async function cancelStockDraft(
  db: PoolConnection,
  direction: InventoryDirection,
  before: StockOrderSnapshot,
  reason: string | null,
  actorId: string,
): Promise<void> {
  const [saved] = await db.execute<ResultSetHeader>(
    `UPDATE ${stockTables[direction].order} SET status = 'cancelled', cancelled_by = CAST(? AS UNSIGNED),
       cancelled_at = CURRENT_TIMESTAMP(3), cancel_reason = ?, version = version + 1
     WHERE id = CAST(? AS UNSIGNED) AND version = ?`,
    [actorId, reason, before.order.id, before.order.version],
  );
  requireStockVersion(saved.affectedRows, 1);
}

type StockAction = 'create' | 'update' | 'confirm' | 'cancel';

function stockWriteScope(
  direction: InventoryDirection,
  sourceType: InventorySourceType,
  action: StockAction,
  purchaseInbound = false,
): string {
  const correction =
    sourceType !== 'other' && !purchaseInbound && (action === 'create' || action === 'update');
  return `inventory.${sourceType}_${direction}.${correction ? `${action}_correction` : action}.v1`;
}

export function executeStockWrite(
  scope: string,
  input: object,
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
      scope,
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

export async function auditStockWrite(
  db: PoolConnection,
  direction: InventoryDirection,
  sourceType: InventorySourceType,
  action: StockAction,
  id: string,
  actorId: string,
  before: StockOrderSnapshot | null,
  postings?: object,
): Promise<void> {
  const after = await readStockOrder(db, direction, id, sourceType);
  await writeTransactionalAudit(db, {
    actorId,
    action: `inventory.${sourceType}_${direction}.${action}`,
    targetId: id,
    before,
    after: { ...after, postings },
  });
}
