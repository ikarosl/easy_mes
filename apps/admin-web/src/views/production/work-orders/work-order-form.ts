import { normalizeDateOnly } from '@mes/utils';
import type {
  CreateWorkOrderDto,
  UpdateWorkOrderDto,
  WorkOrderDetailDto,
} from '../../../api/generated/api.schemas';
import { formatOwner, orderTypes } from './work-order-presentation';

export const workOrderTextLengths = {
  productName: 200,
  productSpec: 255,
  unit: 20,
  customerName: 255,
  qualityLevel: 50,
  externalOrderNo: 100,
  remark: 5000,
} as const;

const maxWorkOrderQuantity = 99_999_999;
export const maxWorkOrderReasonLength = 5000;

export function workOrderFields(order?: WorkOrderDetailDto) {
  return {
    orderType: order?.orderType ?? 'mass_production',
    productName: order?.productName ?? '',
    productSpec: order?.productSpec ?? '',
    unit: order?.unit ?? '',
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
  orderType: '工单类型',
  productName: '产品名称',
  productSpec: '规格',
  unit: '单位',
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
          ? orderTypes[latest.orderType].label
          : field === 'workOrderOwnerId'
            ? formatOwner(latest)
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

export function validateWorkOrderFields(fields: WorkOrderFields): {
  errors: WorkOrderFieldErrors;
  payload?: CreateWorkOrderDto;
} {
  const errors: WorkOrderFieldErrors = {};
  const { planStartDate, planEndDate } = fields;
  const quantityText = fields.plannedQuantity.trim();
  const plannedQuantity = Number(quantityText);
  const productName = fields.productName.trim();
  const unit = fields.unit.trim();
  if (!productName) errors.productName = '请填写产品名称。';
  if (!unit) errors.unit = '请填写单位。';

  for (const field of Object.keys(workOrderTextLengths) as Array<
    keyof typeof workOrderTextLengths
  >) {
    const max = workOrderTextLengths[field];
    if ([...fields[field].trim()].length > max) {
      errors[field] = `${fieldLabels[field]}最多可填写 ${max} 个字符。`;
    }
  }

  if (
    !/^\d+$/u.test(quantityText) ||
    !Number.isInteger(plannedQuantity) ||
    plannedQuantity < 1 ||
    plannedQuantity > maxWorkOrderQuantity
  ) {
    errors.plannedQuantity = '请输入 1 至 99,999,999 的整数。';
  }

  if (!validDate(planStartDate)) errors.planStartDate = '请填写有效的计划开始日期。';
  if (!validDate(planEndDate)) errors.planEndDate = '请填写有效的计划完成日期。';
  if (!errors.planStartDate && !errors.planEndDate && planEndDate < planStartDate) {
    errors.planEndDate = '计划完成日期不能早于计划开始日期。';
  }

  if (Object.keys(errors).length) return { errors };

  return {
    errors,
    payload: {
      orderType: fields.orderType,
      productName,
      productSpec: optionalText(fields.productSpec),
      unit,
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
    ([field, value]) => value !== order[field as keyof CreateWorkOrderDto],
  );
  return { ...Object.fromEntries(changes), version: order.version };
}
