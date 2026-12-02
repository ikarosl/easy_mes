import type { TechnicalFileListItem } from '../../../attachment/public.js';
import type {
  CatalogPage,
  CatalogPageFilter,
  ProductEditor,
} from '../../application/ports/product.repository.js';
import type {
  ProductAcquireMethod,
  ProductStatus,
  ProductStatusChange,
} from '../../domain/product.js';
import type {
  Material,
  MaterialFields,
  MaterialListItem,
  MaterialVariant,
  MaterialVariantFields,
  MaterialVariantSpecificationChange,
} from '../domain/material.js';

export interface MaterialFilter extends CatalogPageFilter {
  keyword?: string;
  materialCode?: string;
  categoryId?: string;
  acquireMethod?: ProductAcquireMethod;
  status?: ProductStatus;
}

export type CreateMaterial = MaterialFields & {
  materialCode: string;
  unit: string;
  firstVariant: MaterialVariantFields;
};

export type UpdateMaterial = Partial<MaterialFields> & { version: number };

export type CreateMaterialVariant = MaterialVariantFields & { materialId: string };

export interface MaterialVariantWithSpecificationFiles extends MaterialVariant {
  specificationFiles: TechnicalFileListItem[];
}

export interface CreatedMaterial {
  material: Material;
  variant: MaterialVariantWithSpecificationFiles;
}

export abstract class MaterialRepository {
  abstract list(filter: MaterialFilter): Promise<CatalogPage<MaterialListItem>>;
  abstract get(id: string): Promise<Material>;
  abstract create(input: CreateMaterial, actor: ProductEditor): Promise<CreatedMaterial>;
  abstract update(id: string, input: UpdateMaterial, actorId: string): Promise<Material>;
  abstract setStatus(id: string, input: ProductStatusChange, actorId: string): Promise<Material>;
  abstract listVariants(materialId: string): Promise<MaterialVariantWithSpecificationFiles[]>;
  abstract createVariant(
    input: CreateMaterialVariant,
    actor: ProductEditor,
  ): Promise<MaterialVariantWithSpecificationFiles>;
  abstract setVariantSpecification(
    id: string,
    input: MaterialVariantSpecificationChange,
    actor: ProductEditor,
  ): Promise<MaterialVariantWithSpecificationFiles>;
  abstract setVariantStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<MaterialVariantWithSpecificationFiles>;
}
