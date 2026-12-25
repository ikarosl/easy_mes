import type { BatchPriceSource } from '@mes/contracts/inventory';
import { netIssued, type SummaryMaterial } from './summary-preview';

export function money(cents: number | null, digits = 2) {
  return cents === null ? '—' : (cents / 100).toFixed(digits);
}

export function sumAmount(lines: { amount: number | null }[]) {
  let sum = 0;
  for (const line of lines) {
    if (line.amount === null) return null;
    sum += line.amount;
  }
  return sum;
}

export function groupMaterials(
  materials: SummaryMaterial[],
  sources: BatchPriceSource[][],
  beforeReturn = false,
) {
  return materials.map((material, materialIndex) => {
    const lines = material.issues.map((issue, index) => {
      const source = sources[materialIndex][index];
      const price = issue.priceInCents[source];
      const net = beforeReturn ? issue.quantity : netIssued(issue);
      return {
        ...issue,
        name: material.name,
        unit: material.unit,
        source,
        price,
        net,
        amount: price === null ? null : price * net,
      };
    });
    const issued = lines.reduce((sum, line) => sum + line.quantity, 0);
    const net = lines.reduce((sum, line) => sum + line.net, 0);
    return {
      ...material,
      materialIndex,
      lines,
      added: material.additions?.reduce((sum, addition) => sum + addition.quantity, 0) ?? 0,
      issued,
      returned: issued - net,
      pending: material.demand - issued - material.closed,
      net,
      missing: lines.filter((line) => line.price === null).length,
      amount: sumAmount(lines),
    };
  });
}

export type CostGroup = ReturnType<typeof groupMaterials>[number];
