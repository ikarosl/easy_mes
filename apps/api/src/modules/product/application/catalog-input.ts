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

export function normalizeCatalogSpecValues(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return value.trim() ? value : '';
}
