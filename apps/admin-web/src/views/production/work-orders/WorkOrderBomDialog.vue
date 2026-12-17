<template>
  <RouteDialog
    :model-value="visible"
    title="查看备料参考"
    width="min(1000px, calc(100% - 32px))"
    @update:model-value="!$event && $emit('close')"
  >
    <div class="bom-identity">
      <strong>{{ order.workOrderNo }}</strong>
      <span v-if="header.productCode">{{ header.productCode }}</span>
      <span>{{ header.productName }}</span>
      <span>计划 {{ formatQuantity(header.plannedQuantity, header.unit) }}</span>
    </div>
    <el-alert
      v-if="readError"
      :title="readError"
      type="error"
      :closable="false"
      show-icon
      class="bom-message"
    />
    <InlineHint
      v-if="snapshot?.lines.length"
      class="bom-message"
    >
      参考用量按工单计划量和当前成品物料清单的单耗计算。查看备料参考不会预留库存。
    </InlineHint>

    <el-table
      v-loading="loading"
      :data="snapshot?.lines ?? []"
      :empty-text="emptyText"
      row-key="materialId"
      max-height="56vh"
      class="bom-table"
    >
      <el-table-column
        label="物料"
        min-width="200"
      >
        <template #default="{ row }">
          <div class="material-identity">
            <strong>{{ row.materialName }}</strong>
            <span>{{ row.materialCode }}</span>
            <el-text
              v-if="!row.selectable"
              type="warning"
              >物料或直属分类已停用</el-text
            >
          </div>
        </template>
      </el-table-column>
      <el-table-column
        prop="unit"
        label="单位"
        width="86"
      />
      <el-table-column
        label="单耗"
        width="110"
        align="right"
      >
        <template #default="{ row }">{{ numberText(row.quantityPerUnit) }}</template>
      </el-table-column>
      <el-table-column
        label="参考用量"
        min-width="136"
        align="right"
      >
        <template #default="{ row }">{{ numberText(row.referenceQuantity) }}</template>
      </el-table-column>
      <el-table-column
        label="可用库存"
        min-width="150"
        align="right"
      >
        <template #default="{ row }">
          <span v-if="row.availableQuantity !== null">{{ numberText(row.availableQuantity) }}</span>
          <span
            v-else
            class="unavailable"
            >未获库存查看权限</span
          >
        </template>
      </el-table-column>
    </el-table>

    <section
      v-if="retainedFailed || retained?.total"
      class="retained-section"
      aria-label="留给本工单的备料"
    >
      <h3>留给本工单的备料</h3>
      <el-alert
        v-if="retainedFailed"
        title="保留备料未加载，请刷新备料参考。"
        class="bom-message"
        type="error"
        :closable="false"
        show-icon
      />
      <el-table
        v-if="retained?.total"
        v-loading="retainedLoading"
        :data="retained.items"
        row-key="id"
        max-height="220"
      >
        <el-table-column
          prop="taskNo"
          label="原任务"
          min-width="150"
        />
        <el-table-column
          prop="materialCode"
          label="物料编码"
          min-width="160"
        />
        <el-table-column
          label="保留数量"
          min-width="120"
          align="right"
        >
          <template #default="{ row }">{{
            formatQuantity(row.retainedQuantity, row.unit)
          }}</template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        v-if="retained && retained.total > retainedPageSize"
        :current-page="retainedPage"
        :page-size="retainedPageSize"
        :total="retained.total"
        :disabled="retainedLoading"
        :show-page-size="false"
        compact
        @page-change="changeRetainedPage"
      />
    </section>

    <template #footer>
      <el-button @click="$emit('close')">关闭</el-button>
      <el-button
        :loading="loading || retainedLoading"
        @click="refreshDialog"
        >刷新备料参考</el-button
      >
    </template>
  </RouteDialog>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type {
  RetainedWorkOrderMaterialPageDto,
  WorkOrderBomDto,
  WorkOrderItemDto,
} from '../../../api/generated/api.schemas';
import {
  getWorkOrderBom,
  listWorkOrderRetainedMaterialDemands,
} from '../../../api/generated/work-orders';
import { ApiRequestError } from '../../../api/http';
import InlineHint from '../../../components/InlineHint.vue';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import RouteDialog from '../../../components/RouteDialog.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { lastTaskChange } from '../tasks/task-changes';
import { formatQuantity } from './work-order-presentation';

