<script setup lang="ts">
import { computed, onActivated, onMounted, reactive, ref, shallowRef } from 'vue';
import type { BatchPriceSource } from '@mes/contracts/inventory';
import type {
  ProductionTaskDetailDto,
  TaskMaterialIssueDto,
  TaskMaterialSummaryDto,
} from '../../../api/generated/api.schemas';
import { getTaskMaterialSummary } from '../../../api/generated/production-tasks';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import { formatQuantity } from '../work-orders/work-order-presentation';
import { calculateMaterialCosts, money, unitCost } from './material-cost';
import TaskMaterialSummary from './TaskMaterialSummary.vue';

const props = defineProps<{ task: ProductionTaskDetailDto }>();
const auth = useAuthStore();
const summary = shallowRef<TaskMaterialSummaryDto>();
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
const sources = reactive(new Map<string, BatchPriceSource>());
const output = computed(() => props.task.finalOutput.availableQuantity);
const cost = computed(() => summary.value && calculateMaterialCosts(summary.value, sources));

function selectSource(issue: TaskMaterialIssueDto, source: BatchPriceSource) {
  if (source === issue.priceSource) sources.delete(issue.id);
  else sources.set(issue.id, source);
}

async function load() {
  const id = props.task.id;
  const generation = auth.sessionGeneration;
  const read = reads.begin(() => auth.sessionGeneration === generation && props.task.id === id);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await getTaskMaterialSummary(id, { signal: read.signal });
    if (read.isCurrent()) summary.value = data;
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

onMounted(load);
onActivated(() => {
  if (!summary.value && !loading.value && !failed.value) void load();
});
</script>

<template>
  <div
    v-if="failed"
    class="summary-panel failure"
  >
    用料明细未加载。
    <el-button @click="load">重试</el-button>
  </div>
  <div
    v-else-if="!cost"
    v-loading="loading"
    class="summary-panel loading"
    aria-label="加载用料明细"
  />
  <div
    v-else
    class="cost-summary"
  >
    <section
      class="summary-panel"
      aria-label="材料费试算"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>材料费试算</strong>
          <small
            >试算不保存，改选单价来源不影响库存批次。领退料、单价或产出变化后，请刷新任务数据。</small
          >
        </div>
        <el-button
          :disabled="!sources.size"
          @click="sources.clear()"
          >恢复默认单价来源</el-button
        >
      </div>
      <dl>
        <div>
          <dt>
            订单数量<span v-if="task.unit">（{{ task.unit }}）</span>
          </dt>
          <dd>{{ formatQuantity(task.plannedQuantity) }}</dd>
        </div>
        <div>
          <dt>
            已确认产出<span v-if="task.unit">（{{ task.unit }}）</span>
          </dt>
          <dd>{{ formatQuantity(output) }}</dd>
        </div>
        <div>
          <dt>材料费合计（元）</dt>
          <dd>{{ money(cost.total) }}</dd>
        </div>
        <div>
          <dt>单件材料费（元{{ task.unit ? '/' + task.unit : '' }}）</dt>
          <dd>{{ unitCost(cost.total, output) }}</dd>
        </div>
      </dl>
      <div
        v-if="cost.missing || !output"
        class="notice"
      >
        <span v-if="cost.missing"
          >{{
            cost.missing
          }}
          笔领料缺少单价。请核对单价来源，缺价时请仓管员核对库存批次的单价。</span
        >
        <span v-if="!output">尚无已确认产出，暂时无法计算单件材料费。</span>
      </div>
    </section>

    <TaskMaterialSummary
      class="summary-panel"
      :materials="cost.rows"
      :total="cost.total"
      :output="output"
      :output-unit="task.unit"
      @select-source="selectSource"
    />
  </div>
</template>

<style scoped>
.failure {
  padding: 16px;
}

.loading {
  min-height: 180px;
}
.cost-summary {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
dl {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 0 16px 20px;
}
dl > div + div {
  padding-left: 24px;
  border-left: 1px solid var(--el-border-color-lighter);
}
dt {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
dd {
  overflow-wrap: anywhere;
  margin: 6px 0 0;
  font-size: 24px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
dl > div:last-child dd {
  color: var(--el-color-primary);
}
.notice {
  margin: 0 16px 16px;
  padding: 10px 12px;
  border-radius: 4px;
  background: var(--el-color-warning-light-9);
  line-height: 1.6;
}
@container (max-width: 680px) {
  dl {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  dl > div + div {
    padding: 0;
    border: none;
  }
  dd {
    font-size: 20px;
  }
}
</style>
