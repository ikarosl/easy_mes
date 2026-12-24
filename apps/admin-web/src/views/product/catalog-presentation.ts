import { textLength } from '@mes/contracts/text';
import { formatBeijingDateTime } from '@mes/utils';
import type { ProductDto, ProductStatus } from '../../api/generated/api.schemas';

export { productMaxLength as catalogTextLengths } from '@mes/contracts/product';

export const acquireMethodLabels: Record<ProductDto['acquireMethod'], string> = {
  self_made: '自制',
  outsourced: '委外',
  purchased: '外购',
};

export function catalogStatusLabel(status: ProductStatus): string {
  return status === 1 ? '启用' : '停用';
}

export function catalogDateTime(value: string | null): string {
  return value ? formatBeijingDateTime(value) : '—';
}

export function checkCatalogText(value: string, label: string, max: number): string | undefined {
  if (!value.trim()) return `请输入${label}。`;
  if (textLength(value.trim()) > max) return `${label}不能超过 ${max} 个字符。`;
}
