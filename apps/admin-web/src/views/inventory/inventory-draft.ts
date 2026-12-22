import {
  inventoryMaxLines,
  inventoryMaxQuantity,
  type InventoryDirection,
  type InventoryItemKind,
  type InventoryTargetMode,
} from '@mes/contracts/inventory';
import { formatBeijingDateTime, beijingWallDateTimeToISOString } from '@mes/utils';
import type {
  CreateInventoryOrderDto,
  InventoryItemOptionDto,
  InventoryLineDto,
  InventoryOrderDetailDto,
  ShipmentOptionDto,
  ShipmentOutboundDraftDto,
  ShipmentTaskDto,
} from '../../api/generated/api.schemas';

export const inventoryTextLimit = 2000;

export type BatchFields = Pick<
  InventoryLineDto,
  'storageLocation' | 'expiresOn' | 'batchParameter' | 'batchRemark'
>;

export interface InboundFields {
  receivedAt: string;
  batchFields: BatchFields;
}

export function batchFieldsFrom(batch?: BatchFields): BatchFields {
  return {
    storageLocation: batch?.storageLocation ?? null,
    expiresOn: batch?.expiresOn ?? null,
    batchParameter: batch?.batchParameter ?? null,
    batchRemark: batch?.batchRemark ?? null,
  };
}

export function inboundFields(line?: InventoryLineDto): InboundFields {
  return {
    receivedAt: formatBeijingDateTime(line?.receivedAt ?? Date.now()),
    batchFields: batchFieldsFrom(line),
  };
}

export function inboundFieldsBody(line: InboundFields, existing: boolean) {
  return {
    receivedAt: line.receivedAt ? beijingWallDateTimeToISOString(line.receivedAt) : undefined,
    ...(existing ? {} : { ...line.batchFields, expiresOn: line.batchFields.expiresOn || null }),
  };
}

export interface SelectedBatch {
  id: string;
  code: string;
  availableQuantity?: string;
  supplierName: string | null;
}

export interface InventoryDraftLine extends InboundFields {
  key: string;
  id?: string;
  item: InventoryItemOptionDto | null;
  batch: SelectedBatch | null;
  mode: InventoryTargetMode;
  newBatchKey: string;
  quantity: number | undefined;
  remark: string;
}

export interface InventoryDraft {
  reason: string;
  remark: string;
  lines: InventoryDraftLine[];
  shipment?: {
    task?: ShipmentTaskDto;
    record?: ShipmentOptionDto;
  };
}

export interface BatchGroup {
  key: string;
  itemId: string;
  unit: string;
  positions: number[];
  batchFields: BatchFields;
}

export function newBatchKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

export function newInventoryLine(direction: InventoryDirection): InventoryDraftLine {
  const key = newBatchKey();
  return {
    ...inboundFields(),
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
  const id = kind === 'material' ? line.materialId : line.productId;
  return id ? { id, code: line.code, name: line.name, unit: line.unit } : null;
}

function draftLineFromOrder(line: InventoryLineDto, kind: InventoryItemKind): InventoryDraftLine {
  return {
    ...inboundFields(line),
    key: `saved-${line.id}`,
    id: line.id,
    item: itemFromLine(line, kind),
    batch: line.batchId
      ? { id: line.batchId, code: line.batchCode ?? '', supplierName: line.batchSupplierName }
      : null,
    mode: line.targetMode === 'new' ? 'new' : 'existing',
    newBatchKey: line.newBatchKey ?? newBatchKey(),
    quantity: line.quantity,
    remark: line.remark ?? '',
  };
}

export function draftFromOrder(order: InventoryOrderDetailDto): InventoryDraft {
  const lines = order.lines.map((line) => draftLineFromOrder(line, order.kind));
  const shared = new Map<string, BatchFields>();
  for (const line of lines) {
    if (line.mode !== 'new') continue;
    const fields = shared.get(line.newBatchKey);
    if (fields) line.batchFields = fields;
    else shared.set(line.newBatchKey, line.batchFields);
  }
  return {
    reason: order.reason ?? '',
    remark: order.remark ?? '',
    lines,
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
        batchFields: line.batchFields,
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

export function shipmentOutboundTotal(lines: InventoryDraftLine[]): number {
  return lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0);
}

export function shipmentOutboundDraftBody(
  draft: InventoryDraft,
): ShipmentOutboundDraftDto | undefined {
  const { task, record } = draft.shipment ?? {};
  if (!task || !draft.lines.length || draft.lines.length > inventoryMaxLines) return;
  const total = shipmentOutboundTotal(draft.lines);
  if (
    total > inventoryMaxQuantity ||
    (record &&
      (record.taskId !== task.taskId ||
        record.productId !== task.productId ||
        total !== record.quantity))
  )
    return;
  const lines: ShipmentOutboundDraftDto['lines'] = [];
  for (const line of draft.lines) {
    if (
      !line.batch ||
      line.item?.id !== task.productId ||
      line.quantity === undefined ||
      lineQuantityError(line.quantity)
    )
      return;
    lines.push({
      batchId: line.batch.id,
      quantity: line.quantity,
      remark: line.remark.trim() || undefined,
    });
  }
  return { taskId: task.taskId, shipmentId: record?.id, shipmentVersion: record?.version, lines };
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
      ...(direction === 'inbound' && inboundFieldsBody(line, line.mode === 'existing')),
      id: line.id,
      materialId: kind === 'material' ? line.item.id : undefined,
      productId: kind === 'finished_product' ? line.item.id : undefined,
      quantity: line.quantity,
      batchId: line.mode === 'existing' ? line.batch?.id : undefined,
      targetMode: direction === 'inbound' ? line.mode : undefined,
      newBatchKey: line.mode === 'new' ? line.newBatchKey : undefined,
      remark: line.remark.trim() || null,
    });
  }
  return { reason, remark: draft.remark.trim() || null, lines };
}
