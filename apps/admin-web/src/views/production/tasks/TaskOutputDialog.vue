<template>
  <el-dialog
    :model-value="visible"
    title="产出与成品入库"
    width="min(1160px, calc(100% - 32px))"
    modal-class="route-dialog-overlay"
    :lock-scroll="false"
    :close-on-click-modal="false"
    :before-close="() => $emit('close')"
  >
    <el-descriptions
      :column="2"
      border
    >
      <el-descriptions-item label="任务号"
        ><strong>{{ task.taskNo }}</strong></el-descriptions-item
      >
      <el-descriptions-item label="成品"
        >{{ task.productCode }} / {{ task.productName }}</el-descriptions-item
      >
      <el-descriptions-item label="计划数量">{{
        formatQuantity(task.plannedQuantity, task.unit)
      }}</el-descriptions-item>
      <el-descriptions-item label="有效终检产出">—</el-descriptions-item>
      <el-descriptions-item label="已入库 / 待入库">— / —</el-descriptions-item>
    </el-descriptions>
    <section
      aria-label="终检确认记录"
      class="output-section"
    >
      <h3>终检确认记录</h3>
      <el-table
        v-loading="loading"
        :data="records?.items ?? []"
        :empty-text="emptyText"
        row-key="id"
        border
      >
        <el-table-column
          label="产出来源"
          min-width="150"
        />
        <el-table-column
          label="终检产出"
          width="110"
          align="right"
        />
        <el-table-column
          label="已入库 / 待入库"
          width="140"
          align="right"
        />
        <el-table-column
          label="状态"
          min-width="100"
        />
        <el-table-column
          label="登记人 / 时间"
          min-width="150"
        />
        <el-table-column
          label="入库 / 撤销记录"
          min-width="180"
        />
      </el-table>
      <PaginationFooter
        :total="failed ? undefined : records?.total"
        :current-page="page"
        :page-size="pageSize"
        :disabled="loading || failed"
        @update:page-size="changePageSize"
        @page-change="changePage"
      />
    </section>
    <template #footer>
      <el-button @click="$emit('close')">关闭</el-button>
      <el-button
        :loading="loading"
        @click="loadOutputs"
        >刷新记录</el-button
      >
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { listProductionTaskOutputs } from '../../../api/generated/production-tasks';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import type { WorkOrderPageScope } from '../work-orders/work-order-requests';
import { formatQuantity } from '../work-orders/work-order-presentation';
import { showTaskReadError, type ProductionTaskItem } from './task-requests';

const props = defineProps<{
  task: ProductionTaskItem;
  visible: boolean;
  scope: WorkOrderPageScope;
}>();
defineEmits<{ close: [] }>();
const loading = ref(false);
const failed = ref(false);
const page = ref(1);
const pageSize = ref(20);
const records = shallowRef<Awaited<ReturnType<typeof listProductionTaskOutputs>>['data']>();
const reads = useLatestReadRequest(() => (loading.value = false));

const emptyText = computed(() =>
  failed.value ? '终检确认记录未加载' : records.value ? '暂无终检确认记录' : '正在加载记录',
);

async function loadOutputs(): Promise<void> {
  if (!props.visible || !props.scope.isCurrent()) return;
  const id = props.task.id;
  const read = reads.begin(() => props.visible && props.scope.isCurrent() && props.task.id === id);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listProductionTaskOutputs(
      id,
      { page: page.value, pageSize: pageSize.value },
      { signal: read.signal },
    );
    if (!read.isCurrent()) return;
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total))
      throw new Error('终检记录响应格式有误');
    records.value = data;
  } catch (cause) {
    if (!read.isCurrent()) return;
    failed.value = true;
    showTaskReadError(cause, '终检确认记录未加载，请刷新记录。', props.visible);
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

function changePage(nextPage: number): void {
  page.value = nextPage;
  void loadOutputs();
}

function changePageSize(nextSize: number): void {
  pageSize.value = nextSize;
  changePage(1);
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) reads.invalidate();
    else if (!records.value && !failed.value) void loadOutputs();
  },
  { immediate: true },
);
</script>

<style scoped>
.output-section {
  margin-top: 20px;
}
.output-section h3 {
  margin: 0 0 12px;
  font-size: 16px;
}
</style>
