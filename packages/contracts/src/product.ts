export const productMaxLength = {
  categoryCode: 64,
  categoryName: 100,
  itemCode: 50,
  productName: 50,
  unit: 20,
  specValues: 100,
  remark: 5000,
  keyword: 255,
} as const;

export function catalogTextLength(value: string): number {
  return [...value].length;
}
