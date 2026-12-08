interface AllocationPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// 两张分配列表都按主键降序排列。筛选改变后，仍匹配的选中行可能移到了另一页。
export async function readAllocationSelectionPage<T>(
  page: number,
  read: (page: number) => Promise<AllocationPage<T>>,
  selectedId: string | undefined,
  idOf: (row: T) => string,
) {
  const first = await read(page);
  if (!selectedId || !first.items.length) return first;
  const target = BigInt(selectedId);
  let current = first;
  let low = 1;
  let high = Math.ceil(first.total / first.pageSize);
  while (current.items.length) {
    if (target > BigInt(idOf(current.items[0]!))) high = current.page - 1;
    else if (target < BigInt(idOf(current.items[current.items.length - 1]!)))
      low = current.page + 1;
    else return current.items.some((row) => idOf(row) === selectedId) ? current : first;
    if (low > high) break;
    current = await read(Math.floor((low + high) / 2));
  }
  return first;
}
