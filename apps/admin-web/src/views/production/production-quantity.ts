import { workOrderQuantityMax } from '@mes/contracts/production';

export const invalidProductionQuantityMessage = `请输入 1 至 ${workOrderQuantityMax.toLocaleString('zh-CN')} 的整数。`;

export function expectedWorkQuantity(input: string, scrap: string): number | null {
  const amount = parseProductionQuantity(input);
  const lost = parseProductionQuantity(scrap, 0);
  return amount !== null && lost !== null && lost <= amount ? amount - lost : null;
}

export function parseProductionQuantity(value: string, minimum: 0 | 1 = 1): number | null {
  const text = value.trim();
  const quantity = Number(text);
  return /^\d+$/u.test(text) && quantity >= minimum && quantity <= workOrderQuantityMax
    ? quantity
    : null;
}
