import { workOrderQuantityMax } from '@mes/contracts/production';

export const invalidProductionQuantityMessage = `请输入 1 至 ${workOrderQuantityMax.toLocaleString('zh-CN')} 的整数。`;

export function parseProductionQuantity(value: string): number | null {
  const text = value.trim();
  const quantity = Number(text);
  return /^\d+$/u.test(text) && quantity >= 1 && quantity <= workOrderQuantityMax ? quantity : null;
}
