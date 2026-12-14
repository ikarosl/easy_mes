import { outputInboundLimit } from '@mes/contracts/inventory';
import { ElMessage } from 'element-plus';
import { computed, shallowRef } from 'vue';
import type { OutputInboundCandidateDto as Output } from '../../api/generated/api.schemas';

function sameGroup(row: Output, first: Output): boolean {
  return (
    row.taskId === first.taskId && row.productId === first.productId && row.unit === first.unit
  );
}

export function useOutputInboundSelection(rows: () => Output[]) {
  const selected = shallowRef(new Map<string, Output>());
  const chosen = computed(() => [...selected.value.values()]);
  const first = computed(() => chosen.value[0]);
  const total = computed(() => chosen.value.reduce((sum, row) => sum + row.quantity, 0));
  const full = computed(() => selected.value.size >= outputInboundLimit);
  function compatible(row: Output): boolean {
    return !first.value || sameGroup(row, first.value);
  }
  function canSelect(row: Output): boolean {
    return selected.value.has(row.outputId) || (!full.value && compatible(row));
  }

  // 混合列表必须先勾选一盘，表头只切换本页同任务、同成品、同单位的盘。
  const pageGroup = computed(() => {
    const list = rows();
    if (first.value) return list.filter(compatible);
    return list.every((row) => sameGroup(row, list[0])) ? list : [];
  });
  const checkedCount = computed(
    () => pageGroup.value.filter((row) => selected.value.has(row.outputId)).length,
  );
  const pageChecked = computed(
    () => checkedCount.value > 0 && checkedCount.value === pageGroup.value.length,
  );
  const pagePartial = computed(() => checkedCount.value > 0 && !pageChecked.value);

  function toggle(items: Output[], checked: boolean): void {
    const next = new Map(selected.value);
    for (const item of items) {
      if (!checked) next.delete(item.outputId);
      else if (!next.has(item.outputId) && sameGroup(item, first.value ?? items[0]))
        next.set(item.outputId, item);
    }
    if (next.size > outputInboundLimit) {
      ElMessage.warning('一次最多入库 ' + outputInboundLimit + ' 盘，请逐盘勾选或分批入库。');
      return;
    }
    selected.value = next;
  }

  function clear(): void {
    selected.value = new Map();
  }

  return {
    selected,
    chosen,
    first,
    total,
    full,
    canSelect,
    pageGroup,
    pageChecked,
    pagePartial,
    toggle,
    clear,
  };
}
