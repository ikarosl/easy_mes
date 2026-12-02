import type {
  Product,
  ProductAcquireMethod,
  ProductCategory,
  ProductCategoryFields,
  ProductCategoryKind,
  ProductCategoryOption,
  ProductFields,
  ProductStatus,
  ProductStatusChange,
} from '../../domain/product.js';

export interface CatalogPageFilter {
  page: number;
  pageSize: number;
}

export interface CatalogPage<Item> extends CatalogPageFilter {
  items: Item[];
  total: number;
}

export interface ProductCategoryFilter extends CatalogPageFilter {
  categoryCode?: string;
  categoryName?: string;
  itemKind?: ProductCategoryKind;
  status?: ProductStatus;
}

export interface ProductCategoryOptionFilter extends CatalogPageFilter {
  keyword?: string;
  itemKind: ProductCategoryKind;
  status?: ProductStatus;
}

export interface ProductFilter extends CatalogPageFilter {
  keyword?: string;
  categoryId?: string;
  acquireMethod?: ProductAcquireMethod;
  status?: ProductStatus;
}

export interface WorkOrderProductOption {
  id: string;
  code: string;
  name: string;
  unit: string;
}

export interface WorkOrderProductOptionFilter extends CatalogPageFilter {
  keyword?: string;
  purpose?: 'selection' | 'history';
}

export type WorkOrderProductOptionPage = CatalogPage<WorkOrderProductOption>;

export type CreateProductCategory = ProductCategoryFields & {
  itemKind: ProductCategoryKind;
  status: ProductStatus;
};
export type UpdateProductCategory = Partial<ProductCategoryFields> & { version: number };
export type CreateProduct = ProductFields & {
  itemCode: string;
  unit: string;
  status: ProductStatus;
};
export type UpdateProduct = Partial<ProductFields> & { version: number };

export abstract class ProductCategoryRepository {
  abstract list(filter: ProductCategoryFilter): Promise<CatalogPage<ProductCategory>>;
  abstract listOptions(
    filter: ProductCategoryOptionFilter,
  ): Promise<CatalogPage<ProductCategoryOption>>;
  abstract get(id: string): Promise<ProductCategory>;
  abstract create(input: CreateProductCategory, actorId: string): Promise<ProductCategory>;
  abstract update(
    id: string,
    input: UpdateProductCategory,
    actorId: string,
  ): Promise<ProductCategory>;
  abstract setStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<ProductCategory>;
}

export abstract class ProductRepository {
  abstract list(filter: ProductFilter): Promise<CatalogPage<Product>>;
  abstract get(id: string): Promise<Product>;
  abstract create(input: CreateProduct, actorId: string): Promise<Product>;
  abstract update(id: string, input: UpdateProduct, actorId: string): Promise<Product>;
  abstract setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<Product>;
  abstract listWorkOrderProductOptions(
    filter: WorkOrderProductOptionFilter,
  ): Promise<WorkOrderProductOptionPage>;
  abstract lockWorkOrderProduct(id: string): Promise<WorkOrderProductOption | null>;
}
