import {
  inventoryMaxLines,
  inventoryMaxQuantity,
  type InventoryDirection,
  type InventoryItemKind,
  type InventoryTargetMode,
} from '@mes/contracts/inventory';
import type {
  CreateInventoryOrderDto,
  InventoryItemOptionDto,
  InventoryLineDto,
  InventoryOrderDetailDto,
} from '../../api/generated/api.schemas';

export const inventoryTextLimit = 2000;

export interface SelectedBatch {
  id: string;
  code: string;
  availableQuantity?: string;
}

export interface InventoryDraftLine {
  key: string;
  id?: string;
  item: InventoryItemOptionDto | null;
  batch: SelectedBatch | null;
  mode: InventoryTargetMode;
  newBatchKey: string;
  quantity: number | undefined;
  remark: string;
  correctsTransactionId?: string;
}

export interface InventoryDraft {
  reason: string;
  remark: string;
  lines: InventoryDraftLine[];
}

export interface BatchGroup {
  key: string;
  itemId: string;
  unit: string;
  positions: number[];
}

export function newBatchKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function newInventoryLine(direction: InventoryDirection): InventoryDraftLine {
  const key = newBatchKey();
  return {
    key,
    item: null,
    batch: null,
    mode: direction === 'inbound' ? 'new' : 'existing',
    newBatchKey: key,
    quantity: 1,
    remark: '',
  };
}

function itemFromLine(
  line: InventoryLineDto,
  kind: InventoryItemKind,
): InventoryItemOptionDto | null {
  const id = kind === 'material' ? line.materialVariantId : line.productId;
  return id ? { id, code: line.code, name: line.name, unit: line.unit } : null;
}

function draftLineFromOrder(line: InventoryLineDto, kind: InventoryItemKind): InventoryDraftLine {
  return {
    key: `saved-${line.id}`,
    id: line.id,
    item: itemFromLine(line, kind),
    batch: line.batchId ? { id: line.batchId, code: line.batchCode ?? '' } : null,
    mode: line.targetMode === 'new' ? 'new' : 'existing',
    newBatchKey: line.newBatchKey ?? newBatchKey(),
    quantity: line.quantity,
    remark: line.remark ?? '',
    correctsTransactionId: line.correctsTransactionId ?? undefined,
  };
}

export function draftFromOrder(order: InventoryOrderDetailDto): InventoryDraft {
  return {
    reason: order.reason ?? '',
    remark: order.remark ?? '',
    lines: order.lines.map((line) => draftLineFromOrder(line, order.kind)),
  };
}

export function draftFromCorrection(
  line: InventoryLineDto,
  kind: InventoryItemKind,
): InventoryDraft {
  return {
    reason: '',
    remark: '',
    lines: [
      {
        ...draftLineFromOrder(line, kind),
        key: newBatchKey(),
        id: undefined,
        mode: 'existing',
        quantity: undefined,
        remark: '',
        correctsTransactionId: line.transactionId ?? undefined,
      },
    ],
  };
}

export function buildBatchGroups(lines: readonly InventoryDraftLine[]): BatchGroup[] {
  const groups = new Map<string, BatchGroup>();
  lines.forEach((line, index) => {
    if (line.mode !== 'new' || !line.item) return;
    const existing = groups.get(line.newBatchKey);
    if (existing) existing.positions.push(index + 1);
    else
      groups.set(line.newBatchKey, {
        key: line.newBatchKey,
        itemId: line.item.id,
        unit: line.item.unit,
        positions: [index + 1],
      });
  });
  return [...groups.values()];
}

export function lineQuantityError(value: number | undefined): string {
  return value !== undefined &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= inventoryMaxQuantity
    ? ''
    : '请填写 1 至 99,999,999 的整数数量。';
}

export function inventoryDraftBody(
  draft: InventoryDraft,
  kind: InventoryItemKind,
  direction: InventoryDirection,
): Pick<CreateInventoryOrderDto, 'reason' | 'remark' | 'lines'> | undefined {
  const reason = draft.reason.trim();
  if (!reason || !draft.lines.length || draft.lines.length > inventoryMaxLines) return;
  const lines: CreateInventoryOrderDto['lines'] = [];
  for (const line of draft.lines) {
    if (!line.item || line.quantity === undefined || lineQuantityError(line.quantity)) return;
    if (line.mode === 'existing' && !line.batch) return;
    if (line.mode === 'new' && (direction !== 'inbound' || !line.newBatchKey)) return;
    lines.push({
      id: line.id,
      materialVariantId: kind === 'material' ? line.item.id : undefined,
      productId: kind === 'finished_product' ? line.item.id : undefined,
      quantity: line.quantity,
      batchId: line.mode === 'existing' ? line.batch?.id : undefined,
      targetMode: direction === 'inbound' ? line.mode : undefined,
      newBatchKey: line.mode === 'new' ? line.newBatchKey : undefined,
      remark: line.remark.trim() || null,
      correctsTransactionId: line.correctsTransactionId,
    });
  }
  return { reason, remark: draft.remark.trim() || null, lines };
}
