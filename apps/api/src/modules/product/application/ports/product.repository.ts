import type { TechnicalFileName } from '../../../attachment/public.js';
import type { IdentityPrincipal } from '../../../identity/public.js';
import type {
  Product,
  ProductAcquireMethod,
  ProductCategory,
  ProductCategoryDetail,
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

export type CreateProductCategory = ProductCategoryFields & { status: ProductStatus };
export type UpdateProductCategory = Partial<ProductCategoryFields> & { version: number };
export type CreateProduct = Omit<ProductFields, 'specificationFileIds'> & {
  itemCode: string;
  unit: string;
  status: ProductStatus;
  specificationFileIds?: string[];
};
export type UpdateProduct = Partial<ProductFields> & { version: number };
export type ProductEditor = Pick<IdentityPrincipal, 'userId' | 'permissions'>;
export interface ProductWithSpecificationFiles extends Product {
  specificationFiles: TechnicalFileName[];
}

export type SavedProductCategory = Pick<
  ProductCategory,
  'id' | 'version' | 'categoryCode' | 'categoryName'
>;

export abstract class ProductCategoryRepository {
  abstract list(filter: ProductCategoryFilter): Promise<CatalogPage<ProductCategory>>;
  abstract listOptions(
    filter: ProductCategoryOptionFilter,
  ): Promise<CatalogPage<ProductCategoryOption>>;
  abstract get(id: string): Promise<ProductCategoryDetail>;
  abstract create(input: CreateProductCategory, actorId: string): Promise<SavedProductCategory>;
  abstract update(
    id: string,
    input: UpdateProductCategory,
    actorId: string,
  ): Promise<SavedProductCategory>;
  abstract setStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<CatalogStatusResult>;
}

export type SavedProduct = Pick<Product, 'id' | 'version' | 'itemCode' | 'productName'>;
export type CatalogStatusResult = Pick<Product, 'id' | 'status'>;

export abstract class ProductRepository {
  abstract list(filter: ProductFilter): Promise<CatalogPage<ProductWithSpecificationFiles>>;
  abstract get(id: string): Promise<ProductWithSpecificationFiles>;
  abstract create(input: CreateProduct, actor: ProductEditor): Promise<SavedProduct>;
  abstract update(id: string, input: UpdateProduct, actor: ProductEditor): Promise<SavedProduct>;
  abstract setStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<CatalogStatusResult>;
  abstract listWorkOrderProductOptions(
    filter: WorkOrderProductOptionFilter,
  ): Promise<WorkOrderProductOptionPage>;
  abstract lockWorkOrderProduct(id: string): Promise<WorkOrderProductOption | null>;
}
