<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { productionOutputNo } from '@mes/contracts/production';
import type {
  ListProductionTaskOutputsReceipt,
  ProductionTaskDetailDto,
  WorkOrderOutputPageDto,
} from '../../../api/generated/api.schemas';
import { listProductionTaskOutputs } from '../../../api/generated/production-tasks';
import PaginationFooter from '../../../components/PaginationFooter.vue';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';

const props = defineProps<{ task: ProductionTaskDetailDto }>();
const quantities = computed(() => [
  { label: '订单数量', value: props.task.plannedQuantity },
  { label: '已确认产出', value: props.task.finalOutput.availableQuantity },
  { label: '已入库', value: props.task.finalOutput.inboundQuantity },
  { label: '待入库', value: props.task.finalOutput.pendingInboundQuantity },
]);
const progress = computed(
  () => (props.task.finalOutput.availableQuantity / props.task.plannedQuantity) * 100,
);
const showOutputs = ref(false);
const filter = ref<ListProductionTaskOutputsReceipt>('confirmed');
const pageSize = ref(10);
const records = shallowRef<WorkOrderOutputPageDto>();
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => {
  loading.value = false;
});

async function load(page = 1) {
  const read = reads.begin();
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await listProductionTaskOutputs(
      props.task.id,
      { page, pageSize: pageSize.value, receipt: filter.value },
      { signal: read.signal, skipErrorHandling: true },
    );
    if (read.isCurrent()) records.value = data;
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}
watch([showOutputs, filter, pageSize], () => {
  records.value = undefined;
  if (showOutputs.value) void load();
  else reads.invalidate();
});
</script>

<template>
  <section
    class="summary-panel overview"
    aria-label="任务累计产出"
  >
    <dl>
      <div
        v-for="entry in quantities"
        :key="entry.label"
      >
        <dt>{{ entry.label }}</dt>
        <dd>
          {{ formatQuantity(entry.value) }} <small>{{ task.unit }}</small>
        </dd>
      </div>
    </dl>
    <div class="progress">
      <div class="progress-label">
        <span>任务产出进度</span>
        <strong>{{ formatQuantity(Number(progress.toFixed(2))) }}%</strong>
      </div>
      <el-progress
        aria-label="任务产出进度"
        :percentage="Math.min(progress, 100)"
        :show-text="false"
        :stroke-width="8"
      />
    </div>
    <el-button
      type="primary"
      link
      @click="showOutputs = true"
    >
      已确认产出记录（{{ task.finalOutput.confirmedOutputCount }} 笔）
    </el-button>

    <el-drawer
      v-model="showOutputs"
      title="已确认产出记录"
      size="min(960px, 100%)"
      :lock-scroll="false"
      :close-on-click-modal="false"
      modal-class="route-dialog-overlay"
      class="output-records"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>{{ task.taskNo }} {{ task.productName }}</strong>
          <small>只列当前产品和单位的已确认产出。完整历史请到「生产任务」查看。</small>
        </div>
        <el-radio-group
          v-model="filter"
          aria-label="入库状态"
          size="small"
        >
          <el-radio-button value="confirmed">全部</el-radio-button>
          <el-radio-button value="pending">待入库</el-radio-button>
          <el-radio-button value="received">已入库</el-radio-button>
        </el-radio-group>
      </div>
      <el-alert
        v-if="failed"
        type="error"
        :closable="false"
      >
        产出记录加载失败。<el-button
          link
          type="primary"
          @click="load()"
          >重试</el-button
        >
      </el-alert>
      <el-table
        v-else
        v-loading="loading"
        :data="records?.items ?? []"
        empty-text="没有符合条件的已确认产出"
      >
        <el-table-column
          label="产出编号"
          min-width="108"
        >
          <template #default="{ row }">{{ productionOutputNo(row.id) }}</template>
        </el-table-column>
        <el-table-column
          label="来源"
          min-width="168"
        >
          <template #default="{ row }">{{ row.cardNo ?? '手动登记' }}</template>
        </el-table-column>
        <el-table-column
          label="产出量"
          min-width="90"
          align="right"
        >
          <template #default="{ row }"
            ><strong>{{ formatQuantity(row.quantity) }}</strong> {{ row.unit }}</template
          >
        </el-table-column>
        <el-table-column
          label="登记时间"
          min-width="165"
          align="center"
        >
          <template #default="{ row }">{{ formatOrderTime(row.confirmedAt) }}</template>
        </el-table-column>
        <el-table-column
          label="入库状态"
          min-width="94"
          align="center"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.inboundOrderNo ? 'success' : 'warning'"
              size="small"
            >
              {{ row.inboundOrderNo ? '已入库' : '待入库' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="入库单号"
          min-width="135"
        >
          <template #default="{ row }">{{ row.inboundOrderNo ?? '—' }}</template>
        </el-table-column>
      </el-table>
      <PaginationFooter
        v-if="records && !failed"
        v-model:page-size="pageSize"
        :total="records.total"
        :current-page="records.page"
        :disabled="loading"
        total-suffix="笔"
        compact
        @page-change="load"
      />
    </el-drawer>
  </section>
</template>

<style scoped>
:global(.output-records .el-drawer__header) {
  margin-bottom: 0;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-light);
}
.detail-section-heading {
  margin: 0 0 12px;
}
.overview {
  display: grid;
  grid-template-columns: 1fr minmax(180px, 23%) auto;
  align-items: center;
  gap: 24px;
  margin-bottom: 14px;
  padding: 16px 20px;
}
dl {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  margin: 0;
}
dl > div + div {
  border-left: 1px solid var(--el-border-color-lighter);
  padding-left: 20px;
}
dt,
.progress-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
dd {
  margin: 4px 0 0;
  color: var(--el-text-color-primary);
  font-weight: 600;
  font-size: 23px;
}
dl > div:nth-child(2) dd {
  color: var(--el-color-primary);
}
dd small {
  color: var(--el-text-color-secondary);
  font-weight: normal;
  font-size: 13px;
}
.progress-label {
  display: flex;
  justify-content: space-between;
  margin-bottom: 10px;
}
.progress-label strong {
  color: var(--el-color-primary-dark-2);
}
@container (width < 815px) {
  .overview {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 14px;
  }
  dl {
    grid-column: 1 / -1;
  }
  dl > div + div {
    padding-left: 12px;
  }
  dd {
    font-size: 19px;
  }
}
@container (width < 440px) {
  dl {
    grid-template-columns: repeat(2, 1fr);
    row-gap: 12px;
  }
  dl > div:nth-child(odd) {
    padding-left: 0;
    border-left: none;
  }
}
</style>
