import { SPECIFICATION_FILE_MAX_COUNT, toBeijingCompactTimestamp } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../common/business-rule-error.js';
import {
  AttachmentService,
  type AttachmentContent,
  type AttachmentUpload,
  type TechnicalFileListItem,
  type TechnicalFileQuery,
  type TechnicalFileType,
} from '../../attachment/public.js';
import {
  finishedProductKind,
  type ProductCategory,
  type ProductCategoryOption,
  type ProductStatusChange,
} from '../domain/product.js';
import {
  normalizeProductSpecValues,
  type ProductSpecValues,
} from '../domain/product-spec-values.js';
import {
  isSpecificationFileIds,
  sortSpecificationFileIds,
} from '../domain/product-specification-files.js';
import {
  ProductCategoryRepository,
  ProductRepository,
  type CatalogPage,
  type CatalogPageFilter,
  type CreateProduct,
  type CreateProductCategory,
  type ProductCategoryFilter,
  type ProductCategoryOptionFilter,
  type ProductEditor,
  type ProductFilter,
  type ProductWithSpecificationFiles,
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
  Partial<Omit<CreateProduct, 'specValues' | 'specificationFileIds'>> & {
    specValues?: unknown;
    specificationFileIds?: unknown;
  };
type UpdateProductInput = Omit<UpdateProduct, 'specValues' | 'specificationFileIds'> & {
  specValues?: unknown;
  specificationFileIds?: unknown;
};

@Injectable()
export class ProductService {
  constructor(
    private readonly categories: ProductCategoryRepository,
    private readonly products: ProductRepository,
    private readonly attachments: AttachmentService,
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

  listProducts(query: Partial<ProductFilter>): Promise<CatalogPage<ProductWithSpecificationFiles>> {
    return this.products.list({
      ...query,
      ...pageFilter(query),
      keyword: query.keyword?.trim() || undefined,
    });
  }

  getProduct(id: string): Promise<ProductWithSpecificationFiles> {
    return this.products.get(id);
  }

  createProduct(
    input: CreateProductInput,
    actor: ProductEditor,
  ): Promise<ProductWithSpecificationFiles> {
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
        specificationFileIds: cleanSpecificationFileIds(input.specificationFileIds),
        status: input.status ?? 1,
        remark: input.remark?.trim() || null,
      },
      actor,
    );
  }

  updateProduct(
    id: string,
    input: UpdateProductInput,
    actor: ProductEditor,
  ): Promise<ProductWithSpecificationFiles> {
    return this.products.update(
      id,
      {
        ...input,
        productName: input.productName?.trim(),
        specValues: input.specValues === undefined ? undefined : cleanSpecValues(input.specValues),
        specificationFileIds: cleanSpecificationFileIds(input.specificationFileIds),
        remark: normalizeOptionalRemark(input.remark),
      },
      actor,
    );
  }

  setProductStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<ProductWithSpecificationFiles> {
    return this.products.setStatus(id, input, actorId);
  }

  listTechnicalFiles(
    query: Partial<TechnicalFileQuery>,
  ): Promise<CatalogPage<TechnicalFileListItem>> {
    return this.attachments.listTechnicalFiles({ ...query, ...pageFilter(query) });
  }

  uploadTechnicalFile(
    file: AttachmentUpload,
    fileType: TechnicalFileType,
    actorId: string,
  ): Promise<{ id: string }> {
    const versionNo = fileType === 'sop' ? toBeijingCompactTimestamp(new Date()) : null;
    return this.attachments.upload(file, fileType, versionNo, actorId);
  }

  downloadTechnicalFile(id: string): Promise<AttachmentContent> {
    return this.attachments.readCurrent(id);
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

function cleanSpecificationFileIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!isSpecificationFileIds(value)) {
    throw new BusinessRuleError(
      'invalid-input',
      'VALIDATION_ERROR',
      `规格书最多可关联 ${SPECIFICATION_FILE_MAX_COUNT} 份，文件 ID 必须有效且不能重复`,
    );
  }
  return sortSpecificationFileIds(value);
}
