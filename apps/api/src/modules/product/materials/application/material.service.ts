import { permissionMatches } from '@mes/utils';
import { Injectable } from '@nestjs/common';
import { BusinessRuleError } from '../../../../common/business-rule-error.js';
import {
  catalogPageFilter,
  normalizeCatalogSpecValues,
  normalizeOptionalRemark,
} from '../../application/catalog-input.js';
import type { CatalogPage, ProductEditor } from '../../application/ports/product.repository.js';
import type { ProductStatusChange } from '../../domain/product.js';
import { normalizeSpecificationFileIds } from '../../domain/product-specification-files.js';
import {
  materialVariantPermissions,
  requireMaterialVersionNumbers,
  type Material,
  type MaterialListItem,
  type MaterialVariantFields,
  type MaterialVariantSpecificationChange,
} from '../domain/material.js';
import {
  MaterialRepository,
  type CreateMaterial,
  type CreatedMaterial,
  type MaterialFilter,
  type MaterialVariantWithSpecificationFiles,
  type UpdateMaterial,
} from './material.repository.js';

type MaterialVariantInput = Omit<MaterialVariantFields, 'remark' | 'specificationFileIds'> & {
  remark?: string | null;
  specificationFileIds?: unknown;
};

type CreateMaterialInput = Omit<CreateMaterial, 'firstVariant' | 'specValues' | 'remark'> & {
  firstVariant?: Partial<MaterialVariantInput>;
  specValues?: unknown;
  remark?: string | null;
};

type UpdateMaterialInput = Omit<UpdateMaterial, 'specValues'> & { specValues?: unknown };

@Injectable()
export class MaterialService {
  constructor(private readonly materials: MaterialRepository) {}

  list(query: Partial<MaterialFilter>): Promise<CatalogPage<MaterialListItem>> {
    return this.materials.list({
      ...query,
      ...catalogPageFilter(query),
      keyword: query.keyword?.trim() || undefined,
      materialCode: query.materialCode?.trim(),
    });
  }

  get(id: string): Promise<Material> {
    return this.materials.get(id);
  }

  create(input: CreateMaterialInput, actor: ProductEditor): Promise<CreatedMaterial> {
    if (!permissionMatches(actor.permissions, materialVariantPermissions.create)) {
      throw new BusinessRuleError('forbidden', 'FORBIDDEN', '新增物料还需要新增物料版本的权限');
    }

    const firstVariant = input.firstVariant ?? {};
    const { majorVersion, minorVersion } = firstVariant;
    if ((majorVersion === undefined) !== (minorVersion === undefined)) {
      throw new BusinessRuleError('invalid-input', 'VALIDATION_ERROR', '请补全大小版本');
    }
    return this.materials.create(
      {
        materialCode: input.materialCode.trim(),
        materialName: input.materialName.trim(),
        categoryId: input.categoryId,
        unit: input.unit.trim(),
        acquireMethod: input.acquireMethod,
        specValues: normalizeCatalogSpecValues(input.specValues),
        remark: input.remark?.trim() || null,
        firstVariant: cleanMaterialVariant({
          ...firstVariant,
          majorVersion: majorVersion ?? 0,
          minorVersion: minorVersion ?? 0,
        }),
      },
      actor,
    );
  }

  update(id: string, input: UpdateMaterialInput, actorId: string): Promise<Material> {
    return this.materials.update(
      id,
      {
        ...input,
        materialName: input.materialName?.trim(),
        specValues:
          input.specValues === undefined ? undefined : normalizeCatalogSpecValues(input.specValues),
        remark: normalizeOptionalRemark(input.remark),
      },
      actorId,
    );
  }

  setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<Material> {
    return this.materials.setStatus(id, input, actorId);
  }

  listVariants(materialId: string): Promise<MaterialVariantWithSpecificationFiles[]> {
    return this.materials.listVariants(materialId);
  }

  createVariant(
    input: { materialId: string } & MaterialVariantInput,
    actor: ProductEditor,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    return this.materials.createVariant(
      { materialId: input.materialId, ...cleanMaterialVariant(input) },
      actor,
    );
  }

  setVariantSpecification(
    id: string,
    input: Omit<MaterialVariantSpecificationChange, 'specificationFileIds'> & {
      specificationFileIds?: unknown;
    },
    actor: ProductEditor,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    return this.materials.setVariantSpecification(
      id,
      {
        version: input.version,
        specificationFileIds: normalizeSpecificationFileIds(input.specificationFileIds),
      },
      actor,
    );
  }

  setVariantStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<MaterialVariantWithSpecificationFiles> {
    return this.materials.setVariantStatus(id, input, actorId);
  }
}

function cleanMaterialVariant(input: MaterialVariantInput): MaterialVariantFields {
  requireMaterialVersionNumbers(input.majorVersion, input.minorVersion);
  return {
    majorVersion: input.majorVersion,
    minorVersion: input.minorVersion,
    specificationFileIds: normalizeSpecificationFileIds(input.specificationFileIds) ?? [],
    remark: input.remark?.trim() || null,
  };
}
