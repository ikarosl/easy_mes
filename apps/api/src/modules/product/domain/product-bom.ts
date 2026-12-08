export const productBomQuantityMax = 99_999_999;
export const productBomLineMax = 200;

export interface ProductBomMaterial {
  materialId: string;
  materialCode: string;
  materialName: string;
  unit: string;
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

export interface BomMaterialVariantOption extends ProductBomMaterial {
  materialVariantId: string;
  variantCode: string;
  selectable: boolean;
}
