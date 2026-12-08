import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  type BomMaterialVariantOption,
  type ProductBom,
  type ProductBomMaterial,
  type UpdateProductBom,
} from '../domain/product-bom.js';
import { catalogPageFilter } from './catalog-input.js';
import {
  ProductBomRepository,
  type BomMaterialFilter,
  type BomMaterialVariantFilter,
  type ProductBomUpdateContext,
} from './ports/product-bom.repository.js';
import type { CatalogPage } from './ports/product.repository.js';

@Injectable()
export class ProductBomService {
  constructor(private readonly repository: ProductBomRepository) {}

  getProductBom(productId: string): Promise<ProductBom> {
    return this.repository.getProductBom(productId);
  }

  lockProductBom(productId: string): Promise<ProductBom> {
    return this.repository.lockProductBom(productId);
  }

  updateProductBom(
    productId: string,
    input: UpdateProductBom,
    context: ProductBomUpdateContext,
  ): Promise<ProductBom> {
    const materialIds = new Set(input.lines.map((line) => line.materialId));
    if (materialIds.size !== input.lines.length) {
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '同一基础物料只能添加一次');
    }
    return this.repository.updateProductBom(productId, input, context);
  }

  listBomMaterialOptions(
    filter: Partial<BomMaterialFilter>,
  ): Promise<CatalogPage<ProductBomMaterial>> {
    return this.repository.listBomMaterialOptions({
      ...catalogPageFilter(filter),
      keyword: filter.keyword?.trim() || undefined,
    });
  }

  listBomMaterialVariantOptions(
    filter: Partial<BomMaterialVariantFilter>,
  ): Promise<CatalogPage<BomMaterialVariantOption>> {
    return this.repository.listBomMaterialVariantOptions({
      ...catalogPageFilter(filter),
      materialId: filter.materialId,
      keyword: filter.keyword?.trim() || undefined,
    });
  }

  getBomMaterialVariants(
    materialVariantIds: readonly string[],
  ): Promise<BomMaterialVariantOption[]> {
    return this.repository.getBomMaterialVariants(materialVariantIds);
  }

  lockBomMaterialVariants(
    materialVariantIds: readonly string[],
  ): Promise<BomMaterialVariantOption[]> {
    return this.repository.lockBomMaterialVariants(materialVariantIds);
  }
}
