<template>
  <TableToolbar>
    <template #tools>
      <InventoryListRefresh
        label="刷新变更记录"
        :loading="Boolean(state.loading)"
        @refresh="refresh"
      />
    </template>
  </TableToolbar>
  <ChangeHistoryTimeline
    :show-heading="false"
    :state="state"
    @load-earlier="loadEarlier"
    @retry="retry"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { InventoryBatchHistoryDto } from '../../api/generated/api.schemas';
import { listInventoryBatchHistory } from '../../api/generated/inventory';
import ChangeHistoryTimeline from '../../components/ChangeHistoryTimeline.vue';
import TableToolbar from '../../components/TableToolbar.vue';
import { useChangeHistory } from '../../composables/use-change-history';
import { useAuthStore } from '../../stores/auth';
import type { ChangeHistoryEntry } from '../../utils/change-history';
import InventoryListRefresh from './InventoryListRefresh.vue';
import { batchStatusMeta, formatInventoryTime } from './inventory-presentation';

const props = defineProps<{ batchId: string; enabled: boolean; revision: number }>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;

type BatchField = InventoryBatchHistoryDto['fields'][number]['field'];
const fieldLabels: Record<BatchField, string> = {
  batchStatus: '批次状态',
  expiresOn: '有效期至',
  storageLocation: '库位',
  batchParameter: '参数/信息',
  batchRemark: '批次备注',
};

function fieldValue(field: BatchField, value: string | null): string {
  if (!value) return '未填写';
  return field === 'batchStatus' ? batchStatusMeta(value).label : value;
}

function changeTitle(row: InventoryBatchHistoryDto): string {
  if (row.action === 'inventory.batch.details') return '修改批次资料';
  const status = row.fields.find(({ field }) => field === 'batchStatus')?.after;
  if (status === 'frozen') return '冻结批次';
  if (status === 'available') return '解冻批次';
  return '变更批次状态';
}

function presentChange(row: InventoryBatchHistoryDto): ChangeHistoryEntry {
  return {
    id: row.id,
    actor: row.actorName || '未记录',
    createdAt: row.createdAt,
    time: formatInventoryTime(row.createdAt),
    title: changeTitle(row),
    reason: row.reason ?? undefined,
    fields: row.fields.map(({ field, before, after }) => ({
      label: fieldLabels[field],
      before: fieldValue(field, before),
      after: after === null ? '已清空' : fieldValue(field, after),
    })),
  };
}

// 切换页签保留已加载的记录。批次发生变更时，等页签可见后再读第一页。
const target = computed(() => ({ id: props.batchId, revision: props.revision }));
const { state, refresh, loadEarlier, retry } = useChangeHistory(
  target,
  {
    isCurrent: () => auth.sessionGeneration === generation,
    isActive: () => props.enabled,
  },
  async ({ id }, page, signal) =>
    (await listInventoryBatchHistory(id, page, { signal, skipErrorHandling: true })).data,
  presentChange,
);
</script>
