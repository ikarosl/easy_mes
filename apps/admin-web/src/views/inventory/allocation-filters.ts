export interface AllocationMaterialFilters {
  materialCode: string;
  batchCode: string;
  demandId: string;
}

export interface AllocationFilters extends AllocationMaterialFilters {
  taskKeyword: string;
  onlyPending: boolean;
}

export function emptyAllocationFilters(): AllocationFilters {
  return { materialCode: '', batchCode: '', taskKeyword: '', onlyPending: false, demandId: '' };
}

const maxDemandId = '18446744073709551615';

export function normalizeAllocationDemandId(value: string): string | undefined {
  const id = value.trim().replace(/^#/, '');
  return /^[1-9][0-9]{0,19}$/.test(id) && (id.length < maxDemandId.length || id <= maxDemandId)
    ? id
    : undefined;
}
