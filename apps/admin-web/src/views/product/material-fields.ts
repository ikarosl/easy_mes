import type { MaterialDto } from '../../api/generated/api.schemas';
import type { TechnicalFile } from '../../composables/use-technical-file-actions';
import { specificationFilesFor } from './specification-files';

export interface MaterialFields {
  materialCode: string;
  materialName: string;
  categoryId: string;
  unit: string;
  acquireMethod: MaterialDto['acquireMethod'];
  remark: string;
  specValues: MaterialDto['specValues'];
  specificationFiles: TechnicalFile[];
  copiedFrom?: Pick<MaterialDto, 'materialCode' | 'categoryId' | 'categoryCode' | 'categoryName'>;
}

export function makeMaterialFields(row?: MaterialDto): MaterialFields {
  return {
    materialCode: row?.materialCode ?? '',
    materialName: row?.materialName ?? '',
    categoryId: row?.categoryId ?? '',
    unit: row?.unit ?? 'pcs',
    acquireMethod: row?.acquireMethod ?? 'purchased',
    remark: row?.remark ?? '',
    specValues: {
      columns: row?.specValues.columns.map((column) => ({ ...column })) ?? [],
      rows: row?.specValues.rows.map((values) => ({ ...values })) ?? [],
    },
    specificationFiles: specificationFilesFor(row),
  };
}

export function copyMaterialFields(row: MaterialDto): MaterialFields {
  const { materialCode, categoryId, categoryCode, categoryName } = row;
  return {
    ...makeMaterialFields(row),
    materialCode: '',
    remark: '',
    specificationFiles: [],
    copiedFrom: { materialCode, categoryId, categoryCode, categoryName },
  };
}
