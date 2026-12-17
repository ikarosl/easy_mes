import { type ProductAcquireMethod, type ProductStatus } from '../../domain/product.js';
import type { ProductSpecValues } from '../../domain/product-spec-values.js';

export const materialKind = 'material';
export const materialPermissions = {
  view: 'product:materials:view',
  create: 'product:materials:create',
  update: 'product:materials:update',
  changeStatus: 'product:materials:change-status',
} as const;

export const materialErrorCodes = {
  notFound: 'MATERIAL_NOT_FOUND',
  codeTaken: 'MATERIAL_CODE_TAKEN',
} as const;

export interface MaterialFields {
  materialName: string;
  categoryId: string;
  acquireMethod: ProductAcquireMethod;
  specValues: ProductSpecValues;
  specificationFileIds: string[];
  remark: string | null;
}

export interface Material extends MaterialFields {
  id: string;
  materialCode: string;
  categoryCode: string;
  categoryName: string;
  unit: string;
  status: ProductStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}
