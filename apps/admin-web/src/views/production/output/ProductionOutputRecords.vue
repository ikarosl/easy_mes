<template>
  <slot
    name="summary"
    :summary="records?.finalOutput ?? owner.finalOutput"
  />
  <section
    aria-label="产出记录"
    class="output-section"
    :class="{ compact }"
  >
    <div class="records-heading">
      <h3>{{ compact ? '已有产出记录' : kind === 'task' ? '产出明细' : '产出记录' }}</h3>
      <el-button
        v-if="kind === 'task' || failed"
        :loading="loading"
        @click="load()"
        >刷新记录</el-button
      >
    </div>
    <el-table
      v-loading="loading"
      :data="records?.items ?? []"
      :empty-text="
        failed ? '产出记录未加载，请刷新记录。' : records ? '暂无产出记录' : '正在加载记录'
      "
      row-key="id"
      :max-height="compact ? 350 : 372"
      :size="compact ? 'small' : 'default'"
      border
    >
      <el-table-column
        :label="kind === 'workOrder' ? '产出编号 / 来源 / 任务号' : '产出编号 / 来源'"
        :min-width="compact ? 144 : 176"
      >
        <template #default="{ row }">
          <strong>{{ productionOutputNo(row.id) }}</strong>
          <div>
            <RouterLink
              v-if="row.cardId && !compact && auth.hasPermission(trackingPermissions.view)"
              :to="{
                name: 'production-tracking',
                query: { taskId: row.taskId, cardId: row.cardId },
              }"
              >{{ row.cardNo }}</RouterLink
            >
            <span v-else>{{ row.cardNo || '手动登记' }}</span>
          </div>
          <div
            v-if="row.remark"
            class="reason secondary"
          >
            {{ row.remark }}
          </div>
          <div
            v-if="compact && row.productCode !== owner.productCode"
            class="secondary"
          >
            产品 {{ row.productCode }}
          </div>
          <div
            v-if="kind === 'workOrder'"
            class="secondary"
          >
            {{ row.taskNo }}
          </div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="!compact"
        label="登记时的产品"
        min-width="128"
      >
        <template #default="{ row }">
          {{ row.productName }}
          <div class="secondary">{{ row.productCode }}</div>
        </template>
      </el-table-column>
      <el-table-column
        label="产出量"
        :min-width="compact ? 82 : 98"
        align="right"
      >
        <template #default="{ row }">{{ formatQuantity(row.quantity, row.unit) }}</template>
      </el-table-column>
      <el-table-column
        label="状态"
        :width="compact ? 80 : 90"
      >
        <template #default="{ row }">
          <el-tag
            v-if="row.status === 'revoked'"
            type="info"
            >已撤销</el-tag
          >
          <el-tag
            v-else-if="row.inboundOrderId"
            type="success"
            >已入库</el-tag
          >
          <el-tag
            v-else
            type="warning"
            >待入库</el-tag
          >
        </template>
      </el-table-column>
      <el-table-column
        label="登记人 / 时间"
        :min-width="compact ? 142 : 154"
      >
        <template #default="{ row }">
          {{ row.confirmedByName || row.confirmedBy }}
          <div class="secondary">{{ formatOrderTime(row.confirmedAt) }}</div>
        </template>
      </el-table-column>
      <el-table-column
        v-if="!compact"
        label="入库 / 撤销记录"
        min-width="179"
      >
        <template #default="{ row }">
          <template v-if="row.status === 'revoked'">
            {{ row.revokedByName || row.revokedBy }} 撤销
            <div class="secondary">{{ formatOrderTime(row.revokedAt) }}</div>
            <div class="reason">{{ row.revokeReason }}</div>
          </template>
          <template v-else-if="row.inboundOrderId">
            入库单
            <RouterLink
              v-if="auth.hasPermission(outputInboundPermissions.view)"
              :to="{
                ...inventoryOrderLocation('finished_product', 'inbound', {
                  id: row.inboundOrderId,
                  sourceType: 'production_output',
                }),
                state: { inventoryParent: route.fullPath },
              }"
              >{{ row.inboundOrderNo }}</RouterLink
            >
            <span v-else>{{ row.inboundOrderNo }}</span>
            <div>批次 {{ row.batchCode }}</div>
            <div class="secondary">{{ formatOrderTime(row.inboundAt) }}</div>
          </template>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="canRevoke"
        label="操作"
        width="98"
        fixed="right"
      >
        <template #default="{ row }">
          <el-button
            v-if="row.status === 'confirmed' && !row.inboundOrderId"
            type="danger"
            link
            :disabled="loading || failed"
            @click="$emit('revoke', row)"
            >撤销产出</el-button
          >
        </template>
      </el-table-column>
    </el-table>
    <PaginationFooter
      v-if="records && records.total > 0"
      compact
      :show-page-size="!compact"
      :layout="compact ? 'prev, pager, next' : undefined"
      :total="records.total"
      :current-page="records.page"
      :page-size="records.pageSize"
      :disabled="loading || failed"
      @update:page-size="load(1, $event)"
      @page-change="load($event)"
    />
  </section>
