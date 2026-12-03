import {
  purchaseLineStatusLabels,
  purchaseOrderHistoryActions,
  purchaseOrderStatusLabels,
} from '@mes/contracts/procurement';
import { formatBeijingDateTime } from '@mes/utils';
import type {
  PurchaseHistoryFieldChangeDto,
  PurchaseOrderHistoryItemDto,
} from '../../api/generated/api.schemas';
import {
  changeHistoryEntryMeta,
  type ChangeHistoryEntry,
  type ChangeHistoryField,
} from '../../utils/change-history';

const fieldLabels: Record<string, string> = {
  purchaseNo: '采购单号',
  supplierName: '供应商',
  remark: '备注',
  orderedAt: '下单时间',
  materialCode: '基础编码',
  variantCode: '物料版本',
  unit: '单位',
  plannedQuantity: '计划量',
  giftQuantity: '累计免收费数量',
  pricingStatus: '计价状态',
  pricingNote: '计价说明',
  taxExclusiveAmount: '无税单价',
  taxRatePercent: '税率',
  totalAmount: '计划含税总额',
};
const pricingLabels: Record<string, string> = {
  standard: '按正常报价',
  pending: '待核对',
  confirmed: '已确认',
};

function displayValue(field: string, value: string | null, unit?: string): string {
  if (value === null) return '未填写';
  if (field === 'status') {
    const labels: Record<string, string> =
      unit === undefined ? purchaseOrderStatusLabels : purchaseLineStatusLabels;
    return labels[value] ?? value;
  }
  if (field === 'pricingStatus') return pricingLabels[value] ?? value;
  if (field === 'orderedAt') return formatBeijingDateTime(value);
  if (field === 'taxRatePercent') return `${Number(value)}%`;
  if ((field === 'plannedQuantity' || field === 'giftQuantity') && unit) return `${value} ${unit}`;
  return value;
}

function presentField(
  change: PurchaseHistoryFieldChangeDto,
  unit?: string,
  kind?: 'added' | 'removed' | 'updated',
): ChangeHistoryField {
  const { field, before, after } = change;
  const label =
    field === 'status' ? (unit === undefined ? '主单状态' : '采购行状态') : fieldLabels[field];
  return {
    label: label ?? field,
    before:
      kind === 'added' || (unit === undefined && before === null)
        ? undefined
        : displayValue(field, before, unit),
    after: kind === 'removed' ? undefined : displayValue(field, after, unit),
  };
}

export function presentPurchaseHistory(item: PurchaseOrderHistoryItemDto): ChangeHistoryEntry {
  const actions: Record<string, string> = purchaseOrderHistoryActions;
  let title = actions[item.action] ?? item.action;
  const fields = item.orderChanges.map((change) => presentField(change));
  for (const line of item.lineChanges) {
    const material = line.variantCode || line.materialCode;
    const lineLabel =
      line.kind === 'added'
        ? `新增 ${material}`
        : line.kind === 'removed'
          ? `移除 ${material}`
          : material;
    if (item.lineChanges.length === 1) title += ` · ${lineLabel}`;
    for (const change of line.fields) {
      const field = presentField(change, line.unit, line.kind);
      if (item.lineChanges.length > 1) field.label = `${lineLabel} · ${field.label}`;
      fields.push(field);
    }
  }
  return { ...changeHistoryEntryMeta(item), title, fields, reason: item.reason ?? undefined };
}
