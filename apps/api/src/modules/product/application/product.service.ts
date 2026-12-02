import { toBeijingCompactTimestamp } from '@mes/utils';
import { Injectable } from '@nestjs/common';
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
import { normalizeSpecificationFileIds } from '../domain/product-specification-files.js';
import {
  catalogPageFilter,
  normalizeCatalogSpecValues,
  normalizeOptionalRemark,
} from './catalog-input.js';
import {
  ProductCategoryRepository,
  ProductRepository,
  type CatalogPage,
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
      ...catalogPageFilter(query),
      categoryCode: query.categoryCode?.trim() || undefined,
      categoryName: query.categoryName?.trim() || undefined,
    });
  }

  listCategoryOptions(
    query: Partial<ProductCategoryOptionFilter>,
  ): Promise<CatalogPage<ProductCategoryOption>> {
    return this.categories.listOptions({
      ...query,
      ...catalogPageFilter(query),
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
      ...catalogPageFilter(query),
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
        specValues: normalizeCatalogSpecValues(input.specValues),
        specificationFileIds: normalizeSpecificationFileIds(input.specificationFileIds),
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
        specValues:
          input.specValues === undefined ? undefined : normalizeCatalogSpecValues(input.specValues),
        specificationFileIds: normalizeSpecificationFileIds(input.specificationFileIds),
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
    return this.attachments.listTechnicalFiles({ ...query, ...catalogPageFilter(query) });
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
