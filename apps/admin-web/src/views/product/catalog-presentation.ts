import { formatBeijingDateTime } from '@mes/utils';
import type {
  ProductDto,
  ProductSpecValuesDto,
  ProductStatus,
} from '../../api/generated/api.schemas';

export const acquireMethodLabels: Record<ProductDto['acquireMethod'], string> = {
  self_made: '自制',
  outsourced: '委外',
  purchased: '外购',
};

export const catalogTextLengths = {
  categoryCode: 64,
  categoryName: 100,
  itemCode: 100,
  productName: 200,
  unit: 20,
  remark: 5000,
};

export function catalogStatusLabel(status: ProductStatus): string {
  return status === 1 ? '启用' : '停用';
}

export function catalogDateTime(value: string | null): string {
  return value ? formatBeijingDateTime(value) : '—';
}

export function formatSpecSummary(table: ProductSpecValuesDto): string {
  return table.rows.length
    ? table.rows
        .map((row) =>
          table.columns.map((column) => `${column.label}：${row[column.key] || '—'}`).join('，'),
        )
        .join('；')
    : '—';
}

export function checkCatalogText(value: string, label: string, max: number): string | undefined {
  if (!value.trim()) return `请输入${label}。`;
  if ([...value.trim()].length > max) return `${label}不能超过 ${max} 个字符。`;
}
