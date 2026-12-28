import { isDatabaseId } from '../../../common/persistence/database-id.js';
import type { SavedProductBom } from '../application/ports/product-bom.repository.js';
import { productVersionMax } from '../domain/product.js';

export function decodeProductBomResult(
  value: unknown,
  productId: string,
  previousVersion: number,
): SavedProductBom {
  if (
    !isRecord(value) ||
    !isDatabaseId(value.productId) ||
    value.productId !== productId ||
    !isPositiveInteger(value.version, productVersionMax) ||
    value.version !== previousVersion + 1
  ) {
    throw new Error('产品 BOM 保存结果格式无效');
  }
  return { productId: value.productId, version: value.version };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;
}
