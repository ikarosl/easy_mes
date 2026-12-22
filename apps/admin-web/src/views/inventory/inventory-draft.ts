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
  ShipmentOutboundInfoDto,
  ShipmentOutboundUpdateDto,
  ShipmentTaskDto,
} from '../../api/generated/api.schemas';
import { formatInventoryQuantity } from './inventory-presentation';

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

export type ShipmentDraftTask = Omit<ShipmentTaskDto, 'plannedQuantity'>;

export interface InventoryDraft {
  reason: string;
  remark: string;
  lines: InventoryDraftLine[];
  shipment?: {
    task?: ShipmentDraftTask;
    record?: ShipmentOptionDto;
    original?: ShipmentOutboundInfoDto;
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
      ? {
          id: line.batchId,
          code: line.batchCode ?? '',
          supplierName: line.batchSupplierName,
          availableQuantity: line.availableQuantity,
        }
      : null,
    mode: line.targetMode === 'new' ? 'new' : 'existing',
    newBatchKey: line.newBatchKey ?? newBatchKey(),
    quantity: line.quantity,
    remark: line.remark ?? '',
  };
}

export function draftFromOrder(order: InventoryOrderDetailDto): InventoryDraft {
  const lines = order.lines.map((line) => draftLineFromOrder(line, order.kind));
  const original = order.shipmentOutbound;
  if (original) {
    const { taskId, taskNo, productId, unit } = original;
    const { code, name } = order.lines[0];
    return {
      reason: '',
      remark: '',
      lines,
      shipment: {
        original,
        task: { taskId, taskNo, productId, unit, productCode: code, productName: name },
      },
    };
  }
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

interface ShipmentStockLine {
  batch: Pick<SelectedBatch, 'id' | 'code' | 'availableQuantity'> | null;
  item: Pick<InventoryItemOptionDto, 'unit'> | null;
  quantity: number | undefined;
}

export function shipmentBatchIssue(
  lines: readonly ShipmentStockLine[],
): { kind: 'duplicate' | 'shortage'; message: string } | undefined {
  const seen = new Set<string>();
  for (const { batch } of lines) {
    if (!batch) continue;
    if (seen.has(batch.id))
      return {
        kind: 'duplicate',
        message: `批次 ${batch.code} 重复，同一张发货出库单中每个批次只能填一行。`,
      };
    seen.add(batch.id);
  }
  for (const { batch, item, quantity } of lines) {
    if (
      batch?.availableQuantity === undefined ||
      !item ||
      quantity === undefined ||
      lineQuantityError(quantity)
    )
      continue;
    if (BigInt(quantity) > BigInt(batch.availableQuantity))
      return {
        kind: 'shortage',
        message: `批次 ${batch.code} 本次出库 ${formatInventoryQuantity(quantity)} ${item.unit}，可用库存 ${formatInventoryQuantity(batch.availableQuantity)} ${item.unit}。`,
      };
  }
}

function shipmentLines(draft: InventoryDraft): ShipmentOutboundUpdateDto['lines'] | undefined {
  const { task, record, original } = draft.shipment ?? {};
  if (!task || !draft.lines.length || draft.lines.length > inventoryMaxLines) return;
  const total = shipmentOutboundTotal(draft.lines);
  if (
    total > inventoryMaxQuantity ||
    shipmentBatchIssue(draft.lines) ||
    (original?.shipmentId && total !== original.quantity) ||
    (record &&
      (record.taskId !== task.taskId ||
        record.productId !== task.productId ||
        total !== record.quantity))
  )
    return;
  const lines: ShipmentOutboundUpdateDto['lines'] = [];
  for (const line of draft.lines) {
    if (
      !line.batch ||
      line.item?.id !== task.productId ||
      line.quantity === undefined ||
      lineQuantityError(line.quantity)
    )
      return;
    lines.push({
      ...(line.id && { id: line.id }),
      batchId: line.batch.id,
      quantity: line.quantity,
      remark: line.remark.trim() || undefined,
    });
  }
  return lines;
}

export function shipmentOutboundDraftBody(
  draft: InventoryDraft,
): ShipmentOutboundDraftDto | undefined {
  const { task, record, original } = draft.shipment ?? {};
  if (!task || original) return;
  const lines = shipmentLines(draft);
  if (!lines) return;
  return { taskId: task.taskId, shipmentId: record?.id, shipmentVersion: record?.version, lines };
}

export function shipmentOutboundUpdateBody(
  draft: InventoryDraft,
  version: number,
): ShipmentOutboundUpdateDto | undefined {
  if (!draft.shipment?.original) return;
  const lines = shipmentLines(draft);
  if (lines) return { version, lines };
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
