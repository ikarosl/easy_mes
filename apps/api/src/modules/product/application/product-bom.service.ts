import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  type ProductBom,
  type ProductBomMaterial,
  type UpdateProductBom,
} from '../domain/product-bom.js';
import { catalogPageFilter } from './catalog-input.js';
import {
  ProductBomRepository,
  type BomMaterialFilter,
  type BomReadOptions,
  type ProductBomUpdateContext,
  type SavedProductBom,
} from './ports/product-bom.repository.js';
import type { CatalogPage } from './ports/product.repository.js';

@Injectable()
export class ProductBomService {
  constructor(private readonly repository: ProductBomRepository) {}

  getProductBom(productId: string, options?: BomReadOptions): Promise<ProductBom> {
    return this.repository.getProductBom(productId, options);
  }

  lockProductBom(productId: string): Promise<ProductBom> {
    return this.repository.lockProductBom(productId);
  }

  updateProductBom(
    productId: string,
    input: UpdateProductBom,
    context: ProductBomUpdateContext,
  ): Promise<SavedProductBom> {
    const materialIds = new Set(input.lines.map((line) => line.materialId));
    if (materialIds.size !== input.lines.length) {
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '同一物料只能添加一次');
    }
    return this.repository.updateProductBom(productId, input, context);
  }

  listBomMaterialOptions(
    filter: Partial<BomMaterialFilter>,
  ): Promise<CatalogPage<ProductBomMaterial>> {
    return this.repository.listBomMaterialOptions({
      ...catalogPageFilter(filter),
      includeSpecs: filter.includeSpecs,
      keyword: filter.keyword?.trim() || undefined,
    });
  }

  getBomMaterials(materialIds: readonly string[]): Promise<ProductBomMaterial[]> {
    return this.repository.getBomMaterials(materialIds);
  }

  lockBomMaterials(materialIds: readonly string[]): Promise<ProductBomMaterial[]> {
    return this.repository.lockBomMaterials(materialIds);
  }
}
