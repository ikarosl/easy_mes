import type { ProductSpecValues } from './product-spec-values.js';

export const productBomQuantityMax = 99_999_999;
export const productBomLineMax = 200;

export interface ProductBomMaterial {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
  specValues?: ProductSpecValues;
}

export interface ProductBomLine extends ProductBomMaterial {
  id: string;
  quantityPerUnit: number;
  selectable: boolean;
}

export interface ProductBom {
  productId: string;
  version: number;
  lines: ProductBomLine[];
}

export interface ProductBomLineInput {
  materialId: string;
  quantityPerUnit: number;
}

export interface UpdateProductBom {
  version: number;
  lines: ProductBomLineInput[];
}
