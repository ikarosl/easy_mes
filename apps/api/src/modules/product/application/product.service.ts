import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  finishedProductKind,
  type Product,
  type ProductCategory,
  type ProductCategoryOption,
  type ProductStatusChange,
} from '../domain/product.js';
import {
  normalizeProductSpecValues,
  type ProductSpecValues,
} from '../domain/product-spec-values.js';
import {
  ProductCategoryRepository,
  ProductRepository,
  type CatalogPage,
  type CatalogPageFilter,
  type CreateProduct,
  type CreateProductCategory,
  type ProductCategoryFilter,
  type ProductCategoryOptionFilter,
  type ProductFilter,
  type UpdateProduct,
  type UpdateProductCategory,
  type WorkOrderProductOption,
  type WorkOrderProductOptionFilter,
  type WorkOrderProductOptionPage,
} from './ports/product.repository.js';

export const catalogPageDefaults = { page: 1, pageSize: 10 };
export const catalogPageSizeMax = 100;

type CreateProductCategoryInput = Pick<CreateProductCategory, 'categoryCode' | 'categoryName'> &
  Partial<CreateProductCategory>;
type CreateProductInput = Pick<
  CreateProduct,
  'itemCode' | 'productName' | 'categoryId' | 'unit' | 'acquireMethod'
> &
  Partial<Omit<CreateProduct, 'specValues'>> & { specValues?: unknown };
type UpdateProductInput = Omit<UpdateProduct, 'specValues'> & { specValues?: unknown };

@Injectable()
export class ProductService {
  constructor(
    private readonly categories: ProductCategoryRepository,
    private readonly products: ProductRepository,
  ) {}

  listCategories(query: Partial<ProductCategoryFilter>): Promise<CatalogPage<ProductCategory>> {
    return this.categories.list({
      ...query,
      ...pageFilter(query),
      categoryCode: query.categoryCode?.trim() || undefined,
      categoryName: query.categoryName?.trim() || undefined,
    });
  }

  listCategoryOptions(
    query: Partial<ProductCategoryOptionFilter>,
  ): Promise<CatalogPage<ProductCategoryOption>> {
    return this.categories.listOptions({
      ...query,
      ...pageFilter(query),
      keyword: query.keyword?.trim() || undefined,
      itemKind: query.itemKind ?? finishedProductKind,
    });
  }

  getCategory(id: string): Promise<ProductCategory> {
    return this.categories.get(id);
  }

  createCategory(input: CreateProductCategoryInput, actorId: string): Promise<ProductCategory> {
    return this.categories.create(
      {
        categoryCode: input.categoryCode.trim(),
        categoryName: input.categoryName.trim(),
        parentId: input.parentId ?? null,
        itemKind: input.itemKind ?? finishedProductKind,
        status: input.status ?? 1,
        remark: input.remark?.trim() || null,
      },
      actorId,
    );
  }

  updateCategory(
    id: string,
    input: UpdateProductCategory,
    actorId: string,
  ): Promise<ProductCategory> {
    return this.categories.update(
      id,
      {
        ...input,
        categoryCode: input.categoryCode?.trim(),
        categoryName: input.categoryName?.trim(),
        remark: normalizeOptionalRemark(input.remark),
      },
      actorId,
    );
  }

  setCategoryStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<ProductCategory> {
    return this.categories.setStatus(id, input, actorId);
  }

  listProducts(query: Partial<ProductFilter>): Promise<CatalogPage<Product>> {
    return this.products.list({
      ...query,
      ...pageFilter(query),
      keyword: query.keyword?.trim() || undefined,
    });
  }

  getProduct(id: string): Promise<Product> {
    return this.products.get(id);
  }

  createProduct(input: CreateProductInput, actorId: string): Promise<Product> {
    return this.products.create(
      {
        itemCode: input.itemCode.trim(),
        productName: input.productName.trim(),
        categoryId: input.categoryId,
        unit: input.unit.trim(),
        acquireMethod: input.acquireMethod,
        specValues: cleanSpecValues(
          input.specValues === undefined ? { columns: [], rows: [] } : input.specValues,
        ),
        status: input.status ?? 1,
        remark: input.remark?.trim() || null,
      },
      actorId,
    );
  }

  updateProduct(id: string, input: UpdateProductInput, actorId: string): Promise<Product> {
    return this.products.update(
      id,
      {
        ...input,
        productName: input.productName?.trim(),
        specValues: input.specValues === undefined ? undefined : cleanSpecValues(input.specValues),
        remark: normalizeOptionalRemark(input.remark),
      },
      actorId,
    );
  }

  setProductStatus(id: string, input: ProductStatusChange, actorId: string): Promise<Product> {
    return this.products.setStatus(id, input, actorId);
  }

  listWorkOrderProductOptions(
    filter: WorkOrderProductOptionFilter,
  ): Promise<WorkOrderProductOptionPage> {
    return this.products.listWorkOrderProductOptions({
      ...filter,
      keyword: filter.keyword?.trim() || undefined,
    });
  }

  lockWorkOrderProduct(id: string): Promise<WorkOrderProductOption | null> {
    return this.products.lockWorkOrderProduct(id);
  }
}

function pageFilter(query: Partial<CatalogPageFilter>): CatalogPageFilter {
  return {
    page: query.page ?? catalogPageDefaults.page,
    pageSize: query.pageSize ?? catalogPageDefaults.pageSize,
  };
}

function normalizeOptionalRemark(value: string | null | undefined): string | null | undefined {
  return value === undefined ? undefined : value?.trim() || null;
}

function cleanSpecValues(value: unknown): ProductSpecValues {
  try {
    return normalizeProductSpecValues(value);
  } catch (error) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      error instanceof Error ? error.message : '规格参数格式不符合要求',
    );
  }
}
