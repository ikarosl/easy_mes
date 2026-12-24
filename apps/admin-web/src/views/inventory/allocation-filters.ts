export interface AllocationMaterialFilters {
  materialId?: string;
  itemKeyword: string;
  batchId?: string;
  batchCode: string;
  demandId: string;
}

export interface AllocationFilters extends AllocationMaterialFilters {
  taskNo: string;
  workOrderNo: string;
  onlyPending: boolean;
}

export function emptyAllocationFilters(): AllocationFilters {
  return {
    itemKeyword: '',
    batchCode: '',
    taskNo: '',
    workOrderNo: '',
    onlyPending: false,
    demandId: '',
  };
}

const maxDemandId = '18446744073709551615';

export function normalizeAllocationDemandId(value: string): string | undefined {
  const id = value.trim().replace(/^#/, '');
  return /^[1-9][0-9]{0,19}$/.test(id) && (id.length < maxDemandId.length || id <= maxDemandId)
    ? id
    : undefined;
}
