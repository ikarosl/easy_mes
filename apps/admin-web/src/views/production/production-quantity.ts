export const maxProductionQuantity = 99_999_999;

export function parseProductionQuantity(value: string): number | null {
  const text = value.trim();
  const quantity = Number(text);
  return /^\d+$/u.test(text) && quantity >= 1 && quantity <= maxProductionQuantity
    ? quantity
    : null;
}
