import type { TechnicalFileName } from '../../../attachment/public.js';
import type {
  CatalogPage,
  CatalogStatusResult,
  CatalogPageFilter,
  ProductEditor,
} from '../../application/ports/product.repository.js';
import type {
  ProductAcquireMethod,
  ProductStatus,
  ProductStatusChange,
} from '../../domain/product.js';
import type { Material, MaterialFields } from '../domain/material.js';

export interface MaterialFilter extends CatalogPageFilter {
  keyword?: string;
  materialCode?: string;
  codePrefix?: string;
  categoryId?: string;
  acquireMethod?: ProductAcquireMethod;
  status?: ProductStatus;
}

export type CreateMaterial = MaterialFields & {
  materialCode: string;
  unit: string;
};

export type UpdateMaterial = Partial<MaterialFields> & { version: number };

export interface MaterialWithFiles extends Material {
  specificationFiles: TechnicalFileName[];
}

export type SavedMaterial = Pick<Material, 'id' | 'version' | 'materialCode'>;

export abstract class MaterialRepository {
  abstract list(filter: MaterialFilter): Promise<CatalogPage<MaterialWithFiles>>;
  abstract get(id: string): Promise<MaterialWithFiles>;
  abstract create(input: CreateMaterial, actor: ProductEditor): Promise<SavedMaterial>;
  abstract update(id: string, input: UpdateMaterial, actor: ProductEditor): Promise<SavedMaterial>;
  abstract setStatus(
    id: string,
    input: ProductStatusChange,
    actorId: string,
  ): Promise<CatalogStatusResult>;
}