</template>

<script setup lang="ts">
import { outputInboundPermissions } from '@mes/contracts/inventory';
import { productionOutputNo, trackingPermissions } from '@mes/contracts/production';
import { computed, ref, shallowRef, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import type {
  ProductionOutputRecordDto,
  ProductionTaskOutputSummaryDto,
} from '../../../api/generated/api.schemas';
import { listProductionTaskOutputs } from '../../../api/generated/production-tasks';
import { listWorkOrderOutputs } from '../../../api/generated/work-orders';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { inventoryOrderLocation } from '../../inventory/inventory-navigation';
import { showTaskReadError } from '../tasks/task-requests';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import {
  showWorkOrderReadError,
  type WorkOrderPageScope,
} from '../work-orders/work-order-requests';
import { lastOutputChange } from './output-changes';

const props = defineProps<{
  kind: 'task' | 'workOrder';
  compact?: boolean;
  owner: { id: string; productCode?: string | null; finalOutput: ProductionTaskOutputSummaryDto };
  visible: boolean;
  scope: WorkOrderPageScope;
  canRevoke?: boolean;
}>();
defineEmits<{ revoke: [record: ProductionOutputRecordDto] }>();
const auth = useAuthStore();
const route = useRoute();
const loading = ref(false);
const failed = ref(false);
const records = shallowRef<Awaited<ReturnType<typeof listProductionTaskOutputs>>['data']>();
defineExpose({
  summary: computed(() => records.value?.finalOutput),
  loading,
  refresh: () => load(1),
});
let needsRefresh = true;
const reads = useLatestReadRequest(() => {
  if (loading.value) needsRefresh = true;
  loading.value = false;
});

async function load(
  page = records.value?.page ?? 1,
  pageSize = records.value?.pageSize ?? 10,
): Promise<void> {
  if (!props.scope.isCurrent()) return;
  if (!props.visible) {
    needsRefresh = true;
    return;
  }
  const id = props.owner.id;
  const read = reads.begin(() => props.visible && props.scope.isCurrent() && props.owner.id === id);
  needsRefresh = false;
  loading.value = true;
  failed.value = false;
  try {
    const list = props.kind === 'task' ? listProductionTaskOutputs : listWorkOrderOutputs;
    const { data } = await list(
      id,
      { page, pageSize },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || !data.finalOutput)
      throw new Error('产出记录未加载，请刷新记录。');
    records.value = data;
  } catch (cause) {
    if (!read.isCurrent()) return;
    failed.value = true;
    records.value = undefined;
    const showError = props.kind === 'task' ? showTaskReadError : showWorkOrderReadError;
    showError(cause, '产出记录未加载，请刷新记录。', props.visible);
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

watch(
  [() => props.visible, () => props.owner],
  ([visible, owner], [, previous]) => {
    if (owner.id !== previous?.id) records.value = undefined;
    if (owner !== previous) needsRefresh = true;
    if (!visible) reads.invalidate();
    else if (needsRefresh) void load();
  },
  { immediate: true },
);
watch(lastOutputChange, (change) => {
  if (props.kind === 'task' && (!change?.taskId || change.taskId === props.owner.id)) {
    void load(props.compact ? 1 : undefined);
  }
});
</script>

<style scoped>
.output-section {
  margin-top: 16px;
}
.output-section.compact {
  margin-top: 0;
  min-width: 0;
}
.output-section a {
  color: var(--el-color-primary);
  overflow-wrap: anywhere;
}
.records-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.records-heading h3 {
  margin: 0;
  color: var(--el-text-color-primary);
  font-size: 16px;
}
.secondary {
  color: var(--el-text-color-regular);
  font-size: 12px;
}
.reason {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
