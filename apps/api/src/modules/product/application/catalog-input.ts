import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  normalizeProductSpecValues,
  type ProductSpecValues,
} from '../domain/product-spec-values.js';
import type { CatalogPageFilter } from './ports/product.repository.js';

export const catalogPageDefaults = { page: 1, pageSize: 10 };
export const catalogPageSizeMax = 100;

export function catalogPageFilter(query: Partial<CatalogPageFilter>): CatalogPageFilter {
  return {
    page: query.page ?? catalogPageDefaults.page,
    pageSize: query.pageSize ?? catalogPageDefaults.pageSize,
  };
}

export function normalizeOptionalRemark(
  value: string | null | undefined,
): string | null | undefined {
  return value === undefined ? undefined : value?.trim() || null;
}

export function normalizeCatalogSpecValues(value: unknown): ProductSpecValues {
  if (value === undefined) return { columns: [], rows: [] };
  try {
    return normalizeProductSpecValues(value);
  } catch (error) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      error instanceof Error ? error.message : '规格参数格式不符合要求',
    );
  }
}
