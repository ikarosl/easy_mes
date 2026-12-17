import { Injectable } from '@nestjs/common';
import {
  catalogPageFilter,
  normalizeCatalogSpecValues,
  normalizeOptionalRemark,
} from '../../application/catalog-input.js';
import type { CatalogPage, ProductEditor } from '../../application/ports/product.repository.js';
import type { ProductStatusChange } from '../../domain/product.js';
import { normalizeSpecificationFileIds } from '../../domain/product-specification-files.js';
import {
  MaterialRepository,
  type CreateMaterial,
  type MaterialFilter,
  type MaterialWithFiles,
  type UpdateMaterial,
} from './material.repository.js';

type CreateMaterialInput = Omit<
  CreateMaterial,
  'specificationFileIds' | 'specValues' | 'remark'
> & {
  specificationFileIds?: string[];
  specValues?: unknown;
  remark?: string | null;
};

type UpdateMaterialInput = Omit<UpdateMaterial, 'specValues'> & { specValues?: unknown };

@Injectable()
export class MaterialService {
  constructor(private readonly materials: MaterialRepository) {}

  list(query: Partial<MaterialFilter>): Promise<CatalogPage<MaterialWithFiles>> {
    return this.materials.list({
      ...query,
      ...catalogPageFilter(query),
      keyword: query.keyword?.trim() || undefined,
      materialCode: query.materialCode?.trim(),
      codePrefix: query.codePrefix?.trim(),
    });
  }

  get(id: string): Promise<MaterialWithFiles> {
    return this.materials.get(id);
  }

  create(input: CreateMaterialInput, actor: ProductEditor): Promise<MaterialWithFiles> {
    return this.materials.create(
      {
        materialCode: input.materialCode.trim(),
        materialName: input.materialName.trim(),
        categoryId: input.categoryId,
        unit: input.unit.trim(),
        acquireMethod: input.acquireMethod,
        specValues: normalizeCatalogSpecValues(input.specValues),
        remark: input.remark?.trim() || null,
        specificationFileIds: normalizeSpecificationFileIds(input.specificationFileIds) ?? [],
      },
      actor,
    );
  }

  update(id: string, input: UpdateMaterialInput, actor: ProductEditor): Promise<MaterialWithFiles> {
    return this.materials.update(
      id,
      {
        ...input,
        specificationFileIds: normalizeSpecificationFileIds(input.specificationFileIds),
        materialName: input.materialName?.trim(),
        specValues:
          input.specValues === undefined ? undefined : normalizeCatalogSpecValues(input.specValues),
        remark: normalizeOptionalRemark(input.remark),
      },
      actor,
    );
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<MaterialWithFiles> {
    return this.materials.setStatus(id, input, actorId);
  }
}
