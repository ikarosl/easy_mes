import type {
  MaterialListItemDto,
  MaterialVariantDto,
  ProductDto,
} from '../../api/generated/api.schemas';
import type { TechnicalFile } from '../../composables/use-technical-file-actions';
import { specificationFilesFor } from './specification-files';

export type MaterialTarget =
  | { kind: 'create' }
  | { kind: 'edit'; material: MaterialListItemDto }
  | { kind: 'add-version'; material: MaterialListItemDto }
  | { kind: 'edit-specification'; material: MaterialListItemDto; variant: MaterialVariantDto };

export interface MaterialFields {
  materialCode: string;
  materialName: string;
  categoryId: string;
  unit: string;
  acquireMethod: ProductDto['acquireMethod'];
  remark: string;
  majorVersion: string;
  minorVersion: string;
  variantRemark: string;
  specificationFiles: TechnicalFile[];
}

export interface MaterialDraft {
  target: MaterialTarget;
  fields: MaterialFields;
  baseline: string;
}

export type MaterialField = keyof MaterialFields | 'variantCode';
export type MaterialFieldErrors = Partial<Record<MaterialField, string>>;

const maximumVersion = 4_294_967_295;
export const materialVariantRemarkMaxLength = 255;

export function makeMaterialFields(target: MaterialTarget): MaterialFields {
  const material = target.kind === 'create' ? undefined : target.material;
  return {
    materialCode: material?.materialCode ?? '',
    materialName: material?.materialName ?? '',
    categoryId: material?.categoryId ?? '',
    unit: material?.unit ?? 'pcs',
    acquireMethod: material?.acquireMethod ?? 'purchased',
    remark: material?.remark ?? '',
    majorVersion: target.kind === 'create' ? '0' : '',
    minorVersion: target.kind === 'create' ? '0' : '',
    variantRemark: '',
    specificationFiles:
      target.kind === 'edit-specification' ? specificationFilesFor(target.variant) : [],
  };
}

function readVersionPart(value: string): number | undefined {
  if (!/^[0-9]+$/.test(value)) return;
  const number = Number(value);
  if (number <= maximumVersion) return number;
}

export function readMaterialVersion(draft: MaterialDraft): {
  majorVersion?: number;
  minorVersion?: number;
} {
  const { majorVersion, minorVersion } = draft.fields;
  if (draft.target.kind === 'create' && !majorVersion && !minorVersion) {
    return { majorVersion: 0, minorVersion: 0 };
  }
  return {
    majorVersion: readVersionPart(majorVersion),
    minorVersion: readVersionPart(minorVersion),
  };
}

export function versionFieldError(value: string, name: string): string {
  return value ? `${name}请输入 0 到 ${maximumVersion} 之间的整数。` : `请填写${name}。`;
}

export function materialVariantCode(draft: MaterialDraft): string {
  if (draft.target.kind === 'edit-specification') return draft.target.variant.variantCode;
  const code =
    draft.target.kind === 'create'
      ? draft.fields.materialCode.trim()
      : draft.target.material.materialCode;
  const { majorVersion, minorVersion } = readMaterialVersion(draft);
  return code && majorVersion !== undefined && minorVersion !== undefined
    ? `${code}-${majorVersion}-${minorVersion}`
    : '';
}
