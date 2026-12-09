import {
  defaultWorkOrderType,
  parseProductionNumber,
  workOrderMaxLength,
  workOrderTypeLabels,
} from '@mes/contracts/production';
import { normalizeDateOnly, toBeijingDateString } from '@mes/utils';
import type {
  CreateWorkOrderDto,
  UpdateWorkOrderDto,
  WorkOrderDetailDto,
} from '../../../api/generated/api.schemas';
import { invalidProductionQuantityMessage, parseProductionQuantity } from '../production-quantity';
import { formatOwner } from './work-order-presentation';

const textFields = ['customerName', 'qualityLevel', 'externalOrderNo', 'remark'] as const;

export function workOrderFields(order?: WorkOrderDetailDto) {
  return {
    workOrderNo: order?.workOrderNo ?? '',
    orderType: order?.orderType ?? defaultWorkOrderType,
    productId: order?.productId ?? null,
    plannedQuantity: String(order?.plannedQuantity ?? 1),
    workOrderOwnerId: order?.workOrderOwnerId ?? null,
    customerName: order?.customerName ?? '',
    qualityLevel: order?.qualityLevel ?? '',
    planStartDate: order?.planStartDate ?? '',
    planEndDate: order?.planEndDate ?? '',
    externalOrderNo: order?.externalOrderNo ?? '',
    remark: order?.remark ?? '',
  };
}

export type WorkOrderFields = ReturnType<typeof workOrderFields>;
export type WorkOrderField = keyof WorkOrderFields;
export type WorkOrderFieldErrors = Partial<Record<WorkOrderField, string>>;

const fieldLabels: Record<WorkOrderField, string> = {
  workOrderNo: '工单号',
  orderType: '工单类型',
  productId: '成品',
  plannedQuantity: '计划数量',
  workOrderOwnerId: '负责人',
  customerName: '客户名称',
  qualityLevel: '质量等级',
  planStartDate: '计划开始',
  planEndDate: '计划完成',
  externalOrderNo: '外部订单号',
  remark: '备注',
};

function fieldEntries(fields: WorkOrderFields) {
  return Object.entries(fields) as Array<[WorkOrderField, WorkOrderFields[WorkOrderField]]>;
}

export function changedWorkOrderFields(fields: WorkOrderFields, base: WorkOrderFields) {
  return Object.fromEntries(fieldEntries(fields).filter(([field, value]) => value !== base[field]));
}

export function changedWorkOrderReview(previous: WorkOrderDetailDto, latest: WorkOrderDetailDto) {
  const originalFields = workOrderFields(previous);
  return fieldEntries(workOrderFields(latest))
    .filter(([field, value]) => value !== originalFields[field])
    .map(([field, value]) => ({
      label: fieldLabels[field],
      value:
        field === 'orderType'
          ? workOrderTypeLabels[latest.orderType]
          : field === 'workOrderOwnerId'
            ? formatOwner(latest)
            : field === 'productId'
              ? latest.productName
              : value || '—',
    }));
}

function validDate(date: string): boolean {
  try {
    return normalizeDateOnly(date) >= '1000-01-01';
  } catch {
    return false;
  }
}

function optionalText(value: string): string | null {
  return value.trim() || null;
}

export function validateWorkOrderFields(
  fields: WorkOrderFields,
  creating: boolean,
): {
  errors: WorkOrderFieldErrors;
  payload?: CreateWorkOrderDto;
} {
  const errors: WorkOrderFieldErrors = {};
  const { productId, planStartDate, planEndDate } = fields;
  const plannedQuantity = parseProductionQuantity(fields.plannedQuantity);
  if (creating) {
    const { error } = parseProductionNumber(
      'work_order',
      fields.workOrderNo,
      toBeijingDateString(new Date()),
    );
    if (error) errors.workOrderNo = error;
  }
  if (!productId) errors.productId = '请选择成品。';

  for (const field of textFields) {
    const max = workOrderMaxLength[field];
    if ([...fields[field].trim()].length > max) {
      errors[field] = `${fieldLabels[field]}最多可填写 ${max} 个字符。`;
    }
  }

  if (plannedQuantity === null) {
    errors.plannedQuantity = invalidProductionQuantityMessage;
  }

  if (!validDate(planStartDate)) errors.planStartDate = '请填写有效的计划开始日期。';
  if (!validDate(planEndDate)) errors.planEndDate = '请填写有效的计划完成日期。';
  if (!errors.planStartDate && !errors.planEndDate && planEndDate < planStartDate) {
    errors.planEndDate = '计划完成日期不能早于计划开始日期。';
  }

  if (!productId || plannedQuantity === null || Object.keys(errors).length) return { errors };

  return {
    errors,
    payload: {
      workOrderNo: fields.workOrderNo,
      orderType: fields.orderType,
      productId,
      plannedQuantity,
      workOrderOwnerId: fields.workOrderOwnerId || null,
      customerName: optionalText(fields.customerName),
      qualityLevel: optionalText(fields.qualityLevel),
      planStartDate,
      planEndDate,
      externalOrderNo: optionalText(fields.externalOrderNo),
      remark: optionalText(fields.remark),
    },
  };
}

export function workOrderUpdate(
  payload: CreateWorkOrderDto,
  order: WorkOrderDetailDto,
): UpdateWorkOrderDto {
  const changes = Object.entries(payload).filter(
    ([field, value]) =>
      field !== 'workOrderNo' && value !== order[field as keyof CreateWorkOrderDto],
  );
  return { ...Object.fromEntries(changes), version: order.version };
}
