import { BusinessRuleError } from '../../../common/business-rule-error.js';
import type { ProductSpecValues } from './product-spec-values.js';

export const productCategoryPermissions = {
  view: 'product:categories:view',
  create: 'product:categories:create',
  update: 'product:categories:update',
  changeStatus: 'product:categories:change-status',
} as const;

export const productPermissions = {
  view: 'product:products:view',
  create: 'product:products:create',
  update: 'product:products:update',
  changeStatus: 'product:products:change-status',
} as const;

export const technicalFilePermissions = {
  view: 'product:files:view',
  upload: 'product:files:upload',
  download: 'product:files:download',
  attach: 'product:files:attach',
} as const;

export const productErrorCodes = {
  categoryNotFound: 'PRODUCT_CATEGORY_NOT_FOUND',
  categoryCodeTaken: 'PRODUCT_CATEGORY_CODE_TAKEN',
  categoryKindInUse: 'PRODUCT_CATEGORY_KIND_IN_USE',
  invalidCategory: 'PRODUCT_CATEGORY_INVALID',
  notFound: 'PRODUCT_NOT_FOUND',
  codeTaken: 'PRODUCT_CODE_TAKEN',
  concurrentModification: 'CONCURRENT_MODIFICATION',
} as const;

export const finishedProductKind = 'finished_product';
export const productCategoryKinds = [finishedProductKind, 'material'] as const;
export const productAcquireMethods = ['self_made', 'outsourced', 'purchased'] as const;
export const productStatuses = [0, 1] as const;
export const productVersionMax = 4_294_967_295;
export const productMaxLength = {
  categoryCode: 64,
  categoryName: 100,
  itemCode: 50,
  productName: 50,
  unit: 20,
  remark: 5000,
  keyword: 255,
};

export type ProductAcquireMethod = (typeof productAcquireMethods)[number];
export type ProductCategoryKind = (typeof productCategoryKinds)[number];
export type ProductStatus = (typeof productStatuses)[number];

export interface ProductCategoryFields {
  itemKind: ProductCategoryKind;
  categoryCode: string;
  categoryName: string;
  parentId: string | null;
  remark: string | null;
}

export interface ProductCategory extends ProductCategoryFields {
  id: string;
  status: ProductStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductCategoryDetail extends ProductCategory {
  itemKindChangeBlockedReason: string | null;
}

export type ProductCategoryOption = Pick<
  ProductCategory,
  'id' | 'parentId' | 'categoryCode' | 'categoryName' | 'itemKind' | 'status'
>;

export interface ProductFields {
  productName: string;
  categoryId: string;
  acquireMethod: ProductAcquireMethod;
  specValues: ProductSpecValues;
  specificationFileIds: string[];
  remark: string | null;
}

export interface Product extends ProductFields {
  id: string;
  itemCode: string;
  unit: string;
  categoryCode: string;
  categoryName: string;
  itemKind: typeof finishedProductKind;
  status: ProductStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductStatusChange {
  version: number;
  status: ProductStatus;
}

export function productVersionConflict(): BusinessRuleError {
  return new BusinessRuleError(
    'conflict',
    productErrorCodes.concurrentModification,
    '资料已被修改，请刷新后核对最新版本',
  );
}
