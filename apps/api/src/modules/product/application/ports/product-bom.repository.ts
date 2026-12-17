import type { ProductBom, ProductBomMaterial, UpdateProductBom } from '../../domain/product-bom.js';
import type { CatalogPage, CatalogPageFilter } from './product.repository.js';

export interface BomMaterialFilter extends CatalogPageFilter {
  keyword?: string;
}

export interface ProductBomUpdateContext {
  actorId: string;
  key?: string;
  requestId: string;
}

export abstract class ProductBomRepository {
  abstract getProductBom(productId: string): Promise<ProductBom>;
  abstract lockProductBom(productId: string): Promise<ProductBom>;
  abstract updateProductBom(
    productId: string,
    input: UpdateProductBom,
    context: ProductBomUpdateContext,
  ): Promise<ProductBom>;
  abstract listBomMaterialOptions(
    filter: BomMaterialFilter,
  ): Promise<CatalogPage<ProductBomMaterial>>;
  abstract getBomMaterials(materialIds: readonly string[]): Promise<ProductBomMaterial[]>;
  abstract lockBomMaterials(materialIds: readonly string[]): Promise<ProductBomMaterial[]>;
}
