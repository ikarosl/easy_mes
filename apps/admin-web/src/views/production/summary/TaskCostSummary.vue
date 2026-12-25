<script setup lang="ts">
import { taskPermissions } from '@mes/contracts/production';
import type { BatchPriceSource } from '@mes/contracts/inventory';
import { ElMessage } from 'element-plus';
import {
  computed,
  onActivated,
  onDeactivated,
  onMounted,
  onScopeDispose,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue';
import type {
  TaskMaterialIssueDto,
  TaskMaterialSummaryDto,
} from '../../../api/generated/api.schemas';
import { getTaskMaterialSummary, saveTaskCost } from '../../../api/generated/production-tasks';
import { useIdempotentSubmission } from '../../../composables/requests/use-idempotent-submission';
import { useLatestReadRequest } from '../../../composables/requests/use-latest-read-request';
import { useAuthStore } from '../../../stores/auth';
import TaskMutationDialog from '../tasks/TaskMutationDialog.vue';
import { formatOrderTime, formatQuantity } from '../work-orders/work-order-presentation';
import { amountChange, calculateMaterialCosts, money, unitCost } from './material-cost';
import { costingPermissions } from './summary-access';
import TaskMaterialSummary from './TaskMaterialSummary.vue';
import TaskCostHistoryDialog from './TaskCostHistoryDialog.vue';

const props = defineProps<{ taskId: string }>();
const emit = defineEmits<{
  pending: [state: 'saving' | 'dirty' | 'clean'];
  refresh: [];
}>();
const auth = useAuthStore();
const generation = auth.sessionGeneration;
const active = ref(true);
let disposed = false;
const isCurrent = () =>
  !disposed &&
  auth.sessionGeneration === generation &&
  costingPermissions.every(auth.hasPermission);
const canSave = computed(() => auth.hasPermission(taskPermissions.saveCost));
const summary = shallowRef<TaskMaterialSummaryDto>();
const loading = ref(false);
const failed = ref(false);
const reads = useLatestReadRequest(() => (loading.value = false));
const sources = reactive(new Map<string, BatchPriceSource>());
const initialSources = new Map<string, BatchPriceSource>();
const output = computed(() => summary.value?.outputQuantity ?? 0);
const cost = computed(() => summary.value && calculateMaterialCosts(summary.value, sources));
const latest = computed(() => summary.value?.latest);
const estimating = ref(false);
const showHistory = ref(false);
const showConfirm = ref(false);
const { submitting, submit, retry, retryable, failure, conflict, unconfirmed, reset } =
  useIdempotentSubmission<{ id: string }>(
    { isCurrent, isActive: () => active.value },
    (result) => Boolean(result.id),
    'transport',
    (error) => error.code === 'CONCURRENT_MODIFICATION',
  );
const canEdit = computed(
  () => estimating.value && !submitting.value && !unconfirmed.value && !conflict.value,
);
const dirty = computed(
  () =>
    unconfirmed.value ||
    (estimating.value &&
      (sources.size !== initialSources.size ||
        Array.from(sources).some(([id, source]) => source !== initialSources.get(id)))),
);
watch(
  () => (submitting.value ? 'saving' : dirty.value ? 'dirty' : 'clean'),
  (state) => emit('pending', state),
  { flush: 'sync' },
);

function selectSource(issue: TaskMaterialIssueDto, source: BatchPriceSource) {
  if (!canEdit.value) return;
  if (source === issue.priceSource) sources.delete(issue.id);
  else sources.set(issue.id, source);
}

// 未变动的已保存记录要还原当次所选单价。待复核时展示当前取价，与历史记录分开。
function applySummary(data: TaskMaterialSummaryDto) {
  summary.value = data;
  estimating.value = !data.latest;
  initialSources.clear();
  sources.clear();
  if (data.latest && !data.needsReview) {
    const defaults = new Map(data.issues.map((issue) => [issue.id, issue.priceSource]));
    for (const line of data.latest.lines) {
      if (
        line.source &&
        line.issuedQuantity > line.returnedQuantity &&
        defaults.get(line.issueId) !== line.source
      ) {
        initialSources.set(line.issueId, line.source);
        sources.set(line.issueId, line.source);
      }
    }
  }
}

async function load() {
  const read = reads.begin(isCurrent);
  loading.value = true;
  failed.value = false;
  try {
    const { data } = await getTaskMaterialSummary(props.taskId, { signal: read.signal });
    if (read.isCurrent()) applySummary(data);
  } catch {
    if (read.isCurrent()) failed.value = true;
  } finally {
    if (read.isCurrent()) loading.value = false;
  }
}

async function save(retrying = false) {
  if (
    !canSave.value ||
    !summary.value ||
    !cost.value ||
    cost.value.missing ||
    !output.value ||
    submitting.value
  )
    return;
  const id = props.taskId;
  const input = {
    basis: summary.value.basis,
    sources: Array.from(sources, ([issueId, source]) => ({ issueId, source })),
  };
  const result = retrying
    ? await retry()
    : await submit((options) => saveTaskCost(id, input, options));
  if (!result || !isCurrent()) return;
  showConfirm.value = false;
  estimating.value = false;
  summary.value = undefined;
  if (active.value) {
    ElMessage.success('核算结果已保存。');
    await load();
  }
}

function closeConfirm() {
  showConfirm.value = false;
  if (!unconfirmed.value && !conflict.value) reset();
}

onMounted(load);
onActivated(() => {
  active.value = true;
  if (!summary.value && !loading.value && !failed.value) void load();
});
onDeactivated(() => {
  active.value = false;
});
onScopeDispose(() => {
  disposed = true;
});
</script>

<template>
  <div
    v-if="failed"
    class="summary-panel failure"
  >
    用料与核算未加载。
    <el-button @click="load">重试</el-button>
  </div>
  <div
    v-else-if="!cost || !summary"
    v-loading="loading"
    class="summary-panel loading"
    aria-label="加载用料与核算"
  />
  <div
    v-else
    class="cost-summary"
  >
    <section
      class="summary-panel"
      aria-label="材料费核算"
    >
      <div class="detail-section-heading">
        <div class="detail-section-label">
          <strong>核算状态</strong>
          <el-tag
            v-if="unconfirmed"
            size="small"
            type="warning"
            >保存结果待确认</el-tag
          >
          <el-tag
            v-else-if="conflict"
            size="small"
            type="warning"
            >数据已更新</el-tag
          >
          <el-tag
            v-else-if="estimating"
            size="small"
            >{{ canSave ? '未保存' : '试算' }}</el-tag
          >
          <el-tag
            v-else-if="summary.needsReview"
            size="small"
            type="warning"
            >待复核</el-tag
          >
          <el-tag
            v-else
            size="small"
            type="success"
            >已保存</el-tag
          >
          <small v-if="latest"
            >第 {{ latest.revision }} 次 · {{ formatOrderTime(latest.savedAt) }}</small
          >
        </div>
        <div class="inline-actions">
          <el-button
            v-if="canEdit"
            :disabled="!sources.size"
            @click="sources.clear()"
            >恢复默认单价来源</el-button
          >
          <el-button
            :disabled="!summary.historyCount && !unconfirmed && !conflict"
            @click="showHistory = true"
          >
            核算历史（{{ summary.historyCount }}）
          </el-button>
          <el-button
            v-if="conflict || (unconfirmed && !retryable)"
            type="primary"
            @click="emit('refresh')"
            >刷新任务数据</el-button
          >
          <el-button
            v-else-if="retryable"
            type="primary"
            @click="showConfirm = true"
            >核对原请求</el-button
          >
          <el-button
            v-else-if="!estimating"
            type="primary"
            plain
            @click="estimating = true"
            >重新核算</el-button
          >
          <el-button
            v-else-if="canSave"
            type="primary"
            :disabled="!!cost.missing || !output || submitting"
            @click="showConfirm = true"
          >
            保存核算结果
          </el-button>
        </div>
      </div>
      <dl>
        <div>
          <dt>
            订单数量<span v-if="summary.unit">（{{ summary.unit }}）</span>
          </dt>
          <dd>{{ formatQuantity(summary.plannedQuantity) }}</dd>
        </div>
        <div>
          <dt>
            已确认产出<span v-if="summary.unit">（{{ summary.unit }}）</span>
          </dt>
          <dd>{{ formatQuantity(output) }}</dd>
        </div>
        <div>
          <dt>材料费合计（元）</dt>
          <dd>{{ money(cost.total) }}</dd>
        </div>
        <div>
          <dt>单件材料费（元{{ summary.unit ? '/' + summary.unit : '' }}）</dt>
          <dd>{{ unitCost(cost.total, output) }}</dd>
        </div>
      </dl>
      <div
        v-if="failure && !showConfirm"
        class="notice"
      >
        {{ failure }}
      </div>
      <div
        v-else-if="latest && (summary.needsReview || estimating)"
        class="notice"
      >
        <span v-if="summary.needsReview">核算依据有变化，请核对任务、领退料、单价和产出。</span>
        上次已确认产出 {{ formatQuantity(latest.outputQuantity, latest.unit) }}，材料费
        {{ money(latest.totalAmount) }} 元。
        <span v-if="cost.total !== null"
          >本次试算材料费{{ amountChange(cost.total, latest.totalAmount) }}。</span
        >
      </div>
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
      <p class="hint">
        <span v-if="!canSave">当前账号仅可试算和查看历史。</span>
        <span v-if="latest && !summary.needsReview && !estimating"
          >重新核算会沿用上次保存的单价来源。</span
        >
        <span v-else-if="canEdit && sources.size"
          >部分明细未使用批次默认单价来源，可点「恢复默认单价来源」统一恢复。</span
        >
        改选单价来源不影响库存批次。领退料、单价或产出变化后，请刷新任务数据。
      </p>
    </section>
    <TaskMaterialSummary
      class="summary-panel"
      :materials="cost.rows"
      :total="cost.total"
      :output="output"
      :output-unit="summary.unit"
      :can-edit="canEdit"
      @select-source="selectSource"
    />
    <TaskCostHistoryDialog
      v-if="showHistory"
      :task-id="taskId"
      :latest="summary.latest"
      @close="showHistory = false"
    />
    <TaskMutationDialog
      :visible="showConfirm"
      title="保存核算结果"
      width="min(500px, calc(100% - 32px))"
      :confirm-label="conflict || unconfirmed ? undefined : '保存'"
      :submitting="submitting"
      :retryable="retryable"
      :dirty="false"
      :failure="failure ? { kind: 'cost', message: failure } : undefined"
      @close="closeConfirm"
      @confirm="save()"
      @retry="save(true)"
    >
      <el-descriptions
        :column="1"
        border
      >
        <el-descriptions-item label="生产任务"
          >{{ summary.taskNo
          }}<span v-if="summary.productName">
            / {{ summary.productName }}</span
          ></el-descriptions-item
        >
        <el-descriptions-item label="材料费合计">{{ money(cost.total) }} 元</el-descriptions-item>
        <el-descriptions-item label="已确认产出">{{
          formatQuantity(output, summary.unit)
        }}</el-descriptions-item>
        <el-descriptions-item label="单件材料费"
          >{{ unitCost(cost.total, output) }} 元{{
            summary.unit ? '/' + summary.unit : ''
          }}</el-descriptions-item
        >
      </el-descriptions>
      <p
        v-if="!cost.rows.some((row) => row.net > 0)"
        class="zero-warning"
      >
        当前没有净领用的物料，本次材料费为 0 元，请核对后再保存。
      </p>
      <p>按整张任务保存，新增一条核算记录，已有记录保持不变。</p>
    </TaskMutationDialog>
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
.inline-actions {
  row-gap: 8px;
}
.hint {
  margin: 0 16px 14px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.zero-warning {
  color: var(--el-color-warning-dark-2);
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
