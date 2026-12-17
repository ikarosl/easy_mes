import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  productMaxLength,
  type ProductAcquireMethod,
  type ProductStatus,
} from '../../domain/product.js';
import type { ProductSpecValues } from '../../domain/product-spec-values.js';

export const materialKind = 'material';
export const materialVariantVersionMax = 4_294_967_295;
export const materialVariantCodeMaxLength = productMaxLength.itemCode;

export const materialPermissions = {
  view: 'product:materials:view',
  create: 'product:materials:create',
  update: 'product:materials:update',
  changeStatus: 'product:materials:change-status',
} as const;

export const materialVariantPermissions = {
  create: 'product:material-variants:create',
  changeStatus: 'product:material-variants:change-status',
} as const;

export const materialErrorCodes = {
  notFound: 'MATERIAL_NOT_FOUND',
  codeTaken: 'MATERIAL_CODE_TAKEN',
  notEnabled: 'MATERIAL_NOT_ENABLED',
  variantNotFound: 'MATERIAL_VARIANT_NOT_FOUND',
  variantCodeTaken: 'MATERIAL_VARIANT_CODE_TAKEN',
} as const;

export interface MaterialFields {
  materialName: string;
  categoryId: string;
  acquireMethod: ProductAcquireMethod;
  specValues: ProductSpecValues;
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

export interface MaterialListItem extends Material {
  variantCount: number;
  matchedVariantId: string | null;
}

export interface MaterialVariantFields {
  majorVersion: number;
  minorVersion: number;
  specificationFileIds: string[];
  remark: string | null;
}

export interface MaterialVariant extends MaterialVariantFields {
  id: string;
  materialId: string;
  materialCode: string;
  materialName: string;
  variantCode: string;
  status: ProductStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MaterialVariantSpecificationChange {
  version: number;
  specificationFileIds?: string[];
}

export function materialVariantCode(
  materialCode: string,
  { majorVersion, minorVersion }: Pick<MaterialVariantFields, 'majorVersion' | 'minorVersion'>,
): string {
  const code = `${materialCode}-${majorVersion}-${minorVersion}`;
  if ([...code].length > materialVariantCodeMaxLength)
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `完整编码含大小版本号和连字符，最多 ${materialVariantCodeMaxLength} 个字符。`,
    );
  return code;
}

export function requireMaterialVersionNumbers(majorVersion: number, minorVersion: number): void {
  if (
    ![majorVersion, minorVersion].every(
      (value) => Number.isInteger(value) && value >= 0 && value <= materialVariantVersionMax,
    )
  ) {
    throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '大小版本须填写非负整数');
  }
}
