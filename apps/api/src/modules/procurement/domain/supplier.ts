import { procurementMaxLength } from '@mes/contracts/procurement';
import { textLength } from '@mes/contracts/text';
import { BusinessRuleError } from '../../../common/business-rule-error.js';

export const supplierPermissions = {
  view: 'procurement:suppliers:view',
  create: 'procurement:suppliers:create',
  update: 'procurement:suppliers:update',
} as const;

export const supplierVersionMax = 4294967295;
export const supplierErrorCodes = {
  nameTaken: 'SUPPLIER_NAME_TAKEN',
  notFound: 'SUPPLIER_NOT_FOUND',
  concurrentModification: 'CONCURRENT_MODIFICATION',
} as const;

export interface Supplier {
  id: string;
  supplierName: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function normalizeSupplierName(supplierName: string): string {
  const normalized = supplierName.trim();
  if (!normalized || textLength(normalized) > procurementMaxLength.supplierName) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `供应商名称不能为空且最多允许 ${procurementMaxLength.supplierName} 个字符`,
    );
  }
  return normalized;
}
