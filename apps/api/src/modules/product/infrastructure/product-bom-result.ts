import { isDatabaseId } from '../../../common/persistence/database-id.js';
import {
  productBomLineMax,
  productBomQuantityMax,
  type ProductBom,
  type ProductBomLine,
} from '../domain/product-bom.js';
import { productVersionMax } from '../domain/product.js';

export function decodeProductBomResult(value: unknown): ProductBom {
  if (
    !isRecord(value) ||
    !isDatabaseId(value.productId) ||
    !isPositiveInteger(value.version, productVersionMax) ||
    !Array.isArray(value.lines) ||
    value.lines.length > productBomLineMax ||
    !value.lines.every(isBomLine)
  ) {
    throw new Error('成品 BOM 保存结果格式无效');
  }
  return { productId: value.productId, version: value.version, lines: value.lines };
}

function isBomLine(value: unknown): value is ProductBomLine {
  return (
    isRecord(value) &&
    isDatabaseId(value.id) &&
    isDatabaseId(value.materialId) &&
    typeof value.materialCode === 'string' &&
    typeof value.materialName === 'string' &&
    typeof value.unit === 'string' &&
    typeof value.selectable === 'boolean' &&
    isPositiveInteger(value.quantityPerUnit, productBomQuantityMax)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;
}