type BomOrder = Pick<
  WorkOrderItemDto,
  'id' | 'workOrderNo' | 'plannedQuantity' | 'productId' | 'productName' | 'productCode' | 'unit'
>;
const props = defineProps<{
  order: BomOrder;
  visible: boolean;
  current: () => boolean;
}>();
defineEmits<{ close: [] }>();

const snapshot = shallowRef<WorkOrderBomDto>();
const header = computed(() => snapshot.value ?? props.order);
const active = () => props.visible && props.current();
const numberFormatter = new Intl.NumberFormat('zh-CN');
const retained = shallowRef<RetainedWorkOrderMaterialPageDto>();
const retainedPage = ref(1);
const retainedPageSize = 10;
const retainedLoading = ref(false);
const retainedFailed = ref(false);
const retainedStale = ref(true);
const retainedReads = useLatestReadRequest(() => (retainedLoading.value = false));
const loading = ref(false);
const readError = ref('');
const reads = useLatestReadRequest(() => (loading.value = false));
const emptyText = computed(() => {
  if (readError.value) return '工单物料清单未加载';
  if (!snapshot.value) return '正在加载';
  return snapshot.value.productId ? '成品尚未配置物料清单' : '工单未关联成品';
});

function numberText(quantity: string | number): string {
  return numberFormatter.format(typeof quantity === 'string' ? BigInt(quantity) : quantity);
}

async function reload(): Promise<void> {
  if (!active() || !reads.isActive()) return;
  const read = reads.begin(active);
  loading.value = true;
  readError.value = '';
  try {
    const { data } = await getWorkOrderBom(props.order.id, {
      signal: read.signal,
      skipErrorHandling: true,
    });
    if (!read.isCurrent()) return;
    if (data?.workOrderId !== props.order.id || !Array.isArray(data.lines))
      throw new ApiRequestError('工单物料清单响应不完整。');
    snapshot.value = data;
  } catch {
    if (read.isCurrent()) {
      snapshot.value = undefined;
      readError.value = '工单物料清单未加载，请刷新备料参考。';
    }
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

async function loadRetained(): Promise<void> {
  if (!active() || !retainedReads.isActive()) return;
  const read = retainedReads.begin(active);
  retainedLoading.value = true;
  retainedFailed.value = false;
  retainedStale.value = true;
  try {
    const { data } = await listWorkOrderRetainedMaterialDemands(
      props.order.id,
      { page: retainedPage.value, pageSize: retainedPageSize },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (!read.isCurrent()) return;
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0)
      throw new ApiRequestError('保留备料未加载完整。');
    retained.value = data;
    retainedStale.value = false;
  } catch {
    if (read.isCurrent()) retainedFailed.value = true;
  } finally {
    if (read.isCurrent()) retainedLoading.value = false;
  }
}

function changeRetainedPage(page: number): void {
  retainedPage.value = page;
  void loadRetained();
}

function refreshDialog(): void {
  void reload();
  void loadRetained();
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      reads.invalidate();
      retainedReads.invalidate();
      return;
    }
    void reload();
    if (retainedStale.value && !retainedFailed.value) void loadRetained();
  },
  { immediate: true },
);
watch(lastTaskChange, (change) => {
  if (!change || change.previousWorkOrderId !== props.order.id) return;
  retainedStale.value = true;
  retainedFailed.value = false;
  if (active()) void loadRetained();
});
</script>

<style scoped>
.bom-identity {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.bom-identity,
.bom-message {
  margin-bottom: 12px;
}
.bom-identity span,
.material-identity span,
.unavailable {
  color: var(--el-text-color-secondary);
}
.material-identity {
  display: flex;
  flex-direction: column;
}
.bom-table {
  font-variant-numeric: tabular-nums;
}
.retained-section {
  margin-top: 16px;
}
.retained-section h3 {
  margin: 0 0 8px;
  font-size: 15px;
}
</style>
