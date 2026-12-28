import type { ProductBom, ProductBomMaterial, UpdateProductBom } from '../../domain/product-bom.js';
import type { CatalogPage, CatalogPageFilter } from './product.repository.js';

export interface BomReadOptions {
  includeSpecs?: boolean;
}

export interface BomMaterialFilter extends CatalogPageFilter, BomReadOptions {
  keyword?: string;
}

export interface ProductBomUpdateContext {
  actorId: string;
  key?: string;
  requestId: string;
}

export type SavedProductBom = Pick<ProductBom, 'productId' | 'version'>;

export abstract class ProductBomRepository {
  abstract getProductBom(productId: string, options?: BomReadOptions): Promise<ProductBom>;
  abstract lockProductBom(productId: string): Promise<ProductBom>;
  abstract updateProductBom(
    productId: string,
    input: UpdateProductBom,
    context: ProductBomUpdateContext,
  ): Promise<SavedProductBom>;
  abstract listBomMaterialOptions(
    filter: BomMaterialFilter,
  ): Promise<CatalogPage<ProductBomMaterial>>;
  abstract getBomMaterials(materialIds: readonly string[]): Promise<ProductBomMaterial[]>;
  abstract lockBomMaterials(materialIds: readonly string[]): Promise<ProductBomMaterial[]>;
}
